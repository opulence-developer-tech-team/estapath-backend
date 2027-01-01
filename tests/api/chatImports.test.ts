import crypto from "crypto";
import fs from "fs";
import path from "path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { inviteSalesRep, signUpVerified } from "../helpers/api";
import { makeZip } from "../helpers/zip";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { storageUtil } from "../../src/utils/storage";
import { chatImportJobs } from "../../src/chatImport/jobs";
import { chatImportService } from "../../src/chatImport/service";
import { ChatImport } from "../../src/chatImport/entity";
import { ChatImportStatus, ChatSenderRole } from "../../src/chatImport/enum";
import { CHAT_LIMITS } from "../../src/chatImport/constants";
import { ImportedMessage, SystemEvent, TimelineEvent } from "../../src/timeline/entity";
import { SystemEventType, TimelineKind } from "../../src/timeline/enum";
import { StoredFile } from "../../src/storedFile/entity";
import { StoredFilePurpose } from "../../src/storedFile/enum";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction } from "../../src/auditEvent/enum";
import { Buyer } from "../../src/buyer/entity";
import { Sale } from "../../src/sale/entity";
import { SaleAccount } from "../../src/saleAccount/entity";
import { Payment } from "../../src/payment/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { Instalment } from "../../src/instalment/entity";
import { longChat } from "../fixtures/chats/long";

// Phase 5d, slice 2 (13-chat-notes-design.md §3, §4): a WhatsApp chat is
// imported onto a buyer without the AI. Nothing is saved until who is who is
// confirmed; the same chat twice adds nothing; a removed import's messages
// stop showing and the chat can come in again (correction 2.1); "Someone
// else" never stays in the stored file (2.2); only a saved, not-removed
// import of the same file stops it (2.4). No money moves on any path.

const FIXTURES = path.resolve(__dirname, "../fixtures/chats");
const fixture = (name: string) => fs.readFileSync(path.join(FIXTURES, name));
const DAY = 86_400_000;
const NAIRA = 100;
let phoneCounter = 6_100_000;

let owner: TestAgent;
let orgId: string;
let rep: TestAgent;
let repId: string;
let otherRep: TestAgent;
let outsider: TestAgent;

const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());

const addBuyer = async (agent: TestAgent, name: string, extra: Record<string, unknown> = {}) => {
  const res = await agent.post("/api/v1/buyers").send({ name, phone: `0806${++phoneCounter}`, source: "referral", confirmSimilar: true, ...extra });
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.buyer.id as string;
};
const upload = (agent: TestAgent, buyerId: string, bytes: Buffer, name = "WhatsApp Chat.txt") =>
  agent.post("/api/v1/chat-imports").query({ buyerId, name }).set("Content-Type", "application/octet-stream").send(bytes);
const paste = (agent: TestAgent, buyerId: string, text: string) => agent.post("/api/v1/chat-imports/paste").send({ buyerId, text });
const uploaded = async (agent: TestAgent, buyerId: string, bytes: Buffer, name?: string) => {
  const res = await upload(agent, buyerId, bytes, name);
  expect(res.status, res.body.description).toBe(201);
  return res.body.data.chatImport as Record<string, any>;
};
// The roles by sender label; the rest are "Someone else".
const rolesFor = (chatImport: Record<string, any>, buyer: string, staff: string[] = []) =>
  (chatImport.senders as { index: number; label: string }[]).map((sender) => ({
    index: sender.index,
    role: sender.label === buyer ? ChatSenderRole.Buyer : staff.includes(sender.label) ? ChatSenderRole.Staff : ChatSenderRole.Other,
  }));
const confirm = (agent: TestAgent, id: string, roles: { index: number; role: string }[]) => agent.post(`/api/v1/chat-imports/${id}/confirm`).send({ roles });
const saved = async (agent: TestAgent, id: string, roles: { index: number; role: string }[]) => {
  const res = await confirm(agent, id, roles);
  expect(res.status, res.body.description).toBe(202);
  await chatImportJobs.drain();
  return (await agent.get(`/api/v1/chat-imports/${id}`)).body.data.chatImport as Record<string, any>;
};
// Upload and confirm sample 1 (Chidinma, the buyer; Ada, the team).
const importSample1 = async (agent: TestAgent, buyerId: string, bytes = fixture("01-iphone-clean.txt")) => {
  const chatImport = await uploaded(agent, buyerId, bytes);
  return saved(agent, chatImport.id, rolesFor(chatImport, "Chidinma Eze", ["Ada Okafor"]));
};
const messages = async (agent: TestAgent, buyerId: string, query: Record<string, unknown> = {}) => {
  const res = await agent.get(`/api/v1/buyers/${buyerId}/imported-messages`).query(query);
  expect(res.status, res.body.description).toBe(200);
  return res.body.data as { messages: Record<string, any>[]; nextCursor: string | null };
};
const allMessages = async (agent: TestAgent, buyerId: string) => {
  const out: Record<string, any>[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await messages(agent, buyerId, { limit: 100, ...(cursor && { cursor }) });
    out.push(...page.messages);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
};
const storedChat = (chatImportId: string) =>
  inOrg(async () => {
    const row = (await ChatImport.findById(chatImportId).lean())!;
    return { row, chat: await chatImportService.readChat(row.storedFileId), file: (await StoredFile.findById(row.storedFileId).lean())! };
  });
const fileGone = (fileId: Types.ObjectId) =>
  inOrg(async () => {
    const file = (await StoredFile.findById(fileId).lean())!;
    return Boolean(file.purgedAt) && (await storageUtil.get(file.storageKey)) === null;
  });

// Every money record in the organisation and each balance: no 5d path may change them.
const moneyDigest = () =>
  inOrg(async () => {
    const strip = (rows: object[]) => rows.map((row) => ({ ...row, updatedAt: undefined }));
    const parts = {
      sales: strip(await Sale.find().setOptions({ withDeleted: true }).sort({ _id: 1 }).lean()),
      saleAccounts: strip(await SaleAccount.find().sort({ _id: 1 }).lean()),
      payments: strip(await Payment.find().sort({ _id: 1 }).lean()),
      paymentStates: strip(await PaymentState.find().sort({ _id: 1 }).lean()),
      paymentEvents: await PaymentEvent.countDocuments(),
      ledgerEntries: await LedgerEntry.countDocuments(),
      instalments: strip(await Instalment.find().sort({ _id: 1 }).lean()),
    };
    return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  });

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  const invited = await inviteSalesRep(owner);
  rep = invited.agent;
  repId = invited.user.id;
  otherRep = (await inviteSalesRep(owner)).agent;
  outsider = (await signUpVerified()).agent;
});

describe("uploading a chat: nothing is saved before who is who is confirmed", () => {
  it("reads a .txt export, suggests the buyer by name, and saves no message", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const before = await inOrg(() => TimelineEvent.countDocuments({ buyerId }));
    const chatImport = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    expect(chatImport.status).toBe(ChatImportStatus.Parsed);
    expect(chatImport.source).toBe("file");
    const chidinma = chatImport.senders.find((sender: any) => sender.label === "Chidinma Eze");
    expect(chidinma.suggestedRole).toBe(ChatSenderRole.Buyer);
    expect(chatImport.counts.messages).toBeGreaterThan(5);
    expect(chatImport.fileKept).toBe(true);
    expect(await inOrg(() => TimelineEvent.countDocuments({ buyerId }))).toBe(before);
    expect(await inOrg(() => ImportedMessage.countDocuments({ chatImportId: chatImport.id }))).toBe(0);
    // The stored file is the masked, parsed chat as JSON; the raw bytes are kept nowhere.
    const { chat, file } = await storedChat(chatImport.id);
    expect(file.mimeType).toBe("application/json");
    expect(chat!.v).toBe(1);
    expect(chat!.messages.length).toBe(chatImport.counts.messages);
    const audit = await inOrg(() => AuditEvent.findOne({ entityId: new Types.ObjectId(chatImport.id), action: AuditAction.ChatImportUploaded }).lean());
    expect(audit).not.toBeNull();
  });

  it("takes a pasted chat, and refuses text that isn't one", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const res = await paste(owner, buyerId, fixture("01-iphone-clean.txt").toString("utf8"));
    expect(res.status, res.body.description).toBe(201);
    expect(res.body.data.chatImport.source).toBe("paste");
    const refused = await paste(owner, buyerId, "Hello, this is a shopping list.\nEggs\nBread");
    expect(refused.status).toBe(415);
    const tooLong = await paste(owner, buyerId, "a".repeat(CHAT_LIMITS.pastedChars + 1));
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.description).toMatch(/Export the chat as a file/);
  });

  it("reads a .zip export (the chat beside its media), and refuses a zip with no chat", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const zip = makeZip([
      { name: "_chat.txt", data: fixture("01-iphone-clean.txt") },
      { name: "IMG-20261203-WA0001.jpg", data: crypto.randomBytes(200) },
    ]);
    const chatImport = await uploaded(owner, buyerId, zip, "WhatsApp Chat - Chidinma.zip");
    expect(chatImport.source).toBe("zip");
    expect(chatImport.counts.mediaLeftOut).toBe(1);
    const none = await upload(owner, buyerId, makeZip([{ name: "photo.jpg", data: crypto.randomBytes(50) }]), "x.zip");
    expect(none.status).toBe(415);
  });

  it("refuses a file over 20 MB with 413 in words", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const res = await upload(owner, buyerId, Buffer.alloc(CHAT_LIMITS.uploadBytes + 1, 0x61));
    expect(res.status).toBe(413);
    expect(res.body.description).toBe("A chat file can be at most 20 MB.");
  });

  it("needs an Idempotency-Key on every create route", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const noKey = await upload(owner, buyerId, fixture("01-iphone-clean.txt")).set("Idempotency-Key", "");
    expect(noKey.status).toBe(400);
    expect((await paste(owner, buyerId, fixture("01-iphone-clean.txt").toString("utf8")).set("Idempotency-Key", "")).status).toBe(400);
    const chatImport = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    const roles = rolesFor(chatImport, "Chidinma Eze", ["Ada Okafor"]);
    for (const [url, body] of [
      [`/api/v1/chat-imports/${chatImport.id}/confirm`, { roles }],
      [`/api/v1/chat-imports/${chatImport.id}/discard`, {}],
      [`/api/v1/chat-imports/${chatImport.id}/remove`, { reason: "Wrong buyer" }],
    ] as const) {
      expect((await owner.post(url).set("Idempotency-Key", "").send(body)).status, url).toBe(400);
    }
  });

  it("the same upload sent twice with one key makes one import", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const sameKey = crypto.randomUUID();
    const send = () => upload(owner, buyerId, fixture("01-iphone-clean.txt")).set("Idempotency-Key", sameKey);
    const first = await send();
    const second = await send();
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.data.chatImport.id).toBe(first.body.data.chatImport.id);
    expect(await inOrg(() => ChatImport.countDocuments({ buyerId }))).toBe(1);
  });

  it("who is who must name exactly one buyer and every sender", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const chatImport = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    const both = chatImport.senders.map((sender: any) => ({ index: sender.index, role: ChatSenderRole.Buyer }));
    expect((await confirm(owner, chatImport.id, both)).body.description).toBe("Choose exactly one person as the buyer.");
    expect((await confirm(owner, chatImport.id, [{ index: 0, role: ChatSenderRole.Buyer }])).status).toBe(400);
    expect(await inOrg(() => ImportedMessage.countDocuments({ chatImportId: chatImport.id }))).toBe(0);
  });
});

describe("confirming: the messages are saved apart from the buyer's timeline", () => {
  it("saves every message, shows them in their own view, and one event on the timeline", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const lastContactBefore = (await inOrg(() => Buyer.findById(buyerId).lean()))!.lastContactAt;
    const done = await importSample1(owner, buyerId);
    expect(done.status).toBe(ChatImportStatus.ReadyForReview);
    expect(done.counts.added).toBe(done.counts.messages);
    const shown = await allMessages(owner, buyerId);
    expect(shown.length).toBe(done.counts.added);
    // Newest first.
    expect(new Date(shown[0].sentAt).getTime()).toBeGreaterThanOrEqual(new Date(shown[shown.length - 1].sentAt).getTime());
    expect(shown.every((message) => [ChatSenderRole.Buyer, ChatSenderRole.Staff].includes(message.senderRole))).toBe(true);
    // The time is read in the organisation's zone: 09:14 in Lagos is 08:14 UTC.
    const first = shown[shown.length - 1];
    expect(first.sentAt).toBe("2026-12-03T08:14:05.000Z");
    // The main timeline: one chat_imported event, no imported message.
    const timeline = (await owner.get(`/api/v1/buyers/${buyerId}/timeline`)).body.data;
    const kinds = timeline.events.map((event: any) => event.kind);
    expect(kinds).not.toContain(TimelineKind.ImportedMessage);
    expect(timeline.events.filter((event: any) => event.eventType === SystemEventType.ChatImported)).toHaveLength(1);
    // An import is not live contact (spec §8).
    expect((await inOrg(() => Buyer.findById(buyerId).lean()))!.lastContactAt).toEqual(lastContactBefore);
    const audits = await inOrg(() => AuditEvent.find({ entityId: new Types.ObjectId(done.id) }).lean());
    expect(audits.map((audit) => audit.action)).toEqual(expect.arrayContaining([AuditAction.ChatImportConfirmed, AuditAction.ChatImportSaved]));
  });

  it("a message over 4,096 characters is saved whole, in continued parts", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const long = "word ".repeat(1000).trim(); // 4,999 characters
    const text = `[03/12/2026, 09:14:05] Chidinma Eze: Hello\n[03/12/2026, 09:15:05] Ada Okafor: Hi\n[03/12/2026, 09:16:05] Chidinma Eze: ${long}\n`;
    const chatImport = await uploaded(owner, buyerId, Buffer.from(text));
    await saved(owner, chatImport.id, rolesFor(chatImport, "Chidinma Eze", ["Ada Okafor"]));
    const shown = (await allMessages(owner, buyerId)).filter((message) => message.senderLabel === "Chidinma Eze" && message.body !== "Hello");
    expect(shown.map((message) => message.body).reverse().join("")).toBe(long);
    expect(shown.some((message) => message.marker === "continued")).toBe(true);
  });

  it("a second confirm while another chat for the buyer is saving gets 409", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const first = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    const second = await uploaded(owner, buyerId, fixture("04-pidgin.txt"));
    expect((await confirm(owner, first.id, rolesFor(first, "Chidinma Eze", ["Ada Okafor"]))).status).toBe(202);
    const secondRoles = second.senders.map((sender: any, index: number) => ({ index: sender.index, role: index === 0 ? ChatSenderRole.Buyer : ChatSenderRole.Staff }));
    const busy = await confirm(owner, second.id, secondRoles);
    expect(busy.status).toBe(409);
    expect(busy.body.description).toBe("Another chat for this buyer is being saved. Try again in a minute.");
    await chatImportJobs.drain();
    expect((await confirm(owner, second.id, secondRoles)).status).toBe(202);
    await chatImportJobs.drain();
  });

  it("the most recent 20,000 messages of a longer chat (budget checked with the 2,400-message sample)", async () => {
    const buyerId = await addBuyer(owner, "Seun Afolabi");
    const long = longChat();
    const chatImport = await uploaded(owner, buyerId, Buffer.from(long.text));
    const done = await saved(owner, chatImport.id, rolesFor(chatImport, "Seun Afolabi", ["Ada Okafor"]));
    expect(done.counts.added).toBe(long.messages);
    expect(done.counts.unreadable).toBe(long.brokenLines.length);
    expect(done.unreadableLines.map((line: any) => line.line)).toEqual(long.brokenLines);
  });
});

describe("the same chat again (13 §4.4, correction 2.4)", () => {
  it("the same file is stopped while an earlier import of it saved its messages", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    await importSample1(owner, buyerId);
    const again = await upload(owner, buyerId, fixture("01-iphone-clean.txt"));
    expect(again.status).toBe(409);
    expect(again.body.description).toMatch(/^This chat was already imported on \d{1,2} \w{3} \d{4}\. Nothing new\.$/);
  });

  it("a longer export saves only the new messages", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const all = fixture("01-iphone-clean.txt").toString("utf8").trimEnd().split("\n");
    const firstPart = Buffer.from(all.slice(0, 6).join("\n") + "\n");
    const first = await importSample1(owner, buyerId, firstPart);
    const longer = await importSample1(owner, buyerId, Buffer.from(all.join("\n") + "\n"));
    expect(longer.counts.alreadySaved).toBe(first.counts.added);
    expect(longer.counts.added).toBe(longer.counts.messages - first.counts.added);
    expect((await allMessages(owner, buyerId)).length).toBe(longer.counts.messages);
    // The same export with nothing new: no AI read; reviewed at once.
    const pasted = await paste(owner, buyerId, all.join("\n"));
    const repeat = await saved(owner, pasted.body.data.chatImport.id, rolesFor(pasted.body.data.chatImport, "Chidinma Eze", ["Ada Okafor"]));
    expect(repeat.status).toBe(ChatImportStatus.Reviewed);
    expect(repeat.counts.added).toBe(0);
    expect(repeat.notice).toBe("Nothing new: every message in this chat was already saved.");
  });

  it("after a removal the longer chat comes back: the same file is let in and adds only the missing messages (fault 1.3)", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const all = fixture("01-iphone-clean.txt").toString("utf8").trimEnd().split("\n");
    const fileA = Buffer.from(all.slice(0, 6).join("\n") + "\n");
    const fileB = Buffer.from(all.join("\n") + "\n");
    const a = await importSample1(owner, buyerId, fileA);
    const b = await importSample1(owner, buyerId, fileB);
    expect(b.counts.alreadySaved).toBe(a.counts.added);
    const removed = await owner.post(`/api/v1/chat-imports/${a.id}/remove`).send({ reason: "Wrong buyer" });
    expect(removed.status, removed.body.description).toBe(200);
    expect((await allMessages(owner, buyerId)).length).toBe(b.counts.added);

    // B again: A's messages are no longer showing, so B is let in.
    const again = await upload(owner, buyerId, fileB);
    expect(again.status, again.body.description).toBe(201);
    const back = await saved(owner, again.body.data.chatImport.id, rolesFor(again.body.data.chatImport, "Chidinma Eze", ["Ada Okafor"]));
    expect(back.counts.added).toBe(a.counts.added);
    expect(back.counts.alreadySaved).toBe(b.counts.added);
    const shown = await allMessages(owner, buyerId);
    expect(shown.length).toBe(b.counts.messages);
    expect(new Set(shown.map((message) => `${message.sentAt}|${message.senderLabel}|${message.body}`)).size).toBe(b.counts.messages);

    // Now every message of B shows: the same file is stopped again.
    const third = await upload(owner, buyerId, fileB);
    expect(third.status).toBe(409);
    expect(third.body.description).toMatch(/Nothing new\.$/);
  });

  it("a discarded import doesn't stop the same file, and its file is gone at once", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const first = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    const { row } = await storedChat(first.id);
    const discarded = await owner.post(`/api/v1/chat-imports/${first.id}/discard`).send({});
    expect(discarded.status, discarded.body.description).toBe(200);
    expect(discarded.body.data.chatImport.status).toBe(ChatImportStatus.Discarded);
    expect(await fileGone(row.storedFileId)).toBe(true);
    expect(await inOrg(() => ImportedMessage.countDocuments({ chatImportId: first.id }))).toBe(0);
    // Same file again: allowed.
    const again = await importSample1(owner, buyerId);
    expect(again.counts.added).toBe(again.counts.messages);
    // A saved import can't be discarded.
    expect((await owner.post(`/api/v1/chat-imports/${again.id}/discard`).send({})).status).toBe(409);
  });

  it("a failed or abandoned import doesn't stop the same file", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const first = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    await inOrg(() => ChatImport.updateOne({ _id: first.id }, { $set: { status: ChatImportStatus.Abandoned } }));
    const second = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    await inOrg(() => ChatImport.updateOne({ _id: second.id }, { $set: { status: ChatImportStatus.Failed } }));
    expect((await upload(owner, buyerId, fixture("01-iphone-clean.txt"))).status).toBe(201);
  });

  // 1 January 2027: the worker stops after the messages are saved and before
  // the import is marked done. Another takes the job once its lease is over.
  it("a save that was stopped after its messages were saved adds none of them twice when it runs again", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Stopped Save");
    const chatImport = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    expect((await confirm(owner, chatImport.id, rolesFor(chatImport, "Chidinma Eze", ["Ada Okafor"]))).status).toBe(202);
    // The process is gone: the step after saving never comes back.
    const stopped = new Promise<void>((resolve) => {
      vi.spyOn(ImportedMessage, "countDocuments").mockImplementationOnce((() => {
        resolve();
        return new Promise(() => undefined);
      }) as never);
    });
    void chatImportJobs.drain();
    await stopped;
    vi.restoreAllMocks();
    const count = () => inOrg(() => ImportedMessage.countDocuments({ chatImportId: new Types.ObjectId(chatImport.id as string) }));
    expect(await count()).toBe(18);
    await inOrg(() => ChatImport.updateOne({ _id: chatImport.id }, { $set: { "job.heartbeatAt": new Date(Date.now() - DAY) } }));

    await chatImportJobs.drain();
    expect(await count()).toBe(18);
    expect(await allMessages(owner, buyerId)).toHaveLength(18);
    const after = (await owner.get(`/api/v1/chat-imports/${chatImport.id}`)).body.data.chatImport;
    expect(after.counts).toMatchObject({ added: 18, alreadySaved: 0 });
  });

  it("the same file on another buyer is not stopped", async () => {
    const first = await addBuyer(owner, "Chidinma Eze");
    const second = await addBuyer(owner, "Chidinma Eze B");
    await importSample1(owner, first);
    expect((await upload(owner, second, fixture("01-iphone-clean.txt"))).status).toBe(201);
  });
});

describe("removing an import (correction 2.1)", () => {
  it("its messages stop showing; event, audit, file deleted; then the same chat comes in again", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const done = await importSample1(owner, buyerId);
    const fileId = (await storedChat(done.id)).row.storedFileId;
    const messagesBefore = await inOrg(() => ImportedMessage.countDocuments({ chatImportId: done.id }));
    expect((await owner.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "" })).status).toBe(400);
    const removed = await owner.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "Wrong buyer" });
    expect(removed.status, removed.body.description).toBe(200);
    expect(removed.body.data.chatImport.status).toBe(ChatImportStatus.Removed);
    expect(removed.body.data.chatImport.removeReason).toBe("Wrong buyer");
    expect(removed.body.data.accepted).toEqual([]);
    // Nothing append-only was edited or deleted.
    expect(await inOrg(() => ImportedMessage.countDocuments({ chatImportId: done.id }))).toBe(messagesBefore);
    // ...but nothing shows.
    expect((await messages(owner, buyerId)).messages).toEqual([]);
    const event = await inOrg(() => SystemEvent.findOne({ buyerId, eventType: SystemEventType.ChatImportRemoved }).lean());
    expect(event?.data).toMatchObject({ reason: "Wrong buyer", chatImportId: done.id });
    expect(await inOrg(() => AuditEvent.exists({ entityId: new Types.ObjectId(done.id), action: AuditAction.ChatImportRemoved }))).not.toBeNull();
    expect(await fileGone(fileId)).toBe(true);
    // A second remove gets the import as it is.
    const twice = await owner.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "Wrong buyer" });
    expect(twice.status).toBe(200);
    expect(await inOrg(() => SystemEvent.countDocuments({ buyerId, eventType: SystemEventType.ChatImportRemoved }))).toBe(1);

    // The same chat again, on this buyer: every message saved again.
    const again = await importSample1(owner, buyerId);
    expect(again.counts.added).toBe(again.counts.messages);
    expect((await allMessages(owner, buyerId)).length).toBe(again.counts.added);
    // ...and a real duplicate is still stopped.
    expect((await upload(owner, buyerId, fixture("01-iphone-clean.txt"))).status).toBe(409);
  });

  it("the same chat can then go on the right buyer", async () => {
    const wrong = await addBuyer(owner, "Chidinma Eze");
    const right = await addBuyer(owner, "Chidinma Eze 2");
    const done = await importSample1(owner, wrong);
    await owner.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "Wrong buyer" });
    const moved = await importSample1(owner, right);
    expect(moved.counts.added).toBe(moved.counts.messages);
    expect((await messages(owner, wrong)).messages).toEqual([]);
  });

  it("clears the kept summary only when it came from this import", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const done = await importSample1(owner, buyerId);
    const other = new Types.ObjectId();
    await inOrg(() => Buyer.updateOne({ _id: buyerId }, { $set: { aiSummary: { text: "Looking at plots near the gate.", keptAt: new Date(), chatImportId: other, chatImportIds: [other] } } }));
    await owner.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "Wrong buyer" });
    expect((await inOrg(() => Buyer.findById(buyerId).lean()))!.aiSummary?.text).toBe("Looking at plots near the gate.");

    const second = await importSample1(owner, buyerId);
    await inOrg(() => Buyer.updateOne({ _id: buyerId }, { $set: { "aiSummary.chatImportIds": [other, new Types.ObjectId(second.id)] } }));
    const removed = await owner.post(`/api/v1/chat-imports/${second.id}/remove`).send({ reason: "Wrong choice of who is who" });
    expect(removed.status).toBe(200);
    expect((await inOrg(() => Buyer.findById(buyerId).lean()))!.aiSummary).toBeUndefined();
    const event = await inOrg(() => SystemEvent.findOne({ buyerId, eventType: SystemEventType.ChatImportRemoved, relatedEntityId: second.id }).lean());
    expect(event?.data).toMatchObject({ summaryCleared: true });
  });

  it("before confirm it is Discard; while saving it is refused", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const chatImport = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    const early = await owner.post(`/api/v1/chat-imports/${chatImport.id}/remove`).send({ reason: "Wrong buyer" });
    expect(early.status).toBe(409);
    expect(early.body.description).toBe("Nothing is saved yet. Use Discard this import instead.");
    await confirm(owner, chatImport.id, rolesFor(chatImport, "Chidinma Eze", ["Ada Okafor"]));
    const saving = await owner.post(`/api/v1/chat-imports/${chatImport.id}/remove`).send({ reason: "Wrong buyer" });
    expect(saving.status).toBe(409);
    expect(saving.body.description).toBe("Wait until the messages are saved.");
    await chatImportJobs.drain();
  });

  it("a rep removes their own import on their buyer, but not one made by someone else", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze", { assignedUserId: repId });
    const byOwner = await importSample1(owner, buyerId);
    const refused = await rep.post(`/api/v1/chat-imports/${byOwner.id}/remove`).send({ reason: "Wrong buyer" });
    expect(refused.status).toBe(403);
    expect(refused.body.description).toBe("Only the person who imported this chat, or an Owner/Admin, can remove it.");
    expect((await rep.get(`/api/v1/chat-imports/${byOwner.id}`)).body.data.chatImport.canRemove).toBe(false);
    await owner.post(`/api/v1/chat-imports/${byOwner.id}/remove`).send({ reason: "Again by the rep" });
    const byRep = await importSample1(rep, buyerId);
    expect(byRep.canRemove).toBe(true);
    expect((await rep.post(`/api/v1/chat-imports/${byRep.id}/remove`).send({ reason: "Wrong buyer" })).status).toBe(200);
  });
});

describe("group chats: Someone else is never kept (correction 2.2)", () => {
  it("before confirm the whole masked chat is kept; on confirm a file without Someone else replaces it", async () => {
    const buyerId = await addBuyer(owner, "Ikenna Okoro");
    const chatImport = await uploaded(owner, buyerId, fixture("12-group.txt"));
    expect(chatImport.group).toBe(true);
    const before = await storedChat(chatImport.id);
    const obinna = before.chat!.senders.findIndex((sender) => sender.label === "Obinna Okoro");
    expect(before.chat!.messages.filter((message) => message.s === obinna)).toHaveLength(8);

    const done = await saved(owner, chatImport.id, rolesFor(chatImport, "Ikenna Okoro", ["Ada Okafor", "Femi Ade"]));
    expect(done.counts.others).toBe(8);
    const after = await storedChat(chatImport.id);
    expect(String(after.row.storedFileId)).not.toBe(String(before.row.storedFileId));
    expect(after.row.othersRemovedAt).toBeInstanceOf(Date);
    // The stored file's own content: not one message from Obinna.
    expect(after.chat!.messages.some((message) => message.s === obinna)).toBe(false);
    expect(JSON.stringify(after.chat!.messages)).not.toMatch(/reduce price|30m o|I dey wait/);
    expect(await fileGone(before.row.storedFileId)).toBe(true);
    // Nor saved on the buyer.
    const shown = await allMessages(owner, buyerId);
    expect(shown.some((message) => message.senderLabel === "Obinna Okoro")).toBe(false);
  });

  it("never confirmed: abandoned at 14 days and the file deleted in the same sweep", async () => {
    const buyerId = await addBuyer(owner, "Ikenna Okoro");
    const chatImport = await uploaded(owner, buyerId, fixture("12-group.txt"));
    const { row } = await storedChat(chatImport.id);
    await chatImportJobs.sweep(new Date(Date.now() + 13 * DAY));
    expect((await storedChat(chatImport.id)).row.status).toBe(ChatImportStatus.Parsed);
    await chatImportJobs.sweep(new Date(Date.now() + 15 * DAY));
    const after = await storedChat(chatImport.id);
    expect(after.row.status).toBe(ChatImportStatus.Abandoned);
    expect(after.row.originalPurgedAt).toBeInstanceOf(Date);
    expect(after.chat).toBeNull();
    expect(await fileGone(row.storedFileId)).toBe(true);
    // Then the same file again is allowed (2.4).
    expect((await upload(owner, buyerId, fixture("12-group.txt"))).status).toBe(201);
  });
});

describe("a failed save keeps no file (fault 1.1, correction 2.2)", () => {
  afterEach(() => vi.restoreAllMocks());
  const groupImport = async () => {
    const buyerId = await addBuyer(owner, "Ikenna Okoro");
    const chatImport = await uploaded(owner, buyerId, fixture("12-group.txt"));
    return { buyerId, chatImport, roles: rolesFor(chatImport, "Ikenna Okoro", ["Ada Okafor", "Femi Ade"]) };
  };
  const confirmAndDrain = async (id: string, roles: { index: number; role: string }[]) => {
    expect((await confirm(owner, id, roles)).status).toBe(202);
    await chatImportJobs.drain();
    return storedChat(id);
  };

  it("fails before the file without Someone else is stored: the first file (with Obinna) is deleted at once", async () => {
    const { buyerId, chatImport, roles } = await groupImport();
    const first = (await storedChat(chatImport.id)).row.storedFileId;
    vi.spyOn(chatImportService, "storeChat").mockRejectedValueOnce(new Error("disk full"));
    const after = await confirmAndDrain(chatImport.id, roles);
    expect(after.row.status).toBe(ChatImportStatus.Failed);
    expect(after.row.closedAt).toBeInstanceOf(Date);
    expect(after.row.originalPurgedAt).toBeInstanceOf(Date);
    expect(after.chat).toBeNull();
    expect(await fileGone(first)).toBe(true);
    // The same chat can be imported again.
    expect((await upload(owner, buyerId, fixture("12-group.txt"))).status).toBe(201);
  });

  it("fails after the file is replaced: the replacement is deleted at once, and so is the first", async () => {
    const { chatImport, roles } = await groupImport();
    const first = (await storedChat(chatImport.id)).row.storedFileId;
    vi.spyOn(ImportedMessage, "insertMany").mockRejectedValueOnce(new Error("write refused"));
    const after = await confirmAndDrain(chatImport.id, roles);
    expect(after.row.status).toBe(ChatImportStatus.Failed);
    expect(String(after.row.storedFileId)).not.toBe(String(first));
    expect(after.row.othersRemovedAt).toBeInstanceOf(Date);
    expect(after.chat).toBeNull();
    expect(await fileGone(after.row.storedFileId)).toBe(true);
    expect(await fileGone(first)).toBe(true);
  });

  it("when deleting the file fails too, the sweep deletes it", async () => {
    const { chatImport, roles } = await groupImport();
    vi.spyOn(chatImportService, "storeChat").mockRejectedValueOnce(new Error("disk full"));
    vi.spyOn(storageUtil, "remove").mockRejectedValueOnce(new Error("storage down"));
    const after = await confirmAndDrain(chatImport.id, roles);
    expect(after.row.status).toBe(ChatImportStatus.Failed);
    expect(after.row.originalPurgedAt).toBeUndefined();
    // Still there, with Obinna's messages, until the sweep.
    expect(JSON.stringify(after.chat)).toMatch(/Obinna Okoro/);
    vi.restoreAllMocks();
    await chatImportJobs.sweep(new Date());
    const swept = await storedChat(chatImport.id);
    expect(swept.chat).toBeNull();
    expect(swept.row.originalPurgedAt).toBeInstanceOf(Date);
    expect(await fileGone(swept.row.storedFileId)).toBe(true);
  });

  it("the sweep also deletes the file of a failed import made before this fix", async () => {
    const { chatImport } = await groupImport();
    // As the old code left it: failed, with no closing date and no purge date.
    await inOrg(() => ChatImport.updateOne({ _id: chatImport.id }, { $set: { status: ChatImportStatus.Failed, notice: "failed" }, $unset: { closedAt: 1, originalPurgeAt: 1 } }));
    expect((await storedChat(chatImport.id)).chat).not.toBeNull();
    await chatImportJobs.sweep(new Date());
    const swept = await storedChat(chatImport.id);
    expect(swept.chat).toBeNull();
    expect(swept.row.closedAt).toBeInstanceOf(Date);
    expect(swept.row.originalPurgedAt).toBeInstanceOf(Date);
    expect(await fileGone(swept.row.storedFileId)).toBe(true);
  });
});

describe("the clean-up sweep (13 §4.6)", () => {
  it("a reviewed import's file goes 30 days after review, not before; messages and record stay", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    await importSample1(owner, buyerId);
    const pasted = await paste(owner, buyerId, fixture("01-iphone-clean.txt").toString("utf8"));
    const repeat = await saved(owner, pasted.body.data.chatImport.id, rolesFor(pasted.body.data.chatImport, "Chidinma Eze", ["Ada Okafor"]));
    expect(repeat.status).toBe(ChatImportStatus.Reviewed);
    const { row } = await storedChat(repeat.id);
    await chatImportJobs.sweep(new Date(Date.now() + 29 * DAY));
    expect((await storedChat(repeat.id)).chat).not.toBeNull();
    await chatImportJobs.sweep(new Date(Date.now() + 31 * DAY));
    const after = await storedChat(repeat.id);
    expect(after.chat).toBeNull();
    expect(after.row.originalPurgedAt).toBeInstanceOf(Date);
    expect(await fileGone(row.storedFileId)).toBe(true);
    expect((await owner.get(`/api/v1/chat-imports/${repeat.id}`)).body.data.chatImport.fileKept).toBe(false);
    expect((await allMessages(owner, buyerId)).length).toBeGreaterThan(0);
  });

  it("a saved import nobody reviews is abandoned at 14 days, its file 30 days later", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const done = await importSample1(owner, buyerId);
    await chatImportJobs.sweep(new Date(Date.now() + 15 * DAY));
    const abandoned = await storedChat(done.id);
    expect(abandoned.row.status).toBe(ChatImportStatus.Abandoned);
    expect(abandoned.chat).not.toBeNull();
    await chatImportJobs.sweep(new Date(Date.now() + 46 * DAY));
    expect((await storedChat(done.id)).chat).toBeNull();
    // Messages stay; an abandoned import's messages still show.
    expect((await allMessages(owner, buyerId)).length).toBe(done.counts.added);
  });

  it("runs twice without doing anything the second time, and a missing object still counts as deleted", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const chatImport = await uploaded(owner, buyerId, fixture("01-iphone-clean.txt"));
    const { file } = await storedChat(chatImport.id);
    await storageUtil.remove(file.storageKey);
    const later = new Date(Date.now() + 15 * DAY);
    await chatImportJobs.sweep(later);
    const once = await storedChat(chatImport.id);
    expect(once.row.originalPurgedAt).toBeInstanceOf(Date);
    expect((await inOrg(() => StoredFile.findById(file._id).lean()))!.purgedAt).toBeInstanceOf(Date);
    const audits = await inOrg(() => AuditEvent.countDocuments({ entityId: new Types.ObjectId(chatImport.id) }));
    await chatImportJobs.sweep(later);
    const twice = await storedChat(chatImport.id);
    expect(twice.row.originalPurgedAt).toEqual(once.row.originalPurgedAt);
    expect(await inOrg(() => AuditEvent.countDocuments({ entityId: new Types.ObjectId(chatImport.id) }))).toBe(audits);
  });

  it("never touches receipts or import files", async () => {
    const receipts = await inOrg(() => StoredFile.find({ purpose: { $ne: StoredFilePurpose.ChatExport } }).select("purgedAt").lean());
    await chatImportJobs.sweep(new Date(Date.now() + 400 * DAY));
    const after = await inOrg(() => StoredFile.find({ purpose: { $ne: StoredFilePurpose.ChatExport } }).select("purgedAt").lean());
    expect(after).toEqual(receipts);
  });
});

describe("who may see it: rep scope and another company", () => {
  it("a rep can't import onto, read or list someone else's buyer", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze", { assignedUserId: repId });
    const done = await importSample1(owner, buyerId);
    expect((await upload(otherRep, buyerId, fixture("04-pidgin.txt"))).status).toBe(404);
    expect((await otherRep.get(`/api/v1/chat-imports/${done.id}`)).status).toBe(404);
    expect((await otherRep.get(`/api/v1/buyers/${buyerId}/chat-imports`)).status).toBe(404);
    expect((await otherRep.get(`/api/v1/buyers/${buyerId}/imported-messages`)).status).toBe(404);
    expect((await otherRep.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "Wrong buyer" })).status).toBe(404);
    // The assigned rep can.
    expect((await rep.get(`/api/v1/buyers/${buyerId}/imported-messages`)).status).toBe(200);
    const list = await rep.get(`/api/v1/buyers/${buyerId}/chat-imports`);
    expect(list.body.data.imports.map((row: any) => row.id)).toContain(done.id);
  });

  it("another company sees nothing", async () => {
    const buyerId = await addBuyer(owner, "Chidinma Eze");
    const done = await importSample1(owner, buyerId);
    expect((await upload(outsider, buyerId, fixture("01-iphone-clean.txt"))).status).toBe(404);
    expect((await outsider.get(`/api/v1/chat-imports/${done.id}`)).status).toBe(404);
    expect((await outsider.post(`/api/v1/chat-imports/${done.id}/confirm`).send({ roles: [{ index: 0, role: "buyer" }] })).status).toBe(404);
    expect((await outsider.post(`/api/v1/chat-imports/${done.id}/discard`).send({})).status).toBe(404);
    expect((await outsider.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "Wrong buyer" })).status).toBe(404);
    expect((await outsider.get(`/api/v1/buyers/${buyerId}/imported-messages`)).status).toBe(404);
    expect((await outsider.get(`/api/v1/buyers/${buyerId}/chat-imports`)).status).toBe(404);
  });
});

describe("no money moves (the money rule)", () => {
  it("a payment claim in a chat, saving and removing it change no sale, payment, ledger line or balance", async () => {
    const buyerId = await addBuyer(owner, "Kunle Bakare");
    const estate = await owner.post("/api/v1/estates").send({ name: `QA Chat Gardens ${crypto.randomBytes(3).toString("hex")}` });
    const unit = await owner.post("/api/v1/units").send({ estateId: estate.body.data.estate.id, label: "C1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 10_000_000 * NAIRA });
    const today = zonedTime.calendarDate(new Date(), "Africa/Lagos");
    const sale = await owner.post("/api/v1/sales").send({
      buyerId,
      unitId: unit.body.data.unit.id,
      saleDate: today,
      firstDueDate: today,
      terms: { depositType: "fixed", depositMinor: 10_000_000 * NAIRA, instalmentCount: 0, instalmentAmountRule: "equal_split" },
    });
    expect(sale.status, sale.body.description).toBe(201);
    const before = await moneyDigest();
    const text = fixture("08-payment-claim.txt").toString("utf8");
    const chatImport = (await paste(owner, buyerId, text)).body.data.chatImport;
    const buyerLabel = chatImport.senders.reduce((top: any, sender: any) => (sender.messageCount > top.messageCount ? sender : top)).label;
    const roles = chatImport.senders.map((sender: any) => ({ index: sender.index, role: sender.label === buyerLabel ? ChatSenderRole.Buyer : ChatSenderRole.Staff }));
    const done = await saved(owner, chatImport.id, roles);
    expect(done.counts.added).toBeGreaterThan(0);
    expect(await moneyDigest()).toBe(before);
    await owner.post(`/api/v1/chat-imports/${done.id}/remove`).send({ reason: "Wrong buyer" });
    await chatImportJobs.sweep(new Date(Date.now() + 60 * DAY));
    expect(await moneyDigest()).toBe(before);
  });

  it("imported messages are never counted: the dashboard is unchanged", async () => {
    const strip = (data: Record<string, any>) => JSON.parse(JSON.stringify(data, (key, value) => (/(At|asOf|generated)$/i.test(key) ? undefined : value)));
    const before = strip((await owner.get("/api/v1/dashboard")).body.data);
    const buyerId = await addBuyer(owner, "Seun Afolabi");
    const after1 = strip((await owner.get("/api/v1/dashboard")).body.data);
    const chatImport = await uploaded(owner, buyerId, Buffer.from(longChat().text));
    await saved(owner, chatImport.id, rolesFor(chatImport, "Seun Afolabi", ["Ada Okafor"]));
    const after2 = strip((await owner.get("/api/v1/dashboard")).body.data);
    expect(before).toBeDefined();
    // Adding a buyer may change the dashboard; importing their chat must not.
    expect(after2).toEqual(after1);
  });
});
