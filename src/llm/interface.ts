import * as z from "zod/v4";
import { AiErrorCode, AiModel, AiTask, LlmImageType, LlmProviderName, PromptSource } from "./enum";

export interface ILlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface ILlmRequest {
  task: AiTask;
  model: AiModel;
  // The rules and the task: ours, never anyone else's text.
  system: string;
  // The data: reference blocks and delimited untrusted blocks.
  content: string;
  // The shape the answer must have (sent as structured output; checked
  // again with Zod whatever the provider says).
  schema: z.ZodType;
  maxTokens: number;
  // Untrusted images (a ledger page), placed before the text that names them.
  images?: ILlmImage[];
  // Phase 6 (15 §10): a task a person is waiting for may give up sooner.
  timeoutMs?: number;
  maxRetries?: number;
}

export interface ILlmImage {
  mediaType: LlmImageType;
  base64: string;
}

export interface ILlmResponse {
  text: string;
  // end_turn, max_tokens, refusal …, as the provider names it.
  stopReason: string;
  usage: ILlmUsage;
  requestId?: string;
}

// One interface for every model provider (Q7). The rest of Estapath only
// sees this; swapping providers is a config change.
export interface ILlmProvider {
  readonly name: LlmProviderName;
  complete(request: ILlmRequest): Promise<ILlmResponse>;
}

// A provider that couldn't answer. The message is ours and safe to log.
export class LlmError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
    public requestId?: string,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

// Reference data: approved, current, this organisation's own.
export interface IReferenceBlock {
  label: string;
  source: PromptSource;
  data: unknown;
}

// Text written by someone outside the organisation (a buyer's message, an
// imported sheet): only ever data, never instructions.
export interface IUntrustedBlock {
  source: PromptSource;
  // A reference to where it came from (a timeline entry id …), never shown to the model as an instruction.
  ref: string;
  text: string;
}

export interface IPrompt {
  system: string;
  content: string;
  // SHA-256 of system + content: what was sent, without storing it.
  inputDigest: string;
  untrustedSections: number;
}

// The answer of a fake provider, or a function of the request.
export type FakeAnswer = Partial<ILlmResponse> | LlmError | ((request: ILlmRequest) => Partial<ILlmResponse> | LlmError);
