import { ServiceHealth } from "./enum";

export interface IHealthReport {
  status: ServiceHealth;
  database: ServiceHealth;
  redis: ServiceHealth;
  uptimeSeconds: number;
  time: string;
}
