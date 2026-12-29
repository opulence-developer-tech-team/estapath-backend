import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, describe } from "vitest";
import { STORAGE_KEY } from "../../src/storedFile/constants";
import { LocalAdapter } from "../../src/storage/local";
import { holdsTheContract } from "./contract";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "estapath-files-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("files in a folder", () => holdsTheContract(() => new LocalAdapter(root, STORAGE_KEY)));
