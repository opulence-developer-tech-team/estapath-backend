import path from "path";
import { Worker } from "worker_threads";
import config from "../config";
import { AppError } from "../utils/error";
import Logging from "../utils/loggin";
import { DrawingResult } from "./enum";
import { IDrawing, IDrawingAnswer, IDrawingTask } from "./interface";

const BUSY = "Many files are being made. Try again in a moment.";
const FAILED = "The file could not be made. Try again in a moment.";

interface IJob {
  task: IDrawingTask;
  attempts: number;
  resolve(bytes: Buffer): void;
  reject(error: Error): void;
}
interface ISeat {
  thread: Worker | null;
  job: IJob | null;
  timer: NodeJS.Timeout | null;
}

// Under tsx and in tests the thread's file is TypeScript, which a new thread
// can't read by itself.
const startThread = () => {
  const resourceLimits = { maxOldGenerationSizeMb: config.papers.threadMemoryMb };
  const compiled = path.join(__dirname, "thread.js");
  if (__filename.endsWith(".js")) return new Worker(compiled, { resourceLimits });
  return new Worker(`require("tsx/cjs"); require(${JSON.stringify(path.join(__dirname, "thread.ts"))});`, { eval: true, resourceLimits });
};

/**
 * Receipt and statement files are drawn in a thread of their own (18 §D): one
 * large statement takes up to a tenth of a second of pure work, and ten at
 * once held every other request up for over a second. A short line waits; past
 * it the answer is "try again". A thread that dies is started again and its
 * file is drawn once more.
 */
class PaperService {
  private readonly seats: ISeat[] = Array.from({ length: config.papers.threads }, () => ({ thread: null, job: null, timer: null }));
  private readonly line: IJob[] = [];
  private lastId = 0;

  /** Opens the thread before anyone asks, so the first file isn't slower. */
  public start() {
    for (const seat of this.seats) seat.thread ??= this.open(seat);
  }

  public draw(drawing: IDrawing): Promise<Buffer> {
    if (this.line.length >= config.papers.maxWaiting) return Promise.reject(new AppError(503, BUSY));
    return new Promise((resolve, reject) => {
      this.line.push({ task: { id: ++this.lastId, drawing }, attempts: 0, resolve, reject });
      this.next();
    });
  }

  /** After the last request is answered (server.ts). */
  public async stop() {
    await Promise.all(this.seats.map(async (seat) => {
      const { thread } = seat;
      seat.thread = null;
      thread?.removeAllListeners("exit");
      await thread?.terminate();
    }));
  }

  private open(seat: ISeat) {
    const thread = startThread();
    // An idle thread never keeps the process alive.
    thread.unref();
    thread.on("message", (answer: IDrawingAnswer) => this.answered(seat, answer));
    // An error is followed by "exit", where it is handled.
    thread.on("error", (error) => Logging.error(`The drawing thread failed: ${error.message}`));
    thread.on("exit", () => seat.thread === thread && this.died(seat));
    return thread;
  }

  private next() {
    for (const seat of this.seats) {
      if (seat.job) continue;
      const job = this.line.shift();
      if (!job) return;
      seat.job = job;
      job.attempts++;
      seat.thread ??= this.open(seat);
      seat.thread.postMessage(job.task);
      // Stuck: ended, and treated as a thread that died.
      seat.timer = setTimeout(() => void seat.thread?.terminate(), config.papers.drawTimeoutMs);
    }
  }

  private leave(seat: ISeat) {
    const { job } = seat;
    if (seat.timer) clearTimeout(seat.timer);
    seat.job = null;
    seat.timer = null;
    return job;
  }

  private answered(seat: ISeat, answer: IDrawingAnswer) {
    if (seat.job?.task.id !== answer.id) return;
    const job = this.leave(seat)!;
    if (answer.result === DrawingResult.Done) job.resolve(Buffer.from(answer.bytes.buffer, answer.bytes.byteOffset, answer.bytes.byteLength));
    else job.reject(new Error(`A file could not be drawn: ${answer.reason}`));
    this.next();
  }

  private died(seat: ISeat) {
    seat.thread = null;
    const job = this.leave(seat);
    if (job) {
      Logging.warn(`The drawing thread stopped while drawing a file (attempt ${job.attempts}).`);
      if (job.attempts < config.papers.attempts) this.line.unshift(job);
      else job.reject(new AppError(503, FAILED));
    }
    this.next();
  }
}

export const paperService = new PaperService();
