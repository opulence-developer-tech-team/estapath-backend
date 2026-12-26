import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { MessageAnswer } from "./enum";
import { IAnswerInput, IDraftInput, INotSentParams, IOpenedInput } from "./interface";
import { buyerMessageService } from "./service";
import { messageDraftService } from "./draft";

// No answer here holds the buyer's number or a link (15 §5.1), and only
// `draft` holds words: never for a buyer who asked not to be contacted.
class BuyerMessageController {
  public async opened(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IOpenedInput = req.body;
    await buyerMessageService.opened(req.user!, req.organization!, id, input);
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description: "Noted.", data: { key: input.key } });
  }

  public async draft(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IDraftInput = req.body ?? {};
    const data = await messageDraftService.draft(req.user!, req.organization!, id, input);
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description: data.draft ? "Estapath AI's wording is ready." : "The plain message stands.", data });
  }

  public async answer(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IAnswerInput = req.body;
    const data = await buyerMessageService.answer(req.user!, req.organization!, id, input);
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description: input.answer === MessageAnswer.Sent ? "Message logged." : "Not logged.", data });
  }

  public async markNotSent(req: CustomRequest, res: Response) {
    const { id, eventId } = utils.input<INotSentParams>(res, RequestSource.Params);
    const data = await buyerMessageService.markNotSent(req.user!, id, eventId);
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description: "Marked as not sent.", data });
  }
}

export const buyerMessageController = new BuyerMessageController();
