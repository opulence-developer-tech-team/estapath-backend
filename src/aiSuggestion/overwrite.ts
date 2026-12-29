import { Types } from "mongoose";
import { AuditEntity } from "../auditEvent/enum";
import { requestContext } from "../utils/requestContext";
import { AiSuggestion } from "./entity";
import { AiSuggestionKind } from "./enum";

export interface ISuggestionsOf {
  inspectionIds: Types.ObjectId[];
  // Their payments were recorded from these.
  suggestionIds: Types.ObjectId[];
  receiptHashes: string[];
}

const LEFT_OUT = "$$REMOVE";
// The field when it is there, with `kept` in place of its contents.
const emptied = (field: string, kept: Record<string, unknown>) => ({ $cond: [{ $eq: [{ $type: `$${field}` }, "object"] }, kept, LEFT_OUT] });

/**
 * What the AI said of a buyer whose details were removed. A suggestion's kind,
 * answer and dates stay (Performance counts them); its contents go. A decided
 * suggestion never changes otherwise, so this goes past the model and names
 * the organisation itself. A test checks that the removal is the only caller.
 */
export const overwriteSuggestions = async (buyerId: Types.ObjectId, { inspectionIds, suggestionIds, receiptHashes }: ISuggestionsOf) => {
  const organizationId = requestContext.getOrganizationId();
  if (!organizationId) throw new Error("Suggestions are overwritten only inside an organisation.");
  await AiSuggestion.collection.updateMany(
    {
      organizationId,
      $or: [
        // A chat read has always written "Buyer", everything else "buyer".
        { subjectEntity: { $in: [AuditEntity.Buyer, "Buyer"] }, subjectId: buyerId },
        { subjectEntity: AuditEntity.Inspection, subjectId: { $in: inspectionIds } },
        { _id: { $in: suggestionIds } },
        { kind: AiSuggestionKind.ReceiptMatch, "receipt.receiptHash": { $in: receiptHashes } },
        // Read, never recorded, and most likely theirs.
        { kind: AiSuggestionKind.ReceiptMatch, "receipt.matches.0.buyerId": buyerId, "editedReceipt.buyerId": { $in: [null, buyerId] } },
      ],
    },
    [
      {
        $set: {
          reasons: [],
          receipt: emptied("receipt", {
            input: "$receipt.input",
            isReceipt: "$receipt.isReceipt",
            amountConfidence: "$receipt.amountConfidence",
            dateConfidence: "$receipt.dateConfidence",
            receiptHash: "$receipt.receiptHash",
            receiptFileId: "$receipt.receiptFileId",
            read: { $literal: {} },
            warnings: [],
            matches: [],
          }),
          chat: emptied("chat", { chatImportId: "$chat.chatImportId", slot: "$chat.slot", proposal: { $literal: {} }, quotes: [] }),
          inspection: emptied("inspection", { $literal: {} }),
          draft: emptied("draft", { $literal: {} }),
          editedReceipt: LEFT_OUT,
          editedChat: LEFT_OUT,
          editedInspection: LEFT_OUT,
          editedOutput: LEFT_OUT,
        },
      },
    ]
  );
};
