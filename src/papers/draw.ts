import { drawStatement } from "../buyerStatement/file";
import { LAYOUTS } from "../issuedReceipt/layouts";
import { PaperKind } from "./enum";
import { IDrawing } from "./interface";

// One file, drawn where it is called: in the thread (thread.ts), never by a
// request. Bytes that crossed to a thread arrive as a plain Uint8Array.
export const drawPaper = (drawing: IDrawing): Promise<Buffer> => {
  const logo = drawing.logo && Buffer.from(drawing.logo);
  if (drawing.kind === PaperKind.Receipt) return LAYOUTS[drawing.layout].draw(drawing.paper, logo, drawing.at);
  return drawStatement(drawing.paper, drawing.madeOn, logo, drawing.at);
};
