import { NextFunction, Request, Response } from "express";
import config from "../config";
import { GOOGLE_PATHS } from "./constants";

// The return is a page a person opens, so a refusal there (the database away,
// too many tries, our own fault) must never be a screen of JSON: it goes to
// the finishing page, which asks again and says what is wrong.
export const googleReturnIsAPage = (_req: Request, res: Response, next: NextFunction) => {
  res.json = () => {
    res.redirect(303, `${config.app.appUrl}${GOOGLE_PATHS.finishing}`);
    return res;
  };
  next();
};
