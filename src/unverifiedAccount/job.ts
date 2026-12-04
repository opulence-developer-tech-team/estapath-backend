import { redisClient } from "../config/redis";
import { requestContext } from "../utils/requestContext";
import Logging from "../utils/loggin";
import { unverifiedAccountService } from "./service";

const LOCK_KEY = "estapath:job:unverified-cleanup";
const CHECK_EVERY_MS = 60 * 60 * 1000;
// A little under a day, so the hourly check never drifts a whole day.
const LOCK_SECONDS = 24 * 60 * 60 - 10 * 60;

// The daily clean-up of unverified sign-ups (QA2 answer 7). The worker checks
// every hour; a Redis lock lets one run through per day, however many
// workers there are and however often they restart. Without Redis (local
// runs) it simply runs once a day in this process.
class UnverifiedCleanupJob {
  private timer: NodeJS.Timeout | null = null;
  private lastLocalRun = 0;

  public start() {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), CHECK_EVERY_MS);
  }

  public stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async claim() {
    const redis = redisClient.getClient();
    if (redis) return (await redis.set(LOCK_KEY, new Date().toISOString(), "EX", LOCK_SECONDS, "NX")) === "OK";
    if (Date.now() - this.lastLocalRun < LOCK_SECONDS * 1000) return false;
    this.lastLocalRun = Date.now();
    return true;
  }

  private async tick() {
    try {
      if (!(await this.claim())) return;
      const result = await requestContext.runAsPlatform(() => unverifiedAccountService.sweep());
      Logging.info(`Unverified clean-up: ${result.removed} removed, ${result.failed} failed`);
    } catch (error) {
      Logging.error(`Unverified clean-up did not run: ${(error as Error).message}`);
    }
  }
}

export const unverifiedCleanupJob = new UnverifiedCleanupJob();
