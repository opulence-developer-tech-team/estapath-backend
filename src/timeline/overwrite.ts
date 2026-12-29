import { Types } from "mongoose";
import { REMOVED_WORDS } from "../buyerRemoval/constants";
import { requestContext } from "../utils/requestContext";
import { TimelineEvent } from "./entity";

// What a system event may still say of a removed buyer: codes, ids, dates and
// amounts. Anything else, a reason somebody typed for one, goes. A key added
// later goes too, until it is written here.
const EVENT_DATA_KEPT = [
  "stage", "source", "assignedUserId", "campaignId", "refCode", "importBatch",
  "from", "to", "via", "lostReason", "fromUserId", "toUserId",
  "inspectionId", "groupDayId", "type", "scheduledAt", "estateName", "rescheduled", "status", "interestLevel",
  "unitId", "unitLabel", "priceMinor", "depositMinor", "currency", "instalments", "appliedMinor", "paidMinor", "creditMinor", "amountMinor",
  "keptInstalments", "newInstalments", "fromSequence", "toSequence", "reallocationId",
  "chatImportId", "added", "summaryCleared", "kind", "edited", "flagType", "changed",
];

/**
 * The only change ever made to a timeline (18 §E7): the words about a buyer
 * whose details were removed. What happened, when, and who of the company did
 * it stay, because figures count them. It goes past the model, which refuses
 * every update, so the organisation is named here. A test checks that the
 * removal is the only caller.
 */
export const overwriteTimeline = async (buyerId: Types.ObjectId) => {
  const organizationId = requestContext.getOrganizationId();
  if (!organizationId) throw new Error("A timeline is overwritten only inside an organisation.");
  const theirs = { organizationId, buyerId };
  await TimelineEvent.collection.updateMany({ ...theirs, body: { $exists: true, $ne: REMOVED_WORDS } }, { $set: { body: REMOVED_WORDS } });
  await TimelineEvent.collection.updateMany({ ...theirs, senderLabel: { $exists: true, $ne: REMOVED_WORDS } }, { $set: { senderLabel: REMOVED_WORDS } });
  await TimelineEvent.collection.updateMany(theirs, { $unset: { notes: "", fromE164: "", toE164: "", "before.nextAction": "", "after.nextAction": "" } });
  await TimelineEvent.collection.updateMany({ ...theirs, data: { $type: "object" } }, [
    {
      $set: {
        data: {
          $arrayToObject: {
            $filter: { input: { $objectToArray: "$data" }, cond: { $and: [{ $in: ["$$this.k", EVENT_DATA_KEPT] }, { $ne: [{ $type: "$$this.v" }, "object"] }] } },
          },
        },
      },
    },
  ]);
};
