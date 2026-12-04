import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { Permission, Role } from "./enum";
import { IChangePermissionsInput, IChangeRoleInput } from "./interface";

class UserValidator {
  public userId(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: commonValidator.idParams("User") }, req, res, next);
  }

  public changeRole(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IChangeRoleInput>({
      role: Joi.string()
        .valid(...Object.values(Role))
        .required()
        .messages({ "any.required": "Role is required.", "any.only": "Invalid role." }),
    });
    return commonValidator.validate({ params: commonValidator.idParams("User"), body: schema }, req, res, next);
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
    return commonValidator.validate({ params: commonValidator.idParams("User"), body: schema }, req, res, next);
  }
}

export const userValidator = new UserValidator();
