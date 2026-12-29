import { Readable } from "stream";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, ListObjectsV2CommandOutput, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { fingerprintOf } from "../utils/fingerprint";
import Logging from "../utils/loggin";
import { FileExistsError, StorageUnavailableError } from "./error";
import { IS3Settings, IStorageAdapter } from "./interface";

const NOT_FOUND = 404;
const EXISTS = 412;
const READ_TRIES = 2;
// Written once, so that there is a file to ask for (checkPrivate).
const PRIVATE_CHECK_KEY = "checks/private";

const statusOf = (error: unknown) => (error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined);

/**
 * Cloudflare R2, or any store that speaks S3 (18 §F). The bucket is private:
 * no public address, no links; only the API and the worker read it. A store
 * that is down, slow or stops halfway through a file gives up in time, is
 * asked once more for a read, and is answered with "try again".
 */
export class S3Adapter implements IStorageAdapter {
  private readonly client: S3Client;

  constructor(private readonly settings: IS3Settings, private readonly pattern: RegExp) {
    const { endpoint, region, accessKeyId, secretAccessKey } = settings;
    this.client = new S3Client({
      endpoint, region, credentials: { accessKeyId, secretAccessKey }, forcePathStyle: true,
      // Tried again here, not in the library: a save is never repeated blindly.
      maxAttempts: 1,
      // Since 3.729 the library adds a checksum to every save, and R2's page
      // doesn't say which ones a save accepts (18 §F3).
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  private at(key: string) {
    if (!this.pattern.test(key)) throw new Error("Invalid storage key.");
    return { Bucket: this.settings.bucket, Key: key };
  }

  // The library's own time limits end when the answer starts; this one holds
  // until the last byte.
  private async inTime<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const stop = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        stop.abort();
        reject(new Error("TimeoutError: the store took too long"));
      }, this.settings.timeoutMs);
    });
    try {
      return await Promise.race([work(stop.signal), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Refused by the store (a wrong key, a missing bucket) is ours to fix, and
  // logged by its name only; everything else is the store being away.
  private failed(action: string, error: unknown): never {
    Logging.error(`File storage: ${action} failed: ${(error as Error).name} ${statusOf(error) ?? ""}`.trim());
    throw new StorageUnavailableError();
  }

  public async put(key: string, bytes: Buffer) {
    const target = this.at(key);
    try {
      const save = new PutObjectCommand({ ...target, Body: bytes, ContentLength: bytes.length, IfNoneMatch: "*" });
      // The library would fingerprint the whole file on the main thread.
      const sha256 = await fingerprintOf(bytes);
      save.middlewareStack.add(
        (next) => (args) => {
          (args.request as { headers: Record<string, string> }).headers["x-amz-content-sha256"] = sha256;
          return next(args);
        },
        { step: "build", name: "fingerprint" }
      );
      await this.inTime((abortSignal) => this.client.send(save, { abortSignal }));
    } catch (error) {
      if (statusOf(error) === EXISTS) throw new FileExistsError();
      this.failed("saving", error);
    }
  }

  private read(target: { Bucket: string; Key: string }) {
    return this.inTime(async (abortSignal) => {
      const answer = await this.client.send(new GetObjectCommand(target), { abortSignal });
      const body = answer.Body as Readable;
      abortSignal.addEventListener("abort", () => body.destroy(), { once: true });
      if (answer.ContentLength === undefined) throw new Error("The store didn't say how large the file is.");
      // Each piece to its place as it comes: no second copy of a large file.
      const bytes = Buffer.allocUnsafeSlow(answer.ContentLength);
      let at = 0;
      for await (const piece of body) at += (piece as Buffer).copy(bytes, at);
      if (at !== bytes.length) throw new Error("The store stopped halfway through a file.");
      return bytes;
    });
  }

  public async get(key: string) {
    const target = this.at(key);
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.read(target);
      } catch (error) {
        const status = statusOf(error);
        if (status === NOT_FOUND) return null;
        const isRefused = status !== undefined && status < 500;
        if (isRefused || attempt === READ_TRIES) this.failed("reading", error);
      }
    }
  }

  public async remove(key: string) {
    const target = this.at(key);
    try {
      await this.inTime((abortSignal) => this.client.send(new DeleteObjectCommand(target), { abortSignal }));
    } catch (error) {
      if (statusOf(error) !== NOT_FOUND) this.failed("erasing", error);
    }
  }

  public async *keys() {
    let next: string | undefined;
    do {
      let page: ListObjectsV2CommandOutput;
      try {
        page = await this.inTime((abortSignal) => this.client.send(new ListObjectsV2Command({ Bucket: this.settings.bucket, ContinuationToken: next }), { abortSignal }));
      } catch (error) {
        this.failed("listing", error);
      }
      for (const { Key } of page.Contents ?? []) if (Key && Key !== PRIVATE_CHECK_KEY) yield Key;
      next = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (next);
  }

  public async checkPrivate() {
    const { bucket, endpoint, timeoutMs } = this.settings;
    const address = `${endpoint.replace(/\/$/, "")}/${bucket}`;
    let answers: Response[];
    try {
      await this.inTime((abortSignal) => this.client.send(new PutObjectCommand({ Bucket: bucket, Key: PRIVATE_CHECK_KEY, Body: Buffer.from("private") }), { abortSignal }));
      answers = await Promise.all([`${address}/${PRIVATE_CHECK_KEY}`, `${address}?list-type=2`].map((url) => fetch(url, { signal: AbortSignal.timeout(timeoutMs) })));
    } catch (error) {
      // Away for a moment: the app starts, and files answer "try again".
      Logging.error(`File storage: the check that files are private could not run: ${(error as Error).name}`);
      return;
    }
    if (answers.some(({ ok }) => ok)) throw new Error("The storage bucket is public: anyone can read its files. Close it before starting (RUNBOOK §19).");
  }
}
