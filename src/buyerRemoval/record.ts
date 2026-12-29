import { IDENTITY_RECORD_KEEPS } from "./constants";
import { IdentityRecordPart } from "./enum";
import { IIdentityRecord } from "./interface";

/** What the locked record keeps, by the one list of it. */
export const identityRecord = (all: Required<IIdentityRecord> | IIdentityRecord): IIdentityRecord => {
  const keeps = (part: IdentityRecordPart) => IDENTITY_RECORD_KEEPS.includes(part);
  return {
    ...(keeps(IdentityRecordPart.Name) && { name: all.name }),
    ...(keeps(IdentityRecordPart.Phone) && { phoneE164: all.phoneE164 }),
    ...(keeps(IdentityRecordPart.SenderNames) && { senderNames: all.senderNames }),
    ...(keeps(IdentityRecordPart.ReceiptPhotos) && { receiptFileIds: all.receiptFileIds }),
  };
};
