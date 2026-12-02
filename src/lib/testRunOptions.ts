// A test run's own model and instructions (BL-089 / SPEC-039 A1, A2, B2, B3).
// The admin may pick a model from a short list and edit the instructions for one
// run; nothing here changes the model or the instructions customers get.

/** The models a test run may use, with plain names (SPEC-039 A1). */
export const TEST_RUN_MODELS = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2" },
] as const;

/** The most a run's edited instructions may hold (SPEC-039 B3). */
export const INSTRUCTIONS_LIMIT = 30000;

export const MODEL_REFUSAL = "Choose a model from the list";
export const EMPTY_INSTRUCTIONS_REFUSAL = "The instructions can't be empty";
export const LONG_INSTRUCTIONS_REFUSAL = `The instructions can be at most ${INSTRUCTIONS_LIMIT.toLocaleString("en-GB")} characters`;

export type ModelChoice = { id: string; name: string; customers: boolean };

/** A model's plain name, or its id when it is not on the list. */
export function modelName(id: string): string {
  return TEST_RUN_MODELS.find((m) => m.id === id)?.name ?? id;
}

/** The choices for a run: the customers' model first and marked, then the rest, each once. */
export function modelChoices(customersModel: string): ModelChoice[] {
  const rest = TEST_RUN_MODELS.filter((m) => m.id !== customersModel).map((m) => ({ id: m.id, name: m.name, customers: false }));
  return [{ id: customersModel, name: modelName(customersModel), customers: true }, ...rest];
}

export type RunOptionsInput = { model?: string; instructions?: string };

export type CheckedRunOptions =
  | { ok: true; model: string; customInstructions: string | null }
  | { ok: false; error: string };

/**
 * The model and edited instructions a run uses. No model means the customers'
 * model; no instructions, or the standard ones, mean the standard instructions
 * and nothing kept.
 */
export function checkRunOptions(input: RunOptionsInput, customersModel: string, standard: string): CheckedRunOptions {
  const model = input.model ?? customersModel;
  if (!modelChoices(customersModel).some((m) => m.id === model)) return { ok: false, error: MODEL_REFUSAL };
  const text = input.instructions;
  if (text === undefined || text === standard) return { ok: true, model, customInstructions: null };
  if (text.trim() === "") return { ok: false, error: EMPTY_INSTRUCTIONS_REFUSAL };
  if (text.length > INSTRUCTIONS_LIMIT) return { ok: false, error: LONG_INSTRUCTIONS_REFUSAL };
  return { ok: true, model, customInstructions: text };
}
