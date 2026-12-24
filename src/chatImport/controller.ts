import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { chatImportService } from "./service";
import { IChatDecisionInput, IChatImport, IConfirmChatInput, IImportedMessagesQuery, IPasteChatInput, IRemoveChatInput, ISuggestionParams, IUploadChatQuery } from "./interface";
import { chatDecisionService } from "./decide";
import { IAiSuggestion } from "../aiSuggestion/interface";
import { IUser } from "../user/interface";
import { userService } from "../user/service";

const ok = (res: Response, description: string, data: unknown, status = 200) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });

// The chat import screens (13 §10). Every route checks the buyer's scope
// through the service: a rep sees only their own buyers.
class ChatImportController {
  // The import with its cards: one read of the suggestions, one of the names.
  private async send(res: Response, description: string, chatImport: IChatImport, user: IUser, status = 200, extra: Record<string, unknown> = {}, loaded?: IAiSuggestion[]) {
    const suggestions = loaded ?? (await chatImportService.suggestionsOf(chatImport));
    return ok(res, description, { chatImport: await chatImportService.toPublic(chatImport, user, true, undefined, suggestions), ...extra }, status);
  }

  public async upload(req: CustomRequest, res: Response) {
    const query = utils.input<IUploadChatQuery>(res, RequestSource.Query);
    const { chatImport } = await chatImportService.upload(req.user!, req.organization!, query.buyerId, { bytes: req.body as Buffer, name: query.name });
    return this.send(res, "Chat read. Say who is who.", chatImport, req.user!, 201);
  }

  public async paste(req: CustomRequest, res: Response) {
    const body = utils.input<IPasteChatInput>(res, RequestSource.Body);
    const { chatImport } = await chatImportService.upload(req.user!, req.organization!, body.buyerId, { text: body.text });
    return this.send(res, "Chat read. Say who is who.", chatImport, req.user!, 201);
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { chatImport } = await chatImportService.findForUser(id, req.user!);
    // The cards are read once; the accepted ones are listed from them.
    const suggestions = await chatImportService.suggestionsOf(chatImport);
    const accepted = chatImportService.acceptedOf(suggestions);
    return this.send(res, "Chat import fetched.", chatImport, req.user!, 200, { accepted }, suggestions);
  }

  public async confirm(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body = utils.input<IConfirmChatInput>(res, RequestSource.Body);
    const { chatImport } = await chatImportService.confirm(req.user!, id, body);
    return this.send(res, "Saving the messages.", chatImport, req.user!, 202);
  }

  public async discard(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { chatImport } = await chatImportService.discard(req.user!, id);
    return this.send(res, "Import discarded. Nothing was saved.", chatImport, req.user!);
  }

  public async remove(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { reason } = utils.input<IRemoveChatInput>(res, RequestSource.Body);
    const { chatImport, accepted } = await chatImportService.remove(req.user!, id, reason);
    // Its pending cards were withdrawn; the accepted ones are listed to check.
    return this.send(res, "Import removed. Its messages no longer show.", chatImport, req.user!, 200, { accepted }, []);
  }

  public async accept(req: CustomRequest, res: Response) {
    const { id, sid } = utils.input<ISuggestionParams>(res, RequestSource.Params);
    const body = utils.input<IChatDecisionInput>(res, RequestSource.Body);
    const { chatImport } = await chatDecisionService.accept(req.user!, req.organization!, id, sid, body);
    return this.send(res, "Saved.", chatImport, req.user!);
  }

  public async reject(req: CustomRequest, res: Response) {
    const { id, sid } = utils.input<ISuggestionParams>(res, RequestSource.Params);
    const { chatImport } = await chatDecisionService.reject(req.user!, req.organization!, id, sid);
    return this.send(res, "Rejected. Nothing was changed.", chatImport, req.user!);
  }

  public async done(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { chatImport } = await chatDecisionService.done(req.user!, id);
    return this.send(res, "Review finished.", chatImport, req.user!);
  }

  public async readAgain(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { chatImport } = await chatDecisionService.readAgain(req.user!, id);
    return this.send(res, "Estapath AI is reading the chat again.", chatImport, req.user!, 202);
  }

  public async listForBuyer(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const buyer = await chatImportService.buyerFor(id, req.user!);
    const imports = await chatImportService.listForBuyer(buyer);
    // One names lookup for the whole list.
    const names = await userService.namesByIds(imports.flatMap((row) => chatImportService.peopleOf(row)));
    return ok(res, "Chat imports fetched.", { imports: await Promise.all(imports.map((row) => chatImportService.toPublic(row, req.user!, false, names))) });
  }

  public async messages(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const query = utils.input<IImportedMessagesQuery>(res, RequestSource.Query);
    const buyer = await chatImportService.buyerFor(id, req.user!);
    return ok(res, "Imported messages fetched.", await chatImportService.messagesPage(buyer, query.limit, query.cursor));
  }
}

export const chatImportController = new ChatImportController();
