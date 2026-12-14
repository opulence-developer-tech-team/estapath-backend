import { APP_ROLE, MIGRATION_ACTIONS } from "../config/appRole";
import { DbAction } from "../config/enum";

// Prints the database roles of docs/architecture/12-atlas-least-privilege.md
// from the code's own table (no connection, no secrets): per action, the
// collections to tick in Atlas, and the --privilege values for the Atlas
// CLI. The database name is the one argument (default estapath-test).
//   npm run db:print-roles -- estapath
const database = process.argv[2] ?? "estapath-test";
const ROLE_ACTIONS = [DbAction.Find, DbAction.Insert, DbAction.Update, DbAction.Remove];

const lines: string[] = [`App role (MONGODB_URI user), database ${database}:`];
for (const action of ROLE_ACTIONS) {
  const collections = Object.entries(APP_ROLE)
    .filter(([, actions]) => actions.includes(action))
    .map(([collection]) => collection)
    .sort();
  lines.push(`  ${action.toUpperCase()} (${collections.length}): ${collections.join(", ")}`);
}
const appPrivileges = Object.entries(APP_ROLE)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([collection, actions]) => actions.map((action) => `${action.toUpperCase()}@${database}.${collection}`));
const migratePrivileges = MIGRATION_ACTIONS.map((action) => `${action.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}@${database}`);
lines.push("", "Atlas CLI --privilege for the app role:", appPrivileges.join(","));
lines.push("", `Migration role (MIGRATION_MONGODB_URI user), database-wide on ${database}: ${MIGRATION_ACTIONS.join(", ")}`);
lines.push("Atlas CLI --privilege for the migration role:", migratePrivileges.join(","));
process.stdout.write(`${lines.join("\n")}\n`);
