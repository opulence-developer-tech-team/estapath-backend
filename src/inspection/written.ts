import { InspectionStatus } from "./enum";
import { IInspection } from "./interface";

// Somebody has written how it went: more than an empty form.
export const isWrittenDown = ({ outcome }: Pick<IInspection, "outcome">) =>
  Boolean(outcome && (outcome.interestLevel || outcome.objections?.length || outcome.notes || outcome.unitIdsOfInterest?.length || outcome.nextAction || outcome.repNote));

// They were marked as Came, and nobody was asked how it went yet (17 §B4). A
// person who saved the form empty was asked, and had nothing to say.
export const needsOutcome = (inspection: Pick<IInspection, "status" | "outcome">) => inspection.status === InspectionStatus.Completed && !inspection.outcome;
