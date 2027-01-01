// Every entity, so scripts that need all models (index sync, seed) register
// them without loading the HTTP app.
import "../organization/entity";
import "../user/entity";
import "../session/entity";
import "../googleSignIn/entity";
import "../invitation/entity";
import "../auditEvent/entity";
import "../platformAdmin/entity";
import "../supportAccess/entity";
import "../authThrottle/entity";
import "../estate/entity";
import "../unit/entity";
import "../paymentPlan/entity";
import "../propertyInfo/entity";
import "../buyer/entity";
import "../buyerContact/entity";
import "../timeline/entity";
import "../campaign/entity";
import "../trackedLink/entity";
import "../buyerAttribution/entity";
import "../inspection/entity";
// Phase 4: sales, schedules, payments, ledger.
import "../sale/entity";
import "../scheduleVersion/entity";
import "../instalment/entity";
import "../saleAccount/entity";
import "../payment/entity";
import "../paymentParty/entity";
import "../paymentEvent/entity";
import "../paymentState/entity";
import "../ledgerEntry/entity";
import "../idempotency/entity";
import "../publicIdempotency/entity";
import "../storedFile/entity";
// Phase 5a: Estapath AI.
import "../aiRun/entity";
import "../aiSuggestion/entity";
import "../ai/alertEntity";
// 10 December: estate photos and the public estate page.
import "../estatePhoto/entity";
import "../estatePage/entity";
// Phase 5b: importing records.
import "../importBatch/entity";
import "../chatImport/entity";
import "../importRow/entity";
// Phase 7: figures typed for the months before Estapath.
import "../metricBaseline/entity";
// Phase 7b: receipts for buyers, and group inspection days.
import "../issuedReceipt/entity";
import "../inspectionDay/entity";
// Phase 8.1: buyers whose personal details were removed.
import "../buyerRemoval/entity";
