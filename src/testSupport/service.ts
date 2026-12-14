import { IServerFault } from "./interface";

const API_PREFIX = "/api/v1";

// Doc 10 §8.11: the faults set by an end-to-end test, kept in memory. Only
// the test outbox mounts this (never in production).
class ServerFaultService {
  private faults: IServerFault[] = [];

  public replace(faults: IServerFault[]) {
    this.faults = faults.map((fault) => ({ ...fault }));
  }

  public clear() {
    this.faults = [];
  }

  // The fault for this call, if any, counting it as used.
  public take(path: string): IServerFault | null {
    const relative = path.startsWith(API_PREFIX) ? path.slice(API_PREFIX.length) : path;
    const fault = this.faults.find((entry) => entry.times > 0 && (entry.path.endsWith("*") ? relative.startsWith(entry.path.slice(0, -1)) : relative === entry.path));
    if (!fault) return null;
    fault.times -= 1;
    return fault;
  }
}

export const serverFaultService = new ServerFaultService();
