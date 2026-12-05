import { CustomRequest } from "../utils/interface";
import { ILedgerActor } from "./interface";

// Who is acting on the ledger, from a signed-in request.
export const ledgerActor = (req: CustomRequest): ILedgerActor => ({
  _id: req.userId!,
  role: req.user!.role,
  permissions: req.user!.permissions ?? [],
});
