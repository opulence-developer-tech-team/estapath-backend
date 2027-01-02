**File:** `estapath-backend/docs/architecture/12-atlas-least-privilege.md`

# 12. Database users with least privilege (test account = production)

14 December 2026. The owner's decision: **the test Atlas account must have the same permissions as production**, so the short Atlas check in Part E tests them. Production (Phase 8) uses exactly this setup, with the database `estapath` in place of `estapath-test`.

This document is the plan. Claude does not change Atlas or open `.env`. The owner applies it, then puts the new connection strings in `.env`.

## 1. Three users, three variables

| User | Role | Variable | Used by |
| --- | --- | --- | --- |
| `estapath_app` | custom role `estapathApp` (§2) | `MONGODB_URI` | the API, the worker, the demo seed |
| `estapath_migrate` | custom role `estapathMigrate` (§3) | `MIGRATION_MONGODB_URI` | `npm run db:sync-indexes` and `npm run db:migrate`, before the API starts |
| `estapath` | built-in `readWrite@estapath-test` (§4) | `WALKTHROUGH_RESET_MONGODB_URI` | `npm run walkthrough:reset` only, **test account only** |

Production has only the first two. Production start-up refuses to run if `WALKTHROUGH_RESET_MONGODB_URI` is present at all (RUNBOOK §8).

Each user is restricted to its one cluster. No user has a built-in role such as `readWriteAnyDatabase`, `readWrite` (except the reset user), `dbAdmin` or `atlasAdmin`.

## 2. The app's role: `estapathApp`

The table lives in the code, `src/config/appRole.ts` (`APP_ROLE`). The tests check two things:
- every model's collection is in it;
- the collections with `remove` are exactly the ones the app removes from.

`npm run db:print-roles` prints it for Atlas (§5). Nothing is granted database-wide.

| Collections | Actions | Why |
| --- | --- | --- |
| `auditevents`, `buyerattributions`, `linkclicks`, `payments`, `paymentevents`, `ledgerentries`, `instalments`, `scheduleversions`, `airuns`, `aispendalerts`, `estateshares`, `estatepagevisits`, `issuedreceipts` (13) | `find`, `insert` | History and money: written once, never changed or removed |
| `platformadmins`, `supportaccessgrants`, `estates`, `units`, `paymentplans`, `propertyinfoversions`, `estatephotos`, `buyers`, `buyercontacts`, `campaigns`, `trackedlinks`, `inspections`, `sales`, `saleaccounts`, `paymentstates`, `paymentparties`, `storedfiles`, `aisuggestions`, `importbatches`, `chatimports`, `metricbaselines`, `issuedreceiptparties`, `inspectiondays`, `buyerremovals`, `timelineevents`, `googlesignins` (26) | `find`, `insert`, `update` | Changed in place (soft delete, version-locked caches, decisions), **never removed** |
| `organizations`, `users`, `invitations` | `find`, `insert`, `update`, `remove` | An unverified sign-up taken over, or cleaned up after 7 days |
| `sessions` | `find`, `insert`, `update`, `remove` | Signing out ends sessions |
| `auththrottles` | `find`, `insert`, `update`, `remove` | A good sign-in clears its throttle |
| `idempotencyrecords`, `publicidempotencyrecords` | `find`, `insert`, `update`, `remove` | A failed request's key is removed so it can be sent again |
| `importrows` | `find`, `insert`, `update`, `remove` | An import's rows are read again from the file |

Changes from RUNBOOK §8 as it stood:
- **Remove is taken away** from 11 collections the app never removes from: `platformadmins`, `supportaccessgrants`, `estates`, `units`, `paymentplans`, `propertyinfoversions`, `buyers`, `buyercontacts`, `campaigns`, `trackedlinks`, `inspections`.
- **Added:** the collections from Phase 5b and A1: `importbatches`, `importrows`, `publicidempotencyrecords`.
- **Added in 5d (24 December 2026):** `chatimports` (`find`, `insert`, `update`; never removed: a removed import is marked, 13 §4.8). The owner added it to `estapathApp` on the test project on 24 December 2026, checked in the Atlas Custom Roles page; the Atlas check that day started with `DB_PRIVILEGE_CHECK=true` and logged no `Database privileges:` line. Imported messages go into `timelineevents` (`find`, `insert`, already there).
- **Added in Phase 7 (27 December 2026):** `metricbaselines` (`find`, `insert`, `update`; never removed: a figure is corrected or emptied, 16 §9). The owner added it to `estapathApp` on the test project on 27 December 2026 (42 / 42 / 29 / 8), and synced its index with `npm run db:sync-indexes`; nothing was dropped.
- **Added in Phase 7b (28 December 2026):** `issuedreceipts` (`find`, `insert`: a receipt never changes), `issuedreceiptparties` (`find`, `insert`, `update`: a name can be overwritten on request) and `inspectiondays` (`find`, `insert`, `update`; a day is cancelled, never removed). The totals become **45 / 45 / 31 / 8** (17 §C2). 11 new indexes, built with `npm run db:sync-indexes`. The owner did both on the test project on 28 December 2026; nothing was dropped. The Atlas check of 29 December ran with `DB_PRIVILEGE_CHECK=true` and logged no `Database privileges:` line and no permission error.
- **Added in Phase 8.1 (1 January 2027).** New: `buyerremovals` (`find`, `insert`, `update`; never removed). Changed: `timelineevents` also gets `update`, because a timeline's words about a removed buyer are overwritten (18 §E7); the model refuses every other change to it. The totals become **46 / 46 / 33 / 8**. Twelve new indexes, built with `npm run db:sync-indexes`: seven of Part 8.1, and five of the timeline that the command had left out since 24 December 2026 (18 §H). The role needs nothing more for them. The owner did both on the test project on 1 January 2027: 12 built, 0 dropped. The Atlas check that day ran with `DB_PRIVILEGE_CHECK=true` and logged no `Database privileges:` line and no permission error.
- **Added in Part 8.2 (1 January 2027), for the owner to do on the test project.** New: `googlesignins` (`find`, `insert`, `update`; never removed: MongoDB clears it by itself). The totals become **47 / 47 / 34 / 8**. Four new indexes, built with `npm run db:sync-indexes`: 156 declared become 160. Until both are done, leave the Google settings out there; then the button doesn't show and nothing else needs them.
- **Phase 6 (26 December 2026): no change to the role.** It has no new collection, and every write it makes (`buyers` update; `aisuggestions` insert and update; `timelineevents` insert, never an update) is already in `estapathApp`. Its three new indexes are built by `estapath_migrate`, through `npm run db:sync-indexes` (15 §11.1).

Expiring records need no `remove` right. These are sessions, keys, throttles, AI runs, page visits and purged import rows. MongoDB's own TTL monitor removes them, not the app's user.

### The start-up check

The API asks MongoDB, at start-up, what its user may do. It logs one warning line for each way the user differs from this table. The check is on in development and with `DB_PRIVILEGE_CHECK=true`.

| Warning | Meaning |
| --- | --- |
| `…can delete from append-only collections (…)` | `remove` on history |
| `…is missing actions the app needs (buyers: update; …)` | The app will fail there |
| `…has more than it needs (estates: remove; …)` | Wider than the role |

The warnings name collections and actions only: no user, host or connection string. They never stop the API.

## 3. The migration role: `estapathMigrate`

This role builds collections and indexes, and runs data migrations, as RUNBOOK §8 describes. It covers the whole of the app's database, and only these actions:

`find`, `insert`, `update`, `remove`, `listCollections`, `createCollection`, `collMod`, `listIndexes`, `createIndex`, `dropIndex`

It has no `dropCollection`, `dropDatabase`, user or role management, or cluster actions.

The four data actions are needed for two reasons:
- migrations change data;
- migrate-mongo records each migration in `migrations_changelog`.

This replaces the previous `readWrite` + `dbAdmin`, which also allowed dropping collections.

## 4. The walkthrough reset's user: `estapath` (test account only)

- **Role:** built-in `readWrite@estapath-test` only. It removes the QA records that walkthroughs leave behind, including in append-only collections, so it needs more than the app user.
- **Cluster:** restricted to the test cluster.
- **Never in production:** this user does not exist there.
- **The code's guards are unchanged:**
  - the database must be exactly `estapath-test`;
  - `NODE_ENV` must not be `production`;
  - the variable must differ from `MONGODB_URI`.

## 5. Steps in Atlas (test project)

Atlas → the test project → **Security → Database Access**.

First run `npm run db:print-roles` in `estapath-backend`. It prints, for database `estapath-test`:
- each action with its collections;
- the Atlas CLI `--privilege` values for both roles.

It reads nothing from `.env` and connects to nothing.

**Step 1. Create the app role.**
1. Open **Custom Roles → Add New Custom Role**.
2. Name it `estapathApp`.
3. Under **Collection Actions**, add each action with its collections, all on database `estapath-test`, exactly as printed:
   - **find:** all 47 collections;
   - **insert:** all 47;
   - **update:** the 34 printed;
   - **remove:** the 8 printed.
4. Leave **Database Actions and Roles** and **Global Actions and Roles** empty. Do not leave a collection field empty: an empty field means the whole database.
5. Save.

As an alternative to the form, use the Atlas CLI:

```
atlas customDbRoles create estapathApp --privilege "<the app line printed>" --projectId <test project id>
```

**Step 2. Create the migration role.**
1. Open **Add New Custom Role** again and name it `estapathMigrate`.
2. Under **Database Actions and Roles**, add these ten actions on database `estapath-test`: `find`, `insert`, `update`, `remove`, `listCollections`, `createCollection`, `collMod`, `listIndexes`, `createIndex`, `dropIndex`.
3. Save.

The CLI alternative: `atlas customDbRoles create estapathMigrate --privilege "<the migration line printed>" --projectId <id>`.

**Step 3. Set up the three users.** Open **Database Users**. For each user, choose **Add New Database User** or **Edit**, with password authentication and a generated password:
1. `estapath_app`:
   1. In the custom roles, select only `estapathApp`.
   2. Remove every built-in role, including `readWriteAnyDatabase`.
2. `estapath_migrate`:
   1. In the custom roles, select only `estapathMigrate`.
   2. Remove every built-in role.
3. `estapath`:
   1. Choose **Specific Privileges** and add `readWrite` on database `estapath-test`.
   2. Remove every other role, including `readWriteAnyDatabase`.
4. For all three, under **Restrict Access to Specific Clusters**, choose the test cluster only.

**Step 4. Delete the old users.** Delete any other user with `readWriteAnyDatabase` or wider rights that the project no longer needs, after `.env` stops using it.

**Step 5. Network Access.** Keep only your current IP address. Do not allow `0.0.0.0/0`.

**Step 6. Update `.env`.** Put in the three connection strings, each ending in `/estapath-test`:
- `MONGODB_URI` with `estapath_app`;
- `MIGRATION_MONGODB_URI` with `estapath_migrate`;
- `WALKTHROUGH_RESET_MONGODB_URI` with `estapath`.

Atlas may take a minute to apply a role change.

## 6. Checklist

In Atlas:
- [ ] `estapathApp` has exactly the rows printed by `npm run db:print-roles`:
  - [ ] find 47, insert 47, update 34, remove 8;
  - [ ] no database-wide or global action;
  - [ ] no empty collection field.
- [ ] `estapathMigrate` has the ten database actions on `estapath-test` and nothing else.
- [ ] `estapath_app` has only `estapathApp`.
- [ ] `estapath_migrate` has only `estapathMigrate`.
- [ ] `estapath` has only `readWrite@estapath-test`.
- [ ] All three users are restricted to the test cluster.
- [ ] No user in the project has `readWriteAnyDatabase` (or wider) unless you use it to administer the project yourself.
- [ ] Network Access has no `0.0.0.0/0`.

In `.env` (you check; Claude never opens it):
- [ ] `MONGODB_URI` uses `estapath_app`.
- [ ] `MIGRATION_MONGODB_URI` uses `estapath_migrate`.
- [ ] `WALKTHROUGH_RESET_MONGODB_URI` uses `estapath`.
- [ ] All three end in `/estapath-test`.

Proof, in the Part E Atlas check (Claude runs these once you say it is applied):
- [ ] The index sync runs as `estapath_migrate` without errors.
- [ ] The API's start-up log has no `Database privileges:` line.
- [ ] The Atlas check passes with the start-up check on. Any `not authorized` error is reported with its collection and action.

## 7. Production (Phase 8)

Phase 8 uses exactly this setup on the production project:
- the same two roles, created with `npm run db:print-roles -- estapath`;
- the same two users;
- each restricted to the production cluster;
- no reset user;
- network access only from the hosts that run the API and the worker.

Each phase that adds a collection also does three things:
- adds the collection to `APP_ROLE`, or the tests fail;
- updates both projects' `estapathApp` role;
- notes it in RUNBOOK §8.

## 8. Production Atlas checklist

Read this before any Phase 8 or launch work (14 December 2026, the owner's order). Every box must be ticked before real customers' data goes in.

**The account and the cluster**
- [ ] A separate MongoDB Atlas account just for Estapath production, not the test account and not one shared with other projects.
- [ ] Two-factor sign-in turned on for that account.
- [ ] Backups turned on for the production cluster.
- [ ] The cluster in the same region as the server: every request makes several database round trips, so distance multiplies.

**The two roles, generated, never clicked in by hand**
- [ ] Generate both custom roles, `estapathApp` and `estapathMigrate`, from `src/config/appRole.ts` with the production database name instead of `estapath-test`:

  ```bash
  npm run db:print-roles -- estapath
  ```

- [ ] Save its two `--privilege` lines into a file of Atlas CLI commands (`atlas customDbRoles create estapathApp --privilege "…"` and the same for `estapathMigrate`, with the production project id), and apply that file with the Atlas CLI. Don't tick collections in the Atlas web screens.
- [ ] After applying, the roles in Atlas match the printed lines exactly (§6).

**Exactly two users**
- [ ] `estapath_app`, with `estapathApp` only, used in `MONGODB_URI`.
- [ ] `estapath_migrate`, with `estapathMigrate` only, used in `MIGRATION_MONGODB_URI`.
- [ ] Both restricted to the production cluster.
- [ ] No walkthrough reset user (`estapath`, §4), and no user with a built-in "any database" role (`readWriteAnyDatabase`, `atlasAdmin` and the like).

**Network access**
- [ ] The server's IP only (the hosts that run the API and the worker). Never a laptop's IP, and never `0.0.0.0/0`.

**Passwords**
- [ ] The owner creates both passwords.
- [ ] They go only into the hosting provider's secret settings. They are never stored on a laptop, in `.env`, in chat or in the repo.

**The reset variable**
- [ ] `WALKTHROUGH_RESET_MONGODB_URI` is never set in production. The server already refuses to start if it is present at all (RUNBOOK §8).

**Before go-live**
- [ ] Start the production API with `DB_PRIVILEGE_CHECK=true` and confirm the start-up role check passes: no `Database privileges:` line in the start-up log.

### Hosting plan (owner's decision, 14 December 2026)

**Production stays on MongoDB Atlas.** The least-privilege design needs custom roles (`estapathApp`, `estapathMigrate`). DigitalOcean Managed MongoDB offers only three fixed roles (Admin, Read/Write and Read-Only), which can't keep the app user to find and insert on the history collections.

**The tier grows in stages:**

| Stage | Atlas tier | Backups |
| --- | --- | --- |
| Building and testing | Free | none needed (no real customer data) |
| From the day the first paying developer signs up, before any real customer data goes in | Flex | daily backups |
| Once several developers are paying | M10 | point-in-time restore |

**A nightly backup copy kept outside Atlas**, so a problem with the Atlas account itself can't take the only copy with it.

**The region:** the cluster's region must be the API server's region, and must offer the chosen tier. Both are chosen in Phase 8.
