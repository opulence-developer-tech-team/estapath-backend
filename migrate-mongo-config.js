// estapath-backend/migrate-mongo-config.js
// Data migrations (Q9). Runs as the migration database user (RUNBOOK.md),
// which alone may change collections directly; the app user may not.
// Indexes are not migrations: npm run db:sync-indexes builds them from the schemas.
require("dotenv").config({ quiet: true });

module.exports = {
  mongodb: {
    url: process.env.MIGRATION_MONGODB_URI || process.env.MONGODB_URI,
    options: {},
  },
  migrationsDir: "migrations",
  changelogCollectionName: "migrations_changelog",
  migrationFileExtension: ".js",
  useFileHash: false,
  moduleSystem: "commonjs",
};
