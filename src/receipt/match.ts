import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { Sale } from "../sale/entity";
import { SaleAccount } from "../saleAccount/entity";
import { ISaleAccountInstalment } from "../saleAccount/interface";
import { Unit } from "../unit/entity";
import { Estate } from "../estate/entity";
import { ILedgerActor } from "../ledger/interface";
import { Role } from "../user/enum";
import { MatchConfidence, RECEIPT_LIMITS } from "./enum";
import { nameTokens, nameWords } from "./parse";
import { IReceiptMatch, IReceiptMatchReason, MatchReasonKind } from "./interface";

// 11 §7: which buyer and sale a receipt most likely belongs to, worked out
// by code from the organisation's own records. The model never sees a
// buyer. The narration is untrusted text: it can only raise a candidate's
// points, never choose one, and a person always chooses.

export const MATCH_POINTS: Record<MatchReasonKind, number> = {
  [MatchReasonKind.NextInstalment]: 50,
  [MatchReasonKind.OverdueInstalments]: 45,
  [MatchReasonKind.FullBalance]: 45,
  [MatchReasonKind.SameName]: 40,
  [MatchReasonKind.CloseName]: 25,
  [MatchReasonKind.NarrationName]: 20,
  [MatchReasonKind.NarrationUnit]: 20,
  [MatchReasonKind.ChosenBuyer]: 30,
};

export const confidenceOf = (points: number): MatchConfidence | null =>
  points >= 70 ? MatchConfidence.High : points >= 40 ? MatchConfidence.Medium : points >= 20 ? MatchConfidence.Low : null;

export interface IMatchInput {
  amountMinor: number | null;
  sender: string | null;
  // Narration and reference together, already masked.
  narration: string;
  // The buyer page's buyer, when the read started there.
  buyerId?: string;
  today: string;
}

const remaining = (row: ISaleAccountInstalment) => Math.max(0, row.amountDueMinor - row.paidMinor);

// The amount against one sale's schedule: the strongest of the three.
export const amountReason = (amountMinor: number, instalments: ISaleAccountInstalment[], balanceMinor: number, today: string): IReceiptMatchReason | null => {
  const open = [...instalments].sort((a, b) => a.sequence - b.sequence).filter((row) => remaining(row) > 0);
  const next = open[0];
  if (next && remaining(next) === amountMinor) return { kind: MatchReasonKind.NextInstalment, amountMinor, dueDate: next.dueDate };
  const overdue = open.filter((row) => row.dueDate < today);
  const overdueTotal = overdue.reduce((total, row) => total + remaining(row), 0);
  if (overdue.length && (overdueTotal === amountMinor || overdue.some((row) => remaining(row) === amountMinor))) {
    return { kind: MatchReasonKind.OverdueInstalments, amountMinor };
  }
  if (balanceMinor > 0 && balanceMinor === amountMinor) return { kind: MatchReasonKind.FullBalance, amountMinor };
  return null;
};

// The sender's name against the buyer's: the same words in any order, or
// two words in common, or one word in common plus initials that stand for
// the buyer's other names ("A. Obi" for "Ada Obi"). An initial never counts
// on its own, and the first letters of full words are never compared.
export const nameReason = (sender: string | null, buyerName: string): IReceiptMatchReason | null => {
  if (!sender) return null;
  const tokens = nameTokens(sender);
  const theirs = tokens.filter((word) => word.length > 1);
  const initials = tokens.filter((word) => word.length === 1);
  const ours = nameWords(buyerName);
  if (!theirs.length || !ours.length) return null;
  const shared = ours.filter((word) => theirs.includes(word));
  if (!initials.length && shared.length === ours.length && shared.length === new Set(theirs).size) {
    return { kind: MatchReasonKind.SameName };
  }
  if (shared.length >= 2) return { kind: MatchReasonKind.CloseName };
  if (shared.length === 1 && initials.length && theirs.length === 1) {
    const unshared = ours.filter((word) => word !== shared[0]).map((word) => word[0]);
    if (initials.every((initial) => unshared.includes(initial))) return { kind: MatchReasonKind.CloseName };
  }
  return null;
};

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The unit label as a word: "Plot A12", "unit 12", or a label with letters
// and digits ("A12", "12B") on its own.
export const mentionsUnit = (narration: string, label: string) => {
  const plain = label.trim();
  if (!plain) return false;
  const word = escape(plain);
  if (new RegExp(`\\b(plot|unit|house|flat|block|no\\.?)\\s*#?\\s*${word}(?![a-z0-9])`, "i").test(narration)) return true;
  return /\d/.test(plain) && /[a-z]/i.test(plain) && new RegExp(`(?<![a-z0-9])${word}(?![a-z0-9])`, "i").test(narration);
};

const mentionsName = (narration: string, buyerName: string) => {
  const words = nameWords(buyerName);
  const said = nameWords(narration);
  return words.length >= 2 && words.every((word) => said.includes(word));
};

/**
 * The best matches for a receipt among the buyers this person may see:
 * every buyer for an Owner/Admin, their own buyers for a sales rep (the
 * same scope as recording a payment). Tenant-scoped like every read.
 */
export const matchReceipt = async (actor: ILedgerActor, input: IMatchInput): Promise<IReceiptMatch[]> => {
  const scope = actor.role === Role.OwnerAdmin ? {} : { assignedUserId: actor._id };
  const senderWords = input.sender ? [...new Set(nameWords(input.sender))] : [];

  const [scopedBuyerIds, namedBuyers] = await Promise.all([
    actor.role === Role.OwnerAdmin ? Promise.resolve(null) : Buyer.find(scope).select("_id").lean(),
    senderWords.length
      ? Buyer.find({ ...scope, nameLower: { $regex: `\\b(${senderWords.map(escape).join("|")})\\b` } })
          .select("_id name")
          .limit(RECEIPT_LIMITS.nameCandidates)
          .lean()
      : Promise.resolve([]),
  ]);
  const sales = await Sale.find({ isActive: true, ...(scopedBuyerIds && { buyerId: { $in: scopedBuyerIds.map((buyer) => buyer._id) } }) })
    .select("_id buyerId unitId estateId")
    .limit(2000)
    .lean();
  const saleIds = sales.map((sale) => sale._id);
  const buyerIds = [...new Set([...sales.map((sale) => String(sale.buyerId)), ...namedBuyers.map((buyer) => String(buyer._id)), ...(input.buyerId ? [input.buyerId] : [])])];
  const [accounts, units, estates, buyers] = await Promise.all([
    saleIds.length ? SaleAccount.find({ saleId: { $in: saleIds } }).select("saleId balanceMinor instalments").lean() : Promise.resolve([]),
    sales.length ? Unit.find({ _id: { $in: sales.map((sale) => sale.unitId) } }).select("_id label").lean() : Promise.resolve([]),
    sales.length ? Estate.find({ _id: { $in: [...new Set(sales.map((sale) => String(sale.estateId)))] } }).select("_id name").lean() : Promise.resolve([]),
    buyerIds.length ? Buyer.find({ ...scope, _id: { $in: buyerIds.map((id) => new Types.ObjectId(id)) } }).select("_id name").lean() : Promise.resolve([]),
  ]);
  const accountBySale = new Map(accounts.map((account) => [String(account.saleId), account]));
  const unitById = new Map(units.map((unit) => [String(unit._id), unit.label]));
  const estateById = new Map(estates.map((estate) => [String(estate._id), estate.name]));
  const buyerById = new Map(buyers.map((buyer) => [String(buyer._id), buyer.name]));

  const candidates: IReceiptMatch[] = [];
  const score = (buyerId: string, sale?: (typeof sales)[number]) => {
    const buyerName = buyerById.get(buyerId);
    if (!buyerName) return;
    const reasons: IReceiptMatchReason[] = [];
    const unitLabel = sale ? unitById.get(String(sale.unitId)) : undefined;
    const account = sale ? accountBySale.get(String(sale._id)) : undefined;
    if (account && input.amountMinor !== null) {
      const reason = amountReason(input.amountMinor, account.instalments, account.balanceMinor, input.today);
      if (reason) reasons.push(reason);
    }
    const name = nameReason(input.sender, buyerName);
    if (name) reasons.push(name);
    if (mentionsName(input.narration, buyerName)) reasons.push({ kind: MatchReasonKind.NarrationName });
    if (unitLabel && mentionsUnit(input.narration, unitLabel)) reasons.push({ kind: MatchReasonKind.NarrationUnit, unitLabel });
    if (input.buyerId === buyerId) reasons.push({ kind: MatchReasonKind.ChosenBuyer });
    const points = reasons.reduce((total, reason) => total + MATCH_POINTS[reason.kind], 0);
    const confidence = confidenceOf(points);
    if (!confidence) return;
    candidates.push({
      buyer: { id: buyerId, name: buyerName },
      ...(sale && { sale: { id: String(sale._id), unitLabel: unitLabel ?? "", estateName: estateById.get(String(sale.estateId)) ?? "" } }),
      points,
      confidence,
      reasons,
    });
  };

  const withSale = new Set<string>();
  for (const sale of sales) {
    withSale.add(String(sale.buyerId));
    score(String(sale.buyerId), sale);
  }
  for (const buyerId of buyerIds) if (!withSale.has(buyerId)) score(buyerId);

  const ranked = candidates.sort((a, b) => b.points - a.points || a.buyer.name.localeCompare(b.buyer.name));
  // From the buyer page the person has already chosen the buyer: that
  // buyer's sales come first and are never cut off by others scoring higher.
  const chosen = ranked.filter((match) => match.buyer.id === input.buyerId);
  return [...chosen, ...ranked.filter((match) => match.buyer.id !== input.buyerId)].slice(0, Math.max(RECEIPT_LIMITS.matches, chosen.length));
};
