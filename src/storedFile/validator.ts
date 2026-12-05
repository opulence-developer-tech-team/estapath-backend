import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { IUploadReceiptQuery } from "./interface";
import { STORED_FILE_LIMITS } from "./constants";

const params = commonValidator.idParams("File");

class StoredFileValidator {
  // The body is the file's bytes (express.raw on the route), not JSON: the
  // query and params are checked as usual, the bytes by the service.
  public uploadReceipt(req: Request, res: Response, next: NextFunction) {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return utils.customResponse({ status: 400, res, message: MessageResponse.Error, description: "Choose a receipt image to upload.", data: null });
    }
    const bytes: Buffer = req.body;
    const query = Joi.object<IUploadReceiptQuery>({
      name: Joi.string().trim().max(STORED_FILE_LIMITS.originalName).messages({ "string.max": `The file name must be at most ${STORED_FILE_LIMITS.originalName} characters.` }),
    });
    req.body = {};
    return commonValidator.validate({ query }, req, res, () => {
      req.body = bytes;
      next();
    });
  }

  public fileId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const storedFileValidator = new StoredFileValidator();
