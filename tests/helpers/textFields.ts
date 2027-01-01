// What a removal does with every field of every collection that can hold words
// (18 §E6, test 2). A new field that isn't here fails the test. Choose:
//
//   REMOVED    it can say something about a buyer. Overwrite it in
//              src/buyerRemoval, and fill it in tests/helpers/fullBuyer.ts.
//   KEPT       it can, and must stay: say why.
//   NOT_ABOUT  it is never about a buyer.

export const REMOVED: Record<string, string[]> = {
  aisuggestions: ["chat", "draft", "editedChat", "editedInspection", "editedOutput.question", "editedOutput.reason", "editedReceipt", "inspection", "reasons", "receipt"],
  buyercontacts: ["address"],
  buyers: [
    "aiSummary.text", "city", "countryCode", "importRef", "interests.notes", "language", "lostNote", "name", "nameLower", "nextAction", "notes",
    "openMessages.key", "openMessages.words", "messageDrafts.fingerprint", "pauseReason", "phoneE164", "timezone",
  ],
  chatimports: ["aiOutput", "dateExample", "notice", "originalName", "removeReason", "senders.label", "senders.why"],
  idempotencyrecords: ["responseBody"],
  importbatches: ["dryRun", "files.name", "notice", "sheet", "sheetNames", "undoReason"],
  importrows: ["buyerKey", "cells.text", "dryRunError", "fields.text", "fields.value", "issues.detail", "ref", "saleKey", "values.buyerName", "values.email", "values.notes", "values.phoneE164", "values.reference"],
  inspections: ["cancelReason", "mark.stageBefore.lostNote", "outcome.nextAction", "outcome.notes", "outcome.objections", "outcome.repNote"],
  issuedreceiptparties: ["buyerName"],
  paymentparties: ["senderBank", "senderName"],
  storedfiles: ["originalName"],
  timelineevents: ["after.nextAction", "before.nextAction", "body", "data", "fromE164", "notes", "senderLabel", "toE164"],
  units: ["importRef"],
};

const MONEY = "the money record is never changed; staff may have typed a name (18 §E5, for the lawyer: E9)";
const FILE_NAME = "the money record's reference: the name the company gave a spreadsheet, and a row's number";

export const KEPT: Record<string, Record<string, string>> = {
  airuns: { errorDetail: "no words of a buyer are stored by design; the first test proves it" },
  auditevents: { details: "ids, amounts and reasons typed by staff; the activity log is never changed" },
  buyerremovals: {
    "locked.name": "the locked record, erased by itself on its day",
    "locked.phoneE164": "the locked record, erased by itself on its day",
    "locked.senderNames": "the locked record, erased by itself on its day",
  },
  importbatches: { result: "counts and totals only" },
  importrows: { "values.planName": "a plan's name; the row goes after 90 days", "values.unitLabel": "a plot's label; the row goes after 90 days" },
  inspectiondays: {
    note: "it is about the whole day; one that names the buyer is shown before confirming",
    cancelReason: "it is about the whole day",
    meetingPoint: "it is about the whole day",
  },
  issuedreceipts: { "facts.reference": "the payment's reference, part of the money record" },
  ledgerentries: { reason: MONEY },
  paymentevents: { reason: MONEY, "refund.payoutReference": MONEY },
  payments: { importRef: FILE_NAME, reference: MONEY },
  sales: { cancelReason: MONEY, importRef: FILE_NAME, "planSnapshot.name": MONEY },
  scheduleversions: { changeReason: MONEY, "planSnapshot.name": MONEY },
};

export const NOT_ABOUT: Record<string, string[]> = {
  airuns: ["inputRef.entity", "promptVersion", "providerRequestId"],
  aisuggestions: ["appliedEffects.entity", "output.question", "output.reason", "subjectEntity"],
  auditevents: ["requestId"],
  auththrottles: ["emailHash"],
  buyerattributions: ["adId", "adName", "formId", "landingUrl", "refCode", "utm.campaign", "utm.content", "utm.medium", "utm.source", "utm.term"],
  campaigns: ["destinationPageId", "destinationPhoneE164", "name", "prefilledMessage", "refCode"],
  chatimports: ["timezone"],
  estates: ["description", "location.address", "location.area", "location.city", "location.mapUrl", "location.region", "name", "page.slug"],
  estatephotos: ["variants.mimeType"],
  // A company's own person signing in with Google: never a buyer. Gone within the hour.
  googlesignins: ["codeVerifier", "companyName", "email", "firstName", "lastName", "nonce", "returnTo", "state", "sub"],
  idempotencyrecords: ["route"],
  importbatches: ["mapping.blocks.columns.column", "mapping.blocks.columns.header", "planChoices.name", "planChoices.terms.name"],
  importrows: ["cells.column", "values.paymentDate", "values.saleDate"],
  inspectiondays: ["timezone"],
  inspections: ["timezone"],
  invitations: ["email", "firstName", "tokenHash"],
  issuedreceiptparties: ["confirmedByName"],
  issuedreceipts: ["facts.amountInWords", "facts.company.address", "facts.company.name", "facts.company.phone", "facts.company.registrationNumber", "facts.estateName", "facts.symbol", "facts.unitLabel"],
  ledgerentries: ["operationId"],
  linkclicks: ["utm.campaign", "utm.content", "utm.medium", "utm.source", "utm.term"],
  organizations: ["locale", "name", "settings.address", "settings.hiddenSources", "settings.registrationNumber", "settings.salesPhoneE164", "setup.skipped", "suspendedReason", "timezone"],
  paymentevents: ["chainKey"],
  paymentplans: ["name"],
  paymentstates: ["lastOperationId"],
  platformadmins: ["email", "firstName", "lastName", "passwordHash"],
  propertyinfoversions: [
    "content.approvedOffers.code", "content.approvedOffers.description", "content.extraFees.name", "content.extraFees.note", "content.faqs.answer", "content.faqs.key",
    "content.faqs.question", "content.included", "content.infrastructure.item", "content.infrastructure.note", "content.inspection.meetingPoint", "content.inspection.times",
    "content.locationDescription", "content.paymentPlans.summary", "content.photos.caption", "content.prices.note", "content.prices.sizeLabel", "content.titleDocuments.note",
    "content.titleDocuments.type", "content.videos.title",
  ],
  // The public estate page saves a visit or a share: no buyer is named.
  publicidempotencyrecords: ["responseBody", "route"],
  saleaccounts: ["lastOperationId"],
  sessions: ["ipHash", "previousRefreshTokenHash", "refreshTokenHash", "userAgent"],
  storedfiles: ["mimeType"],
  supportaccessgrants: ["reason"],
  timelineevents: ["kind", "relatedEntity"],
  trackedlinks: ["adId", "label", "utmDefaults.campaign", "utmDefaults.content", "utmDefaults.medium", "utmDefaults.source", "utmDefaults.term"],
  units: ["label", "size.unit"],
  users: ["email", "emailVerificationOtpHash", "emailVerifiedCodeHash", "firstName", "googleEmail", "googleSub", "lastName", "passwordHash", "passwordResetOtpHash", "phoneE164", "signUpAgain.browserHash", "signUpAgain.passwordHash", "signUpBrowserHash"],
};
