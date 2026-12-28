import crypto from "crypto";
import { ClientSession, Types } from "mongoose";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { StoredFile } from "../storedFile/entity";
import { ReceiptMimeType, ScanStatus, StoredFilePurpose } from "../storedFile/enum";
import { readPicture } from "../storedFile/picture";
import { IUser } from "../user/interface";
import { storageUtil } from "../utils/storage";
import { transactionUtil } from "../utils/transaction";
import { COMPANY_LOGO } from "./constants";
import { organizationService } from "./service";

const WORDS = {
  notOne: "A logo must be a picture (JPEG, PNG or WebP).",
  unreadable: "This picture couldn't be read. Choose another one.",
  moving: "Moving images can't be used. Choose a still picture.",
  tooBig: "This picture has too many pixels. Choose a smaller one.",
  tooSmall: `This picture is too small to print well (at least ${COMPANY_LOGO.minSide} pixels on each side).`,
};

/**
 * The company's logo (17 §A4). A new one is a new file and the old one stays:
 * each receipt holds the id of the logo it was made with, and must come out
 * the same years later. Made again from its pixels, on white, as a JPEG:
 * nothing of the original file is kept.
 */
class CompanyLogoService {
  public async save(organizationId: Types.ObjectId, user: IUser, picture: Buffer) {
    const image = await readPicture(picture, COMPANY_LOGO, WORDS);
    const bytes = await image.resize({ width: COMPANY_LOGO.width, height: COMPANY_LOGO.height, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: COMPANY_LOGO.quality }).toBuffer();
    const storageKey = `org/${String(organizationId)}/${StoredFilePurpose.CompanyLogo}/${crypto.randomUUID()}`;
    // The bytes first: a record never points at a file that isn't there.
    await storageUtil.put(storageKey, bytes);
    try {
      return await transactionUtil.run(async (session) => {
        const [file] = await StoredFile.create(
          [{ purpose: StoredFilePurpose.CompanyLogo, storageKey, mimeType: ReceiptMimeType.Jpeg, sizeBytes: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), uploadedBy: user._id, scanStatus: ScanStatus.Clean }],
          { session }
        );
        return this.use(organizationId, file._id, session);
      });
    } catch (error) {
      // Never used by anything: only this upload's own bytes.
      await storageUtil.remove(storageKey);
      throw error;
    }
  }

  /** New receipts are made without one; the file and old receipts stay. */
  public async takeOff(organizationId: Types.ObjectId) {
    return transactionUtil.run((session) => this.use(organizationId, null, session));
  }

  private async use(id: Types.ObjectId, logoFileId: Types.ObjectId | null, session: ClientSession) {
    const updated = await organizationService.updateSettings(id, { logoFileId }, session);
    await auditEventService.record({ action: AuditAction.OrganizationSettingsUpdated, entity: AuditEntity.Organization, entityId: id, details: { hasLogo: Boolean(logoFileId) } }, session);
    return updated!;
  }

  /** One of this company's logos, today's or an older receipt's. */
  public async read(id: Types.ObjectId) {
    const file = await StoredFile.findOne({ _id: id, purpose: StoredFilePurpose.CompanyLogo }).select("storageKey").lean();
    const bytes = file && (await storageUtil.get(file.storageKey));
    // Never left off quietly: the receipt would no longer be the same file.
    if (!bytes) throw new Error("A company logo's file is missing.");
    return bytes;
  }
}

export const companyLogoService = new CompanyLogoService();
