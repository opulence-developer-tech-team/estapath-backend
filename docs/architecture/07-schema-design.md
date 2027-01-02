**File: `docs/architecture/07-schema-design.md`**

# 07 — Complete Mongoose schema design

Naming follows onaaga: PascalCase singular models, camelCase fields, references end in `Id` with `ref`, enums as `Object.values(Enum)` with snake_case values, `{ timestamps: true }` (append-only models: `{ timestamps: { createdAt: true, updatedAt: false } }`).

## 0. Which collections are built when (mandatory question c)

The whole design is fixed now; each phase creates only its own models, and later fields or indexes arrive through `migrate-mongo` scripts.

| Phase | Collections created | Fields added to earlier collections (by migration) |
| --- | --- | --- |
| **1 Foundation** | `Organization`, `User`, `Session`, `Invitation`, `PlatformAdmin`, `SupportAccessGrant`, `AuditEvent` (platform-level with its own scope rule) | — |
| 2 Estates & property info | `Estate`, `Unit`, `PaymentPlan`, `PropertyInfoVersion` | — |
| 3 Buyers & pipeline | `Buyer`, `BuyerContact`, `BuyerAttribution`, `Campaign`, `TrackedLink`, `LinkClick`, `TimelineEvent` (kinds `internal_note`, `system_event`, `call` manual), `Inspection`, `Counter` | — |
| 4 Sales & payments | `Sale`, `ScheduleVersion`, `Instalment`, `SaleAccount`, `Payment`, `PaymentParty`, `PaymentEvent`, `PaymentState`, `LedgerEntry`, `StoredFile`, `IdempotencyRecord` | `Organization.currencyLockedAt`; `Unit.currentSaleId` |
| 5a AI foundation | `AiSuggestion`, `AiRun`, `AiSpendAlert` | `Organization.ai { plan, monthlyAllowanceMicroUsd }`; `Estate.ai { enabled, changedBy, changedAt }`; `PropertyInfoVersion.content.included`, `.extraFees`, `.noExtraFees`, `faqs[].key` (all defaulted, no migration needed) |
| 10 Dec: estate photos and page | `EstatePhoto`, `EstateShare`, `EstatePageVisit` | `Estate.page { published, slug, searchEngines, changedBy, changedAt }`; `PropertyInfoVersion.content.photos`, `.videos`; `Organization.settings.salesPhone`; `Campaign.destinationChannel` `estate_page` (all defaulted, no migration needed) |
| 5b AI import | `ImportBatch`, `ImportRow` (design: 09-import-design.md) | `importBatchId`, `importRef` on `Buyer`, `Unit`, `Sale`, `Payment` |
| 5c Receipts | — (uses `Payment`, `StoredFile`, `AiSuggestion`) | — |
| 5d Chat AI and inspection notes | `ChatImport`; `TimelineEvent` kind `imported_message` | `Buyer.aiSummary`, `Buyer.optedOutBy`; `AiSuggestion.chat`, `.editedChat`, `.inspection`, `.editedInspection`; `Inspection.outcome.repNote` (all optional, no migration needed) |
| 6 Daily list | `TimelineEvent` kind `conversation_message` (outbound, `logged_by_rep`) | `Buyer.nextActionSetAt`, `.nextActionMoves`, `.openMessages`, `.messageDrafts`; `AiSuggestion.draft`; `TimelineEvent` event `message_marked_not_sent`, `purpose` on a call. The list itself is worked out live and kept nowhere |
| 7 Dashboard | `MetricBaseline` | — |
| 7b Receipts and group days | `IssuedReceipt`, `IssuedReceiptParty`, `InspectionDay` | `Inspection.inspectionDayId`, `.isOnDay`, `.guests`, `.arrivedUnbooked`, `.mark`; `TimelineEvent.issuedReceiptId`, `.inspectionDayId`, `.dayVersion`; `Organization.settings.address`, `.registrationNumber`, `.logoFileId` |
| 8.1 Ready for real companies | `BuyerRemoval` | `Buyer.removedAt`; `ImportBatch.filesPurgedAt`, `.namesPurgedAt`; `StoredFile.buyerRemovedAt` (all optional, no migration needed) |
| 8.2 A new company's first hour | `GoogleSignIn` (platform-level, expires by itself) | `Organization.setup`; `User.googleSub`, `.googleEmail`, `.googleJoinedAt`, `.signUpBrowserHash`, `.signUpAgain`, `.accountNoticeSentAt`, `.tourWaiting`, `.checklistHiddenAt`; `User.passwordHash` no longer required (all optional, no migration needed) |
| 9 WhatsApp & Meta Lead Ads | `ChannelConnection`, `LeadSourceConnection`, `WebhookEvent`, `MessageTemplate`, `OutboundMessage`, `MessageRate`, `MessageCostEntry`, `ConsentEvent`; `TimelineEvent` kind `lead_submission` | `BuyerContact.lastInboundAt` |
| 10 Mode B | `Handover`, `QualificationRuleSet` | `Estate.modeB`, `Campaign.modeB`, `Buyer.qualification` |
| 11 More channels | `ContactMergeSuggestion`, `BuyerMerge` | `Buyer.mergedIntoBuyerId`, `Buyer.mergedBuyerIds` |
| 12 Lead forms & calls | `TelephonyNumber` | `TimelineEvent` call fields for telephony |

## 1. Shared rules

**Plugins (`src/plugins/`)**

| Plugin | Applied to | Behaviour |
| --- | --- | --- |
| `tenant` | Every collection except platform-level ones (marked **platform** below) | Adds `organizationId: ObjectId, ref Organization, required, immutable` and enforces the organisation from the **request context** (below). Details in §1a |
| `appendOnly` | `Payment`, `PaymentEvent`, `LedgerEntry`, `ScheduleVersion`, `Instalment`, `AuditEvent`, `BuyerAttribution`, `ConsentEvent`, `MessageCostEntry`, `AiRun`, `BuyerMerge`, `EstateShare`, `EstatePageVisit`, `IssuedReceipt` (7b) (5a: `AiSpendAlert` is only ever inserted, and the app role gets `find` + `insert` on it too) | Every update/delete/replace hook throws; `save()` on an existing document throws. Production DB user gets `find` + `insert` only on these collections |
| `softDelete` | `Estate`, `Unit`, `PaymentPlan`, `Buyer`, `Campaign`, `Inspection`, `Sale` (only if it has no ledger entries) | `isDeleted: Boolean (default false)`, `deletedAt`, `deletedBy`; default filter `isDeleted: false`; partial unique indexes use `isDeleted: false` |

### 1a. Tenant isolation: request context, the plugin, and its limits

**Decision (correction 1): the plugin reads `organizationId` from an `AsyncLocalStorage` request context and adds it automatically.** Chosen over "always pass `match: { organizationId }` to populate" because it also covers populate, nested populate and every query a developer forgets, with one rule instead of many call-site rules.

- `src/utils/requestContext.ts` holds `{ organizationId?, actorType, actorId?, requestId, scope: "organization" | "platform", unscoped? }`. `authMiddleware` sets it for every authenticated organisation request; `runInOrganization(organizationId, fn)` sets it for sign-up (after the organisation is created), seed scripts, tests and background jobs.
- **Queries** (`find`, `findOne`, `findOneAndUpdate`, `findOneAndDelete`, `findOneAndReplace`, `countDocuments`, `estimatedDocumentCount` (forbidden on tenant models), `distinct`, `updateOne`, `updateMany`, `deleteOne`, `deleteMany`, `replaceOne`): the pre-hook adds `organizationId` = context organisation to the filter. If the filter already has an `organizationId` that differs → throw `TenantViolationError`. No context organisation and no allowed unscoped reason → throw.
- **populate()** runs `find({ _id: { $in: … } })` on the referenced model; that query goes through the same pre-hook, so it is scoped automatically. A test populates across two organisations and gets nothing from the other one.
- **aggregate**: the pre-hook prepends `{ $match: { organizationId } }` (or checks the first `$match` equals it). `$lookup`/`$graphLookup`/`$unionWith` into a tenant collection must use the pipeline form with `organizationId` matched; the hook walks the pipeline and throws otherwise.
- **Writes**: `save()`/`create()` set `organizationId` from the context when missing and throw when it differs. `insertMany` checks every document the same way. `bulkWrite` checks every operation: inserts as above, `updateOne`/`updateMany`/`replaceOne`/`deleteOne`/`deleteMany` filters get `organizationId` added.
- **Driver calls**: `Model.collection.*` and `mongoose.connection.db` bypass Mongoose hooks, so they are forbidden in `src/` (allowed only in `migrations/` and `src/plugins/` itself). A test (`tests/static/no-driver-calls.test.ts`) scans `src/` and fails if they appear.
- **Background jobs** (correction 3): every BullMQ job carries `organizationId` in its data. The worker wrapper loads the job's target record with an unscoped `job_target_check` lookup, verifies its `organizationId` equals the job's, then runs the handler inside `runInOrganization`. Mismatch → job fails without retry and an alert is logged. The test is added in the phase that introduces the first worker (Phase 1 has none; email is sent after commit, in-process).

**Allowed unscoped lookups** (correction 2). `{ unscoped: UnscopedReason.X }` in query options is the only bypass; the enum lives in `src/utils/enum.ts` and anything not in it throws. Each reason is used by exactly one service function and has its own test.

| `UnscopedReason` | Phase | Where | Query |
| --- | --- | --- | --- |
| `login_by_email` | 1 | `authService.login` | `User.findOne({ email })` |
| `email_uniqueness_check` | 1 | sign-up, invite, accept | `User.exists` or `findOne` by `{ email }` (Q13: email is globally unique) |
| `email_verification_lookup` | 1 | `authService.verifyEmail`, resend | `User.findOne({ email })` |
| `password_reset_lookup` | 1 | `authService.requestPasswordReset`, `resetPassword` | `User.findOne({ email })` |
| `invitation_acceptance` | 1 | `invitationService.accept`, `getByToken` | `Invitation.findOne({ tokenHash })` |
| `session_principal_load` | 1 | `authMiddleware` | `User.findById(session.principalId)` before the context exists |
| `platform_admin_listing` | 1 | platform admin routes only | cross-organisation counts (users per organisation) |
| `job_target_check` | first worker | worker wrapper | load the job's target record to verify its organisation |
| `tracked_link_redirect` | 3 | short-link redirect | `TrackedLink.findOne({ slug })` |
| `webhook_routing` | 9 | webhook processor | `ChannelConnection` / `LeadSourceConnection` by provider id |
| `scheduler_sweep` | 9 | reminder sweep | due instalments across organisations; each result is then processed inside `runInOrganization` |

Platform-level collections (`Organization`, `Session`, `PlatformAdmin`, `AuditEvent`, `WebhookEvent`, `MessageRate`) do not use the tenant plugin; their access rules are in each model's section.

**Unique names ignore letter case (review of P2-S1, 4 December 2026).** Every "unique name per scope" rule is enforced by a unique index built with the collation `{ locale: "en", strength: 2 }` (`CASE_INSENSITIVE` in `src/utils/collation.ts`), and the service's duplicate check queries with the same collation, so it agrees with the index. Two simultaneous requests ("Palm Estate" and "palm estate") cannot both succeed: the database refuses the second, and `duplicateAs409` turns that into the same 409 the check gives. Applies to estate names, unit labels per estate, payment plan names per estate and campaign reference codes.

**Field types**

- Money: `<name>Minor: Number`, validator `Number.isSafeInteger(v) && v >= 0`, always next to `currency: String` (ISO 4217, `/^[A-Z]{3}$/`, must equal the organisation's currency).
- Instants: `Date` (UTC). Calendar dates (due dates, sale date): `String` `YYYY-MM-DD`, interpreted in the organisation's time zone.
- Phones: `String` E.164 (`/^\+[1-9]\d{6,14}$/`), parsed with `libphonenumber-js` in services.
- Bounded arrays only, each with a `validate: maxLength` (limits noted below).

**Deletion policy legend**: *Never* (append-only or history), *Soft* (`softDelete`), *Deactivate* (status field), *TTL* (MongoDB TTL index), *Anonymise* (personal fields overwritten on a data-deletion request).

---

## 2. Phase 1 — foundational

### Organization — **platform** (it is the tenant)

| Field | Type | Rules |
| --- | --- | --- |
| name | String | required, trim, 2–120 |
| country | String | required, ISO 3166-1 alpha-2, must have a market config file |
| currency | String | required, ISO 4217; read-only once `currencyLockedAt` is set (P4) |
| timezone | String | required, valid IANA zone (`Intl.supportedValuesOf("timeZone")`) |
| locale | String | required, BCP 47 (`en-NG`) |
| status | enum `OrganizationStatus` | `active`, `suspended`; default `active` |
| createdVia | enum | `self_signup`, `platform_admin`, `seed` (demo data, never in production) |
| createdByPlatformAdminId | ObjectId → PlatformAdmin | optional |
| settings.salesPhoneE164 | String | optional, E.164 |
| settings.quietHours | `{ start: "HH:mm", end: "HH:mm" }` | optional override of market default |
| settings.requireReminderApproval | Boolean | default false |
| settings.requireDifferentVerifier | Boolean | default false (Q22) |
| settings.leadAssignment | enum | `campaign_then_round_robin` (default), `owner_only` |
| settings.hiddenSources | [enum BuyerSource] | max 15 |
| currencyLockedAt | Date | (P4) set once, at the first sale |
| setup | { startedAt, skipped[], finishedAt } | A new company's first hour (19 §G1). Only on companies made since Part 8.2; an older one has none at all |
| suspendedAt, suspendedReason | Date, String | |
| teamVersion | Number | default 0; the team lock. Every team change (role, deactivation, invitation acceptance) increments it first inside its transaction, so two concurrent changes conflict and one retries; the "at least one active Owner/Admin" rule cannot be raced |

Indexes: `{ status: 1, createdAt: -1 }` (platform list). Deletion: *Deactivate* (suspend).

### User

| Field | Type | Rules |
| --- | --- | --- |
| organizationId | ObjectId → Organization | tenant |
| firstName, lastName | String | required, trim, 1–60 |
| email | String | required, lowercase, trim, valid email, **unique** (Q13) |
| phoneE164 | String | optional |
| passwordHash | String | bcrypt, 12 rounds, `select: false`. Not required since Part 8.2: a person who came by Google has none until they set one (19 §D6) |
| role | enum `Role` | `owner_admin`, `sales_rep` |
| permissions | [enum `Permission`] | `record_payments`, `verify_payments`, `export_data`; max 10; ignored for `owner_admin` (has all) |
| status | enum `UserStatus` | `pending_verification`, `active`, `deactivated` |
| emailVerified | Boolean | default false |
| emailVerificationOtpHash, emailVerificationOtpExpiration, emailVerificationAttempts | String, Date, Number | `select: false` |
| signUpBrowserHash | String | `select: false`. Fingerprint of the cookie of the browser that signed up (19 §D9) |
| signUpAgain | { passwordHash, browserHash, at } | `select: false`. A sign-up with an email that had this account: opens nothing, gone after 7 days (19 §D9) |
| accountNoticeSentAt | Date | The last email that told the owner so; one in 30 seconds |
| googleSub, googleEmail, googleJoinedAt | String, String, Date | The Google account joined (19 §D). `googleSub` is `select: false`, unique where there is one |
| tourWaiting | Boolean | An invited sales rep who hasn't seen the tour of Today (19 §C). Set when the invitation is accepted, cleared by finishing or skipping. Sent only to that rep |
| checklistHiddenAt | Date | This person hid the checklist on Home (19 §B). Each person's own |
| passwordResetOtpHash, passwordResetOtpExpiration, passwordResetAttempts | String, Date, Number | `select: false` |
| lastOtpSentAt | Date | 30 s cooldown |
| lastLoginAt | Date | |
| invitedBy | ObjectId → User | optional |
| deactivatedAt, deactivatedBy | Date, ObjectId → User | |

Indexes: `{ email: 1 }` unique; `{ organizationId: 1, status: 1, role: 1 }` (team list, round-robin). Rules in service: at least one active `owner_admin` per organisation. Deletion: *Deactivate*; *Anonymise* on request.

### Session — **platform** (also holds platform-admin sessions)

| Field | Type | Rules |
| --- | --- | --- |
| principalType | enum | `user`, `platform_admin` |
| principalId | ObjectId | `refPath: principalType` model map |
| organizationId | ObjectId → Organization | required when `principalType = user` |
| refreshTokenHash | String | SHA-256, required |
| previousRefreshTokenHash | String | for reuse detection |
| rotatedAt | Date | last rotation; the old token presented within 30 s is a second tab (409, retry), after that it is theft (revoke) |
| userAgent | String | max 300 |
| ipHash | String | SHA-256 of IP + secret |
| lastUsedAt | Date | |
| expiresAt | Date | required, TTL `expires: 0` |
| revokedAt, revokedReason | Date, enum `logout`, `logout_all`, `reuse_detected`, `user_deactivated`, `password_reset`, `google_taken_off` | |

Indexes: `{ refreshTokenHash: 1 }` unique; `{ previousRefreshTokenHash: 1 }` sparse; `{ principalId: 1, revokedAt: 1 }`; TTL on `expiresAt`. Deletion: *TTL*.

### GoogleSignIn — **platform**, expires by itself (Part 8.2)

One trip to Google and back. It exists before any organisation is known. Fields and reasons: 19 §D2 and §G1.
- It holds the handle's fingerprint, `state`, `nonce`, the PKCE secret, what it is for and the page asked for; after the return, the proved Google account while the person finishes. The page is sent only what it must show.
- Gone after 10 minutes, or 30 while the person is finishing. Indexes: `{ handleHash }` unique, `{ expiresAt }` TTL.

### Invitation

| Field | Type | Rules |
| --- | --- | --- |
| organizationId | | tenant |
| email | String | required, lowercase |
| firstName | String | optional, shown on the accept page |
| role, permissions | as User | |
| tokenHash | String | SHA-256, required |
| status | enum | `pending`, `accepted`, `revoked` |
| expiresAt | Date | required (7 days) |
| invitedBy | ObjectId → User | required unless `invitedByPlatformAdminId` is set |
| invitedByPlatformAdminId | ObjectId → PlatformAdmin | set when a platform admin creates the organisation and invites its owner |
| acceptedAt, acceptedUserId | Date, ObjectId → User | |
| revokedAt, revokedBy | | |

Rule (correction 9): inviting an email that already has a finished account, in any organisation, is refused with 409 "This email already has an Estapath account" (`email_uniqueness_check`). A sign-up nobody finished is no account: it can be invited, and accepting removes it (19 §D9). Accepting re-checks it inside the transaction (the unique index on `User.email` is the final guard).

Indexes: `{ tokenHash: 1 }` unique; `{ organizationId: 1, email: 1 }` unique partial `{ status: "pending" }`; `{ organizationId: 1, status: 1, createdAt: -1 }`. Deletion: *Never* (status).

### PlatformAdmin — **platform**

`email` (unique, lowercase), `firstName`, `lastName`, `passwordHash`, `role` (`super_admin`, `support`), `status` (`active`, `deactivated`), OTP fields as User, `lastLoginAt`. Index `{ email: 1 }` unique. Deletion: *Deactivate*.

Who may change what (the owner, 27 December 2026): **`support` looks and changes nothing.** Only `super_admin` may create, suspend or reactivate an organisation, or change its AI allowance. `support` keeps the organisation list, the health page, the platform activity log, its own grants, and the team view under a grant. One guard on the whole platform router (`middleware/require_super_admin.ts`) refuses every route that isn't a read, so a route added later is refused to `support` until it is listed there. `tests/api/platformAdmin.test.ts` goes through every such route.

### SupportAccessGrant

| Field | Type | Rules |
| --- | --- | --- |
| organizationId | | tenant |
| platformAdminId | ObjectId → PlatformAdmin | **required** (Q17: a grant names one platform admin; no "any support staff" grants) |
| scope | enum | `read_only` |
| reason | String | required, max 500 |
| grantedBy | ObjectId → User | required, must be `owner_admin` |
| expiresAt | Date | required; default 72 hours, maximum 30 days |
| revokedAt, revokedBy | | |

Indexes: `{ organizationId: 1, expiresAt: -1 }`; `{ platformAdminId: 1, expiresAt: -1 }`. A support request runs in `runInOrganization(grant.organizationId)` with read-only enforcement (writes throw) and writes an `AuditEvent` (`support_access.request`) per request. Deletion: *Never*.

### AuditEvent — **platform-level**, append-only, with its own scope rule (correction 4)

| Field | Type | Rules |
| --- | --- | --- |
| organizationId | ObjectId → Organization | required when `scope = organization`; absent when `scope = platform`. Not the tenant plugin: the model has its own `auditScope` plugin |
| scope | enum | `organization`, `platform` |
| actorType | enum | `user`, `ai`, `system`, `platform_admin` |
| actorId | ObjectId | optional for `system` |
| entity | enum `AuditEntity` | `organization`, `user`, `invitation`, `session`, `estate`, `unit`, `payment_plan`, `property_info`, `buyer`, `campaign`, `inspection`, `sale`, `payment`, `ledger`, `ai_suggestion`, `message`, `channel`, … |
| entityId | ObjectId | required |
| action | String | `entity.verb` (e.g. `payment.verification_confirmed`), max 80 |
| details | Mixed | small JSON, no secrets, personal data minimised, max 8 KB |
| requestId | String | correlates with logs |
| aiRunId | ObjectId → AiRun | for AI actions (P5) |
| createdAt | Date | |

Access rule (`auditScope` plugin): a query must have either `organizationId` (equal to the context organisation; organisation routes) or `scope: "platform"` with a platform-admin context (platform routes only). Anything else throws. Validator: `scope = organization` ⇔ `organizationId` present. A platform action on an organisation (suspend, support-access use) is written with `scope: "organization"` and that organisation's id, so the organisation sees it. Tests: an organisation user cannot read platform events or another organisation's events; a platform admin reads platform events only through platform routes.

Indexes: `{ organizationId: 1, createdAt: -1 }`; `{ organizationId: 1, entity: 1, entityId: 1, createdAt: -1 }`; `{ organizationId: 1, actorId: 1, createdAt: -1 }`; `{ scope: 1, createdAt: -1 }` partial `{ scope: "platform" }`. Written in the same transaction as the change it describes. Deletion: *Never*.

---

## 3. Phase 2 — estates and property information

### Estate — soft delete

`organizationId`; `name` (required, 2–120); `location` `{ region, city, area, address, mapUrl }` (`region` validated against the market's region list when the market file has one); `description` (max 4000); `status` (`active`, `archived`); (P10) `modeB { enabled, enabledBy, enabledAt }`. Indexes: `{ organizationId: 1, name: 1 }` unique partial `{ isDeleted: false }`, case-insensitive collation (named `estate_name_unique_ci`); `{ organizationId: 1, status: 1 }`.

### Unit — soft delete

| Field | Type | Rules |
| --- | --- | --- |
| organizationId, estateId | ObjectId | estate in the same organisation |
| label | String | required, max 40 (e.g. "A-12") |
| type | enum `UnitType` | `plot`, `house`, `apartment`, `other` |
| size | `{ value: Number, unit: String }` | unit from the market's size units (`sqm`, `acre`, `plot` …) |
| priceMinor, currency | Number, String | money rules |
| status | enum `UnitStatus` | `available`, `reserved`, `sold`, `allocated` |
| statusChangedAt | Date | |
| currentSaleId | ObjectId → Sale | (P4) |

Indexes: `{ organizationId: 1, estateId: 1, label: 1 }` unique partial `{ isDeleted: false }`, case-insensitive collation; `{ organizationId: 1, estateId: 1, status: 1 }`. Status change to `sold` is a conditional update inside the sale transaction.

### PaymentPlan — soft delete

`organizationId`, `estateId`, `name`, `depositType` (`fixed`, `percent`), `depositMinor` (if fixed), `depositBasisPoints` (if percent; 0–10000), `instalmentCount` (integer 0–240), `instalmentAmountRule` (`fixed_amount`, `equal_split`), `instalmentAmountMinor` (if fixed), `frequency` (`monthly`; others via config later), `currency`, `isActive`. Indexes `{ organizationId: 1, estateId: 1, isActive: 1 }`; `{ organizationId: 1, estateId: 1, name: 1 }` unique partial `{ isDeleted: false }`, case-insensitive collation. Changing a plan never changes existing sales (they keep a snapshot).

### PropertyInfoVersion

| Field | Type | Rules |
| --- | --- | --- |
| organizationId, estateId | | |
| version | Number | integer, per estate, from `Counter`-style max+1 inside a transaction |
| status | enum | `draft`, `approved`, `discarded` |
| basedOnVersionId | ObjectId → PropertyInfoVersion | |
| content.prices | [{ unitType, sizeLabel, priceMinor, currency, note }] | max 50 |
| content.paymentPlans | [{ paymentPlanId, summary }] | max 20 |
| content.titleDocuments | [{ type (market code e.g. `c_of_o`), status: `obtained`, `in_progress`, `not_started`, note }] | max 20 |
| content.infrastructure | [{ item, status, note }] | max 30 |
| content.inspection | { days: [weekday], times: String, meetingPoint, videoAvailable: Boolean } | |
| content.approvedOffers | [{ code, description, validUntil }] | max 20 |
| content.faqs | [{ question, answer }] | max 50 |
| content.locationDescription | String | max 2000 |
| contentHash | String | SHA-256 of content |
| createdBy | ObjectId → User | |
| approvedBy, approvedAt | | only `owner_admin` |

Indexes: `{ organizationId: 1, estateId: 1, version: 1 }` unique; `{ organizationId: 1, estateId: 1, status: 1, version: -1 }` (AI reads the latest `approved`); `{ organizationId: 1, estateId: 1 }` unique partial `{ status: "draft" }` (named `property_info_one_draft`: at most one open draft per estate, so two simultaneous "start a draft" requests give one 201 and one 409). An approved version can never change (hook); editing makes a new draft. Deletion: *Never* (drafts → `discarded`).

Implemented in P2-S4 (4 December 2026): infrastructure `status` is `done`, `in_progress` or `planned`; inspection `days` are lower-case weekday names (`Weekday`); a new draft copies the latest approved content and sets `basedOnVersionId`. `contentHash` is SHA-256 of the content in a canonical form (keys sorted, dates as ISO strings, ids as hex, empty values left out), so a copy has the same hash as its source. Immutability: `save()` on a version loaded as `approved` throws; `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne` and `findOneAndReplace` get `status ≠ approved` added to their filter; deletes throw. AI functions read only through `propertyInfoService.getApprovedForAi(estateId)`: the latest approved version of an active, not deleted estate in the current organisation, or `null`.

---

## 4. Phase 3 — buyers, campaigns, timeline, inspections

### Buyer — soft delete, anonymise

| Field | Type | Rules |
| --- | --- | --- |
| organizationId | | |
| name | String | required, max 120; `nameLower` for prefix search |
| phoneE164 | String | optional, primary number, synced with `BuyerContact` |
| source | enum `BuyerSource` | `whatsapp`, `facebook`, `instagram`, `tiktok`, `x`, `snapchat`, `phone_call`, `sms`, `referral`, `realtor`, `walk_in`, `import`, `other` |
| campaignId | ObjectId → Campaign | first-touch campaign |
| firstAttributionId | ObjectId → BuyerAttribution | |
| locationType | enum | `in_country`, `abroad` |
| countryCode | String | ISO 3166-1 |
| city | String | |
| timezone | String | IANA, default organisation's |
| language | String | BCP 47, optional |
| budgetMinMinor, budgetMaxMinor, currency | | min ≤ max |
| interests | { estateIds: [ObjectId] (max 10), unitTypes: [UnitType], notes: String (max 500) } | |
| stage | enum `BuyerStage` | `enquiry`, `contacted`, `qualified`, `inspection_scheduled`, `inspection_completed`, `negotiation`, `purchased`, `paying_instalments`, `fully_paid`, `lost` |
| stageChangedAt | Date | |
| lostReason | enum | `price`, `location`, `went_elsewhere`, `no_response`, `not_ready`, `fraud_fear`, `other`; required when `lost` |
| lostNote | String | |
| assignedUserId | ObjectId → User | same organisation |
| nextAction | String | max 280 |
| nextActionAt | Date | |
| nextActionSetAt, nextActionMoves | Date, Number | (6) when it was last set, and how often its date moved with no contact in between ("Moved 3 times") |
| lastContactAt | Date | |
| enquiredAt | Date | required (first contact time) |
| preferredChannel | enum | `whatsapp` (default), `sms`, `call`, `messenger`, `instagram` |
| optedOut, optedOutAt, optedOutBy | Boolean, Date, ObjectId → User | global opt-out; cache of `ConsentEvent` (P9). 5d: set from a chat's stop request, shown with the date and who marked it, and undone with a reason (correction 2.3) |
| salesAutomation | Boolean | default false |
| paymentReminders | Boolean | default false; validator: true only if `hasSale` |
| paymentRemindersPausedUntil, pauseReason | Date, String | reason required when paused |
| openMessages | [{ userId, key, purpose, channel, openedAt, words (masked, max 2000), source, edited, saleId, instalmentIds, inspectionId, draftId }] | (6) messages opened in WhatsApp or SMS and not answered yet ("Did you send it?"), max 5; one per person; removed by the answer; index `{ organizationId: 1, "openMessages.userId": 1 }`, partial |
| messageDrafts | [{ fingerprint (SHA-256), state, tries, at, suggestionId }] | (6) the AI wordings asked for, by the facts each was made from, so the same facts are paid for once; cleared when the buyer asks not to be contacted |
| hasSale | Boolean | set true at the first sale (P4) |
| notes | String | max 2000 (spec field; longer notes are timeline notes) |
| aiSummary | { text (max 600), keptAt, keptBy, aiRunId, chatImportId, chatImportIds, readFrom, readTo, readMessages, ofMessages } | (5d) the chat summary a person kept, with the dates read (13 §4.5, correction 2.9); cleared when its import is removed |
| qualification | { score, breakdown: [{ rule, points }] (max 20), ruleSetVersion, computedAt } | (P10) |
| mergedIntoBuyerId, mergedBuyerIds | | (P11), max 20 |
| removedAt | Date | the day the buyer's personal details were removed (8.1, 18 §E). Not `isDeleted`: past figures still count them. It replaces the planned `anonymisedAt` |

Indexes: `{ organizationId: 1, phoneE164: 1 }` unique partial `{ phoneE164: { $exists: true } }`; `{ organizationId: 1, assignedUserId: 1, nextActionAt: 1 }` (daily list); `{ organizationId: 1, stage: 1, updatedAt: -1 }`; `{ organizationId: 1, enquiredAt: -1 }`; `{ organizationId: 1, campaignId: 1, enquiredAt: -1 }`; `{ organizationId: 1, source: 1, enquiredAt: -1 }`; `{ organizationId: 1, nameLower: 1 }`. Every change to stage, assignment or a switch writes a `system_event` and an `AuditEvent` in the same transaction. There is no other AI on/off field.

### BuyerContact

`organizationId`, `buyerId`, `channel` (`whatsapp`, `sms`, `call`, `messenger`, `instagram`), `address` (E.164 or platform user id), `isPreferred`, `optedOut`, `optedOutAt`, `verified`, `source`, (P9) `lastInboundAt` (opens the messaging window). Indexes: `{ organizationId: 1, channel: 1, address: 1 }` unique; `{ organizationId: 1, buyerId: 1 }`. Deletion: removed only with the buyer's anonymisation (address overwritten).

### BuyerAttribution — append-only

`organizationId`, `buyerId`, `platform` (enum `Platform`: the eight + `offline`), `capturedVia` (`tracked_link`, `qr_code`, `ref_code_in_message`, `meta_lead_ads`, `tiktok_lead_form`, `snapchat_lead_form`, `click_to_whatsapp_ad`, `manual`, `import`), `campaignId`, `trackedLinkId`, `linkClickId`, `adId`, `adName`, `formId`, `refCode`, `utm { source, medium, campaign, content, term }`, `landingUrl`, `touchedAt`, `isFirstTouch`. Indexes: `{ organizationId: 1, buyerId: 1, touchedAt: 1 }`; `{ organizationId: 1, campaignId: 1, touchedAt: -1 }`.

### Campaign — soft delete

| Field | Type | Rules |
| --- | --- | --- |
| organizationId, name | | |
| platform | enum `Platform` | one of the eight |
| refCode | String | uppercase `[A-Z0-9-]{3,12}`, unique per organisation |
| destinationChannel | enum | `whatsapp`, `messenger`, `instagram`, `external_link` |
| destinationPhoneE164 / destinationPageId / destinationUrl | | required by channel; URL https only |
| prefilledMessage | String | ≤ 140 chars after the ref code is added (WhatsApp limit for QR prefill) |
| leadCaptureMethod | enum | `tracked_link`, `qr_code`, `meta_lead_ads`, `tiktok_lead_form`, `snapchat_lead_form` |
| estateId, assignedUserId | ObjectId | optional |
| adSpendMinor, currency | | optional, typed in |
| startDate, endDate | String date | |
| status | enum | `active`, `paused`, `ended` |
| modeB | { enabled, enabledBy, enabledAt } | (P10) |

Indexes: `{ organizationId: 1, refCode: 1 }` unique, case-insensitive collation; `{ organizationId: 1, platform: 1, status: 1 }`.

### TrackedLink

`organizationId`, `campaignId`, `slug` (random 7 chars, **globally unique**, used in `go.<domain>/<slug>`), `label` ("Lekki billboard"), `adId`, `utmDefaults`, `qrFileId` (P4 storage; until then the QR is generated on request), `status` (`active`, `disabled`), `createdBy`. Indexes: `{ slug: 1 }` unique; `{ organizationId: 1, campaignId: 1 }`.

### LinkClick — TTL 400 days

`organizationId`, `trackedLinkId`, `campaignId`, `clickedAt`, `utm`, `userAgentHash`, `ipHash`, `countryCode`. Indexes: `{ organizationId: 1, campaignId: 1, clickedAt: -1 }`; TTL `{ clickedAt: 1 }`.

### TimelineEvent — one collection, discriminator key `kind`

Base: `organizationId`, `buyerId`, `kind`, `occurredAt` (required), `actorType` (`buyer`, `user`, `ai`, `system`), `actorUserId`. Indexes: `{ organizationId: 1, buyerId: 1, occurredAt: -1 }` (timeline); `{ organizationId: 1, kind: 1, occurredAt: -1 }` (reports).

| Kind | Phase | Fields | Kind-specific index | Mutability |
| --- | --- | --- | --- | --- |
| `internal_note` | 3 | `body` (required, max 5000), `authorUserId` | — | append-only; hidden by author with audit |
| `system_event` | 3 | `eventType` (`stage_changed`, `assigned`, `switch_changed`, `suggestion_accepted`, `sale_created`, `payment_confirmed`, `inspection_scheduled`, `opted_out`, `handover` …), `data` (max 2 KB), `relatedEntity`, `relatedEntityId` | — | append-only |
| `call` | 3 (manual), 12 (telephony) | `direction` (`inbound`, `outbound`), `fromE164`, `toE164`, `startedAt`, `durationSeconds`, `outcome` (`answered`, `no_answer`, `busy`, `voicemail`, `failed`), `source` (`manual_log`, `telephony`), `notes`, (P12) `provider`, `externalCallId`, `recordingFileId`, `consentNoticePlayed`, `transcriptFileId`, `aiSummary` | (P12) `{ provider: 1, externalCallId: 1 }` unique partial on `kind: "call"` + `externalCallId` exists | recording, transcript and summary filled once |
| `conversation_message` | 6 (outbound logged), 9 (API) | `channel` (`whatsapp`, `sms`, `messenger`, `instagram`), `direction` (`in`, `out`), `author` (`buyer`, `ai`, `user`, `system`), `authorUserId`, `body` (max 4096), `attachments` [{ storedFileId, mimeType }] (max 10), `externalMessageId`, `templateName`, `deliveryStatus` (`logged_by_rep`, `queued`, `sent`, `delivered`, `read`, `failed`, `received`), `deliveryStatusAt`, `failureReason`, `outboundMessageId`, `refCodeDetected` | `{ channel: 1, externalMessageId: 1 }` unique partial on `kind` + `externalMessageId` exists | only delivery fields change |
| `lead_submission` | 9 | `platform`, `leadSourceConnectionId`, `campaignId`, `adId`, `formId`, `externalLeadId`, `fields` [{ name, value }] (max 50), `submittedAt`, `receivedAt` | `{ platform: 1, externalLeadId: 1 }` unique partial | append-only |
| `imported_message` | 5d | `chatImportId`, `seq`, `lineNumber`, `senderLabel`, `senderRole` (`buyer`, `staff`; "Someone else" is never saved), `body` (max 4096), `marker` (media, deleted …), `edited`, `messageKey` (SHA-256, for the same chat again); `occurredAt` is when it was sent | `{ organizationId: 1, chatImportId: 1, seq: 1 }` and `{ …, messageKey: 1 }` unique partial; `{ organizationId: 1, chatImportId: 1, occurredAt: -1, _id: -1 }` for the messages page | append-only; hidden everywhere once its import is removed (13 §4.9) |

**`conversation_message` as built in Phase 6:** outbound and `logged_by_rep` only. `channel` also has `copied`; `purpose`, `saleId`, `instalmentIds`, `inspectionId`, `draftSource` (`ai`, `template`), `edited`, `sendKey` (unique in the organisation: two taps make one record), and `before` and `after` (the follow-up and last contact), so "I didn't send this" can put them back. The correction is its own `system_event`, `message_marked_not_sent`, at most one per message (unique partial index on `relatedEntityId`); the message stays. The delivery fields come with Phase 9.

**Indexes for one kind** (`imported_message_seq`, `_key`, `_buyer_key`, `_page` and `conversation_message_send_key`) are declared on this base schema with a partial filter on `kind`. Mongoose's own sync skips such an index, so none of the five existed in production mode before 1 January 2027; `src/scripts/indexes.ts` builds them (18 §H).

Reports pick kinds explicitly: enquiries count `lead_submission` and buyer creation; response times use `conversation_message` only; imported messages never count.

### Inspection — soft delete

`organizationId`, `buyerId`, `estateId`, `unitId` (optional), `type` (`physical`, `video`), `scheduledAt` (UTC), `timezone` (display zone, default buyer's), `status` (`scheduled`, `completed`, `no_show`, `cancelled`), `statusChangedAt`, `cancelReason`, `outcome { interestLevel (high, medium, low, none), objections: [String] (max 10), notes, unitIdsOfInterest (max 5), nextAction, nextActionAt, aiSuggestionId, repNote (5d: the rep's own words, max 2,000, saved as typed, without account, card, BVN and NIN numbers; doc 13 correction 2.7) }`, `handledByUserId`, `createdBy`. Indexes: `{ organizationId: 1, handledByUserId: 1, scheduledAt: 1 }`; `{ organizationId: 1, buyerId: 1, scheduledAt: -1 }`; `{ organizationId: 1, status: 1, scheduledAt: 1 }`.

### Counter

`organizationId`, `key` (`campaign_ref`, `payment_receipt` …), `seq`. Index `{ organizationId: 1, key: 1 }` unique. `$inc` with `upsert` inside the calling transaction.

---

## 5. Phase 4 — sales, schedules, payments, ledger

### Sale — soft delete only if no ledger entries

| Field | Type | Rules |
| --- | --- | --- |
| organizationId, buyerId, unitId, estateId, assignedUserId | ObjectId | all in the same organisation |
| priceMinor, depositMinor, currency | | deposit ≤ price; currency = organisation's |
| planSnapshot | { paymentPlanId, name, depositType, instalmentCount, instalmentAmountRule, instalmentAmountMinor, frequency, firstDueDate } | embedded, bounded |
| saleDate | String date | |
| currentScheduleVersionId | ObjectId → ScheduleVersion | changes only with a new schedule version, in the same transaction |
| isActive | Boolean | true until cancelled |
| cancelledAt, cancelledBy, cancelReason | | set once (Q25) |
| createdBy | ObjectId → User | |

Indexes: `{ organizationId: 1, unitId: 1 }` unique partial `{ isActive: true }` (one live sale per unit); `{ organizationId: 1, buyerId: 1 }`; `{ organizationId: 1, assignedUserId: 1, isActive: 1 }`. Status shown in the UI (`active`, `fully_paid`, `cancelled`) is derived.

### ScheduleVersion — append-only

`organizationId`, `saleId`, `version` (1, 2 …), `reason` (`initial`, `plan_change`), `effectiveAt`, `instalmentIds` [ObjectId] (max 241), `planSnapshot`, `createdBy`. Index `{ saleId: 1, version: 1 }` unique.

### Instalment — append-only

`organizationId`, `saleId`, `scheduleVersionId` (version that created it), `sequence` (0 = deposit), `kind` (`deposit`, `instalment`), `dueDate` (calendar date), `amountDueMinor`, `currency`. Indexes: `{ organizationId: 1, saleId: 1, sequence: 1, scheduleVersionId: 1 }` unique; `{ organizationId: 1, dueDate: 1 }` (reminder scans).

### SaleAccount — cache + per-sale lock

`organizationId`, `saleId` (unique), `version` (lock), `currency`, `scheduleVersionId`, `paidMinor`, `balanceMinor`, `creditMinor`, `refundedMinor`, `reversedMinor`, `instalments` [{ instalmentId, sequence, dueDate, amountDueMinor, paidMinor }] (max 241), `nextDueDate`, `isFullyPaid`, `lastOperationId`, `rebuiltAt`. Indexes: `{ saleId: 1 }` unique; `{ organizationId: 1, isFullyPaid: 1, nextDueDate: 1 }`. Overdue is computed at read time from `instalments` and today's date in the organisation's zone. Only `ledgerService` writes it, always with `{ version: v }` in the filter, and checks `matchedCount === 1`; 0 throws `LockConflictError` (retryable, `withTransaction` re-runs; correction 6). Bumped by every operation that reads its figures for a limit check, not only those that write entries.

### Payment — append-only

| Field | Type | Rules |
| --- | --- | --- |
| organizationId | | |
| amountMinor, currency | | > 0 |
| paidAt | Date | when the money was sent (business date) |
| method | enum | `bank_transfer`, `cash`, `pos`, `cheque`, `other` (market file may hide some) |
| reference | String | bank/teller reference, max 100 |
| source | enum | `manual`, `ai_receipt`, `import`, `whatsapp` |
| receiptFileId | ObjectId → StoredFile | |
| receiptHash | String | SHA-256 of the image bytes |
| initialBuyerId, initialSaleId | ObjectId | history only (A4) |
| possibleDuplicateOfIds | [ObjectId → Payment] | max 5, computed at creation |
| aiSuggestionId, importRowId | ObjectId | provenance |
| createdBy | ObjectId → User | |

Indexes: `{ organizationId: 1, receiptHash: 1 }` (non-unique, duplicate detection); `{ organizationId: 1, amountMinor: 1, paidAt: 1 }`; `{ organizationId: 1, reference: 1 }`; `{ organizationId: 1, paidAt: -1 }`.

### PaymentParty — anonymisable

`organizationId`, `paymentId` (unique), `senderName`, `senderBank`, `senderAccountLast4`, `anonymisedAt`. Only the anonymisation process may update it.

### PaymentEvent — append-only

| Field | Type | Rules |
| --- | --- | --- |
| organizationId, paymentId | | |
| sequence | Number | 1, 2, 3 … per payment |
| type | enum `PaymentEventType` | `matched`, `verification_confirmed`, `verification_rejected`, `reversed`, `refunded` |
| chainKey | String | `match:root`, `match:<eventId>`, `verify:root`, `verify:<eventId>`; only on matched and verification events |
| supersedesEventId | ObjectId → PaymentEvent | for corrections |
| buyerId, saleId | ObjectId | `matched` (sale optional) |
| expectedInstalmentIds | [ObjectId] | `matched`, max 24 (reminder pause) |
| amountMinor, currency | | `reversed`, `refunded` |
| refund | { method, payoutReference, paidOutAt } | `refunded` |
| effectiveAt | Date | reversal: payment's `paidAt`; refund: `paidOutAt`; others: now |
| reason | String | required for rejections, corrections, reversals, refunds, re-matches |
| actorType, actorUserId | | |

Indexes: `{ paymentId: 1, sequence: 1 }` **unique**; `{ paymentId: 1, chainKey: 1 }` **unique partial** `{ chainKey: { $exists: true } }`; `{ organizationId: 1, type: 1, createdAt: -1 }`; `{ organizationId: 1, buyerId: 1, createdAt: -1 }`; `{ organizationId: 1, saleId: 1, createdAt: -1 }`. No uniqueness by type.

### PaymentState — cache + per-payment lock

`organizationId`, `paymentId` (unique), `lastSequence`, `verificationStatus` (`pending_verification`, `confirmed`, `rejected`), `currentVerificationEventId`, `currentMatchEventId`, `currentBuyerId`, `currentSaleId`, `expectedInstalmentIds`, `appliedMinor`, `creditMinor`, `unappliedMinor`, `reversedMinor`, `refundedMinor`, `isDuplicateFlagged`, `paidAt`, `amountMinor`. Indexes: `{ paymentId: 1 }` unique; `{ organizationId: 1, verificationStatus: 1, paidAt: -1 }` (verification queue); `{ organizationId: 1, currentSaleId: 1 }`; `{ organizationId: 1, currentBuyerId: 1 }`; `{ organizationId: 1, currentBuyerId: 1, verificationStatus: 1 }` partial for the unmatched queue. Updated only with `{ lastSequence: n }` in the filter, in the same transaction as the event, checking `matchedCount === 1` exactly as `SaleAccount`. Bumped also when an operation only reads its unapplied/credit figures for a limit check (e.g. applying unapplied money at sale creation). Rebuildable from `PaymentEvent` + `LedgerEntry`.

### LedgerEntry — append-only

| Field | Type | Rules |
| --- | --- | --- |
| organizationId, buyerId, paymentId | ObjectId | required |
| saleId | ObjectId → Sale | required except for `unapplied_refunded` and `unapplied_reversed` (money held on the buyer, Q23; correction 5) |
| paymentEventId | ObjectId → PaymentEvent | or `scheduleVersionId` for plan-change reallocation, or `adminReallocationId` |
| operationId | String (UUID) | all entries of one transaction |
| entryType | enum `LedgerEntryType` | `allocation`, `credit_created`, `credit_applied`, `allocation_reversed`, `credit_reversed`, `allocation_refunded`, `credit_refunded`, `allocation_released`, `credit_released`, `unapplied_refunded`, `unapplied_reversed` |
| instalmentId | ObjectId → Instalment | required for instalment lots and instalment adjustments |
| adjustsEntryId | ObjectId → LedgerEntry | required for every lot adjustment and `credit_applied`; absent for `unapplied_*` |
| amountMinor, currency | | > 0 |
| effectiveAt | Date | see `04` §2 |
| createdBy | ObjectId | |

`paymentId` of a `credit_applied` entry is the credit lot's source payment (correction 7), never the payment whose event triggered the application.

Indexes: `{ organizationId: 1, saleId: 1, effectiveAt: 1 }`; `{ organizationId: 1, saleId: 1, createdAt: 1 }`; `{ organizationId: 1, buyerId: 1, effectiveAt: 1 }` (buyer statement); `{ organizationId: 1, paymentId: 1 }`; `{ organizationId: 1, adjustsEntryId: 1 }`; `{ organizationId: 1, instalmentId: 1 }`; `{ operationId: 1 }`. Service checks per transaction: no lot's open amount below 0; no instalment above its amount due; per-payment invariant with unapplied ≥ 0 (`04` §2).

### StoredFile

`organizationId`, `purpose` (`receipt`, `ledger_photo`, `spreadsheet`, `chat_export`, `qr_code`, `call_recording`, `transcript`, `attachment`), `storageKey` (`org/<id>/<purpose>/<uuid>`, unique), `originalName`, `mimeType` (sniffed), `sizeBytes`, `sha256`, `uploadedBy`, `scanStatus` (`pending`, `clean`, `rejected`), `deleteAfter`, `purgedAt`. Indexes: `{ storageKey: 1 }` unique; `{ organizationId: 1, sha256: 1 }`; `{ organizationId: 1, purpose: 1, createdAt: -1 }`; `{ deleteAfter: 1 }`. Deletion: the object in storage can be purged by retention; the record stays with `purgedAt`.

### IdempotencyRecord — TTL 48 h

`organizationId`, `userId`, `key`, `route`, `requestHash`, `responseStatus`, `responseBody` (max 16 KB), `createdAt` (TTL). Index `{ organizationId: 1, userId: 1, key: 1 }` unique.

---

## 6. Phase 5 — AI

### AiSuggestion

| Field | Type | Rules |
| --- | --- | --- |
| organizationId, buyerId | | buyer optional |
| kind | enum | as built: `buyer_question` (5a), `receipt_match` (5c), `chat_summary`, `stage_change`, `next_action`, `buyer_field_update`, `chat_flag`, `inspection_outcome` (5d), `draft_message` (6). Later phases add theirs |
| subjectEntity, subjectId | | what it would change |
| inputRef | { storedFileId, timelineEventIds (max 50), importRowId, chatImportId } | |
| aiRunId | ObjectId → AiRun | |
| output | Mixed | validated by the kind's Zod schema; `schemaVersion` stored |
| confidence | Number | 0–1 |
| reasons | [String] | max 10, shown to the user |
| status | enum | `pending`, `accepted`, `edited`, `rejected`, `expired` |
| editedOutput | Mixed | when edited before acceptance |
| chat, editedChat | { chatImportId, slot, proposal, quote … }, Mixed | (5d) what a chat read proposes, checked by code; one suggestion per slot of an import (`{ organizationId: 1, "chat.chatImportId": 1, "chat.slot": 1 }` unique partial) |
| inspection, editedInspection | { inspectionId, proposal, unitsNotFound, dropped }, Mixed | (5d) an inspection's outcome filled in from the rep's masked note; immutable once made |
| draft | Mixed, immutable | (6) a message's words with their markers (`{{buyer}}`, `{{amount}}` …). Names, dates and figures are put in when it is read and never kept (15 §10, correction 3.10). It has no effects: accepting one sends and changes nothing |
| appliedEffects | [{ entity, entityId, action }] | max 20 |
| decidedBy, decidedAt | | |
| expiresAt | Date | |

Indexes: `{ organizationId: 1, status: 1, kind: 1, createdAt: -1 }`; `{ organizationId: 1, buyerId: 1, status: 1 }`. Decision is a conditional update `{ status: "pending" }` → decided, in the same transaction as the effects it applies.

**As built in 5a (7 December 2026).** One kind so far, `buyer_question` (Suggest buyer questions), on an estate (`subjectEntity: "Estate"`). Its one effect, `add_draft_question`, adds the question to the estate's property-information draft, unanswered (a draft is started from the approved version if there is none). `llmModel` holds the model (`model` clashes with Mongoose). There is no `confidence` field until a kind needs one. Every field the AI wrote is immutable. Deletes are refused, and the reset alone removes QA estates' suggestions. A pending suggestion expires after 14 days. Indexes as built: `{ organizationId: 1, subjectEntity: 1, subjectId: 1, status: 1, createdAt: -1 }` and `{ organizationId: 1, aiRunId: 1 }`.

### AiRun — append-only, TTL 400 days

`organizationId`, `feature`, `provider`, `model`, `promptVersion`, `inputDigest` (hash only, no content), `untrustedSections` (count by type), `inputTokens`, `outputTokens`, `costMicroUsd`, `latencyMs`, `outcome` (`ok`, `validation_failed`, `refused`, `error`), `errorCode`, `requestedBy`. Indexes: `{ organizationId: 1, feature: 1, createdAt: -1 }`; TTL `{ createdAt: 1 }`.

**As built in 5a.** The fields are `task` (for `feature`), `llmModel` (for `model`) and `inputRef { entity, id, estateId, propertyInfoVersion }`, plus `cacheReadTokens`, `cacheWriteTokens`, `errorDetail` (never content), `providerRequestId` and `suggestionCount`. The outcome also has `blocked`: an attempt refused before any call (AI off, estate not ready, allowance or cap reached), with cost 0. The month's spend is the sum of `costMicroUsd` from the 1st (UTC), per organisation and across all of them. Indexes: `{ organizationId: 1, createdAt: -1 }` and the 400-day TTL.

### AiSpendAlert (5a), insert only

`scope` (`organization`, `platform`), `organizationId` (organisation scope only), `month` (`YYYY-MM`), `level` (`warning` at 80%, `reached` at 100%), `spentMicroUsd`, `limitMicroUsd`. Unique `{ scope, organizationId, month, level }`, so each alert is raised once a month however many runs cross the line. Raising one writes an audit event; a platform alert also emails every active platform admin.

### EstatePhoto (10 December), never removed

`organizationId`, `estateId`, `sha256` (of the original, to keep one copy per estate), `width`, `height`, `variants [{ size (phone, full, share), storageKey (unique), mimeType, sizeBytes, width, height }]`, `uploadedBy`; all immutable. Indexes `{ organizationId, estateId, createdAt: -1 }`, `{ organizationId, estateId, sha256 }`, `{ variants.storageKey }` unique. The files are stored through the storage adapter under `org/<id>/estate_photo/…`, with no `StoredFile` record. Photos are shown through `PropertyInfoVersion.content.photos [{ photoId, caption, kind }]` (max 20), so buyers and the AI see only those in an approved version. Videos are `content.videos [{ url, title, host }]` (max 10, https, host from an exact allowlist, stamped by the API).

### EstateShare (10 December), append-only

`organizationId`, `code` (10 characters, unique across organisations), `estateIds` (max 10, published active estates of the organisation), `sharedBy`. The `?s=<code>` on a shared link; the page and its visits read it with an unscoped lookup by code, then run in its organisation.

### EstatePageVisit (10 December), append-only, TTL 400 days

`organizationId`, `estateId`, `kind` (`view`, `whatsapp`), `campaignId`, `trackedLinkId`, `shareId`, `sharedBy`, `visitedAt`, `ipHash`, `userAgentHash` (keyed hashes). Indexes `{ organizationId, estateId, visitedAt: -1 }` and the TTL. The Estate page tab groups them by campaign, sharer or direct.

`Estate.page.slug` has a global unique partial index; `GET /public/estate-pages/:slug` finds the estate with `UnscopedReason.EstatePage`, then runs in its organisation and builds the view field by field (approved version only; no buyer, note, person or other organisation).

### ImportBatch (5b)

> **10 December 2026:** the 5b design in 09-import-design.md (waiting for approval) replaces this sketch.

`organizationId`, `type` (`spreadsheet`, `ledger_photo`), `storedFileIds` (max 20), `status` (`uploaded`, `extracting`, `ready_for_review`, `committing`, `committed`, `failed`, `cancelled`), `columnMapping` (spreadsheets), `counts { rows, accepted, edited, rejected, duplicates }`, `createdBy`, `committedAt`. Index `{ organizationId: 1, createdAt: -1 }`.

### ImportRow (5b)

`organizationId`, `importBatchId`, `rowNumber`, `raw` (cells as strings, max 100 cells, formulas never evaluated), `extracted { buyer, unit, sale, payments: [] (max 50) }`, `confidence`, `fieldConfidence`, `duplicateOfBuyerId`, `status` (`pending`, `accepted`, `edited`, `rejected`), `correctedValues`, `createdEntityIds`. Index `{ organizationId: 1, importBatchId: 1, rowNumber: 1 }` unique. Imported historical payments are created as pending payments (Q51).

### ChatImport (5d)

As built (24 December 2026); every field and why is in [13-chat-notes-design.md](13-chat-notes-design.md) §4.5.

`organizationId`, `buyerId`, `createdBy`, `source` (file, zip, paste), `originalName`, `fileSha256`, `storedFileId` (the export, or the pasted text saved as a file), `othersRemovedAt` (a group chat's file replaced by one without "Someone else", correction 2.2), `status` (`parsed`, `saving`, `reading`, `ready_for_review`, `reviewed`, `failed`, `abandoned`, `discarded`, `removed`), `format`, `group`, `job` (the worker's claim), `progress`, `dateOrder`, `dateOrderFrom`, `timezone`, `senders` (max 50: label, count, role, suggested role), `counts`, `unreadableLines`, `firstMessageAt`, `lastMessageAt`, `read` (the dates and number of messages read, correction 2.9), `readProblem`, `aiOutput`, `aiRunIds` (max 5), `aiSuggestionIds` (max 20), `suggestionsLeftOut`, `confirmedAt/By`, `reviewedAt`, `removedAt/By`, `removeReason` (correction 2.1), `originalPurgeAt`, `originalPurgedAt` (Q49: the file is deleted 30 days after review, 14 days after an abandoned import, at once on removal).

Indexes: `{ organizationId: 1, buyerId: 1, createdAt: -1 }`; `{ organizationId: 1, buyerId: 1, fileSha256: 1 }` (the same chat again, correction 2.4); one save at a time per buyer (`{ organizationId: 1, buyerId: 1 }` unique, partial on `status: saving`); `{ "job.state": 1, "job.queuedAt": 1 }`; `{ status: 1, updatedAt: 1 }`; `{ originalPurgeAt: 1 }` partial. Never deleted: removed imports are marked, not erased.

---

## 7. Phase 7 — metrics

### MetricBaseline

`organizationId`, `userId` (null = whole organisation), `month` (`YYYY-MM`), `metrics { enquiries, qualified, inspectionsBooked, inspectionsCompleted, purchases, avgFirstContactMinutes, overdueFollowUps, outstandingMinor, overdueMinor, collectionsMinor, paidAfterReminder }`, `currency`, `enteredBy`, `version` (goes up with every save; a save names the version it was typed over). Every figure is optional: a missing one is "not known", never 0. Never deleted. Index `{ organizationId: 1, userId: 1, month: 1 }` unique. All dashboard figures come from one tested aggregation module.

---

## 7b. Phase 7b — receipts for buyers, and group inspection days

The full design is [17-receipts-and-inspection-days-design.md](17-receipts-and-inspection-days-design.md) (C2). A statement has no collection: it is worked out from the ledger each time, and making one is an `AuditEvent`.

### IssuedReceipt — append-only

What the receipt said when it was made: the payment, its version, the number (nine digits, drawn at random, unique in the organisation), the layout, the amount, dates, method, plot, what was left or held, and the company's details and logo at that moment. **Whether it is still true is worked out from the payment, never stored.** Indexes: `{organizationId, number}` unique; `{paymentId, version}` unique; `{organizationId, buyerId, createdAt}`.

### IssuedReceiptParty — anonymisable

The buyer's name on a receipt, apart from it (as `PaymentParty` is, Q48), so that a deletion request can overwrite it. Indexes: `{receiptId}` unique; `{organizationId, buyerId}`.

### InspectionDay — never removed

`estateId`, `startsAt`, `timezone`, `meetingPoint`, `inChargeUserId`, `seats?`, `seatsTaken`, `note?`, `status`, `cancelReason?`, `gates` (who could mark everyone, from when, until when), `detailsVersion` (the version at which the date, time or place last changed), `openedAt`, `closedAt?`, `changedAt`, `version`. Indexes: `{organizationId, status, startsAt}`; `{organizationId, estateId, startsAt}`.

### Fields added to other collections

- `Inspection`: `inspectionDayId`, `isOnDay`, `guests`, `arrivedUnbooked`, `mark`. A visit on a group day is an ordinary inspection: one visit, counted once. Indexes: `{organizationId, inspectionDayId, status}`; `{organizationId, inspectionDayId, buyerId}` unique while on the day.
- `TimelineEvent`: `issuedReceiptId`, `inspectionDayId`, `dayVersion`, each with a partial index.
- `Organization.settings`: `address`, `registrationNumber`, `logoFileId`.

## 7c. Phase 8.1: removing a buyer's personal details

### BuyerRemoval (never removed)

The full design is [18-ready-for-real-companies-design.md](18-ready-for-real-companies-design.md) §E.

`organizationId`, `buyerId`, `requestedBy`, `requestedAt`, `hadMoneyConfirmed`, `step` (the worker's next step: `records`, `suggestions`, `chats`, `timeline`, `answers`, `files`, `second_look`, `shared_files`), `dueAt` (when the worker may take it next), `finishedAt`, `listedAt` (written to the list kept outside the database), `importIds`, `sharedUntil` (the day a shared spreadsheet goes), `locked { name, phoneE164, senderNames, receiptFileIds }`, `eraseAt`, `erasedAt`.

`locked` is only there for a buyer who paid, and only where the market's `identityRecordYears` is a number above 0. The worker erases it on `eraseAt`. Reading it needs an Owner or Admin and a reason, and is written to the activity log.

Indexes: `{organizationId, buyerId}` unique; `{organizationId, requestedAt: -1}`; `{dueAt}` partial; `{eraseAt}` partial. Added elsewhere: `importrows {organizationId, created.buyerId}` partial (`row_buyer`); `paymentparties {organizationId, senderName}`; `buyers {organizationId, deletedAt}` partial (`hidden_buyers`).

---

## 8. Phase 9 — WhatsApp, Lead Ads, reminders

### ChannelConnection

`organizationId`, `channel` (`whatsapp`, later `messenger`, `instagram`, `sms`), `provider` (`meta_cloud_api`, SMS provider name), `externalAccountId` (WABA id / page id), `phoneNumberId`, `displayPhoneE164`, `tokenEncrypted { iv, ciphertext, tag, keyVersion }`, `tokenExpiresAt`, `status` (`pending`, `active`, `disconnected`, `error`), `qualityRating`, `messagingLimitTier`, `webhookSubscribedAt`, `connectedBy`. Indexes: `{ channel: 1, phoneNumberId: 1 }` unique partial (one organisation per number); `{ organizationId: 1, channel: 1 }`.

### LeadSourceConnection

`organizationId`, `platform` (`facebook`, `instagram`, later `tiktok`, `snapchat`), `externalPageId` / `advertiserId`, `tokenEncrypted`, `status`, `subscribedAt`, `formCampaignMap` [{ formId, campaignId }] (max 200). Index `{ platform: 1, externalPageId: 1 }` unique.

### WebhookEvent — **platform** until routed, TTL 30 days

`provider`, `externalEventId`, `organizationId` (once resolved), `channelConnectionId`, `signatureValid`, `payload` (raw JSON, encrypted at rest), `receivedAt`, `processedAt`, `status` (`received`, `processed`, `ignored`, `failed`), `attempts`, `error`. Indexes: `{ provider: 1, externalEventId: 1 }` unique (idempotency); `{ status: 1, receivedAt: 1 }`; TTL `{ receivedAt: 1 }`.

### MessageTemplate

`organizationId`, `channelConnectionId`, `name`, `language`, `category` (`utility`, `marketing`, `authentication`), `purpose` (`reminder_before_due`, `reminder_due_day`, `reminder_overdue_1`, `reminder_overdue_2`, `reminder_overdue_3`, `follow_up` …), `components` (bounded), `variableMap`, `providerTemplateId`, `status` (`draft`, `submitted`, `approved`, `rejected`, `paused`, `disabled`), `rejectionReason`. Index `{ organizationId: 1, channelConnectionId: 1, name: 1, language: 1 }` unique.

### OutboundMessage

`organizationId`, `buyerId`, `buyerContactId`, `channel`, `purpose` (`instalment_reminder`, `approved_reply`, `mode_b_reply`, `follow_up`), `saleId`, `instalmentId`, `reminderStep`, `templateId`, `variables`, `body`, `status` (`pending_approval`, `scheduled`, `sending`, `sent`, `failed`, `cancelled`, `skipped`), `skipReason` (`opted_out`, `quiet_hours`, `paused`, `pending_payment`, `outside_window`, `channel_unavailable`, `fully_paid`, `no_sale`), `scheduledFor`, `approvedBy`, `sentAt`, `providerMessageId`, `timelineEventId`, `attempts`, `dedupeKey`. Indexes: `{ organizationId: 1, dedupeKey: 1 }` unique (e.g. `reminder:<instalmentId>:<step>`, so a reminder is sent once); `{ status: 1, scheduledFor: 1 }`; `{ organizationId: 1, buyerId: 1, createdAt: -1 }`. Every check (availability, consent, opt-out, window, quiet hours, switch, pause, pending payment) runs again right before sending; on failure it is skipped with a reason, never silently re-routed.

### MessageRate — **platform** config table

`provider`, `channel`, `category`, `marketCountry`, `unitPriceMicros`, `priceCurrency`, `effectiveFrom`, `effectiveTo`. Index `{ channel: 1, category: 1, marketCountry: 1, effectiveFrom: -1 }` unique. Editable by platform admins.

### MessageCostEntry — append-only

`organizationId`, `channel`, `outboundMessageId`, `timelineEventId`, `category`, `marketCountry`, `billable`, `unitPriceMicros`, `priceCurrency`, `occurredAt`. Index `{ organizationId: 1, channel: 1, occurredAt: -1 }`.

### ConsentEvent — append-only

`organizationId`, `buyerId`, `buyerContactId`, `channel` (null = global), `type` (`opt_in`, `opt_out`, `opt_out_revoked`), `source` (`buyer_message`, `keyword`, `rep_action`, `lead_form`, `import`), `evidenceTimelineEventId`, `actorType`, `actorUserId`, `occurredAt`. Index `{ organizationId: 1, buyerId: 1, occurredAt: -1 }`. `Buyer.optedOut` and `BuyerContact.optedOut` are caches updated in the same transaction.

---

## 9. Phases 10–12

- **Handover** (P10): `organizationId`, `buyerId`, `reason` (`qualified`, `inspection_booked`, `not_covered`, `asked_for_human`, `negotiation`, `complaint`, `legal_question`, `ai_unsure`), `briefing` (max 4000), `toUserId`, `triggerTimelineEventId`, `acknowledgedAt`. Index `{ organizationId: 1, toUserId: 1, acknowledgedAt: 1 }`. Creating it sets `Buyer.salesAutomation = false` in the same transaction.
- **QualificationRuleSet** (P10): `organizationId` (null = market default), `version`, `rules` [{ key, weight, condition }] (max 30), `isActive`. Index `{ organizationId: 1, isActive: 1 }`.
- **ContactMergeSuggestion** (P11): `organizationId`, `buyerIds` (exactly 2), `reasons`, `score`, `status` (`pending`, `merged`, `dismissed`), `decidedBy`, `decidedAt`. Index `{ organizationId: 1, status: 1 }`.
- **BuyerMerge** (P11, append-only): `organizationId`, `survivorBuyerId`, `mergedBuyerId`, `mergedBy`. The merged buyer is soft-deleted with `mergedIntoBuyerId`; timeline and ledger rows keep their original `buyerId`, and queries include `mergedBuyerIds`. Never merged silently.
- **TelephonyNumber** (P12): `organizationId`, `provider`, `numberE164` (unique), `status`, `recordingEnabled`, `consentAnnouncement` (text or `storedFileId`, per market), `routeToUserIds` (max 20).

---

## 10. Transactions

Each line is one `transactionUtil.run` call; every one also writes its `AuditEvent`.

| Operation | Writes |
| --- | --- |
| Sign-up | Organization + User (+ AuditEvent) |
| Invite user | email uniqueness check + Invitation |
| Accept invitation | Invitation status + User + Session; the unfinished sign-up with that email, if there is one, is removed (19 §D9) |
| Change role / deactivate user | User + revoke Sessions |
| Approve property info | PropertyInfoVersion status |
| Create buyer / move stage / assign / toggle switch | Buyer + BuyerContact + TimelineEvent(system) (+ BuyerAttribution) |
| Create sale | Unit (conditional `available` → `sold`) + Sale + ScheduleVersion + Instalments + SaleAccount + Buyer (`hasSale`, `paymentReminders = true`, stage) + Organization `currencyLockedAt` (first sale) + if the buyer's unapplied money is applied (Q23): PaymentEvent `matched` (re-match to the sale) + LedgerEntries + PaymentState bump for each source payment (`04` example 9) |
| Record payment | Payment + PaymentParty + PaymentState + PaymentEvent(matched) if known |
| Confirm / reject / correct verification | PaymentEvent + PaymentState + LedgerEntries + SaleAccount |
| Match / re-match | PaymentEvent + PaymentState + LedgerEntries + SaleAccount (old and new sale) |
| Reverse / refund | PaymentEvent + PaymentState + LedgerEntries + SaleAccount (none when only unapplied money is affected) |
| Plan change | ScheduleVersion + Instalments + Sale.currentScheduleVersionId + LedgerEntries + SaleAccount |
| Cancel sale | Sale + Unit + Buyer + SaleAccount |
| Accept AI suggestion | AiSuggestion (conditional) + the effects it applies |
| Commit import | ImportBatch + ImportRows + Buyers/Contacts/Sales/Payments created by the rows (in chunks of 50 rows per transaction, each chunk idempotent) |
| Inbound message (P9) | WebhookEvent status + TimelineEvent + BuyerContact.lastInboundAt (+ Buyer, ConsentEvent) |
| Handover (P10) | Handover + Buyer.salesAutomation + TimelineEvent |
| Merge buyers (P11) | BuyerMerge + Buyers + ContactMergeSuggestion |

## 11. Deletion summary

| Policy | Collections |
| --- | --- |
| Never deleted or edited | Payment, PaymentEvent, LedgerEntry, ScheduleVersion, Instalment, AuditEvent, BuyerAttribution, ConsentEvent, MessageCostEntry, BuyerMerge, approved PropertyInfoVersion, EstateShare, EstatePhoto, IssuedReceipt |
| Never deleted; only its own fields change (7b) | IssuedReceiptParty (the names, only by a deletion request, Q48), InspectionDay (changed, closed or cancelled) |
| Never deleted; its locked part is erased on its day (8.1) | BuyerRemoval |
| Never deleted; cache rebuilt from history | SaleAccount, PaymentState |
| Soft delete | Estate, Unit, PaymentPlan, Buyer, Campaign, Inspection, Sale (only without ledger entries) |
| Deactivate / status | Organization, User, PlatformAdmin, Invitation, SupportAccessGrant, ChannelConnection, LeadSourceConnection, MessageTemplate, TrackedLink |
| TTL | Session, IdempotencyRecord, LinkClick (400 d), AiRun (400 d), EstatePageVisit (400 d), WebhookEvent (30 d) |
| Anonymise on request | Buyer, BuyerContact, PaymentParty, TimelineEvent bodies, User |
| File purge by retention (record kept) | StoredFile (receipts kept as long as the payment; chat exports 30 days after review, 14 days after an abandoned import, at once when the import is removed) |

## 12. Database users (correction 8)

Production has three MongoDB users; details and commands in `RUNBOOK.md`.

| User | Used by | Rights |
| --- | --- | --- |
| `estapath_app` | API and workers | `find` + `insert` only on append-only collections (§1); `find`, `insert`, `update`, `remove` on the others; no index or collection management |
| `estapath_migrate` | `migrate-mongo` and the index sync script only | `readWrite` + `dbAdmin` on the database |
| Anonymisation | runs as `estapath_app` | updates `PaymentParty`, `IssuedReceiptParty`, `Buyer`, `BuyerContact` and the other places of doc 18 §E5. **Corrected 29 December 2026:** this line said it never needs rights on append-only collections; a timeline's words are personal, so the app's user may also update `timelineevents` (18 §E7), and the model refuses every change except the removal's. The money record stays `find` + `insert` only |
