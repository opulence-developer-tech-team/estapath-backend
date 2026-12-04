import { Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { UserStatus } from "../user/enum";
import { OrganizationStatus } from "../organization/enum";
import { organizationService } from "../organization/service";

// After isAuth: the email is verified, the user is active and the
// organisation is not suspended.
export const isVerified = async (req: CustomRequest, res: Response, next: NextFunction) => {
  const { user } = req;

  if (!user) {
    return utils.customResponse({
      status: 401,
      res,
      message: MessageResponse.Error,
      description: "Authentication context missing.",
      data: null,
    });
  }

  if (!user.emailVerified) {
    return utils.customResponse({
      status: 403,
      res,
      message: MessageResponse.VerifyEmail,
      description: "Please verify your email address first.",
      data: null,
    });
  }

  if (user.status === UserStatus.Deactivated) {
    return utils.customResponse({
      status: 403,
      res,
      message: MessageResponse.Deactivated,
      description: "Your account has been deactivated. Please contact your organisation's owner.",
      data: null,
    });
  }

  // isAuth has loaded it already; other callers read it here.
  const organization = req.organization ?? (await organizationService.findById(user.organizationId));
  if (!organization || organization.status === OrganizationStatus.Suspended) {
    return utils.customResponse({
      status: 403,
      res,
      message: MessageResponse.Suspended,
      description: "Your organisation's account is suspended. Please contact support.",
      data: null,
    });
  }

  req.organization = organization;
  next();
};
