import { ClientSession, Types } from "mongoose";
import { Buyer } from "./entity";
import { BuyerStage } from "./enum";
import { IBuyer, IListBuyersQuery, IPublicBuyer, IPublicBuyerSummary, IStageCounts } from "./interface";
import { phoneUtil } from "../utils/phone";
import { cursorUtil } from "../utils/cursor";
import { IUser } from "../user/interface";
import { Role } from "../user/enum";

type BuyerRow = Omit<IBuyer, "softDelete">;

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const emptyCounts = (): IStageCounts =>
  ({ ...Object.fromEntries(Object.values(BuyerStage).map((stage) => [stage, 0])), total: 0 }) as IStageCounts;

// Every query here runs in the request's organisation (tenant plugin).
class BuyerService {
  // Lower case, single spaces: for search and the similar-name check.
  public nameKey(name: string) {
    return name.trim().replace(/\s+/g, " ").toLowerCase();
  }

  // Sales reps see and work only their assigned buyers; Owner/Admins see all.
  public scopeFor(user: IUser): Record<string, unknown> {
    return user.role === Role.OwnerAdmin ? {} : { assignedUserId: user._id };
  }

  public canSee(user: IUser, buyer: Pick<IBuyer, "assignedUserId">) {
    return user.role === Role.OwnerAdmin || (buyer.assignedUserId !== undefined && String(buyer.assignedUserId) === String(user._id));
  }

  public async create(doc: Partial<IBuyer>, session: ClientSession) {
    const [buyer] = await Buyer.create([doc], { session });
    return buyer;
  }

  // A buyer this person may work with (404 for anyone else's).
  // One whose details were removed isn't found, unless `removedToo`.
  public async findForUser(id: Types.ObjectId | string, user: IUser, session?: ClientSession, removedToo = false) {
    return Buyer.findOne({ _id: id, ...this.scopeFor(user) }).setOptions({ withRemoved: removedToo }).session(session ?? null);
  }

  public async findByPhone(phoneE164: string, exceptId?: Types.ObjectId, session?: ClientSession) {
    return Buyer.findOne({ phoneE164, ...(exceptId && { _id: { $ne: exceptId } }) })
      .select("name assignedUserId phoneE164")
      .session(session ?? null)
      .lean<BuyerRow>();
  }

  // Same name, any letter case or spacing, different phone (Q34: warn only).
  public async findSameName(nameLower: string, limit = 5) {
    return Buyer.find({ nameLower }).select("name assignedUserId phoneE164").limit(limit).lean<BuyerRow[]>();
  }

  // Names for the activity log, deleted buyers included.
  public async namesByIds(ids: Types.ObjectId[]) {
    if (ids.length === 0) return new Map<string, string>();
    const buyers = await Buyer.find({ _id: { $in: ids } }).setOptions({ withDeleted: true }).select("name").lean();
    return new Map(buyers.map((buyer) => [String(buyer._id), buyer.name]));
  }

  // A number, part of a number, or the start of any word of the name.
  public searchFilter(search: string | undefined, country: string): Record<string, unknown> {
    const text = search?.trim();
    if (!text) return {};
    const digits = phoneUtil.digits(text);
    if (/^[\d\s+().-]+$/.test(text) && digits.length >= 3) {
      const e164 = digits.length >= 7 ? phoneUtil.toE164(text, country) : null;
      if (e164) return { phoneE164: e164 };
      return { phoneE164: { $regex: escapeRegex(digits.replace(/^0/, "")) } };
    }
    return { nameLower: { $regex: `(^|\\s)${escapeRegex(this.nameKey(text))}` } };
  }

  // A page of buyers, recently changed first, and the count per stage for
  // the same people and search (one round trip: both run together).
  // The people a list or export covers: the caller's scope, the search and
  // the assignment filters (the stage is applied separately).
  public filterFor(user: IUser, query: Pick<IListBuyersQuery, "search" | "assignedUserId" | "unassigned" | "imported" | "enquiredFrom">, country: string): Record<string, unknown> {
    const filters: Record<string, unknown> = {
      ...this.searchFilter(query.search, country),
      ...(query.enquiredFrom && { enquiredAt: { $gte: query.enquiredFrom } }),
      ...(query.assignedUserId && { assignedUserId: new Types.ObjectId(query.assignedUserId) }),
      ...(query.unassigned && { assignedUserId: { $exists: false } }),
      ...(query.imported && { importBatchId: { $exists: true } }),
    };
    const scope = this.scopeFor(user);
    // A rep's own scope always applies; an assignment filter of theirs is
    // added beside it, never in its place.
    if (Object.keys(scope).length === 0) return filters;
    if (filters.assignedUserId === undefined) return { ...filters, ...scope };
    const { assignedUserId, ...rest } = filters;
    return { ...rest, $and: [{ assignedUserId }, scope] };
  }

  public async list(user: IUser, query: IListBuyersQuery, country: string) {
    const base = this.filterFor(user, query, country);
    const [rows, grouped] = await Promise.all([
      Buyer.find({ ...base, ...(query.stage && { stage: query.stage }), ...cursorUtil.before("updatedAt", query.cursor) })
        .sort({ updatedAt: -1, _id: -1 })
        .limit(query.limit + 1)
        .lean<BuyerRow[]>(),
      Buyer.aggregate<{ _id: BuyerStage; count: number }>([{ $match: base }, { $group: { _id: "$stage", count: { $sum: 1 } } }]),
    ]);
    const counts = emptyCounts();
    for (const { _id, count } of grouped) {
      counts[_id] = count;
      counts.total += count;
    }
    const buyers = rows.slice(0, query.limit);
    const last = buyers[buyers.length - 1];
    return { buyers, counts, nextCursor: rows.length > query.limit && last ? cursorUtil.encode(last.updatedAt, last._id) : null };
  }

  public toSummary(buyer: BuyerRow, names: Map<string, string>): IPublicBuyerSummary {
    const assignedId = buyer.assignedUserId ? String(buyer.assignedUserId) : undefined;
    return {
      id: String(buyer._id),
      name: buyer.name,
      phoneE164: buyer.phoneE164,
      stage: buyer.stage,
      source: buyer.source,
      assignedUser: assignedId ? { id: assignedId, name: names.get(assignedId) ?? "" } : undefined,
      nextAction: buyer.nextAction,
      nextActionAt: buyer.nextActionAt,
      lastContactAt: buyer.lastContactAt,
      enquiredAt: buyer.enquiredAt,
      updatedAt: buyer.updatedAt,
      // 5d (correction 2.3): the list shows "Do not contact".
      optedOut: buyer.optedOut,
    };
  }

  public toPublic(buyer: BuyerRow, names: Map<string, string>): IPublicBuyer {
    return {
      ...this.toSummary(buyer, names),
      locationType: buyer.locationType,
      countryCode: buyer.countryCode,
      city: buyer.city,
      timezone: buyer.timezone,
      budgetMinMinor: buyer.budgetMinMinor,
      budgetMaxMinor: buyer.budgetMaxMinor,
      currency: buyer.currency,
      interests: {
        estateIds: (buyer.interests?.estateIds ?? []).map(String),
        unitTypes: buyer.interests?.unitTypes ?? [],
        notes: buyer.interests?.notes,
      },
      stageChangedAt: buyer.stageChangedAt,
      lostReason: buyer.lostReason,
      lostNote: buyer.lostNote,
      preferredChannel: buyer.preferredChannel,
      optedOut: buyer.optedOut,
      optedOutAt: buyer.optedOutAt,
      ...(buyer.optedOutBy && { optedOutBy: { id: String(buyer.optedOutBy), name: names.get(String(buyer.optedOutBy)) } }),
      ...(buyer.aiSummary && {
        aiSummary: {
          text: buyer.aiSummary.text,
          keptAt: buyer.aiSummary.keptAt,
          keptBy: { id: String(buyer.aiSummary.keptBy), name: names.get(String(buyer.aiSummary.keptBy)) },
          chatImportId: String(buyer.aiSummary.chatImportId),
          readFrom: buyer.aiSummary.readFrom,
          readTo: buyer.aiSummary.readTo,
          readMessages: buyer.aiSummary.readMessages,
          ofMessages: buyer.aiSummary.ofMessages,
        },
      }),
      salesAutomation: buyer.salesAutomation,
      paymentReminders: buyer.paymentReminders,
      ...(buyer.paymentRemindersPausedUntil && buyer.paymentRemindersPausedUntil > new Date() && { paymentRemindersPausedUntil: buyer.paymentRemindersPausedUntil, pauseReason: buyer.pauseReason }),
      hasSale: buyer.hasSale,
      notes: buyer.notes,
      campaignId: buyer.campaignId ? String(buyer.campaignId) : undefined,
      createdAt: buyer.createdAt,
    };
  }
}

export const buyerService = new BuyerService();
