import { IStoredChat } from "./interface";
import { ChatMarker, ChatSenderRole } from "./enum";
import { CHAT_LIMITS } from "./constants";
import { resolveStamp } from "./parse";
import { messageKeys } from "./key";
import { DateOrder } from "../importBatch/enum";
import { zonedTime } from "../utils/zonedTime";

const pad = (value: number) => String(value).padStart(2, "0");

export interface ISavePart {
  seq: number;
  line: number;
  at: Date;
  localMinute: string;
  senderLabel: string;
  role: ChatSenderRole.Buyer | ChatSenderRole.Staff;
  body: string;
  marker?: ChatMarker;
  edited?: boolean;
}

export interface IPartsSettings {
  buyerId: string;
  // Each sender's role, by the stored chat's sender index.
  roles: (ChatSenderRole | undefined)[];
  dateOrder: DateOrder;
  timezone: string;
}

// The messages of a stored chat that are saved, as parts, with their keys
// (13 §3.4, §4.4): only the buyer's and the team's, the most recent 20,000,
// a message over 4,096 characters in "continued" parts. One place, so the
// save and the same-file check (fault 1.3) agree on what a chat saves.
export const savePartsOf = (stored: IStoredChat, settings: IPartsSettings) => {
  const parts: ISavePart[] = [];
  let unreadable = 0;
  const roleOf = (index: number) => settings.roles[index];
  const kept = stored.messages.filter((message) => {
    const role = roleOf(message.s);
    return role === ChatSenderRole.Buyer || role === ChatSenderRole.Staff;
  });
  const overLimit = Math.max(0, kept.length - CHAT_LIMITS.messagesPerImport);
  for (const message of kept.slice(overLimit)) {
    const local = resolveStamp(message.stamp, settings.dateOrder);
    if (!local) {
      unreadable++;
      continue;
    }
    const at = zonedTime.localInstant(local.date, local.hour, local.minute, local.second, settings.timezone);
    const base = {
      line: message.line,
      at,
      localMinute: `${local.date}T${pad(local.hour)}:${pad(local.minute)}`,
      senderLabel: stored.senders[message.s].label,
      role: roleOf(message.s) as ChatSenderRole.Buyer | ChatSenderRole.Staff,
    };
    const chunks = message.text.length > CHAT_LIMITS.messageChars ? message.text.match(new RegExp(`[\\s\\S]{1,${CHAT_LIMITS.messageChars}}`, "g"))! : [message.text];
    chunks.forEach((chunk, index) =>
      parts.push({
        ...base,
        seq: parts.length,
        body: chunk,
        ...(index === 0 ? { ...(message.marker && { marker: message.marker }), ...(message.edited && { edited: true }) } : { marker: ChatMarker.Continued }),
      })
    );
  }
  const keys = messageKeys(
    settings.buyerId,
    parts.map((part) => ({ localMinute: part.localMinute, sender: part.senderLabel, text: part.body || `[${part.marker ?? ""}]` }))
  );
  return { parts, keys, unreadable, overLimit };
};
