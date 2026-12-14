import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { requireRole } from "../middleware/require_role";
import { Role } from "../user/enum";
import { aiController } from "./controller";
import { aiValidator } from "./validator";
import { idempotencyKey } from "../middleware/idempotency";

export const AiRouter = Router();

const owner = requireRole(Role.OwnerAdmin);

AiRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/ai/estates/:id
 * @desc The estate's AI: on/off, active or not, and what's missing
 * @access Signed-in users
 */
AiRouter.get("/estates/:id", [aiValidator.estateId], utils.wrapAsync(aiController.estateStatus.bind(aiController)));

/**
 * @route PATCH /api/v1/ai/estates/:id
 * @desc Switch the AI on (refused while information is missing) or off
 * @access Owner/Admin
 */
AiRouter.patch("/estates/:id", [owner, aiValidator.setEstateAi], utils.wrapAsync(aiController.setEstateAi.bind(aiController)));

/**
 * @route GET /api/v1/ai/estates/:id/impact?change=&targetId=
 * @desc What a change (approve a draft, stop or delete a plan, archive) would leave missing
 * @access Owner/Admin
 */
AiRouter.get("/estates/:id/impact", [owner, aiValidator.impact], utils.wrapAsync(aiController.impact.bind(aiController)));

/**
 * @route POST /api/v1/ai/estates/:id/suggest-questions
 * @desc Estapath AI suggests buyer questions (gated, metered); nothing changes until accepted
 * @access Owner/Admin
 */
AiRouter.post("/estates/:id/suggest-questions", [owner, aiValidator.estateId, idempotencyKey], utils.wrapAsync(aiController.suggestQuestions.bind(aiController)));

/**
 * @route GET /api/v1/ai/suggestions?estateId=&status=
 * @desc An estate's suggestions, newest first
 * @access Owner/Admin
 */
AiRouter.get("/suggestions", [owner, aiValidator.listSuggestions], utils.wrapAsync(aiController.listSuggestions.bind(aiController)));

/**
 * @route PATCH /api/v1/ai/suggestions/:id/accept
 * @desc Accept a suggestion, as is or edited ({ question })
 * @access Owner/Admin
 */
AiRouter.patch("/suggestions/:id/accept", [owner, aiValidator.accept, idempotencyKey], utils.wrapAsync(aiController.accept.bind(aiController)));

/**
 * @route PATCH /api/v1/ai/suggestions/:id/reject
 * @desc Reject a suggestion: nothing changes
 * @access Owner/Admin
 */
AiRouter.patch("/suggestions/:id/reject", [owner, aiValidator.suggestionId, idempotencyKey], utils.wrapAsync(aiController.reject.bind(aiController)));

/**
 * @route GET /api/v1/ai/usage?month=YYYY-MM
 * @desc This organisation's AI spend against its allowance, and its runs
 * @access Owner/Admin
 */
AiRouter.get("/usage", [owner, aiValidator.usage], utils.wrapAsync(aiController.usage.bind(aiController)));
