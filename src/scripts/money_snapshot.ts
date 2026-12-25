import crypto from "crypto";
import fs from "fs";
import mongoose from "mongoose";
import config from "../config";
import { dbConnectOptions } from "../config/db";
import { requestContext } from "../utils/requestContext";
import Logging from "../utils/loggin";
import { Buyer } from "../buyer/entity";
import { Sale } from "../sale/entity";
import { SaleAccount } from "../saleAccount/entity";
import { Instalment } from "../instalment/entity";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { Payment } from "../payment/entity";
import { PaymentState } from "../paymentState/entity";
import { PaymentEvent } from "../paymentEvent/entity";
import { LedgerEntry } from "../ledgerEntry/entity";
import { demoOrganizationIds, resetConnectionRefusal, resetRefusal } from "./walkthroughReset";
import { withoutAddresses } from "../utils/redact";

// npm run walkthrough:money-snapshot [-- <out.json>]: a read-only snapshot of
// the seeded money (SEED- payments and the seeded money buyers' sales) in the
// demo companies, as counts and digests. Taken before and after a run, the
// digests must be equal: walkthroughs, e2e tests and design shots never
// change seeded money (RUNBOOK §3). Same connection and guards as the reset
// (estapath-test only, never production); it writes nothing to the database
// and prints no connection string. Record ids are part of the digest, so
// each database (local or Atlas) has its own.
const SEEDED_MONEY_PHONES = /^\+2348064100(02[1-7])$/;

const digest = (value: unknown) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
const byId = <T extends { _id: unknown }>(rows: T[]) => rows.sort((a, b) => String(a._id).localeCompare(String(b._id)));

const snapshotOf = async () => {
  const payments = byId(await Payment.find({ reference: /^SEED-/ }).lean());
  const paymentIds = payments.map((payment) => payment._id);
  const buyers = byId(await Buyer.find({ phoneE164: SEEDED_MONEY_PHONES }).select("_id name").lean());
  const sales = byId(await Sale.find({ buyerId: { $in: buyers.map((buyer) => buyer._id) } }).lean());
  const saleIds = sales.map((sale) => sale._id);
  return {
    buyers: buyers.map((buyer) => buyer.name),
    sales,
    saleAccounts: byId(await SaleAccount.find({ saleId: { $in: saleIds } }).lean()),
    instalments: byId(await Instalment.find({ saleId: { $in: saleIds } }).lean()),
    scheduleVersions: byId(await ScheduleVersion.find({ saleId: { $in: saleIds } }).lean()),
    payments,
    paymentStates: byId(await PaymentState.find({ paymentId: { $in: paymentIds } }).lean()),
    paymentEvents: byId(await PaymentEvent.find({ paymentId: { $in: paymentIds } }).lean()),
    ledgerEntries: byId(await LedgerEntry.find({ $or: [{ saleId: { $in: saleIds } }, { paymentId: { $in: paymentIds } }] }).lean()),
  };
};

const run = async () => {
  const connectionRefusal = resetConnectionRefusal(config.db.walkthroughResetUri, config.db.uri);
  if (connectionRefusal) throw new Error(connectionRefusal);
  await mongoose.connect(config.db.walkthroughResetUri, dbConnectOptions());
  const refusal = resetRefusal(mongoose.connection.db?.databaseName ?? "", config.app.env);
  if (refusal) throw new Error(refusal);

  const organizations = [];
  for (const organizationId of await demoOrganizationIds()) {
    organizations.push(await requestContext.runInOrganization(organizationId, snapshotOf));
  }
  const lines: string[] = [];
  organizations.forEach((snapshot, index) => {
    const paymentIds = new Set(snapshot.payments.map((payment) => String(payment._id)));
    const foreign = snapshot.ledgerEntries.filter((row) => row.paymentId && !paymentIds.has(String(row.paymentId)));
    lines.push(`demo company ${index + 1}: seeded money buyers ${snapshot.buyers.length}`);
    for (const [key, rows] of Object.entries(snapshot)) if (key !== "buyers") lines.push(`  ${key}: ${rows.length} (digest ${digest(rows)})`);
    lines.push(`  ledger entries on seeded sales from non-seeded payments: ${foreign.length}`);
  });
  lines.push(`all: ${digest(organizations)}`);
  process.stdout.write(`${lines.join("\n")}\n`);
  const out = process.argv[2];
  if (out) fs.writeFileSync(out, JSON.stringify(organizations, null, 1));
  await mongoose.disconnect();
};

run().catch(async (error) => {
  Logging.error(`Money snapshot failed: ${withoutAddresses(error.message)}`);
  await mongoose.disconnect();
  process.exit(1);
});
