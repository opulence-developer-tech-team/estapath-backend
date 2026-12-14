export interface ITestOutboxQuery {
  email: string;
}

// Doc 10 §8.11: what the web server's next calls to a path get instead of
// their answer. `path` is relative to /api/v1; one ending in * matches as a
// prefix. Exactly one of status, delayMs (then the normal answer) or drop.
export interface IServerFault {
  path: string;
  status?: number;
  delayMs?: number;
  drop?: boolean;
  times: number;
}

export interface IServerFaultsInput {
  faults: IServerFault[];
}
