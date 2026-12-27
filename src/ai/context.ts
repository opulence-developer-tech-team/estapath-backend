import { Types } from "mongoose";
import { publicHouse } from "../unit/house";
import { propertyInfoService } from "../propertyInfo/service";
import { IApprovedForAi } from "../propertyInfo/interface";
import { Buyer } from "../buyer/entity";
import { PromptSource } from "../llm/enum";
import { IReferenceBlock, IUntrustedBlock } from "../llm/interface";
import { withoutHidden } from "../llm/promptBuilder";
import { maskNoteForPrompt, withoutName } from "../chatImport/mask";

// How many recent enquiry notes go into one prompt.
const MAX_ENQUIRY_NOTES = 20;

export interface ISuggestQuestionsContext {
  approved: IApprovedForAi;
  reference: IReferenceBlock[];
  untrusted: IUntrustedBlock[];
}

/**
 * Everything "Suggest buyer questions" sends, and nothing else (03 §E).
 * Every read runs in the request's organisation (tenant plugin): another
 * organisation's estate gives null, another organisation's buyers are never
 * read. Only the latest APPROVED information of an active estate is used;
 * drafts never are. Buyers' notes are sent without the buyer's name, phone
 * numbers, emails, or bank and identity numbers, also when typed in the note.
 */
class AiContextService {
  public async suggestQuestions(estateId: Types.ObjectId | string): Promise<ISuggestQuestionsContext | null> {
    const approved = await propertyInfoService.getApprovedForAi(estateId);
    if (!approved) return null;

    const buyers = await Buyer.find({ "interests.estateIds": approved.estate.id, "interests.notes": { $nin: [null, ""] } })
      .select("name countryCode interests.notes")
      .sort({ enquiredAt: -1 })
      .limit(MAX_ENQUIRY_NOTES)
      .lean<{ _id: Types.ObjectId; name: string; countryCode: string; interests: { notes?: string } }[]>();

    const { content } = approved;
    return {
      approved,
      reference: [
        {
          label: "estate",
          source: PromptSource.ApprovedPropertyInfo,
          data: {
            name: approved.estate.name,
            location: approved.estate.location,
            approvedVersion: approved.version,
            prices: content.prices.map(({ unitType, sizeLabel, house, note }) => ({ unitType, sizeLabel, house: publicHouse(house), note })),
            paymentPlans: content.paymentPlans.map((plan) => plan.summary),
            titleDocuments: content.titleDocuments,
            infrastructure: content.infrastructure,
            inspection: content.inspection,
            included: content.included ?? [],
            extraFees: (content.extraFees ?? []).map(({ name, whenPaid, note }) => ({ name, whenPaid, note })),
            noExtraFees: Boolean(content.noExtraFees),
            questionsAlreadyAnswered: content.faqs.map((faq) => faq.question),
            locationDescription: content.locationDescription,
            // What the approved photos and videos show (never their files).
            photos: (content.photos ?? []).map(({ kind, caption }) => ({ kind, caption })),
            videos: (content.videos ?? []).map(({ title, host }) => ({ title, host })),
          },
        },
      ],
      untrusted: buyers.map((buyer) => ({ source: PromptSource.BuyerEnquiryNote, ref: String(buyer._id), text: withoutName(maskNoteForPrompt(withoutHidden(buyer.interests.notes!), buyer.countryCode), buyer.name) })),
    };
  }
}

export const aiContextService = new AiContextService();
