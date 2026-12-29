import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { idempotencyKeyOnly } from "../middleware/idempotency";
import { Role } from "../user/enum";
import { buyerRemovalController } from "./controller";
import { buyerRemovalValidator } from "./validator";

export const BuyerRemovalRouter = Router();

const owner = requireRole(Role.OwnerAdmin);
const handle = (fn: Function) => utils.wrapAsync(fn.bind(buyerRemovalController));

BuyerRemovalRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/buyer-removals?limit=&cursor=&buyerId=
 * @desc Buyers whose details were removed, newest first: dates and plots, never a name
 * @access Owner/Admin
 */
BuyerRemovalRouter.get("/", [owner, buyerRemovalValidator.list], handle(buyerRemovalController.list));

/**
 * @route GET /api/v1/buyer-removals/hidden?limit=&cursor=
 * @desc Buyers only hidden with "Remove buyer"; their details are still kept
 * @access Owner/Admin
 */
BuyerRemovalRouter.get("/hidden", [owner, buyerRemovalValidator.list], handle(buyerRemovalController.hidden));

/**
 * @route GET /api/v1/buyer-removals/gone?ids=
 * @desc Of these buyers, the ones that were removed, so a phone can clear its own copy
 * @access Signed-in users (ids only)
 */
BuyerRemovalRouter.get("/gone", [buyerRemovalValidator.gone], handle(buyerRemovalController.gone));

/**
 * @route POST /api/v1/buyer-removals/:id/open
 * @desc Open the locked record, with a reason; written in the activity log (Idempotency-Key header; the answer is never kept)
 * @access Owner/Admin
 */
BuyerRemovalRouter.post("/:id/open", [owner, buyerRemovalValidator.open, idempotencyKeyOnly], handle(buyerRemovalController.open));

/**
 * @route GET /api/v1/buyer-removals/:id/photos/:fileId
 * @desc A receipt photo of the locked record
 * @access The Owner/Admin who opened the record in the last 15 minutes
 */
BuyerRemovalRouter.get("/:id/photos/:fileId", [owner, buyerRemovalValidator.photo], handle(buyerRemovalController.photo));
