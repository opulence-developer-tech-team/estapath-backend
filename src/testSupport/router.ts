import { Router } from "express";
import { utils } from "../utils";
import { testSupportController } from "./controller";
import { testSupportValidator } from "./validator";
import { commonValidator } from "../utils/validator";

export const TestSupportRouter = Router();

/**
 * @route GET /api/v1/test-support/outbox?email=
 * @desc The latest email sent to an address, with its code or link
 * @access Test environments only (ENABLE_TEST_OUTBOX)
 */
TestSupportRouter.get("/outbox", [testSupportValidator.outbox], utils.wrapAsync(testSupportController.latestEmail.bind(testSupportController)));

/**
 * @route PUT /api/v1/test-support/server-faults
 * @desc Doc 10 §8.11: make the web server's next calls to a path fail, slow down or drop
 * @access Test environments only (ENABLE_TEST_OUTBOX)
 */
TestSupportRouter.put("/server-faults", [testSupportValidator.serverFaults], utils.wrapAsync(testSupportController.setServerFaults.bind(testSupportController)));

/**
 * @route DELETE /api/v1/test-support/server-faults
 * @desc Clear every server fault
 * @access Test environments only (ENABLE_TEST_OUTBOX)
 */
TestSupportRouter.delete("/server-faults", [commonValidator.none], utils.wrapAsync(testSupportController.clearServerFaults.bind(testSupportController)));
