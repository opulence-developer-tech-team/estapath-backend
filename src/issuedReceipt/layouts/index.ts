import { IReceiptLayout } from "../interface";
import { layoutV1 } from "./v1";

// Every layout a receipt was ever made with. None is taken out.
export const LAYOUTS: Record<number, IReceiptLayout> = { 1: layoutV1 };
