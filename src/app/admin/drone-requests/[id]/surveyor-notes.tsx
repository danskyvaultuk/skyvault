"use client";

// The drone surveyor's site notes (BL-088 / SPEC-036 A1, A2). Saved to the
// survey's notes, which only an admin may change on a drone survey, and read
// by the AI as the surveyor's first-hand observations.
import { useState } from "react";

export const SURVEYOR_NOTES_LABEL = "Surveyor's site notes";
export const SURVEYOR_NOTES_MAX = 2000;

const SURVEYOR_HINT =
  "What you saw on site: defects, their location, anything the photos don't show well. The AI treats these as your expert observations.";

type Props = {
  surveyId: string;
  initial: string | null;
  /** A test survey of customer photos uses the customer's wording (BL-089 / SPEC-038 B1); the surveyor's by default. */
  label?: string;
  hint?: string;
};

export function SurveyorNotes({ surveyId, initial, label = SURVEYOR_NOTES_LABEL, hint = SURVEYOR_HINT }: Props) {
  const [notes, setNotes] = useState(initial ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  async function save() {
    setState("saving");
    const res = await fetch(`/api/surveys/${surveyId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    }).catch(() => null);
    setState(res?.ok ? "saved" : "failed");
  }

  return (
    <div className="bg-white border rounded-xl px-5 py-4">
      <label htmlFor="surveyor-notes" className="block font-semibold text-gray-900">{label}</label>
      <p className="text-sm text-gray-500 mb-2">{hint}</p>
      <textarea
        id="surveyor-notes"
        rows={6}
        maxLength={SURVEYOR_NOTES_MAX}
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value);
          setState("idle");
        }}
        className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <div className="flex items-center gap-3 mt-2">
        <button type="button" onClick={save} disabled={state === "saving"}
          className="min-h-[44px] px-4 rounded-lg text-sm font-medium bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50">
          {state === "saving" ? "Saving…" : "Save notes"}
        </button>
        <span className="text-xs text-gray-400">{notes.length}/{SURVEYOR_NOTES_MAX}</span>
        {state === "saved" && <span role="status" className="text-sm text-green-700">Saved</span>}
        {state === "failed" && <span role="alert" className="text-sm text-red-600">Couldn&apos;t save. Please try again.</span>}
      </div>
    </div>
  );
}
