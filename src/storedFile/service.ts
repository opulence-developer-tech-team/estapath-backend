import crypto from "crypto";
import { Types } from "mongoose";
import { StoredFile } from "./entity";
import { IPublicStoredFile, IReceiptDuplicate, IStoredFile } from "./interface";
import { ReceiptMimeType, ScanStatus, StoredFilePurpose } from "./enum";
import { RECEIPT_SIGNATURES, STORED_FILE_LIMITS } from "./constants";
import { Payment } from "../payment/entity";
import { visiblePaymentIds } from "../payment/visible";
import { PaymentState } from "../paymentState/entity";
import { Buyer } from "../buyer/entity";
import { IUser } from "../user/interface";
import { Role } from "../user/enum";
import { storageUtil } from "../utils/storage";
import { fingerprintOf } from "../utils/fingerprint";
import { requestContext } from "../utils/requestContext";
import { AppError } from "../utils/error";

const RECEIPT_NOT_FOUND = "Receipt not found.";

/**
 * Receipts (P4-S3): an image sniffed from its bytes, its SHA-256 kept, the
 * bytes stored privately. Anyone who can record payments uploads one; it is
 * read back only through the API, by the organisation's Owner/Admins, the
 * person who uploaded it, and the sales rep whose buyer's payment carries it.
 */
class StoredFileService {
  public sniffReceipt(bytes: Buffer): ReceiptMimeType | null {
    return RECEIPT_SIGNATURES.find((signature) => signature.matches(bytes))?.mimeType ?? null;
  }

  public toPublic(file: Pick<IStoredFile, "_id" | "mimeType" | "sizeBytes" | "sha256" | "originalName" | "createdAt">): IPublicStoredFile {
    return { id: String(file._id), mimeType: file.mimeType, sizeBytes: file.sizeBytes, sha256: file.sha256, originalName: file.originalName, createdAt: file.createdAt };
  }

  public isRemoved(file: Pick<IStoredFile, "purgedAt" | "buyerRemovedAt">) {
    return Boolean(file.purgedAt || file.buyerRemovedAt);
  }

  public async saveReceipt(user: IUser, bytes: Buffer, originalName?: string) {
    const mimeType = this.sniffReceipt(bytes);
    if (!mimeType) throw new AppError(415, "A receipt must be a photo or screenshot (JPEG, PNG or WebP).");
    const sha256 = await fingerprintOf(bytes);
    const organizationId = requestContext.getOrganizationId();
    const storageKey = `org/${String(organizationId)}/${StoredFilePurpose.Receipt}/${crypto.randomUUID()}`;
    // The bytes first: a record never points at a file that isn't there.
    await storageUtil.put(storageKey, bytes);
    try {
      const file = await StoredFile.create({
        purpose: StoredFilePurpose.Receipt,
        storageKey,
        originalName: originalName?.slice(0, STORED_FILE_LIMITS.originalName),
        mimeType,
        sizeBytes: bytes.length,
        sha256,
        uploadedBy: user._id,
        // No scanner yet: the type is checked from the bytes, nothing else.
        scanStatus: ScanStatus.Clean,
      });
      return { file: this.toPublic(file), duplicates: await this.paymentsWithHash(user, sha256) };
    } catch (error) {
      await storageUtil.remove(storageKey);
      throw error;
    }
  }

  // Payments already carrying a receipt with these bytes.
  public async paymentsWithHash(user: IUser, sha256: string): Promise<IReceiptDuplicate[]> {
    const payments = await Payment.find({ receiptHash: sha256 }).sort({ createdAt: -1 }).limit(STORED_FILE_LIMITS.duplicates).select("amountMinor currency paidAt").lean();
    const visible = await visiblePaymentIds(user, payments.map((payment) => payment._id));
    return payments.map((payment) => ({ ...(visible.has(String(payment._id)) && { paymentId: String(payment._id) }), amountMinor: payment.amountMinor, currency: payment.currency, paidAt: payment.paidAt }));
  }

  // The bytes go and the record says so; a file already gone counts as gone,
  // so this can be repeated (13 §4.6).
  public async purge(fileId: Types.ObjectId) {
    const file = await StoredFile.findById(fileId).select("storageKey purgedAt purpose").lean();
    if (!file || file.purgedAt) return;
    // Old receipts are made again with it (17 §A4).
    if (file.purpose === StoredFilePurpose.CompanyLogo) throw new Error("A company's logo is never erased.");
    await storageUtil.remove(file.storageKey);
    await StoredFile.updateOne({ _id: fileId, purgedAt: { $exists: false } }, { $set: { purgedAt: new Date() } });
  }

  // A receipt this user may see, or 404 (another organisation's id, or a
  // rep's look at a receipt that isn't theirs, answers the same).
  public async receiptFor(user: IUser, fileId: Types.ObjectId | string) {
    const file = await StoredFile.findById(fileId).lean<IStoredFile>();
    if (!file || file.purpose !== StoredFilePurpose.Receipt) throw new AppError(404, RECEIPT_NOT_FOUND);
    if (user.role === Role.OwnerAdmin || String(file.uploadedBy) === String(user._id)) return file;
    const payments = await Payment.find({ receiptHash: file.sha256, receiptFileId: file._id }).select("_id").lean();
    const states = await PaymentState.find({ paymentId: { $in: payments.map((payment) => payment._id) }, currentBuyerId: { $exists: true } })
      .select("currentBuyerId")
      .lean();
    const theirs = await Buyer.exists({ _id: { $in: states.flatMap((state) => (state.currentBuyerId ? [state.currentBuyerId] : [])) }, assignedUserId: user._id }).setOptions({ withRemoved: true });
    if (!theirs) throw new AppError(404, RECEIPT_NOT_FOUND);
    return file;
  }

  public async readReceipt(user: IUser, fileId: string) {
    const file = await this.receiptFor(user, fileId);
    if (file.buyerRemovedAt) throw new AppError(410, "This photo was removed with the buyer's details.");
    if (file.purgedAt) throw new AppError(410, "This receipt has been deleted under the retention rules.");
    const bytes = await storageUtil.get(file.storageKey);
    if (!bytes) throw new AppError(404, RECEIPT_NOT_FOUND);
    return { file, bytes };
  }

  // The receipt a payment is being recorded with: uploaded in this
  // organisation by this person (an Owner/Admin may use anyone's).
  public async receiptToAttach(user: IUser, fileId: string) {
    const file = await StoredFile.findById(fileId).lean<IStoredFile>();
    const mine = file && (user.role === Role.OwnerAdmin || String(file.uploadedBy) === String(user._id));
    if (!file || file.purpose !== StoredFilePurpose.Receipt || !mine) throw new AppError(404, RECEIPT_NOT_FOUND);
    if (file.buyerRemovedAt) throw new AppError(410, "This photo was removed with the buyer's details. Add it again.");
    if (file.purgedAt) throw new AppError(410, "This photo is no longer kept, because no payment was recorded with it for 30 days. Add it again.");
    return file;
  }
}

export const storedFileService = new StoredFileService();
