"use client";

// Copies a customer's survey into a test survey and opens it (BL-089 / SPEC-040 A1).
import { useState } from "react";
import { useRouter } from "next/navigation";

export const COPY_TO_TEST = "Copy to test surveys";

export function CopyToTestButton({ surveyId }: { surveyId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function copy() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/admin/surveys/${surveyId}/test-copy`, { method: "POST" }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { surveyId?: string; error?: string } | undefined;
    setBusy(false);
    if (!res?.ok || !body?.surveyId) return setError(body?.error ?? "The copy didn't work. Please try again.");
    router.push(`/admin/test-surveys/${body.surveyId}`);
  }

  return (
    <div className="text-xs">
      <button type="button" disabled={busy} onClick={copy} className="text-purple-700 hover:underline font-medium disabled:opacity-50">
        {busy ? "Copying…" : COPY_TO_TEST}
      </button>
      {error && <p role="alert" className="text-red-600 mt-1">{error}</p>}
    </div>
  );
}
