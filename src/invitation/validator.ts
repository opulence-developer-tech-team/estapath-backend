import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { RequestSource } from "../utils/enum";
import { IQueryId } from "../utils/interface";
import { Permission, Role } from "../user/enum";
import { IAcceptInvitationInput, ICreateInvitationInput, ITokenParams } from "./interface";

const token = () =>
  Joi.string().trim().min(20).max(200).messages({
    "any.required": "The invitation link is incomplete.",
    "string.empty": "The invitation link is incomplete.",
    "string.min": "The invitation link is incomplete.",
  });

class InvitationValidator {
  public createInvitation(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ICreateInvitationInput>({
      email: commonValidator.email().required(),
      firstName: commonValidator.personName("First name").allow(""),
      role: Joi.string()
        .valid(...Object.values(Role))
        .default(Role.SalesRep)
        .messages({ "any.only": "Invalid role." }),
      permissions: Joi.array()
        .items(Joi.string().valid(...Object.values(Permission)))
        .unique()
        .default([])
        .messages({ "any.only": "Invalid permission." }),
    });
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }

  public invitationId(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IQueryId>({ id: commonValidator.id("Invitation").required() });
    return commonValidator.validate(schema, RequestSource.Params, req, res, next);
  }

  public tokenParam(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<ITokenParams>({ token: token().required() });
    return commonValidator.validate(schema, RequestSource.Params, req, res, next);
  }

  public acceptInvitation(req: Request, res: Response, next: NextFunction) {
    const schema = Joi.object<IAcceptInvitationInput>({
      token: token().required(),
      firstName: commonValidator.personName("First name").required(),
      lastName: commonValidator.personName("Last name").required(),
      password: commonValidator.password().required(),
      confirmPassword: commonValidator.confirmPassword("password").required(),
    });
    return commonValidator.validate(schema, RequestSource.Body, req, res, next);
  }
}

export const invitationValidator = new InvitationValidator();
