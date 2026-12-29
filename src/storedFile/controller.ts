import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { sendFile } from "../utils/sendFile";
import { storedFileService } from "./service";
import { IUploadReceiptQuery } from "./interface";

class StoredFileController {
  public async uploadReceipt(req: CustomRequest, res: Response) {
    const { name } = utils.input<IUploadReceiptQuery>(res, RequestSource.Query);
    const result = await storedFileService.saveReceipt(req.user!, req.body as Buffer, name);
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description: "Receipt uploaded.", data: result });
  }

  // The bytes, never cached, shown inline as the sniffed type only.
  public async receipt(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { file, bytes } = await storedFileService.readReceipt(req.user!, id);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    return sendFile(res, file.mimeType, bytes);
  }
}

export const storedFileController = new StoredFileController();
