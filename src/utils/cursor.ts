import Joi from "joi";
import { Types } from "mongoose";

// "Newest first" pages: the cursor holds the sort time (ms) and the id of
// the last row shown, so rows with the same time are never skipped.
export interface ITimeCursor {
  time: Date;
  id: Types.ObjectId;
}

const PATTERN = /^\d{1,15}_[a-f0-9]{24}$/;

class CursorUtil {
  public schema = () => Joi.string().pattern(PATTERN).messages({ "string.pattern.base": "Page cursor is not valid." });

  public encode(time: Date, id: Types.ObjectId | string) {
    return `${time.getTime()}_${String(id)}`;
  }

  public parse(cursor: string): ITimeCursor {
    const [time, id] = cursor.split("_");
    return { time: new Date(Number(time)), id: new Types.ObjectId(id) };
  }

  // The filter for rows after the cursor, sorted { [field]: -1, _id: -1 }.
  public before(field: string, cursor?: string) {
    if (!cursor) return {};
    const after = this.parse(cursor);
    return { $or: [{ [field]: { $lt: after.time } }, { [field]: after.time, _id: { $lt: after.id } }] };
  }
}

export const cursorUtil = new CursorUtil();
