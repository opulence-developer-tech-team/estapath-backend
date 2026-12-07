import config from "../config";
import { AnthropicProvider } from "./anthropicProvider";
import { FakeProvider } from "./fakeProvider";
import { LlmProviderName } from "./enum";
import { ILlmProvider } from "./interface";

// The one fake instance, so tests can script it.
export const fakeProvider = new FakeProvider();

let provider: ILlmProvider | undefined;

// The configured provider, built on first use (config.ai.provider).
export const llmProvider = (): ILlmProvider => {
  provider ??=
    config.ai.provider === LlmProviderName.Anthropic
      ? new AnthropicProvider({ apiKey: config.ai.anthropicApiKey, timeoutMs: config.ai.timeoutMs, maxRetries: config.ai.maxRetries })
      : fakeProvider;
  return provider;
};
