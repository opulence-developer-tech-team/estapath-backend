import { NextFunction, Request, Response } from "express";
import { utils } from "../utils";

// Making a company takes longer than making nothing, and the difference would
// tell whether an email has an account (19 §D9). No answer leaves sooner than
// this after its request came, whatever it says. res.json ends in res.send.
export const leastAnswerTime = (ms: () => number) => (_req: Request, res: Response, next: NextFunction) => {
  const until = performance.now() + ms();
  const send = res.send.bind(res);
  res.send = (body?: unknown) => {
    void utils.waitUntil(until).then(() => send(body));
    return res;
  };
  next();
};
