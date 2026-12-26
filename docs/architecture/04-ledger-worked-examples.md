**File: `docs/architecture/04-ledger-worked-examples.md`**

# 04 — Ledger design and the worked examples (1–9)

This answers Section 8's ledger requirements and the mandatory open questions (a) and (b). Question (c) is answered in `07-schema-design.md` §0.

## 1. The five kinds of financial record

| Record | Collection | Mutable? | What it says |
| --- | --- | --- | --- |
| Original payment | `Payment` | Never | Money someone says they sent: amount, currency, date paid, method, reference, receipt, source, who recorded it |
| Payment events | `PaymentEvent` | Never (append-only) | What humans decided about the payment: `matched`, `verification_confirmed`, `verification_rejected`, `reversed`, `refunded` |
| Ledger entries | `LedgerEntry` | Never (append-only) | Where confirmed money sits: on an instalment, as sale credit, refunded, reversed or released. Every allocation, reversal, refund and credit movement is one entry |
| Schedule | `ScheduleVersion` + `Instalment` | Never (a plan change adds a version) | What the buyer owes and when |
| Cache | `SaleAccount` | Updated, only inside the same transaction as the ledger write | Latest totals for fast screens, plus the version number used as the per-sale lock. Rebuildable from the records above; a test rebuilds every seeded sale and compares |

Personal details printed on receipts (sender name, sender bank) live in a separate `PaymentParty` document so a personal-data deletion request can anonymise them without touching the immutable payment (Q48).

## 2. Ledger entries: lots and adjustments

An entry moves confirmed money of **one payment** (`paymentId`, the source of the funds) into or out of a bucket. Every entry has `buyerId` (required). Sale entries also have `saleId`; the two **unapplied** adjustments (below) have no `saleId`, because the money is held on the buyer, not on a sale.

**Lots** put money into a bucket. Each has an *open amount* = its amount − the adjustments that reference it.

| `entryType` | Bucket filled | Notes |
| --- | --- | --- |
| `allocation` | Instalment (`instalmentId`) | Confirmed payment applied to an instalment |
| `credit_created` | Sale credit | Overpayment beyond the whole sale balance |
| `credit_applied` | Instalment | Also an adjustment of the credit lot it draws from (`adjustsEntryId`). **It keeps the `paymentId` of the credit lot's source payment** (L11 in example 5a carries P3, not P2), so a later reversal or refund of that payment finds it among the payment's instalment lots |

**Adjustments** take money out of a lot; each has `adjustsEntryId` (the affected allocation or credit lot), so every adjustment references the original payment and the allocation it changes, as §7.11 requires.

| `entryType` | From | To | Meaning |
| --- | --- | --- | --- |
| `allocation_reversed` | Instalment lot | Reversed | The money was never valid (bounced, fake, recalled) |
| `credit_reversed` | Credit lot | Reversed | Same, for money held as credit |
| `allocation_refunded` | Instalment lot | Refunded | Money paid back to the buyer out of instalments (only with explicit admin choice, Q24) |
| `credit_refunded` | Credit lot | Refunded | Credit paid back to the buyer |
| `credit_applied` | Credit lot | Instalment (new lot) | Credit used for an owed instalment |
| `allocation_released` | Instalment lot | Unapplied | Wrong match corrected, or admin re-allocation (followed by a new `allocation`) |
| `credit_released` | Credit lot | Unapplied | Wrong match corrected |
| `unapplied_refunded` | The payment's unapplied money | Refunded | Money held on the buyer (no sale, Q23; or released by a re-match) paid back. No `saleId`, no `adjustsEntryId` |
| `unapplied_reversed` | The payment's unapplied money | Reversed | Unapplied money that was never valid. No `saleId`, no `adjustsEntryId` |

**Unapplied money** is not a lot; it is derived per payment: confirmed amount − open lots of that payment − reversed − refunded. It grows when a payment is confirmed without a sale or a lot is released, and shrinks when it is allocated to a sale (`allocation` with `paymentId` = that payment), refunded (`unapplied_refunded`) or reversed (`unapplied_reversed`). A payment can be confirmed only once it is matched to a buyer, so unapplied money always has a `buyerId` (the payment's current buyer).

Every entry also has `operationId` (all entries written by one transaction), `paymentEventId` (the event that caused it, or `scheduleVersionId` for plan changes), `effectiveAt` (business date), `createdAt` (when recorded) and `createdBy`.

**Derived amounts** (all computed by one `ledgerService`, never the LLM):

- Instalment paid = Σ open amount of lots on that instalment; instalment owed = amount due − paid.
- Sale paid = Σ instalment paid; balance = Σ amount due − sale paid; credit = Σ open credit lots; overdue = Σ owed on instalments whose due date has passed.
- For each payment: confirmed amount (its amount if the current verification outcome is confirmed, else 0) = applied + credit + **unapplied** + reversed + refunded, with unapplied ≥ 0. Here reversed and refunded include the `unapplied_*` entries. Checked in every money transaction.
- Buyer unapplied = Σ unapplied of the payments currently matched to that buyer.

**Two ways to read history** (Section 8's "as of any past date"):

- **As recorded**: entries with `createdAt ≤ D`. "What did our books say on D?" Used for audit and month-end figures that must not change after the fact.
- **As corrected**: entries with `effectiveAt ≤ D`, using everything known today. A reversal's `effectiveAt` is the original payment's `paidAt` (as if never received); a refund's is the date the money was paid back; an allocation's is the payment's `paidAt`. "What was the true position on D?" Used for overdue history and buyer statements.

## 3. Rules the code enforces

1. Allocation: oldest unpaid instalment first (deposit is instalment 0), partial amounts allowed, never more than an instalment still owes; anything left beyond the whole balance becomes `credit_created`. Admin override: release + allocate pairs with a reason.
2. After any operation that makes an instalment owed again, open sale credit is applied automatically to the oldest owed instalment in the same transaction (A1/Q20).
3. Reversal of amount X from payment P: X ≤ confirmed − reversed − refunded. Taken from P's unapplied money first (`unapplied_reversed`), then P's credit lots (newest first), then P's instalment lots (latest instalment first).
4. Refund of amount X from payment P: by default only from P's unapplied money (`unapplied_refunded`) and then its credit lots; X ≤ those. Refunding from instalments needs an explicit admin choice (Q24). Several partial refunds allowed while the cumulative limit holds.
5. Verification outcome changes and re-matching use supersession chains (§5).
6. Every money operation runs in one transaction that also bumps `SaleAccount.version` for each sale it touches and appends a `PaymentEvent` with the next per-payment `sequence` (§6).
7. **A lock is bumped for every figure a limit check reads**, not only for what is written. If an operation reads a sale's owed amounts or credit, it bumps that `SaleAccount`; if it reads a payment's unapplied, credit, reversed or refunded totals, it bumps that `PaymentState`. This includes creating a sale and applying the buyer's unapplied money (example 9): each source payment's `PaymentState` is bumped.
8. A payment must be matched to a buyer before it can be confirmed; an unmatched pending payment can only be matched or rejected.

## 4. The worked examples

One sale tells the whole story, so example 8 can rebuild it. Amounts are shown in naira for reading; the database stores **kobo** (× 100), shown in the JSON.

**Sale S1** — buyer Ada (B1), plot A-12, price ₦5,000,000, deposit ₦1,000,000, 4 monthly instalments of ₦1,000,000, schedule version SV1:

| Instalment | Due | Amount |
| --- | --- | --- |
| I0 (deposit) | 15 Jan 2026 | ₦1,000,000 |
| I1 | 1 Feb 2026 | ₦1,000,000 |
| I2 | 1 Mar 2026 | ₦1,000,000 |
| I3 | 1 Apr 2026 | ₦1,000,000 |
| I4 | 1 May 2026 | ₦1,000,000 |

Every transaction below also inserts one `AuditEvent` (not repeated in each table).

### Example 1 — A partial payment

Ada pays ₦600,000 on 15 Jan. A rep records it the same day; the admin confirms it against the bank on 16 Jan.

**T1 — record payment (15 Jan, rep)**. One transaction:

```json
// Payment (insert)
{ "_id": "P1", "organizationId": "ORG1", "currency": "NGN", "amountMinor": 60000000,
  "paidAt": "2026-01-15", "method": "bank_transfer", "reference": "TRF-88121",
  "source": "manual", "initialBuyerId": "B1", "initialSaleId": "S1",
  "createdBy": "U-rep", "createdAt": "2026-01-15T10:02:00Z" }
// PaymentParty (insert) — personal details kept apart from the immutable payment
{ "paymentId": "P1", "organizationId": "ORG1", "senderName": "Ada N.", "senderBank": "GTBank" }
// PaymentEvent (insert) — association is always an event, even when known at creation
{ "_id": "E1", "paymentId": "P1", "sequence": 1, "type": "matched", "chainKey": "match:root",
  "buyerId": "B1", "saleId": "S1", "expectedInstalmentIds": [], "actorUserId": "U-rep" }
```

No ledger entry: the payment is `pending_verification` (no verification event) and changes no balance. Locks taken: `{paymentId, sequence: 1}` unique.

**T2 — confirm (16 Jan, admin)**. One transaction:

```json
// PaymentEvent (insert)
{ "_id": "E2", "paymentId": "P1", "sequence": 2, "type": "verification_confirmed",
  "chainKey": "verify:root", "actorUserId": "U-admin", "createdAt": "2026-01-16T09:00:00Z" }
// LedgerEntry (insert)
{ "_id": "L1", "saleId": "S1", "paymentId": "P1", "paymentEventId": "E2", "operationId": "OP2",
  "entryType": "allocation", "instalmentId": "I0", "amountMinor": 60000000,
  "effectiveAt": "2026-01-15", "createdAt": "2026-01-16T09:00:00Z" }
// SaleAccount (conditional update) — filter { saleId: "S1", version: 0 }
{ "$set": { "version": 1, "paidMinor": 60000000, "balanceMinor": 440000000, "creditMinor": 0 } }
```

Result: I0 paid ₦600,000 of ₦1,000,000 (partly paid), balance ₦4,400,000.

### Example 2 — One payment covering several instalments

Ada pays ₦2,400,000 on 3 Feb (P2), confirmed 4 Feb (event E4; matched at creation by E3).

**T4 — confirm**: `PaymentEvent E4 verification_confirmed (chainKey "verify:root")`, then oldest-first allocation:

| Entry | Type | Instalment | Amount | effectiveAt |
| --- | --- | --- | --- | --- |
| L2 | allocation | I0 | ₦400,000 | 3 Feb |
| L3 | allocation | I1 | ₦1,000,000 | 3 Feb |
| L4 | allocation | I2 | ₦1,000,000 | 3 Feb (a prepayment: I2 is due 1 Mar) |

`SaleAccount` v1→v2. Sum of P2's lots = ₦2,400,000 = its confirmed amount. Balance ₦2,000,000.

### Example 3 — Overpayment creates credit, later applied to the next owed instalment

Ada pays ₦2,300,000 on 20 Mar (P3), confirmed 21 Mar. Only ₦2,000,000 is still owed in the whole sale.

**T6 — confirm**:

| Entry | Type | Target | Amount |
| --- | --- | --- | --- |
| L5 | allocation | I3 | ₦1,000,000 |
| L6 | allocation | I4 | ₦1,000,000 |
| L7 | credit_created | sale credit | ₦300,000 |

The sale shows balance ₦0 and **credit ₦300,000** (shown clearly on the sale and the buyer). Under the spec's rule credit is only used when something becomes owed again; that happens in example 5a, where entry **L11 `credit_applied`** moves the remaining credit to I2 automatically.

### Example 4 — Two partial refunds against one payment

The developer agrees to return part of Ada's credit.

| When | Transaction | Event | Entry | Limit check inside the transaction |
| --- | --- | --- | --- | --- |
| 25 Mar | T7 refund ₦100,000 | E7 `refunded`, amount ₦100,000, method bank transfer, payout reference | L8 `credit_refunded` ₦100,000, adjusts L7 | P3 refundable (unapplied + open credit) = ₦300,000 ≥ ₦100,000 ✓ |
| 28 Mar | T8 refund ₦50,000 | E8 `refunded`, ₦50,000 | L9 `credit_refunded` ₦50,000, adjusts L7 | Now ₦200,000 ≥ ₦50,000 ✓ |
| 28 Mar | T9 refund ₦200,000 (attempt) | — | — | Now ₦150,000 < ₦200,000 → **rejected, 409**, nothing written |

Credit is now ₦150,000. Refunded total ₦150,000 is reported separately from received money: received stays ₦2,300,000 for P3.

### Example 5 — A partial reversal and a full reversal

**5a — Partial reversal (5 Apr).** Ada's bank recalls ₦500,000 of P2 (a disputed transfer). The admin records a reversal of ₦500,000 on P2.

T10, one transaction:

| Item | Detail |
| --- | --- |
| Limit | P2 reversible = confirmed ₦2,400,000 − reversed 0 − refunded 0 ✓ |
| E10 | `reversed`, P2, amount ₦500,000, reason "bank recall", `effectiveAt` = P2's paidAt (3 Feb) |
| L10 | `allocation_reversed` ₦500,000, adjusts **L4** (P2's latest instalment lot, on I2) → I2 owed ₦500,000, overdue since 1 Mar |
| L11 | `credit_applied` ₦150,000, adjusts **L7** (P3's credit lot), new lot on **I2** → I2 owed ₦350,000 (rule 2, automatic) |
| SaleAccount | v → v+1: paid ₦4,650,000, balance ₦350,000, credit ₦0, overdue ₦350,000 |

**5b — Full reversal (20 Apr).** Ada pays ₦350,000 on 8 Apr (P4), confirmed 9 Apr: **L12** `allocation` I2 ₦350,000 (sale fully paid again). On 20 Apr the bank reports the transfer bounced. T13: **E13** `reversed` P4 ₦350,000 (the full amount); **L13** `allocation_reversed` ₦350,000 adjusts L12. I2 owes ₦350,000 again, overdue.

How the two differ from refunds in reconstruction: reversals move money to *reversed* and, in the "as corrected" view, take effect from the original payment date (as if it never arrived); refunds move money to *refunded* and take effect on the payout date. Example 8 shows both.

### Example 6 — A rejected receipt later corrected by a new verification

Ada sends a screenshot for ₦350,000 paid 22 Apr (P5). The admin cannot see it in the bank on 23 Apr:

- **E15** `verification_rejected`, `chainKey: "verify:root"`, reason "not in bank statement". No ledger entries.

On 25 Apr the bank statement shows the money arrived late. The admin opens P5 (the screen shows current outcome E15) and corrects it:

- **E16** `verification_confirmed`, `supersedesEventId: "E15"`, `chainKey: "verify:E15"`, reason "arrived 22 Apr, late on statement".
- **L14** `allocation` I2 ₦350,000, `effectiveAt` 22 Apr.

The original rejection is never edited. The current outcome is the tip of the chain (E16). The partial unique index `{paymentId, chainKey}` means E15 can be corrected only once, and there can only be one `verify:root`.

Sale S1 is now fully paid: paid ₦5,000,000, credit ₦0.

### Example 7 — A payment matched to the wrong buyer, then corrected

Sale **S2** (buyer Chinedu, B2) has instalment J3 of ₦1,000,000 due 1 May. Chinedu pays ₦1,000,000 on 28 Apr (P6). A rep records it and matches it to Ada's sale S1 by mistake (E17 `matched` B1/S1, `chainKey "match:root"`); the admin confirms it on 29 Apr (E18). S1 is already fully paid, so it becomes **L15** `credit_created` ₦1,000,000 on S1.

On 2 May the rep notices the error. T19, **one transaction touching both sales**:

| Item | Detail |
| --- | --- |
| E19 | `matched`, buyer B2, sale S2, `supersedesEventId: "E17"`, `chainKey: "match:E17"`, reason "wrong buyer" |
| L16 | S1: `credit_released` ₦1,000,000, adjusts L15 → P6 unapplied (buyer B1 at this instant; the same transaction re-matches it) |
| L17 | S2: `allocation` J3 ₦1,000,000, `effectiveAt` 28 Apr |
| SaleAccount | S1 and S2 both bumped (`version` conditions on each) |

P6's invariant after T19: ₦1,000,000 = applied 1,000,000 + credit 0 + unapplied 0. Had the admin re-matched P6 only to the buyer B2 (no sale), it would stay unapplied on B2, and a later refund would be `unapplied_refunded` (example 9).

Had the wrong match allocated money to S1's instalments instead, the same pattern applies with `allocation_released` entries, and S1's overdue status returns.

### Example 8 — Reconstructing S1 as of three past dates

Entries on S1 with both timestamps (naira):

| Entry | Type | Lot / target | Amount | effectiveAt | recorded |
| --- | --- | --- | --- | --- | --- |
| L1 | allocation | I0 | 600,000 | 15 Jan | 16 Jan |
| L2 | allocation | I0 | 400,000 | 3 Feb | 4 Feb |
| L3 | allocation | I1 | 1,000,000 | 3 Feb | 4 Feb |
| L4 | allocation | I2 | 1,000,000 | 3 Feb | 4 Feb |
| L5 | allocation | I3 | 1,000,000 | 20 Mar | 21 Mar |
| L6 | allocation | I4 | 1,000,000 | 20 Mar | 21 Mar |
| L7 | credit_created | credit | 300,000 | 20 Mar | 21 Mar |
| L8 | credit_refunded | adj. L7 | 100,000 | 25 Mar | 25 Mar |
| L9 | credit_refunded | adj. L7 | 50,000 | 28 Mar | 28 Mar |
| L10 | allocation_reversed | adj. L4 (I2) | 500,000 | 3 Feb | 5 Apr |
| L11 | credit_applied | adj. L7 → I2 | 150,000 | 5 Apr | 5 Apr |
| L12 | allocation | I2 | 350,000 | 8 Apr | 9 Apr |
| L13 | allocation_reversed | adj. L12 (I2) | 350,000 | 8 Apr | 20 Apr |
| L14 | allocation | I2 | 350,000 | 22 Apr | 25 Apr |
| L15 | credit_created | credit | 1,000,000 | 28 Apr | 29 Apr |
| L16 | credit_released | adj. L15 | 1,000,000 | 28 Apr | 2 May |

Due by date: 15 Feb → I0, I1 (₦2,000,000); 10 Apr and 24 Apr → I0–I3 (₦4,000,000).

**View 1: as recorded (what the books said on that day)**

| Date | I0 | I1 | I2 | I3 | I4 | Paid | Balance | Credit | Overdue | Reversed to date | Refunded to date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 Feb | 1,000,000 | 1,000,000 | 1,000,000 | 0 | 0 | 3,000,000 | 2,000,000 | 0 | 0 | 0 | 0 |
| 10 Apr | 1,000,000 | 1,000,000 | 1,000,000¹ | 1,000,000 | 1,000,000 | 5,000,000 | 0 | 0 | 0 | 500,000 | 150,000 |
| 24 Apr | 1,000,000 | 1,000,000 | 650,000² | 1,000,000 | 1,000,000 | 4,650,000 | 350,000 | 0 | 350,000 | 850,000 | 150,000 |

¹ 1,000,000 − 500,000 (L10) + 150,000 (L11) + 350,000 (L12). ² L13 recorded 20 Apr; P5's confirmation (L14) not yet recorded on 24 Apr.

**View 2: as corrected (true position, using everything known today)**

| Date | I0 | I1 | I2 | I3 | I4 | Paid | Balance | Credit | Overdue |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 15 Feb | 1,000,000 | 1,000,000 | 500,000³ | 0 | 0 | 2,500,000 | 2,500,000 | 0 | 0 (I2 not due) |
| 10 Apr | 1,000,000 | 1,000,000 | 650,000⁴ | 1,000,000 | 1,000,000 | 4,650,000 | 350,000 | 0 | 350,000 |
| 24 Apr | 1,000,000 | 1,000,000 | 1,000,000⁵ | 1,000,000 | 1,000,000 | 5,000,000 | 0 | 0 | 0 |

³ The ₦500,000 reversal of P2 takes effect on P2's date, as if never received. ⁴ P4 (8 Apr) was reversed, so it counts as never received. ⁵ P5 really arrived on 22 Apr, even though it was confirmed on 25 Apr. L15/L16 (P6) net to zero on S1 in this view.

**Refund vs reversal, visible in the numbers:** on 10 Apr, refunds (₦150,000) had reduced only credit, and received money still includes them; the reversal (₦500,000) reduced the paid amount and, in the corrected view, is gone from 3 Feb onwards.

The reconstruction is one aggregation over `LedgerEntry` (`$match` by organisation, sale and the date field for the chosen view) plus the schedule version in force on that date. It is tested against these exact numbers.

### Example 9 — A reservation deposit with no sale: confirmed, partly refunded, then applied to a new sale

Buyer Bola (B3) has no sale yet. She sends a ₦500,000 reservation deposit on 1 Jun (P7) to hold a plot while she decides between two units.

| Step | Transaction | Event | Ledger entry | P7 invariant: confirmed = applied + credit + unapplied + reversed + refunded |
| --- | --- | --- | --- | --- |
| 1 Jun, rep records | T20 | E20 `matched` B3, no sale, `chainKey "match:root"` | none | pending: 0 = 0 (not confirmed) |
| 2 Jun, admin confirms | T21 | E21 `verification_confirmed`, `chainKey "verify:root"` | none (no sale to allocate to) | 500,000 = 0 + 0 + **500,000** + 0 + 0 |
| 5 Jun, Bola drops one option; ₦100,000 is returned | T22 | E22 `refunded` ₦100,000, payout reference, `paidOutAt` 5 Jun | **L18** `unapplied_refunded` ₦100,000, `buyerId` B3, no `saleId`, `effectiveAt` 5 Jun | 500,000 = 0 + 0 + 400,000 + 0 + 100,000 |
| 10 Jun, sale S3 created (price ₦3,000,000, deposit I0 ₦600,000 due 10 Jun); admin taps "apply ₦400,000 unapplied money" | T23 (the create-sale transaction) | **E23** `matched` B3, sale S3, `supersedesEventId "E20"`, `chainKey "match:E20"`, reason "applied at sale creation" | **L19** `allocation` S3/I0 ₦400,000, `paymentId` P7, `effectiveAt` 1 Jun | 500,000 = **400,000** + 0 + 0 + 0 + 100,000 |

T23 writes, in one transaction: Unit (`available` → `sold`, conditional), Sale S3, ScheduleVersion, Instalments, SaleAccount S3 (inserted with `version: 1`, I0 paid ₦400,000, owed ₦200,000), Buyer B3 (`hasSale`, `paymentReminders = true`, stage), PaymentEvent E23, LedgerEntry L19, and **PaymentState P7 with filter `{ lastSequence: 3 }` → 4**. The P7 bump is required by rule 7: the transaction read P7's unapplied amount (₦400,000) to decide how much to apply. If a refund of P7 commits at the same moment, one of the two transactions fails its lock check and retries with fresh figures, so ₦400,000 can never be both refunded and applied.

The limit check for T22 is: refund ≤ P7 unapplied (₦500,000) + P7 open credit (0) ✓. A second refund of ₦450,000 on 6 Jun would be refused with 409 (unapplied is ₦400,000).

Reconstruction: L18 has no `saleId`, so it never appears in a sale's history; it appears in Bola's buyer statement (all of her payments' events and entries, by `buyerId`). In the "as corrected" view of S3, L19 counts from 1 Jun, the date the money arrived.

## 5. Mandatory question (a): refunds vs reversals

| | Refund | Reversal |
| --- | --- | --- |
| Meaning | Money leaves the developer back to the buyer | A recognised payment was not valid (fake, bounced, recalled) |
| Event | `refunded` with amount, payout method, payout reference, payout date | `reversed` with amount and reason |
| Default source | The payment's unapplied money (`unapplied_refunded`) and sale credit (`credit_refunded`); from instalments (`allocation_refunded`) only by explicit admin choice | Unapplied first (`unapplied_reversed`), then credit (`credit_reversed`), then instalments latest first (`allocation_reversed`) |
| Effect on received money | Unchanged; refunded total goes up | Received total goes down by the reversed amount |
| Effect on instalments | None by default; if taken from instalments, they become owed again | Instalments it covered become owed again; open credit is applied to them automatically |
| Effect on credit | Reduces it | Reduces it if the reversed payment's money was held as credit |
| As-corrected date | Payout date | Original payment's `paidAt` |
| Limit | Cumulative refunds ≤ unapplied + credit (or the confirmed amount net of reversals when taken from instalments) | Cumulative reversals + refunds ≤ confirmed amount |
| Partial and repeated | Yes, many | Yes, many (partial and full) |

## 6. Mandatory question (b): corrections vs conflicting results, and concurrency

**Correction vs conflicting result.** A verification decision is a correction only if it (1) names the current outcome it supersedes (`supersedesEventId`, which the client sends from what it displayed), (2) flips the outcome, and (3) gives a reason. A decision that names nothing while an outcome exists, or names an outcome that is no longer current, is a conflict and is refused with 409 and the current outcome.

**Mechanism, all inside one transaction (`session.withTransaction`, which retries transient write conflicts):**

1. **Per-payment sequence.** Every `PaymentEvent` gets `sequence = last + 1`, with a unique index `{ paymentId, sequence }`. Two concurrent operations on one payment compute the same sequence; one fails with a duplicate key and is retried with fresh state, or refused if the business rule no longer holds.
2. **Chain keys.** Verification and match events carry `chainKey` (`verify:root`, `verify:<supersededId>`, `match:root`, `match:<supersededId>`) with a partial unique index `{ paymentId, chainKey }` (only where `chainKey` exists). This makes it impossible to store two first outcomes or two corrections of the same outcome, even if the application code had a bug. Reversals and refunds have no chain key, so many are allowed.
3. **Per-sale and per-payment locks.** Every operation that writes ledger entries, or reads figures for a limit check, updates `SaleAccount` with `{ saleId, version: v }` → `version: v + 1` and `PaymentState` with `{ paymentId, lastSequence: n }` → `n + 1` (rule 7 in §3). Two transactions touching the same sale or payment conflict, and MongoDB aborts one; it retries and re-reads the ledger, so cumulative limits (refunds, reversals, instalment owed, unapplied money) are always checked against committed data.
   **No silent no-op:** every one of these conditional updates checks `matchedCount === 1`. If it is 0 (another transaction moved the version first), `ledgerService` throws `LockConflictError`, which carries the `TransientTransactionError` label, so `withTransaction` aborts and re-runs the whole function with fresh reads. After the retry budget (5 attempts) the request returns 409 "changed by someone else, reload". A test stubs a stale version and asserts that the write is retried and never silently skipped.
4. **Unit lock** for creating sales: `{ _id, status: "available" }` → `"sold"`.
5. **Idempotency keys** on money POSTs (a phone retrying on a bad connection does not record a payment twice).

**Concurrency tests planned (Phase 4):** two admins confirm and reject the same payment at once (exactly one event stored, the other gets 409); two refunds whose sum exceeds the limit (one succeeds); two payments on the same sale confirmed at once (allocations never exceed any instalment); a refund of unapplied money racing a sale creation that applies the same money (example 9: the total refunded + applied never exceeds the confirmed amount); a conditional update with a stale `version` or `lastSequence` (`matchedCount` 0 → retried, never skipped); a transaction that fails halfway (injected error after the first ledger insert) leaves no payment event, no entry and no cache change.

## 7. Reminder rules that read this ledger

- `paymentReminders` can be true only if the buyer has a sale (service check; switching on without a sale returns 409).
- Reminders cover only scheduled instalments and owed amounts from confirmed money (ledger), never pending or rejected payments.
- A pending payment (no verification outcome) pauses **every** reminder (due soon, due today and overdue) for the instalments it reaches: the ones it names in `expectedInstalmentIds`, or, if it is matched to a sale without instalments, the oldest instalments still owed, counting up to its amount. An instalment it reaches only in part is paused too. Reminders for the other instalments continue. One rule for Phase 6 and Phase 9 (amended 26 December 2026, owner's correction 3.5; before, only overdue reminders were paused).
- Reminder jobs are scheduled after the transaction commits, and a periodic sweep rebuilds the schedule from the ledger, so a crash between commit and scheduling only delays a reminder.
