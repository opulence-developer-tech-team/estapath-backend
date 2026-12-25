import { DateOrder } from "../importBatch/enum";
import { isoDate } from "../importBatch/convert";
import { ChatFormat, ChatMarker } from "./enum";
import { CHAT_LIMITS } from "./constants";

/**
 * Reading a WhatsApp export (13 §4.1): code, not AI, line by line. Every
 * line ends up as a message, part of one, a known marker, a WhatsApp system
 * line, a blank, or unreadable; unreadable lines are counted and kept, never
 * dropped silently. A system line is told by its structure (no sender, or an
 * iPhone line starting with U+200E that matches a whole template), never by
 * a word found in a real message.
 */

const LRM = "\u200E";
// Marks people can't see that exports put around names, numbers and system
// lines; removed before anything else is read.
const INVISIBLE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const DATE = String.raw`(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})`;
// 24-hour or 12-hour, seconds optional; before AM/PM a normal space, U+202F
// or U+00A0 (\s covers all three), or none; "am", "a.m.", "AM".
const TIME = String.raw`(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s?([AaPp])\.?\s?[Mm]\.?)?`;
const IPHONE = new RegExp(String.raw`^\[${DATE},?\s+${TIME}\]\s?(.*)$`);
const ANDROID = new RegExp(String.raw`^${DATE},?\s+${TIME}\s[-–]\s(.*)$`);
// The start of a header: a line that begins like one but isn't one is
// unreadable, not the next line of a message.
const HEADER_START = new RegExp(String.raw`^\[?${DATE},?\s+\d{1,2}[:.]`);

// iPhone system lines: the text after the sender, beginning with U+200E,
// matching one of these whole (a fixed list; a real message never begins
// with U+200E).
const NAME = String.raw`.{1,80}`;
const IPHONE_SYSTEM: RegExp[] = [
  /^Messages and calls are end-to-end encrypted\b.*$/,
  /^Messages to this group are now secured with end-to-end encryption\b.*$/,
  new RegExp(String.raw`^${NAME} created (?:the )?group [“"].{0,120}[”"]$`),
  new RegExp(String.raw`^${NAME} added ${NAME}$`),
  new RegExp(String.raw`^${NAME} (?:left|was added|joined using this group's invite link|joined using a group link)$`),
  new RegExp(String.raw`^${NAME} removed ${NAME}$`),
  new RegExp(String.raw`^${NAME} changed (?:the subject|the group name|this group's icon|the group description|their phone number|to) .{0,200}$`),
  new RegExp(String.raw`^${NAME} (?:changed this group's icon|deleted this group's icon|changed the group description)$`),
  new RegExp(String.raw`^Your security code with ${NAME} changed\..{0,200}$`),
  /^This chat is with a business account\..{0,200}$/,
  /^Disappearing messages .{0,200}$/,
  new RegExp(String.raw`^${NAME} turned (?:on|off) disappearing messages\..{0,200}$`),
  /^You're now an admin$/,
  /^You (?:blocked|unblocked) this contact\..{0,200}$/,
];
// Android writes a system line with no sender. The one kind that can hold
// ": " (a group's new subject) is matched whole before looking for a sender.
const ANDROID_SUBJECT = /^[^:]{1,80} changed the subject from [“"].{0,200}[”"] to [“"].{0,200}[”"]$/;
// A group: a chat made as one, or someone added to it (13 §4.3).
const GROUP_SYSTEM = /\bcreated (?:the )?group\b|\badded\b|\bjoined using\b|\bchanged the subject\b|\bthis group\b/;

const MEDIA_OMITTED = /^(?:image|video|audio|sticker|GIF|document|Contact card|vCard) omitted$|^.{1,200} • .{1,40} document omitted$/;
const ATTACHED = /^<attached: [^<>]{1,200}>$/;
// Android "With media": the file's name then "(file attached)", the whole
// first line; a caption, if any, is on the lines after (correction 2.8).
const FILE_ATTACHED = /^[^\s/\\][^/\\]{0,200}\.[A-Za-z0-9]{1,5} \(file attached\)$/;
const DELETED = /^(?:This message was deleted|You deleted this message)\.?$/;
const MISSED = /^Missed (?:group )?(?:voice|video) call(?:, Tap to call back)?\.?$/;
// Read without a pattern (final fix 1.1): "\s*<…>$" tried every start in a
// long run of spaces, and a line can be 5 MB.
const EDITED_MARK = "<This message was edited>";
const withoutEdited = (body: string) => (body.endsWith(EDITED_MARK) ? body.slice(0, -EDITED_MARK.length).trimEnd() : null);

export interface IChatStamp {
  // The date's first and second numbers as written, and the year (2000 +
  // a two-digit year).
  a: number;
  b: number;
  year: number;
  hour: number;
  minute: number;
  second: number;
  // "a" or "p" when written with AM/PM.
  half: "a" | "p" | null;
}

export interface IParsedMessage {
  // Its place in the file among the messages (from 0), and its first line.
  seq: number;
  line: number;
  // How many lines of the file it takes (its header line and those after it).
  span: number;
  stamp: IChatStamp;
  sender: string;
  text: string;
  marker?: ChatMarker;
  edited?: boolean;
}

export interface IChatCounts {
  lines: number;
  messages: number;
  continuations: number;
  media: number;
  deleted: number;
  missedCalls: number;
  edited: number;
  system: number;
  blank: number;
  unreadable: number;
}

export interface IUnreadableLine {
  line: number;
  text: string;
}

export interface IParsedChat {
  format: ChatFormat | null;
  messages: IParsedMessage[];
  senders: { label: string; count: number }[];
  unreadable: IUnreadableLine[];
  counts: IChatCounts;
  // The order the file itself settles, or null when every date could be
  // either (then the market's order, then the person, 13 §4.1).
  fileDateOrder: DateOrder | null;
  // A date as written, for the person's question when the file doesn't
  // settle the order ("03/04/2026").
  dateExample: string | null;
  group: boolean;
}

interface IHeader {
  format: ChatFormat;
  stamp: IChatStamp;
  // The rest of the line after the header, with its invisible marks.
  rest: string;
}

const clean = (text: string) => text.replace(INVISIBLE, "").normalize("NFC");

const readHeader = (raw: string): IHeader | null => {
  // A line may begin with U+200E (iPhone media and system lines) or a BOM.
  const line = raw.replace(/^[\u200E\uFEFF]+/, "");
  for (const [format, pattern] of [
    [ChatFormat.Iphone, IPHONE],
    [ChatFormat.Android, ANDROID],
  ] as const) {
    const match = pattern.exec(line);
    if (!match) continue;
    const [, a, b, year, hour, minute, second, half, rest] = match;
    const stamp: IChatStamp = {
      a: Number(a),
      b: Number(b),
      year: year.length === 2 ? 2000 + Number(year) : Number(year),
      hour: Number(hour),
      minute: Number(minute),
      second: second ? Number(second) : 0,
      half: half ? (half.toLowerCase() as "a" | "p") : null,
    };
    const hourOk = stamp.half ? stamp.hour >= 1 && stamp.hour <= 12 : stamp.hour <= 23;
    if (!hourOk || stamp.minute > 59 || stamp.second > 59 || stamp.a < 1 || stamp.b < 1 || stamp.a > 31 || stamp.b > 31) return null;
    return { format, stamp, rest };
  }
  return null;
};

// The 24-hour time a stamp stands for.
const hour24 = (stamp: IChatStamp) => (stamp.half === null ? stamp.hour : (stamp.hour % 12) + (stamp.half === "p" ? 12 : 0));

// A stamp's local date and time in a date order, or null when the date
// doesn't exist that way round.
export const resolveStamp = (stamp: IChatStamp, order: DateOrder): { date: string; hour: number; minute: number; second: number } | null => {
  const [day, month] = order === DateOrder.DayFirst ? [stamp.a, stamp.b] : [stamp.b, stamp.a];
  const date = isoDate(stamp.year, month, day);
  return date ? { date, hour: hour24(stamp), minute: stamp.minute, second: stamp.second } : null;
};

// What a dated line says about the order: day first, month first, or nothing.
const evidence = (stamp: IChatStamp): DateOrder | null => {
  if (stamp.a > 12 && stamp.b <= 12) return DateOrder.DayFirst;
  if (stamp.b > 12 && stamp.a <= 12) return DateOrder.MonthFirst;
  return null;
};

const pad = (value: number) => String(value).padStart(2, "0");

const emptyCounts = (): IChatCounts => ({ lines: 0, messages: 0, continuations: 0, media: 0, deleted: 0, missedCalls: 0, edited: 0, system: 0, blank: 0, unreadable: 0 });

class ChatParser {
  // Whether a text reads as a WhatsApp chat: a message line (a header with a
  // sender) among its first 50 non-empty lines (13 §3.5).
  public looksLikeChat(text: string): boolean {
    let seen = 0;
    for (const line of text.split(/\r\n|\n|\r/)) {
      if (!line.trim()) continue;
      const header = readHeader(line);
      if (header && clean(header.rest).includes(": ")) return true;
      if (++seen >= CHAT_LIMITS.sniffLines) return false;
    }
    return false;
  }

  public parse(text: string): IParsedChat {
    const lines = text.split(/\r\n|\n|\r/);
    // A file ends with a newline: the empty last piece isn't a line.
    if (lines.length && lines[lines.length - 1] === "") lines.pop();

    const counts = emptyCounts();
    counts.lines = lines.length;
    const messages: IParsedMessage[] = [];
    const unreadable: IUnreadableLine[] = [];
    let format: ChatFormat | null = null;
    let groupSystem = false;
    let current: IParsedMessage | null = null;
    // A media message whose caption may follow on the next lines.
    let awaitingCaption = false;

    const markUnreadable = (line: number, raw: string) => {
      counts.unreadable++;
      if (unreadable.length < CHAT_LIMITS.unreadableKept) unreadable.push({ line, text: clean(raw).slice(0, 200) });
    };

    lines.forEach((raw, index) => {
      const lineNumber = index + 1;
      const header = readHeader(raw);
      if (!header) {
        if (!clean(raw).trim()) {
          // A blank line inside a message is part of it; elsewhere it is just blank.
          if (current && !awaitingCaption) {
            current.text += "\n";
            current.span++;
            counts.continuations++;
          } else counts.blank++;
          return;
        }
        if (HEADER_START.test(clean(raw)) || !current) return markUnreadable(lineNumber, raw);
        const more = clean(raw).trimEnd();
        if (awaitingCaption) {
          current.text = more;
          awaitingCaption = false;
        } else current.text += `\n${more}`;
        current.span++;
        counts.continuations++;
        return;
      }

      format ??= header.format;
      awaitingCaption = false;
      const lineLrm = raw.startsWith(LRM);
      const rest = header.rest;
      const plainRest = clean(rest);

      if (header.format === ChatFormat.Android && ANDROID_SUBJECT.test(plainRest)) {
        counts.system++;
        groupSystem = true;
        current = null;
        return;
      }
      const split = rest.indexOf(": ");
      if (split < 0) {
        // A header with no sender: a WhatsApp system line.
        counts.system++;
        if (GROUP_SYSTEM.test(plainRest)) groupSystem = true;
        current = null;
        return;
      }
      const sender = clean(rest.slice(0, split)).trim();
      const rawText = rest.slice(split + 2);
      const textLrm = rawText.startsWith(LRM);
      let body = clean(rawText).trimEnd();
      if (!sender || sender.length > CHAT_LIMITS.senderLabel) {
        current = null;
        return markUnreadable(lineNumber, raw);
      }
      if ((lineLrm || textLrm) && IPHONE_SYSTEM.some((template) => template.test(body))) {
        counts.system++;
        if (GROUP_SYSTEM.test(body)) groupSystem = true;
        current = null;
        return;
      }

      const message: IParsedMessage = { seq: messages.length, line: lineNumber, span: 1, stamp: header.stamp, sender, text: body };
      const unedited = withoutEdited(body);
      if (unedited !== null) {
        body = unedited;
        message.text = body;
        message.edited = true;
        counts.edited++;
      }
      if (body === "<Media omitted>" || ((lineLrm || textLrm) && MEDIA_OMITTED.test(body)) || ATTACHED.test(body) || FILE_ATTACHED.test(body)) {
        message.marker = ChatMarker.Media;
        message.text = "";
        counts.media++;
        // A caption under a file or attachment is kept as the message's text.
        awaitingCaption = true;
      } else if (DELETED.test(body)) {
        message.marker = ChatMarker.Deleted;
        message.text = "";
        counts.deleted++;
      } else if (MISSED.test(body)) {
        message.marker = ChatMarker.MissedCall;
        message.text = "";
        counts.missedCalls++;
      }
      messages.push(message);
      current = message;
    });

    // The date order the file settles. Lines that contradict the order most
    // lines show can't be read either way, so they are unreadable.
    const votes = { [DateOrder.DayFirst]: 0, [DateOrder.MonthFirst]: 0 };
    for (const message of messages) {
      const vote = evidence(message.stamp);
      if (vote) votes[vote]++;
    }
    let fileDateOrder: DateOrder | null = null;
    if (votes[DateOrder.DayFirst] || votes[DateOrder.MonthFirst]) {
      fileDateOrder = votes[DateOrder.DayFirst] >= votes[DateOrder.MonthFirst] ? DateOrder.DayFirst : DateOrder.MonthFirst;
    }
    const kept: IParsedMessage[] = [];
    for (const message of messages) {
      const vote = evidence(message.stamp);
      const wrongWay = fileDateOrder !== null && vote !== null && vote !== fileDateOrder;
      const impossible = fileDateOrder !== null && !resolveStamp(message.stamp, fileDateOrder);
      const neither = !resolveStamp(message.stamp, DateOrder.DayFirst) && !resolveStamp(message.stamp, DateOrder.MonthFirst);
      if (wrongWay || impossible || neither) {
        this.unmark(message, counts);
        markUnreadable(message.line, lines[message.line - 1]);
        // Its continuation lines go with it.
        counts.continuations -= message.span - 1;
        counts.unreadable += message.span - 1;
        continue;
      }
      kept.push({ ...message, seq: kept.length });
    }
    unreadable.sort((x, y) => x.line - y.line);
    counts.messages = kept.length;

    const senderCounts = new Map<string, number>();
    for (const message of kept) senderCounts.set(message.sender, (senderCounts.get(message.sender) ?? 0) + 1);
    const senders = [...senderCounts.entries()].map(([label, count]) => ({ label, count })).sort((x, y) => y.count - x.count);
    const first = kept[0];
    return {
      format,
      messages: kept,
      senders,
      unreadable,
      counts,
      fileDateOrder,
      dateExample: !fileDateOrder && first ? `${pad(first.stamp.a)}/${pad(first.stamp.b)}/${first.stamp.year}` : null,
      group: senders.length > 2 || groupSystem,
    };
  }

  private unmark(message: IParsedMessage, counts: IChatCounts) {
    if (message.marker === ChatMarker.Media) counts.media--;
    if (message.marker === ChatMarker.Deleted) counts.deleted--;
    if (message.marker === ChatMarker.MissedCall) counts.missedCalls--;
    if (message.edited) counts.edited--;
  }
}

export const chatParser = new ChatParser();
