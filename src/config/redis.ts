import Redis from "ioredis";
import config from "./index";
import Logging from "../utils/loggin";
import { ServiceHealth } from "../health/enum";

// One client, connected only when REDIS_URL is set. Phase 1 has no queues
// yet; BullMQ (Phase 4+) uses this configuration (deviation D10).
class RedisClient {
  private client: Redis | null = null;

  public async connect() {
    if (!config.redis.url || this.client) return;
    this.client = new Redis(config.redis.url, { lazyConnect: true, maxRetriesPerRequest: 2 });
    this.client.on("error", (error) => Logging.error(`Redis error: ${error.message}`));
    await this.client.connect();
    Logging.info("Redis connected");
  }

  public getClient() {
    return this.client;
  }

  public async disconnect() {
    await this.client?.quit();
    this.client = null;
  }

  public async healthCheck(): Promise<ServiceHealth> {
    if (!config.redis.url) return ServiceHealth.NotConfigured;
    try {
      return (await this.client?.ping()) === "PONG" ? ServiceHealth.Up : ServiceHealth.Down;
    } catch {
      return ServiceHealth.Down;
    }
  }
}

export const redisClient = new RedisClient();
