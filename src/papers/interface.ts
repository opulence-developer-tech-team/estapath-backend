import { IReceiptPaper } from "../issuedReceipt/interface";
import { IStatementPaper } from "../buyerStatement/interface";
import { DrawingResult, PaperKind } from "./enum";

export interface IReceiptDrawing {
  kind: PaperKind.Receipt;
  layout: number;
  paper: IReceiptPaper;
  logo: Buffer | null;
  at: Date;
}

export interface IStatementDrawing {
  kind: PaperKind.Statement;
  paper: IStatementPaper;
  madeOn: string;
  logo: Buffer | null;
  at: Date;
}

// Everything a file is drawn from: plain values, so they can go to a thread.
export type IDrawing = IReceiptDrawing | IStatementDrawing;

export interface IDrawingTask {
  id: number;
  drawing: IDrawing;
}

export type IDrawingAnswer = { id: number; result: DrawingResult.Done; bytes: Uint8Array } | { id: number; result: DrawingResult.Failed; reason: string };
