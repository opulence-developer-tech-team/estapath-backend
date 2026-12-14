import mongoose, { mongo } from "mongoose";
// Every model, so the check covers collections no route has loaded yet.
import "../scripts/entities";
import { appendOnlySchemas } from "../plugins/appendOnly";
import Logging from "../utils/loggin";
import { APP_ROLE } from "./appRole";
import { DbAction } from "./enum";
import { IConnectionStatus, IPrivilege } from "./interface";

const DOC = "docs/architecture/12-atlas-least-privilege.md";
const ROLE_ACTIONS = [DbAction.Find, DbAction.Insert, DbAction.Update, DbAction.Remove];

/**
 * Start-up check (P4; 14 December 2026: the whole role). The app's database
 * user must have exactly APP_ROLE: find and insert only on append-only
 * collections, no remove where the app never removes, and every action the
 * app needs. It warns, never stops the API, and the warnings name
 * collections and actions only: no user, host or connection string.
 */
class DbPrivileges {
  // The collections of every model guarded by the append-only plugin.
  public appendOnlyCollections(): string[] {
    return mongoose
      .modelNames()
      .map((name) => mongoose.model(name))
      .filter((model) => appendOnlySchemas.has(model.schema))
      .map((model) => model.collection.collectionName)
      .sort();
  }

  // Every collection of every model.
  public modelCollections(): string[] {
    return [...new Set(mongoose.modelNames().map((name) => mongoose.model(name).collection.collectionName))].sort();
  }

  private grants(privilege: IPrivilege, database: string, collection: string, action: DbAction) {
    const { resource } = privilege;
    if (!privilege.actions.some((granted) => granted === action || granted === DbAction.AnyAction)) return false;
    if (resource.anyResource) return true;
    if (resource.cluster) return false;
    const dbMatches = resource.db === "" || resource.db === database;
    const collectionMatches = resource.collection === "" || resource.collection === collection;
    return dbMatches && collectionMatches;
  }

  // What this connection may do on each collection, of the four role actions.
  // Without access control (no signed-in user) it may do everything.
  public allowed(status: IConnectionStatus, database: string, collections: string[]): Record<string, DbAction[]> {
    const signedIn = (status.authInfo?.authenticatedUsers ?? []).length > 0;
    const privileges = status.authInfo?.authenticatedUserPrivileges ?? [];
    return Object.fromEntries(
      collections.map((collection) => [
        collection,
        ROLE_ACTIONS.filter((action) => !signedIn || privileges.some((privilege) => this.grants(privilege, database, collection, action))),
      ])
    );
  }

  // The append-only collections this connection could delete from.
  public removable(status: IConnectionStatus, database: string, collections: string[]): string[] {
    const allowed = this.allowed(status, database, collections);
    return collections.filter((collection) => allowed[collection].includes(DbAction.Remove));
  }

  public warning(removable: string[], accessControl: boolean): string | null {
    if (removable.length === 0) return null;
    const why = accessControl ? "The app's database user can delete" : "The database has no access control, so anyone connected can delete";
    return `Database privileges: ${why} from append-only collections (${removable.join(", ")}). The app user must have only find and insert there (RUNBOOK.md §8 and §8a).`;
  }

  // Against APP_ROLE: what the user lacks (the app will fail there) and
  // what it has beyond the role, as "collection: action, action". Remove on
  // an append-only collection has its own warning, so it isn't repeated.
  public differences(allowed: Record<string, DbAction[]>, appendOnly: string[] = []) {
    const missing: string[] = [];
    const extra: string[] = [];
    for (const [collection, needed] of Object.entries(APP_ROLE)) {
      const has = allowed[collection] ?? [];
      const lacks = needed.filter((action) => !has.includes(action));
      const beyond = has.filter((action) => !needed.includes(action) && !(action === DbAction.Remove && appendOnly.includes(collection)));
      if (lacks.length) missing.push(`${collection}: ${lacks.join(", ")}`);
      if (beyond.length) extra.push(`${collection}: ${beyond.join(", ")}`);
    }
    return { missing, extra };
  }

  // Asks the database what the current user may do and logs a warning for
  // each way it differs from the app's role. Returns the warnings, joined.
  public async check(db: mongo.Db | undefined = mongoose.connection.db): Promise<string | null> {
    if (!db) return null;
    try {
      const status = (await db.command({ connectionStatus: 1, showPrivileges: true })) as IConnectionStatus;
      const accessControl = (status.authInfo?.authenticatedUsers ?? []).length > 0;
      const collections = [...new Set([...this.modelCollections(), ...Object.keys(APP_ROLE)])];
      const allowed = this.allowed(status, db.databaseName, collections);
      const warnings = [this.warning(this.removable(status, db.databaseName, this.appendOnlyCollections()), accessControl)];
      if (accessControl) {
        const { missing, extra } = this.differences(allowed, this.appendOnlyCollections());
        if (missing.length) warnings.push(`Database privileges: The app's database user is missing actions the app needs (${missing.join("; ")}). Add them to its role (${DOC}).`);
        if (extra.length) warnings.push(`Database privileges: The app's database user has more than it needs (${extra.join("; ")}). Remove them from its role (${DOC}).`);
      }
      const found = warnings.filter((warning): warning is string => Boolean(warning));
      for (const warning of found) Logging.warn(warning);
      return found.length ? found.join("\n") : null;
    } catch (error) {
      Logging.warn(`Database privileges: could not be checked (${(error as Error).message}).`);
      return null;
    }
  }
}

export const dbPrivileges = new DbPrivileges();
