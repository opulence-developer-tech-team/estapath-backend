import { Router } from "express";
import { utils } from "../utils";
import { isAuth } from "../middleware/is_auth";
import { isVerified } from "../middleware/is_verified";
import { searchController } from "./controller";
import { searchValidator } from "./validator";

export const SearchRouter = Router();

SearchRouter.use(isAuth, isVerified);

/**
 * @route GET /api/v1/search?q=
 * @desc The header's search: buyers (name, phone), sales (unit label, buyer name) payments (reference, amount, sender name), at most 5 of each, and the receipt with a number
 * @access Owner/Admin (the whole organisation); sales reps (their assigned buyers' records; payments only with a payment permission; receipts of their buyers)
 */
SearchRouter.get("/", [searchValidator.search], utils.wrapAsync(searchController.search.bind(searchController)));
