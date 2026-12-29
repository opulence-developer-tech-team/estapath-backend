// Production keeps its files, and the list of removals, in the cloud, and
// refuses to start without these (18 §F3, §E2). Placeholders, never real.
export const PRODUCTION_FILES = {
  STORAGE_DRIVER: "s3",
  STORAGE_S3_ENDPOINT: "https://files.example",
  STORAGE_S3_BUCKET: "files",
  STORAGE_S3_ACCESS_KEY_ID: "test-only",
  STORAGE_S3_SECRET_ACCESS_KEY: "test-only",
  REMOVAL_LIST_DRIVER: "s3",
  REMOVAL_LIST_S3_ENDPOINT: "https://list.example",
  REMOVAL_LIST_S3_BUCKET: "removals",
  REMOVAL_LIST_S3_ACCESS_KEY_ID: "test-only",
  REMOVAL_LIST_S3_SECRET_ACCESS_KEY: "test-only",
};
