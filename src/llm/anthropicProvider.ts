import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { AiErrorCode, LlmProviderName } from "./enum";
import { ILlmProvider, ILlmRequest, ILlmResponse, LlmError } from "./interface";

interface IAnthropicOptions {
  apiKey: string;
  timeoutMs: number;
  maxRetries: number;
  // Tests only: answers without the network.
  fetch?: typeof fetch;
}

// The provider's errors, as ours. Only codes and our own words: the
// provider's message can quote the request, which may hold buyer text.
const toLlmError = (error: unknown): LlmError => {
  const requestId = (error as { requestID?: string | null }).requestID ?? undefined;
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new LlmError(AiErrorCode.Timeout, "The AI provider took too long to answer.", requestId);
  if (error instanceof Anthropic.APIConnectionError) return new LlmError(AiErrorCode.Unavailable, "The AI provider couldn't be reached.", requestId);
  if (error instanceof Anthropic.RateLimitError) return new LlmError(AiErrorCode.RateLimited, "The AI provider is limiting requests.", requestId);
  if (error instanceof Anthropic.APIError) {
    if (error.status === 529) return new LlmError(AiErrorCode.Overloaded, "The AI provider is overloaded.", requestId);
    if (error.status && error.status >= 500) return new LlmError(AiErrorCode.Unavailable, `The AI provider failed (${error.status}).`, requestId);
    // 400 (also when the account's spend limit is reached), 401, 403, 404, 413.
    return new LlmError(AiErrorCode.ProviderRejected, `The AI provider refused the request (${error.status}).`, requestId);
  }
  return new LlmError(AiErrorCode.Unavailable, "The AI provider couldn't be reached.");
};

// Claude through the official SDK. The SDK retries 408, 409, 429 and 5xx
// (529 overloaded included) with exponential backoff, honouring
// retry-after; this adds the timeout, the structured-output schema and
// typed errors. No tools are ever given to the model: it can only answer.
export class AnthropicProvider implements ILlmProvider {
  public readonly name = LlmProviderName.Anthropic;
  private client: Anthropic;

  constructor(options: IAnthropicOptions) {
    this.client = new Anthropic({ apiKey: options.apiKey, timeout: options.timeoutMs, maxRetries: options.maxRetries, ...(options.fetch && { fetch: options.fetch }) });
  }

  public async complete(request: ILlmRequest): Promise<ILlmResponse> {
    try {
      const { data: message, request_id } = await this.client.messages
        .create(
          {
          model: request.model,
          max_tokens: request.maxTokens,
          system: request.system,
          messages: [
            {
              role: "user",
              // Images first, then the text that frames them (the vision guide's order).
              content: request.images?.length
                ? [
                    ...request.images.map((image) => ({ type: "image" as const, source: { type: "base64" as const, media_type: image.mediaType, data: image.base64 } })),
                    { type: "text" as const, text: request.content },
                  ]
                : request.content,
            },
          ],
          // Structured output: the answer is constrained to the schema. We
          // still check it ourselves (lengths aren't enforced by the API).
          output_config: { format: zodOutputFormat(request.schema) },
          },
          { ...(request.timeoutMs !== undefined && { timeout: request.timeoutMs }), ...(request.maxRetries !== undefined && { maxRetries: request.maxRetries }) }
        )
        .withResponse();

      const text = message.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("");
      return {
        text,
        stopReason: message.stop_reason ?? "unknown",
        requestId: request_id ?? undefined,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
          cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
        },
      };
    } catch (error) {
      throw toLlmError(error);
    }
  }
}
