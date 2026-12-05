import mongoose, { mongo } from "mongoose";
// Every model, so the check covers collections no route has loaded yet.
import "../scripts/entities";
import { appendOnlySchemas } from "../plugins/appendOnly";
import Logging from "../utils/loggin";
import { IConnectionStatus, IPrivilege } from "./interface";

const REMOVE_ACTIONS = ["remove", "anyAction"];

/**
 * Start-up check (P4, RUNBOOK.md §8 and §8a): the app's database user must
 * only find and insert on append-only collections. The models refuse every
 * delete already; this tells you when the database itself would not.
 * It warns, never stops the API, and the warning names collections only:
 * no user, host or connection string.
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

  private covers(privilege: IPrivilege, database: string, collection: string) {
    const { resource } = privilege;
    if (!privilege.actions.some((action) => REMOVE_ACTIONS.includes(action))) return false;
    if (resource.anyResource) return true;
    if (resource.cluster) return false;
    const dbMatches = resource.db === "" || resource.db === database;
    const collectionMatches = resource.collection === "" || resource.collection === collection;
    return dbMatches && collectionMatches;
  }

  // The collections this connection could delete from. Without access
  // control (no signed-in user) every collection can be.
  public removable(status: IConnectionStatus, database: string, collections: string[]): string[] {
    const users = status.authInfo?.authenticatedUsers ?? [];
    if (users.length === 0) return collections;
    const privileges = status.authInfo?.authenticatedUserPrivileges ?? [];
    return collections.filter((collection) => privileges.some((privilege) => this.covers(privilege, database, collection)));
  }

  public warning(removable: string[], accessControl: boolean): string | null {
    if (removable.length === 0) return null;
    const why = accessControl ? "The app's database user can delete" : "The database has no access control, so anyone connected can delete";
    return `Database privileges: ${why} from append-only collections (${removable.join(", ")}). The app user must have only find and insert there (RUNBOOK.md §8 and §8a).`;
  }

  // Asks the database what the current user may do; logs a warning when
  // it can remove from an append-only collection. Returns the warning.
  public async check(db: mongo.Db | undefined = mongoose.connection.db): Promise<string | null> {
    if (!db) return null;
    try {
      const status = (await db.command({ connectionStatus: 1, showPrivileges: true })) as IConnectionStatus;
      const accessControl = (status.authInfo?.authenticatedUsers ?? []).length > 0;
      const warning = this.warning(this.removable(status, db.databaseName, this.appendOnlyCollections()), accessControl);
      if (warning) Logging.warn(warning);
      return warning;
    } catch (error) {
      Logging.warn(`Database privileges: could not be checked (${(error as Error).message}).`);
      return null;
    }
  }
}

export const dbPrivileges = new DbPrivileges();
