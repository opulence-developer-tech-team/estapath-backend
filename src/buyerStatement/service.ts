import crypto from "crypto";
import { ClientSession, Types } from "mongoose";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { IBuyer } from "../buyer/interface";
import { buyerRef } from "../buyer/ref";
import { buyerService } from "../buyer/service";
import { REMOVED_NAME_ON_PAPER } from "../buyerRemoval/constants";
import { MESSAGE_LIMITS } from "../buyerMessage/constants";
import { Estate } from "../estate/entity";
import { receiptCompany } from "../issuedReceipt/facts";
import { receiptsToTell } from "../issuedReceipt/telling";
import { paperMessage } from "../issuedReceipt/words";
import { HistoryView } from "../ledger/enum";
import { ledgerHistory } from "../ledger/history";
import { companyLogoService } from "../organization/logo";
import { IOrganization } from "../organization/interface";
import { Sale } from "../sale/entity";
import { ISale } from "../sale/interface";
import { PaperPurpose } from "../timeline/enum";
import { Unit } from "../unit/entity";
import { IUser } from "../user/interface";
import { AppError } from "../utils/error";
import { MessageResponse } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { zonedTime } from "../utils/zonedTime";
import { ACCOUNT_CHANGED, NOTHING_TO_SAY } from "./constants";
import { paperService } from "../papers/service";
import { PaperKind } from "../papers/enum";
import { IMadeStatement, IPublicStatement, IStatementPaper, IStatementRecord, IStatementSaleNames } from "./interface";
import { statementInWords, statementPaper } from "./paper";

const NOT_FOUND = "Buyer not found.";
const STATEMENT_NOT_FOUND = "Statement not found.";
const changed = () => new AppError(409, ACCOUNT_CHANGED, MessageResponse.Conflict);

// What it says, as one short value: the same words, the same value.
const fingerprintOf = (paper: IStatementPaper) => crypto.createHash("sha256").update(JSON.stringify(paper)).digest("hex");

/**
 * A buyer's statement as at a day (17 §A5): the ledger's own statement, as
 * corrected, in a buyer's words. Nothing is kept but an activity entry with
 * the day, the totals and a fingerprint of the words; the file is made again
 * from the ledger, and refused if the ledger no longer says the same.
 */
class BuyerStatementService {
  // A buyer whose details were removed still has an account; nothing is sent to them.
  private async buyer(user: IUser, id: string, toSend = false) {
    const buyer = await buyerService.findForUser(id, user, undefined, !toSend);
    if (!buyer) throw new AppError(404, NOT_FOUND);
    return buyer;
  }

  // The buyer's plots, by sale: one read, however many.
  private async saleNames(buyerId: Types.ObjectId, asOf: string, timezone: string) {
    const organizationId = requestContext.getOrganizationId();
    const name = (from: string, localField: string, field: string, as: string) => ({ $lookup: { from, localField, foreignField: "_id", pipeline: [{ $match: { organizationId } }, { $project: { [field]: 1 } }], as } });
    const rows = await Sale.aggregate<ISale & { units: { label: string }[]; estates: { name: string }[] }>([
      { $match: { buyerId } },
      name(Unit.collection.name, "unitId", "label", "units"),
      name(Estate.collection.name, "estateId", "name", "estates"),
    ]).option({ withDeleted: true } as object);
    return new Map(
      rows.map((sale): [string, IStatementSaleNames] => {
        const cancelledOn = sale.cancelledAt && zonedTime.calendarDate(sale.cancelledAt, timezone);
        return [String(sale._id), { unitLabel: sale.units[0]?.label ?? "", estateName: sale.estates[0]?.name ?? "", ...(cancelledOn && cancelledOn <= asOf && { cancelledOn }) }];
      })
    );
  }

  private async work(buyer: IBuyer, organization: IOrganization, asOf: string) {
    const { timezone, currency } = organization;
    const [{ statement, payments, events }, sales, receipts] = await Promise.all([
      ledgerHistory.statementWithRecords(buyer._id, asOf, HistoryView.AsCorrected, timezone),
      this.saleNames(buyer._id, asOf, timezone),
      receiptsToTell.heldBy(buyer._id),
    ]);
    return statementPaper({
      buyerName: buyer.removedAt ? REMOVED_NAME_ON_PAPER : buyer.name, statement, sales, events, receipts, currency, timezone,
      payments: new Map(payments.map((payment) => [String(payment._id), payment])),
      company: receiptCompany(organization),
      today: zonedTime.calendarDate(new Date(), timezone),
    });
  }

  private day(organization: IOrganization, asked?: string) {
    const today = zonedTime.calendarDate(new Date(), organization.timezone);
    if (asked && asked > today) throw new AppError(400, "Choose today or a day before.");
    return { asOf: asked ?? today, today };
  }

  public async read(user: IUser, organization: IOrganization, buyerId: string, asked?: string): Promise<IPublicStatement> {
    const { asOf, today } = this.day(organization, asked);
    const buyer = await this.buyer(user, buyerId);
    const found = await this.work(buyer, organization, asOf);
    return { buyer: buyerRef(buyer._id, buyer), asOf, today, paper: found?.paper ?? null, ...(!found && { why: NOTHING_TO_SAY }) };
  }

  /** Made, to give to the buyer: who, when, the day and the totals are kept. */
  public async make(user: IUser, organization: IOrganization, buyerId: string, asked?: string): Promise<IMadeStatement> {
    const { asOf, today } = this.day(organization, asked);
    const buyer = await this.buyer(user, buyerId);
    const found = await this.work(buyer, organization, asOf);
    if (!found) throw new AppError(409, NOTHING_TO_SAY, MessageResponse.Conflict);
    const { paper, totals } = found;
    const event = await transactionUtil.run((session) =>
      auditEventService.record(
        { action: AuditAction.StatementMade, entity: AuditEntity.Buyer, entityId: buyer._id, details: { asOf, currency: organization.currency, ...totals, fingerprint: fingerprintOf(paper) } },
        session
      )
    );
    return {
      id: String(event._id),
      asOf,
      madeOn: today,
      paper,
      ...(!buyer.removedAt && { message: paperMessage(PaperPurpose.BuyerStatement, { statement: (longest) => statementInWords(paper, longest) }, buyer, user, organization) }),
    };
  }

  private async record(buyerId: Types.ObjectId, statementId: string, session?: ClientSession): Promise<IStatementRecord> {
    const event = await auditEventService.findOne({ _id: statementId, action: AuditAction.StatementMade, entityId: buyerId }, session);
    if (!event) throw new AppError(404, STATEMENT_NOT_FOUND);
    const { asOf, fingerprint } = event.details as { asOf: string; fingerprint: string };
    return { _id: event._id, asOf, fingerprint, createdAt: event.createdAt };
  }

  public async file(user: IUser, organization: IOrganization, buyerId: string, statementId: string) {
    const buyer = await this.buyer(user, buyerId);
    const { asOf, fingerprint, createdAt } = await this.record(buyer._id, statementId);
    const found = await this.work(buyer, organization, asOf);
    if (!found || fingerprintOf(found.paper) !== fingerprint) throw changed();
    const { logoFileId } = organization.settings;
    const logo = logoFileId ? await companyLogoService.read(logoFileId) : null;
    return { asOf, bytes: await paperService.draw({ kind: PaperKind.Statement, paper: found.paper, madeOn: zonedTime.calendarDate(createdAt, organization.timezone), logo, at: createdAt }) };
  }

  /** A message is about to carry it: it must still say what the ledger says. */
  public async checkBeforeSending(user: IUser, organization: IOrganization, buyerId: string, statementId: string) {
    const buyer = await this.buyer(user, buyerId, true);
    const { asOf, fingerprint } = await this.record(buyer._id, statementId);
    const found = await this.work(buyer, organization, asOf);
    if (!found || fingerprintOf(found.paper) !== fingerprint) throw changed();
  }

  /** The one a message carried: once it has gone, it went. */
  public async forMessage(buyerId: Types.ObjectId, statementId: string, session: ClientSession) {
    return this.record(buyerId, statementId, session);
  }
}

export const buyerStatementService = new BuyerStatementService();
