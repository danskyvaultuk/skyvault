"use client";

// A test run's model and instructions (BL-089 / SPEC-039 A4, B1): chosen for the
// next run only. The workbench holds the values; this shows and edits them.
import type { ModelChoice } from "@/lib/testRunOptions";
import { INSTRUCTIONS_LIMIT } from "@/lib/testRunOptions";

export const RUN_SETTINGS_NOTE =
  "These apply to the next run only. Customers keep their model and instructions. A larger model costs more per run.";
export const RESET_INSTRUCTIONS = "Use the standard instructions";

type Props = {
  choices: ModelChoice[];
  model: string;
  onModelChange(model: string): void;
  instructions: string;
  edited: boolean;
  onInstructionsChange(text: string): void;
  onReset(): void;
  disabled: boolean;
};

export function RunSettings({ choices, model, onModelChange, instructions, edited, onInstructionsChange, onReset, disabled }: Props) {
  return (
    <section className="bg-white border rounded-xl px-5 py-4 space-y-3">
      <h2 className="font-semibold text-gray-900">Run settings</h2>
      <p className="text-sm text-gray-500">{RUN_SETTINGS_NOTE}</p>
      <label className="block text-sm">
        <span className="text-gray-700 font-medium">AI model</span>
        <select
          value={model}
          disabled={disabled}
          onChange={(e) => onModelChange(e.target.value)}
          className="mt-1 block w-full min-h-[44px] border rounded-lg px-3 bg-white"
        >
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.customers ? `${c.name} (customers' model)` : c.name}
            </option>
          ))}
        </select>
      </label>
      <details className="text-sm">
        <summary className="cursor-pointer text-gray-700 font-medium">
          AI instructions ({edited ? "edited for this run" : "standard"})
        </summary>
        <textarea
          value={instructions}
          disabled={disabled}
          maxLength={INSTRUCTIONS_LIMIT}
          onChange={(e) => onInstructionsChange(e.target.value)}
          rows={14}
          className="mt-2 block w-full border rounded-lg px-3 py-2 font-mono text-xs"
          aria-label="AI instructions"
        />
        <button
          type="button"
          disabled={disabled || !edited}
          onClick={onReset}
          className="mt-2 min-h-[44px] px-4 rounded-lg text-sm font-medium border text-gray-700 disabled:opacity-50"
        >
          {RESET_INSTRUCTIONS}
        </button>
      </details>
    </section>
  );
}
