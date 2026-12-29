import mongoose from "mongoose";
import config from "../config";
import { connectDB } from "../config/db";
import { EstatePhoto } from "../estatePhoto/entity";
import { copyFiles } from "../storage/copy";
import { IFileToCopy } from "../storage/interface";
import { LocalAdapter } from "../storage/local";
import { S3Adapter } from "../storage/s3";
import { StoredFile } from "../storedFile/entity";
import { STORAGE_KEY } from "../storedFile/constants";
import { UnscopedReason } from "../utils/enum";
import Logging from "../utils/loggin";
import { withoutAddresses } from "../utils/redact";
import { requestContext } from "../utils/requestContext";

// `npm run storage:copy`: the folder's files into the bucket (RUNBOOK §19).
async function* everyFile(): AsyncIterable<IFileToCopy> {
  const files = StoredFile.find({ purgedAt: { $exists: false } }).setOptions({ unscoped: UnscopedReason.FileCopy }).select("storageKey sizeBytes sha256").lean().cursor();
  for await (const { storageKey, sizeBytes, sha256 } of files) yield { key: storageKey, sizeBytes, sha256 };
  const photos = EstatePhoto.find().setOptions({ unscoped: UnscopedReason.FileCopy }).select("variants").lean().cursor();
  for await (const { variants } of photos) for (const { storageKey, sizeBytes } of variants) yield { key: storageKey, sizeBytes };
}

const run = async () => {
  await connectDB();
  const { s3, localDir } = config.storage;
  const result = await requestContext.runAsPlatform(() => copyFiles(new LocalAdapter(localDir, STORAGE_KEY), new S3Adapter(s3, STORAGE_KEY), everyFile()));
  Logging.info(`Files copied: ${result.copied}. Already there: ${result.alreadyThere}. Missing from the folder: ${result.missing.length}. Different: ${result.different.length}.`);
  for (const key of [...result.missing, ...result.different]) Logging.warn(`Look at ${key}`);
  await mongoose.connection.close();
  process.exit(result.missing.length || result.different.length ? 1 : 0);
};

run().catch((error) => {
  Logging.error(`The copy stopped: ${withoutAddresses((error as Error).message)}`);
  process.exit(1);
});
