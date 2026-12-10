import crypto from "crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { mongo } from "mongoose";
import { dbPrivileges } from "../../src/config/dbPrivileges";
import Logging from "../../src/utils/loggin";

// The start-up privilege check (P4, RUNBOOK.md §8a): a warning, with no
// user, host or connection string in it, when the app's database user could
// delete from an append-only collection. Checked against a database of its
// own with access control on: an over-privileged user (readWrite, as a
// full-rights connection string would be) and a user with exactly the §8a
// app role.

const DATABASE = "estapath-test";
const APPEND_ONLY = ["auditevents", "timelineevents", "buyerattributions", "linkclicks", "payments", "paymentevents", "ledgerentries", "instalments", "scheduleversions", "airuns", "estateshares", "estatepagevisits"];
const NEVER_REMOVED = ["sales", "saleaccounts", "paymentstates", "paymentparties", "estatephotos"];
const WRITABLE = ["organizations", "users", "buyers"];

let server: MongoMemoryServer;
const password = () => crypto.randomBytes(12).toString("hex");
const passwords = { root: password(), wide: password(), app: password() };
const clients: mongo.MongoClient[] = [];

const connect = async (user: string, pwd: string) => {
  const uri = new URL(server.getUri());
  uri.username = user;
  uri.password = pwd;
  uri.pathname = `/${DATABASE}`;
  uri.searchParams.set("authSource", user === "root" ? "admin" : DATABASE);
  const client = await new mongo.MongoClient(uri.toString()).connect();
  clients.push(client);
  return client.db(DATABASE);
};

beforeAll(async () => {
  server = await MongoMemoryServer.create({ auth: { enable: true, customRootName: "root", customRootPwd: passwords.root } });
  const admin = await connect("root", passwords.root);
  await admin.command({
    createRole: "estapathTestApp",
    privileges: [
      ...WRITABLE.map((collection) => ({ resource: { db: DATABASE, collection }, actions: ["find", "insert", "update", "remove"] })),
      ...NEVER_REMOVED.map((collection) => ({ resource: { db: DATABASE, collection }, actions: ["find", "insert", "update"] })),
      ...APPEND_ONLY.map((collection) => ({ resource: { db: DATABASE, collection }, actions: ["find", "insert"] })),
    ],
    roles: [],
  });
  await admin.command({ createUser: "estapath_app", pwd: passwords.app, roles: ["estapathTestApp"] });
  await admin.command({ createUser: "over_privileged", pwd: passwords.wide, roles: [{ role: "readWrite", db: DATABASE }] });
}, 120_000);

afterAll(async () => {
  for (const client of clients) await client.close();
  await server?.stop();
});

describe("the start-up database privilege check", () => {
  it("knows every append-only collection from the models", () => {
    expect(dbPrivileges.appendOnlyCollections()).toEqual([...APPEND_ONLY].sort());
  });

  it("warns when the app's user can delete from append-only collections, naming no user or host", async () => {
    const warn = vi.spyOn(Logging, "warn");
    const message = await dbPrivileges.check(await connect("over_privileged", passwords.wide));
    expect(message).toMatch(/^Database privileges: The app's database user can delete from append-only collections \(/);
    for (const collection of APPEND_ONLY) expect(message).toContain(collection);
    expect(warn).toHaveBeenCalledWith(message);
    expect(message).not.toMatch(/over_privileged|127\.0\.0\.1|localhost|mongodb:|password/i);
    warn.mockRestore();
  });

  it("is quiet for a user with exactly the §8a app role, which really cannot delete history", async () => {
    const warn = vi.spyOn(Logging, "warn");
    const db = await connect("estapath_app", passwords.app);
    expect(await dbPrivileges.check(db)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    // The role itself: insert yes, delete and update no.
    await db.collection("payments").insertOne({ amountMinor: 1 });
    await expect(db.collection("payments").deleteOne({})).rejects.toThrow(/not authorized/);
    await expect(db.collection("payments").updateOne({}, { $set: { amountMinor: 2 } })).rejects.toThrow(/not authorized/);
    await expect(db.collection("sales").deleteOne({})).rejects.toThrow(/not authorized/);
  });

  it("warns that anyone can delete when the database has no access control (the test databases)", async () => {
    const message = await dbPrivileges.check();
    expect(message).toMatch(/^Database privileges: The database has no access control/);
  });

  it("reads database-wide and any-resource grants too", () => {
    const signedIn = (privileges: { resource: Record<string, unknown>; actions: string[] }[]) => ({
      authInfo: { authenticatedUsers: [{ user: "u", db: "admin" }], authenticatedUserPrivileges: privileges },
    });
    const only = ["payments"];
    expect(dbPrivileges.removable(signedIn([{ resource: { db: DATABASE, collection: "" }, actions: ["remove"] }]), DATABASE, only)).toEqual(only);
    expect(dbPrivileges.removable(signedIn([{ resource: { db: "", collection: "" }, actions: ["remove"] }]), DATABASE, only)).toEqual(only);
    expect(dbPrivileges.removable(signedIn([{ resource: { anyResource: true }, actions: ["anyAction"] }]), DATABASE, only)).toEqual(only);
    expect(dbPrivileges.removable(signedIn([{ resource: { db: "other", collection: "" }, actions: ["remove"] }]), DATABASE, only)).toEqual([]);
    expect(dbPrivileges.removable(signedIn([{ resource: { db: DATABASE, collection: "payments" }, actions: ["find", "insert"] }]), DATABASE, only)).toEqual([]);
  });
});
