import { ClientSession, Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { IBuyer } from "../buyer/interface";
import { ImportBatch } from "../importBatch/entity";
import { IImportBatch } from "../importBatch/interface";
import { ImportRow } from "../importRow/entity";
import { StoredFile } from "../storedFile/entity";
import { Unit } from "../unit/entity";
import { REMOVED_NAME, REMOVED_WORDS } from "./constants";

const withDeleted = { withDeleted: true };

const emptyRows = (ids: Types.ObjectId[], session: ClientSession) =>
  ImportRow.updateMany(
    { _id: { $in: ids } },
    {
      $set: { cells: [], fields: [], issues: [], buyerKey: REMOVED_WORDS, saleKey: REMOVED_WORDS },
      $unset: { "values.buyerName": 1, "values.phoneE164": 1, "values.email": 1, "values.notes": 1, "values.reference": 1, dryRunError: 1 },
    },
    { session }
  );

/** Their rows once more, found by the buyer they made: the name is gone by now. */
export const overwriteImportsOf = async (buyerId: Types.ObjectId, session: ClientSession) => {
  const rows = await ImportRow.find({ "created.buyerId": buyerId, buyerKey: { $ne: REMOVED_WORDS } }).select("_id").session(session).lean();
  if (rows.length) await emptyRows(rows.map((row) => row._id), session);
};

/**
 * A file, a sheet or a notice named after them ("Amaka Obi.xlsx"): every word
 * of the name must be in it. The file's name is also on each plot, buyer and
 * row the import made. The references on sales and payments stay: the money
 * record is never changed.
 */
const cleanNames = async (nameLower: string, batches: IImportBatch[], session: ClientSession) => {
  const parts = nameLower.split(" ").filter(Boolean);
  const names = (text?: string) => {
    const said = new Set((text ?? "").toLowerCase().split(/[^\p{L}\p{N}'-]+/u));
    return parts.every((part) => said.has(part));
  };
  const clean = (text?: string) => (names(text) ? REMOVED_WORDS : text);

  for (const { _id, files, sheetNames, sheet, notice, undoReason } of batches) {
    const theirs = files.filter((file) => names(file.name));
    const change = {
      ...(theirs.length && { files: files.map((file) => ({ ...file, name: clean(file.name) })) }),
      ...(sheetNames.some(names) && { sheetNames: sheetNames.map(clean) }),
      ...(names(sheet) && { sheet: REMOVED_WORDS }),
      ...(names(notice) && { notice: REMOVED_WORDS }),
      ...(names(undoReason) && { undoReason: REMOVED_WORDS }),
    };
    if (!Object.keys(change).length) continue;
    await ImportBatch.updateOne({ _id }, { $set: change }, { session, timestamps: false });
    for (const { name, fileId } of theirs) {
      const options = { session, timestamps: false, updatePipeline: true };
      const without = (field: string) => [{ $set: { [field]: { $replaceOne: { input: `$${field}`, find: name, replacement: REMOVED_WORDS } } } }];
      await StoredFile.updateOne({ _id: fileId }, { $unset: { originalName: 1 } }, { session });
      await Buyer.updateMany({ importBatchId: _id, importRef: { $exists: true } }, without("importRef"), options).setOptions(withDeleted);
      await Unit.updateMany({ importBatchId: _id, importRef: { $exists: true } }, without("importRef"), options).setOptions(withDeleted);
      await ImportRow.updateMany({ batchId: _id }, without("ref"), options);
    }
  }
};

/**
 * Their rows in the imports whose rows are still kept (90 days), found by the
 * buyer they made, the phone number or the name; and their line in the trial
 * run. The files themselves can't be edited: they have their own last day, and
 * the imports are given back so that the removal waits for it.
 */
export const overwriteImports = async (buyer: Pick<IBuyer, "_id" | "nameLower" | "phoneE164">, session: ClientSession): Promise<Types.ObjectId[]> => {
  const all = await ImportBatch.find().select("files sheetNames sheet notice undoReason dryRun.at namesPurgedAt").session(session).lean<IImportBatch[]>();
  await cleanNames(buyer.nameLower, all, session);
  const batches = all.filter((batch) => !batch.namesPurgedAt);
  if (!batches.length) return [];
  const phone = buyer.phoneE164 ? [buyer.phoneE164] : [];
  const keys = [`name:${buyer.nameLower}`, ...phone];
  const rows = await ImportRow.find({ batchId: { $in: batches.map((batch) => batch._id) }, $or: [{ "created.buyerId": buyer._id }, { buyerKey: { $in: keys } }, { "values.phoneE164": { $in: phone } }] })
    .select("batchId number")
    .session(session)
    .lean();
  if (!rows.length) return [];
  await emptyRows(rows.map((row) => row._id), session);
  const theirs = batches.filter(({ _id }) => rows.some((row) => String(row.batchId) === String(_id)));
  for (const batch of theirs) {
    if (!batch.dryRun) continue;
    const numbers = rows.filter((row) => String(row.batchId) === String(batch._id)).map((row) => row.number);
    await ImportBatch.updateOne(
      { _id: batch._id },
      {
        $set: { "dryRun.buyers.$[one].name": REMOVED_NAME, "dryRun.buyers.$[one].key": REMOVED_WORDS },
        $unset: { "dryRun.buyers.$[one].phoneE164": 1, "dryRun.buyers.$[one].error": 1 },
        $pull: { "dryRun.errors": { rowNumber: { $in: numbers } } },
      },
      { session, timestamps: false, arrayFilters: [{ $or: [{ "one.existingBuyerId": buyer._id }, { "one.key": { $in: keys } }] }] }
    );
  }
  return theirs.map(({ _id }) => _id);
};

/** The spreadsheets and ledger photos they are in, with other buyers, that are still kept. */
export const importsStillKept = async (buyerId: Types.ObjectId, importIds: Types.ObjectId[]) => {
  const madeBy = await Buyer.findOne({ _id: buyerId }).setOptions(withDeleted).select("importBatchId").lean();
  const ids = [...importIds, ...(madeBy?.importBatchId ? [madeBy.importBatchId] : [])];
  return ids.length ? ImportBatch.find({ _id: { $in: ids }, filesPurgedAt: { $exists: false } }).select("importedAt undoneAt updatedAt").lean() : [];
};
