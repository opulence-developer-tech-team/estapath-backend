import { parentPort } from "worker_threads";
import { drawPaper } from "./draw";
import { DrawingResult } from "./enum";
import { IDrawingAnswer, IDrawingTask } from "./interface";

// The drawing thread: one file at a time. It reads no database, no storage
// and no settings; what it draws from comes in the message.
parentPort!.on("message", async ({ id, drawing }: IDrawingTask) => {
  let answer: IDrawingAnswer;
  try {
    answer = { id, result: DrawingResult.Done, bytes: await drawPaper(drawing) };
  } catch (error) {
    answer = { id, result: DrawingResult.Failed, reason: (error as Error).message };
  }
  parentPort!.postMessage(answer);
});
