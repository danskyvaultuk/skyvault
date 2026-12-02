import { describe, expect, it } from "vitest";
import {
  EMPTY_INSTRUCTIONS_REFUSAL,
  INSTRUCTIONS_LIMIT,
  LONG_INSTRUCTIONS_REFUSAL,
  MODEL_REFUSAL,
  TEST_RUN_MODELS,
  checkRunOptions,
  modelChoices,
  modelName,
} from "./testRunOptions";

const STANDARD = "The standard instructions";

describe("modelChoices (SPEC-039 A1)", () => {
  it("lists the customers' model first and marked, then the others, each once", () => {
    const choices = modelChoices("claude-opus-5-5");
    expect(choices.map((c) => c.id)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"]);
    expect(choices.filter((c) => c.customers).map((c) => c.id)).toEqual(["claude-opus-5-5"]);
  });

  it("adds a customers' model that is not on the list, by its id", () => {
    const choices = modelChoices("claude-sonnet-4-5");
    expect(choices[0]).toEqual({ id: "claude-sonnet-4-5", name: "claude-sonnet-4-5", customers: true });
    expect(choices).toHaveLength(TEST_RUN_MODELS.length + 1);
  });

  it("names models plainly", () => {
    expect(modelName("claude-haiku-5-5")).toBe("Claude Haiku 5.5");
    expect(modelName("something-else")).toBe("something-else");
  });
});

describe("checkRunOptions (SPEC-039 A1, A2, B2, B3)", () => {
  it("uses the customers' model and the standard instructions when nothing is given", () => {
    expect(checkRunOptions({}, "claude-opus-5-5", STANDARD)).toEqual({ ok: true, model: "claude-opus-5-5", customInstructions: null });
  });

  it.each(TEST_RUN_MODELS.map((m) => m.id))("accepts %s", (id) => {
    expect(checkRunOptions({ model: id }, "claude-opus-5-5", STANDARD)).toEqual({ ok: true, model: id, customInstructions: null });
  });

  it("refuses a model off the list", () => {
    expect(checkRunOptions({ model: "gpt-4" }, "claude-opus-5-5", STANDARD)).toEqual({ ok: false, error: MODEL_REFUSAL });
  });

  it("keeps edited instructions, and none when they equal the standard ones", () => {
    expect(checkRunOptions({ instructions: "Edited" }, "claude-opus-5-5", STANDARD)).toEqual({ ok: true, model: "claude-opus-5-5", customInstructions: "Edited" });
    expect(checkRunOptions({ instructions: STANDARD }, "claude-opus-5-5", STANDARD)).toEqual({ ok: true, model: "claude-opus-5-5", customInstructions: null });
  });

  it("refuses empty and over-long instructions", () => {
    expect(checkRunOptions({ instructions: "   " }, "claude-opus-5-5", STANDARD)).toEqual({ ok: false, error: EMPTY_INSTRUCTIONS_REFUSAL });
    expect(checkRunOptions({ instructions: "x".repeat(INSTRUCTIONS_LIMIT + 1) }, "claude-opus-5-5", STANDARD)).toEqual({ ok: false, error: LONG_INSTRUCTIONS_REFUSAL });
    expect(checkRunOptions({ instructions: "x".repeat(INSTRUCTIONS_LIMIT) }, "claude-opus-5-5", STANDARD).ok).toBe(true);
  });
});
