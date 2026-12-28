import { Response } from "express";
import { utils } from "../utils";
import { MessageResponse, RequestSource } from "../utils/enum";
import { CustomRequest, IQueryId } from "../utils/interface";
import { IAddBuyersInput, ICancelDayInput, IChangeDayInput, IDayBuyerParams, IGuestsInput, IInspectionDay, IListDaysQuery, IMakeDayInput, ITakeOffInput } from "./interface";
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

  public async takeOff(req: CustomRequest, res: Response) {
    const { id, buyerId } = utils.input<IDayBuyerParams>(res, RequestSource.Params);
    const { reason }: ITakeOffInput = req.body;
    const day = await inspectionDayService.takeOff(req.user!, id, buyerId, reason);
    return ok(res, 201, "Taken off the group day.", { seats: day.seats, seatsTaken: day.seatsTaken });
  }
}

export const inspectionDayController = new InspectionDayController();
