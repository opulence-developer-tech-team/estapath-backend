import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { AppError } from "../utils/error";
import { zonedTime } from "../utils/zonedTime";
import { marketConfig } from "../config/market";
import { ledgerService } from "../ledger/service";
import { ledgerActor } from "../ledger/actor";
import { storedFileService } from "../storedFile/service";
import { paymentService } from "./service";
import { PaymentMethod, PaymentSource } from "./enum";
import { receiptService } from "../receipt/service";
import { Types } from "mongoose";
import { IListPaymentsQuery, IMatchBody, IRecordPaymentBody, IRefundBody, IReverseBody, IVerifyBody } from "./interface";

const ok = (res: Response, status: number, description: string, data: unknown) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });

class PaymentController {
  // The organisation's market decides which methods are offered (02 D8).
  private requireMethod(req: CustomRequest, method: PaymentMethod) {
    const market = marketConfig.get(req.organization!.country);
    if (!market?.paymentMethods.includes(method)) throw new AppError(400, "Choose how it was paid.");
  }

  // A calendar date in the organisation's zone, as the instant it starts;
  // never after today.
  private dayStart(req: CustomRequest, date: string, label: string) {
    const timezone = req.organization!.timezone;
    if (date > zonedTime.calendarDate(new Date(), timezone)) throw new AppError(400, `${label} can't be in the future.`);
    return zonedTime.startOfDate(date, timezone);
  }

  public async record(req: CustomRequest, res: Response) {
    const body: IRecordPaymentBody = req.body;
    this.requireMethod(req, body.method);
    const paidAt = this.dayStart(req, body.paidAt, "The payment date");
    const { confirmDuplicate, receiptSuggestionId, ...input } = body;
    // 5c: from a receipt read, the read's own receipt and fingerprint; the
    // read is decided in the payment's transaction (11 §4).
    const fromRead = receiptSuggestionId ? await receiptService.forRecording(req.user!, req.organization!, receiptSuggestionId, body.receiptFileId) : undefined;
    const receipt = !fromRead && body.receiptFileId ? await storedFileService.receiptToAttach(req.user!, body.receiptFileId) : undefined;
    const payment = await ledgerService.recordPayment(ledgerActor(req), {
      ...input,
      // Held back as a possible duplicate unless the person confirmed (A1).
      warnDuplicate: !confirmDuplicate,
      paidAt,
      receiptFileId: fromRead ? fromRead.receiptFileId : receipt?._id,
      receiptHash: fromRead ? fromRead.receiptHash : receipt?.sha256,
      ...(fromRead && {
        source: PaymentSource.AiReceipt,
        aiSuggestionId: fromRead.suggestion._id,
        withinTransaction: (session, paymentId) =>
          receiptService.decideRecorded(
            fromRead.suggestion,
            {
              paymentId,
              decidedBy: req.userId!,
              edit: {
                amountMinor: body.amountMinor,
                paidOn: body.paidAt,
                reference: body.reference,
                senderName: body.senderName,
                ...(body.buyerId && { buyerId: new Types.ObjectId(body.buyerId) }),
                ...(body.saleId && { saleId: new Types.ObjectId(body.saleId) }),
              },
            },
            session
          ),
      }),
    });
    return ok(res, 201, "Payment recorded. It is waiting to be verified.", await paymentService.detail(req.user!, payment._id));
  }

  public async list(req: CustomRequest, res: Response) {
    const { list } = utils.input<IListPaymentsQuery>(res, RequestSource.Query);
    return ok(res, 200, "Payments fetched successfully.", await paymentService.list(req.user!, list));
  }

  public async detail(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 200, "Payment fetched successfully.", await paymentService.detail(req.user!, id));
  }

  public async confirm(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IVerifyBody = req.body;
    await ledgerService.confirm(ledgerActor(req), { paymentId: id, ...body });
    return ok(res, 200, body.supersedesEventId ? "Outcome corrected: confirmed." : "Payment confirmed.", await paymentService.detail(req.user!, id));
  }

  public async reject(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IVerifyBody = req.body;
    await ledgerService.reject(ledgerActor(req), { paymentId: id, ...body });
    return ok(res, 200, body.supersedesEventId ? "Outcome corrected: rejected." : "Payment rejected.", await paymentService.detail(req.user!, id));
  }

  public async match(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IMatchBody = req.body;
    await ledgerService.match(ledgerActor(req), { paymentId: id, ...body });
    return ok(res, 200, body.supersedesEventId ? "Payment moved." : "Payment matched.", await paymentService.detail(req.user!, id));
  }

  public async reverse(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IReverseBody = req.body;
    await ledgerService.reverse(ledgerActor(req), { paymentId: id, ...body });
    return ok(res, 200, "Payment reversed.", await paymentService.detail(req.user!, id));
  }

  public async refund(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IRefundBody = req.body;
    this.requireMethod(req, body.method);
    const paidOutAt = this.dayStart(req, body.paidOutAt, "The payout date");
    await ledgerService.refund(ledgerActor(req), { paymentId: id, ...body, paidOutAt });
    return ok(res, 200, "Refund recorded.", await paymentService.detail(req.user!, id));
  }
}

export const paymentController = new PaymentController();
