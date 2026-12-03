import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { RequestSource } from "../utils/enum";
import { IQueryId } from "../utils/interface";
import { Permission, Role } from "./enum";
import { IChangePermissionsInput, IChangeRoleInput } from "./interface";

class UserValidator {
  public userId(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IQueryId>({ id: commonValidator.id("User").required() });
    return commonValidator.validate(schema, RequestSource.Params, req, res, next);
  }

  public changeRole(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IChangeRoleInput>({
      role: Joi.string()
        .valid(...Object.values(Role))
        .required()
        .messages({ "any.required": "Role is required.", "any.only": "Invalid role." }),
    });
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }

  public changePermissions(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IChangePermissionsInput>({
      permissions: Joi.array()
        .items(Joi.string().valid(...Object.values(Permission)))
        .unique()
        .max(10)
        .required()
        .messages({ "any.required": "Permissions are required.", "any.only": "Invalid permission." }),
    });
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }
}

export const userValidator = new UserValidator();
