import { Types } from "mongoose";
import { AiSuggestion } from "../aiSuggestion/entity";
import { AiSuggestionKind, AiSuggestionStatus } from "../aiSuggestion/enum";
import { IAiAnswers, IRange } from "./interface";

// What became of the AI's suggestions, by the day each was made (16 §10).

interface IGroup {
  _id: { kind: AiSuggestionKind; status: AiSuggestionStatus; decidedBy?: Types.ObjectId; isPast: boolean };
  count: number;
}

// Counted by the database: a suggestion can hold a whole chat's notes, and
// none of it is needed here.
export const readAiGroups = ({ start, end }: IRange, now: Date) =>
  AiSuggestion.aggregate<IGroup>([
    { $match: { createdAt: { $gte: start, $lt: end } } },
    { $group: { _id: { kind: "$kind", status: "$status", decidedBy: "$decidedBy", isPast: { $lte: ["$expiresAt", now] } }, count: { $sum: 1 } } },
  ]);

// A suggestion still "pending" past its date was never answered: nothing goes
// back to mark it.
const answerOf = ({ status, isPast }: IGroup["_id"]): keyof IAiAnswers => {
  if (status === AiSuggestionStatus.Accepted) return "used";
  if (status === AiSuggestionStatus.Edited) return "changed";
  if (status === AiSuggestionStatus.Rejected) return "turnedDown";
  return status === AiSuggestionStatus.Pending && !isPast ? "waiting" : "notAnswered";
};

const add = (groups: IGroup[]) => {
  const answers: IAiAnswers = { used: 0, changed: 0, turnedDown: 0, notAnswered: 0, waiting: 0 };
  for (const group of groups) answers[answerOf(group._id)] += group.count;
  return answers;
};

const DECIDED: (keyof IAiAnswers)[] = ["used", "changed", "turnedDown"];

export const aiSummary = (groups: IGroup[]) => {
  // Closed without an answer isn't a decision, whoever closed it.
  const decided = groups.filter((group) => DECIDED.includes(answerOf(group._id)));
  const deciders = [...new Set(decided.map((group) => String(group._id.decidedBy ?? "")))];
  const of = (id: string) => {
    const { used, changed, turnedDown } = add(decided.filter((group) => String(group._id.decidedBy ?? "") === id));
    return { used, changed, turnedDown };
  };
  const { notAnswered, waiting } = add(groups);
  return {
    everything: add(groups),
    kinds: Object.values(AiSuggestionKind)
      .map((kind) => ({ kind, ...add(groups.filter((group) => group._id.kind === kind)) }))
      .filter((row) => groups.some((group) => group._id.kind === row.kind)),
    // Records say who decided a suggestion, not who it was made for.
    deciders: deciders.map((id) => ({ id, ...of(id) })),
    noOne: { notAnswered, waiting },
  };
};
