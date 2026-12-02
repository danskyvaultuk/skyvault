"use client";

// Starts a test survey (BL-089 / SPEC-038 A2) and opens its workbench.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TEST_STYLES, type TestStyle } from "@/lib/testSurvey";

const INPUT = "w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";

export function NewTestSurveyForm() {
  const router = useRouter();
  const [form, setForm] = useState({ name: "", address: "", postcode: "", style: "customer" as TestStyle });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [field]: e.target.value });

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/admin/test-surveys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { surveyId?: string; error?: string } | undefined;
    setBusy(false);
    if (res?.ok && body?.surveyId) {
      router.push(`/admin/test-surveys/${body.surveyId}`);
      return;
    }
    setError(body?.error ?? "That didn't work. Please try again.");
  }

  return (
    <form onSubmit={start} className="bg-white border rounded-xl px-5 py-4 space-y-3">
      <h2 className="font-semibold text-gray-900">Start a test survey</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block text-sm">
          <span className="text-gray-700">Name</span>
          <input required maxLength={100} value={form.name} onChange={set("name")} placeholder="Barn roof – Totnes" className={INPUT} />
        </label>
        <fieldset className="text-sm">
          <legend className="text-gray-700">Style</legend>
          <div className="flex gap-4 mt-2">
            {(Object.keys(TEST_STYLES) as TestStyle[]).map((style) => (
              <label key={style} className="flex items-center gap-2">
                <input type="radio" name="style" value={style} checked={form.style === style} onChange={set("style")} />
                {TEST_STYLES[style].label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm">
          <span className="text-gray-700">Address (optional)</span>
          <input maxLength={200} value={form.address} onChange={set("address")} className={INPUT} />
        </label>
        <label className="block text-sm">
          <span className="text-gray-700">Postcode (optional)</span>
          <input maxLength={10} value={form.postcode} onChange={set("postcode")} className={INPUT} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy}
          className="min-h-[44px] px-4 rounded-lg text-sm font-medium bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50">
          {busy ? "Starting…" : "Start test survey"}
        </button>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </form>
  );
}
