import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { IPhotoParams, IUploadPhotoQuery } from "./interface";
import { PhotoSize } from "./enum";

export const photoSize = () =>
  Joi.string()
    .valid(...Object.values(PhotoSize))
    .required()
    .messages({ "any.only": "Unknown photo size." });

class EstatePhotoValidator {
  // The body is the photo's bytes (express.raw on the route), not JSON.
  public upload(req: Request, res: Response, next: NextFunction) {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return utils.customResponse({ status: 400, res, message: MessageResponse.Error, description: "Choose a photo to upload.", data: null });
    }
    const bytes: Buffer = req.body;
    req.body = {};
    const query = Joi.object<IUploadPhotoQuery>({ estateId: commonValidator.id("Estate").required() });
    return commonValidator.validate({ query }, req, res, () => {
      req.body = bytes;
      next();
    });
  }

  public read(req: Request, res: Response, next: NextFunction) {
    const params = Joi.object<IPhotoParams>({ id: commonValidator.id("Photo").required(), size: photoSize() });
    return commonValidator.validate({ params }, req, res, next);
  }
}

export const estatePhotoValidator = new EstatePhotoValidator();
