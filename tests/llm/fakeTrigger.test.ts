import { describe, expect, it } from "vitest";
import { FAKE_UNAVAILABLE, FakeProvider } from "../../src/llm/fakeProvider";
import { AiErrorCode, AiModel, AiTask } from "../../src/llm/enum";
import { LlmError } from "../../src/llm/interface";

// 5d: the walkthrough shows "Estapath AI is unavailable" on the Docker stack,
// which runs the fake provider. Text holding the marker makes the fake fail
// as a real outage does; nothing else changes how it answers.

const request = (content: string) => ({ task: AiTask.InspectionOutcome, model: AiModel.Haiku55, system: "s", content, schema: undefined as never, maxTokens: 10 });

describe("the fake provider's outage marker", () => {
  it("fails as unavailable when the text sent holds the marker", async () => {
    const fake = new FakeProvider();
    const error = await fake.complete(request(`liked plot 12 ${FAKE_UNAVAILABLE}`)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).code).toBe(AiErrorCode.Unavailable);
    expect(fake.calls).toHaveLength(1);
  });

  it("answers as usual without it, and a scripted answer still comes first", async () => {
    const fake = new FakeProvider();
    expect((await fake.complete(request("liked plot 12"))).stopReason).toBe("end_turn");
    fake.script({ text: "{}" });
    expect((await fake.complete(request(FAKE_UNAVAILABLE))).text).toBe("{}");
  });
});
