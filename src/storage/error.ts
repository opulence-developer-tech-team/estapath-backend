import { AppError } from "../utils/error";

// Two files under one key: always a bug in our code, since a key is random.
export class FileExistsError extends Error {
  constructor() {
    super("A file with this key is already stored.");
    this.name = "FileExistsError";
  }
}

// The store is down or slow: nothing of the request's was lost.
export class StorageUnavailableError extends AppError {
  constructor() {
    super(503, "The files can't be reached right now. Try again in a moment.");
    this.name = "StorageUnavailableError";
  }
}
