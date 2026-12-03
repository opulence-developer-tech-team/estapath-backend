import { Response, NextFunction } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { Permission } from "../user/enum";
import { userService } from "../user/service";

// After isAuth + isVerified: Owner/Admins pass; reps need the flag (Q15).
export const requirePermission =
  (permission: Permission) => (req: CustomRequest, res: Response, next: NextFunction) => {
    if (!req.user || !userService.hasPermission(req.user, permission)) {
      return utils.customResponse({
        status: 403,
        res,
        message: MessageResponse.Error,
        description: "You do not have permission to do this.",
        data: null,
      });
    }
    next();
  };
