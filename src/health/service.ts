import mongoose from "mongoose";
import { redisClient } from "../config/redis";
import { ServiceHealth } from "./enum";
import { IHealthReport } from "./interface";

const CONNECTED = 1;

class HealthService {
  public async report(): Promise<IHealthReport> {
    let database = ServiceHealth.Down;
    try {
      if (mongoose.connection.readyState === CONNECTED) {
        await mongoose.connection.db?.admin().ping();
        database = ServiceHealth.Up;
      }
    } catch {
      database = ServiceHealth.Down;
    }

    const redis = await redisClient.healthCheck();
    const healthy = database === ServiceHealth.Up && redis !== ServiceHealth.Down;

    return {
      status: healthy ? ServiceHealth.Up : ServiceHealth.Down,
      database,
      redis,
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
    };
  }
}

export const healthService = new HealthService();
