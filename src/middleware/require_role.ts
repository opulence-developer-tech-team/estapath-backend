import { Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { Role } from "../user/enum";

// After isAuth + isVerified: requireRole(Role.OwnerAdmin).
export const requireRole =
  (...roles: Role[]) =>
  (req: CustomRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return utils.customResponse({
        status: 403,
        res,
        message: MessageResponse.Error,
        description: "You do not have access to this.",
        data: null,
      });
    }
    next();
  };
