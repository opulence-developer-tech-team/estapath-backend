import { Response } from "express";
import { utils } from "../utils";
import { MessageResponse, RequestSource } from "../utils/enum";
import { CustomRequest, IQueryId } from "../utils/interface";
import { IAddBuyersInput, IArriveInput, ICancelDayInput, IChangeDayInput, ICloseDayInput, IDayBuyerParams, IFindArrivalInput, IGateInput, IGuestsInput, IInspectionDay, IListDaysQuery, IMakeDayInput, IMarkInput, ITakeOffInput, IToldInput, IUndoInput } from "./interface";
import { inspectionDayMarkService } from "./marks";
import { inspectionDayMessageService } from "./messages";
import { inspectionDayService } from "./service";

const ok = (res: Response, status: number, description: string, data: unknown) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });
const dayIn = async (day: IInspectionDay) => (await inspectionDayService.toPublic([day]))[0];

class InspectionDayController {
  // Open days, the soonest first; then the latest that ended.
  public async list(_req: CustomRequest, res: Response) {
    return ok(res, 200, "Group days fetched successfully.", { days: await inspectionDayService.list(utils.input<IListDaysQuery>(res, RequestSource.Query)) });
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 200, "Group day fetched successfully.", await inspectionDayService.page(req.user!, id));
  }

  public async make(req: CustomRequest, res: Response) {
    const input: IMakeDayInput = req.body;
    return ok(res, 201, "Group day saved.", { day: await inspectionDayService.make(req.user!, req.organization!, input) });
  }

  public async change(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IChangeDayInput = req.body;
    return ok(res, 200, "Group day changed.", { day: await dayIn(await inspectionDayService.change(req.user!, id, input)) });
  }

  public async cancel(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { reason }: ICancelDayInput = req.body;
    return ok(res, 201, "Group day cancelled.", { day: await dayIn(await inspectionDayService.cancel(req.user!, id, reason)) });
  }

  public async add(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IAddBuyersInput = req.body;
    const { day, answers } = await inspectionDayService.add(req.user!, id, input);
    return ok(res, 201, "Here is what happened to each buyer.", { answers, seats: day.seats, seatsTaken: day.seatsTaken });
  }

  public async guests(req: CustomRequest, res: Response) {
    const { id, buyerId } = utils.input<IDayBuyerParams>(res, RequestSource.Params);
    const { guests }: IGuestsInput = req.body;
    const day = await inspectionDayService.setGuests(req.user!, id, buyerId, guests);
    return ok(res, 200, "Saved.", { seats: day.seats, seatsTaken: day.seatsTaken });
  }

  public async message(req: CustomRequest, res: Response) {
    const { id, buyerId } = utils.input<IDayBuyerParams>(res, RequestSource.Params);
    return ok(res, 200, "Message ready.", await inspectionDayMessageService.ready(req.user!, req.organization!, id, buyerId));
  }

  public async told(req: CustomRequest, res: Response) {
    const { id, buyerId } = utils.input<IDayBuyerParams>(res, RequestSource.Params);
    const { version }: IToldInput = req.body;
    await inspectionDayMessageService.told(req.user!, id, buyerId, version);
    return ok(res, 201, "Saved.", {});
  }

  public async mark(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IMarkInput = req.body;
    const { visit } = await inspectionDayMarkService.mark(req.user!, id, input);
    return ok(res, 201, "Saved.", { buyerId: input.buyerId, status: visit.status });
  }

  public async undo(req: CustomRequest, res: Response) {
    const { id, buyerId } = utils.input<IDayBuyerParams>(res, RequestSource.Params);
    const { seen }: IUndoInput = req.body;
    const { day, removed } = await inspectionDayMarkService.undo(req.user!, id, buyerId, seen);
    return ok(res, 201, removed ? "Taken off the day. The buyer stays in your list of buyers." : "Mark undone.", { removed, seats: day.seats, seatsTaken: day.seatsTaken });
  }

  public async findArrival(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { phone }: IFindArrivalInput = req.body;
    return ok(res, 200, "Looked up.", await inspectionDayMarkService.find(req.user!, req.organization!, id, phone));
  }

  public async arrive(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IArriveInput = req.body;
    const { day, buyer, isNew } = await inspectionDayMarkService.arrive(req.user!, req.organization!, id, input);
    return ok(res, 201, "Added, and marked as Came.", { buyer, isNew, seats: day.seats, seatsTaken: day.seatsTaken });
  }

  public async close(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { markRest }: ICloseDayInput = req.body;
    const { day, marked, left } = await inspectionDayMarkService.close(req.user!, id, markRest);
    return ok(res, 201, "Group day closed.", { day: await dayIn(day), marked, left });
  }

  public async reopen(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 201, "Group day open again.", { day: await dayIn(await inspectionDayMarkService.reopen(req.user!, id)) });
  }

  public async gate(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { userId }: IGateInput = req.body;
    await inspectionDayMarkService.setGate(req.user!, id, userId);
    return ok(res, 200, userId ? "They can mark everyone on this day." : "Nobody else can mark everyone now.", { userId });
  }

  public async takeOff(req: CustomRequest, res: Response) {
    const { id, buyerId } = utils.input<IDayBuyerParams>(res, RequestSource.Params);
    const { reason }: ITakeOffInput = req.body;
    const day = await inspectionDayService.takeOff(req.user!, id, buyerId, reason);
    return ok(res, 201, "Taken off the group day.", { seats: day.seats, seatsTaken: day.seatsTaken });
  }
}

export const inspectionDayController = new InspectionDayController();
