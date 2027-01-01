import { GoogleRefusal } from "./enum";

// Google is down, slow, or answered with something we can't read (row 11b).
export class GoogleNoAnswerError extends Error {
  constructor(where: string) {
    super(`Google didn't answer: ${where}`);
    this.name = "GoogleNoAnswerError";
  }
}

// Google's token failed a check. The message names the check, never a value.
export class GoogleRefusedError extends Error {
  constructor(public readonly refusal: GoogleRefusal) {
    super(`Google's answer was refused: ${refusal}`);
    this.name = "GoogleRefusedError";
  }
}
