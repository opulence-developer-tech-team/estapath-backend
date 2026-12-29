export enum PaperKind {
  Receipt = "receipt",
  Statement = "statement",
}

// What the drawing thread sends back.
export enum DrawingResult {
  Done = "done",
  Failed = "failed",
}
