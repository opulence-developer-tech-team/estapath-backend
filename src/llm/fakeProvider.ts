import { AiErrorCode, AiTask, LlmProviderName } from "./enum";
import { FakeAnswer, ILlmProvider, ILlmRequest, ILlmResponse, LlmError } from "./interface";
import { fakeMapping, fakeReadPhoto, fakeReadRows } from "../importBatch/fakeAnswers";
import { fakeReceiptImage, fakeReceiptText } from "../receipt/fakeAnswers";
import { fakeChatRead } from "../chatImport/fakeAnswers";
import { fakeInspectionOutcome } from "../inspection/fakeAnswers";
import { fakeDraftMessage } from "../buyerMessage/fakeAnswers";

// What the fake provider answers when nothing is scripted: a believable,
// valid answer for each task, so local development and the walkthrough
// work without a key.
const DEFAULT_ANSWERS: Record<AiTask, (request: ILlmRequest) => unknown> = {
  [AiTask.SuggestBuyerQuestions]: () => ({
    questions: [
      { question: "Is there a service charge after allocation, and how often is it paid?", reason: "Buyers often ask about running costs." },
      { question: "Can I visit the estate on a weekday if I can't make the weekend inspection?", reason: "Inspection days are weekends only." },
      { question: "How long after full payment will I receive my allocation letter?", reason: "Buyers ask when they get their documents." },
    ],
  }),
  // 5b: computed from the request, so a fake import still reads the file.
  [AiTask.ImportMapColumns]: fakeMapping,
  [AiTask.ImportReadRows]: fakeReadRows,
  [AiTask.ImportReadPhoto]: fakeReadPhoto,
  // 5c: the usual alert labels from pasted text; a fixed receipt for images.
  [AiTask.ReceiptReadImage]: fakeReceiptImage,
  [AiTask.ReceiptReadText]: fakeReceiptText,
  // 5d: read from the packed chat lines (quotes are always in their message).
  [AiTask.ChatRead]: fakeChatRead,
  // 5d: read from the rep's (masked) note; it never invents a figure.
  [AiTask.InspectionOutcome]: fakeInspectionOutcome,
  // Phase 6: other words than the template's, with the markers asked for.
  [AiTask.DraftMessage]: fakeDraftMessage,
};

// 5d: the walkthrough's way to show "Estapath AI is unavailable" on the
// Docker stack: text sent holding this marker makes the fake fail as a real
// outage does. Only the fake reads it; production never runs the fake
// (config refuses it unless APP_URL is localhost).
export const FAKE_UNAVAILABLE = "FAKE-AI-UNAVAILABLE";

// About four characters to a token, as a stand-in for real counts.
const estimateTokens = (text: string) => Math.max(1, Math.ceil(text.length / 4));

/**
 * Scripted answers, no network, no cost (Q7: "a fake provider for tests and
 * development"). Tests queue answers with script(); each call takes the next
 * one, or the task's default when the queue is empty. An LlmError in the
 * queue is thrown, as a real provider's failure would be.
 */
export class FakeProvider implements ILlmProvider {
  public readonly name = LlmProviderName.Fake;
  private queue: FakeAnswer[] = [];
  public readonly calls: ILlmRequest[] = [];

  public script(...answers: FakeAnswer[]) {
    this.queue.push(...answers);
  }

  public reset() {
    this.queue = [];
    this.calls.length = 0;
  }

  public async complete(request: ILlmRequest): Promise<ILlmResponse> {
    this.calls.push(request);
    const next = this.queue.shift();
    const answer = typeof next === "function" ? next(request) : next;
    if (answer instanceof LlmError) throw answer;
    if (!next && request.content.includes(FAKE_UNAVAILABLE)) throw new LlmError(AiErrorCode.Unavailable, "fake outage (marker in the text)");

    const text = answer?.text ?? JSON.stringify(DEFAULT_ANSWERS[request.task](request));
    return {
      text,
      stopReason: answer?.stopReason ?? "end_turn",
      requestId: answer?.requestId ?? `fake_${this.calls.length}`,
      usage: answer?.usage ?? {
        inputTokens: estimateTokens(request.system + request.content),
        outputTokens: estimateTokens(text),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    };
  }
}
