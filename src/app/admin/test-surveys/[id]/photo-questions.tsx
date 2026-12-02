"use client";

// Ask the AI about one photo of a test survey (BL-089 / SPEC-038 E1, E3).
// Earlier questions show under each photo, newest first.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { QUESTION_LIMIT } from "@/lib/photoQuestion";

export type AskedQuestion = {
  id: string;
  question: string;
  answer: string | null;
  status: "running" | "complete" | "failed";
  error: string | null;
  model: string;
  createdAt: string;
};

export type QuestionPhoto = { id: string; url: string; number: number; questions: AskedQuestion[] };

function QuestionBox({ photoId }: { photoId: string }) {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function ask() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/admin/photos/${photoId}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      setError(body?.error ?? "That didn't work. Please try again.");
      return;
    }
    setQuestion("");
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <label htmlFor={`question-${photoId}`} className="text-sm font-medium text-gray-700">Ask about this photo</label>
      <textarea id={`question-${photoId}`} rows={2} maxLength={QUESTION_LIMIT} value={question} onChange={(e) => setQuestion(e.target.value)}
        placeholder="Is that crack in the ridge tile or the mortar?"
        className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
      <div className="flex items-center gap-3">
        <button type="button" onClick={ask} disabled={busy || question.trim() === ""}
          className="min-h-[44px] px-4 rounded-lg text-sm font-medium bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50">
          {busy ? "Asking…" : "Ask"}
        </button>
        {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
      </div>
    </div>
  );
}

function Answer({ q }: { q: AskedQuestion }) {
  return (
    <li className="border-t pt-2">
      <p className="text-sm font-medium text-gray-900">{q.question}</p>
      {q.status === "running" && <p className="text-sm text-gray-500">Waiting for the answer…</p>}
      {q.status === "failed" && <p className="text-sm text-red-600">No answer: {q.error ?? "the question failed"}</p>}
      {q.status === "complete" && <p className="text-sm text-gray-700 whitespace-pre-wrap">{q.answer}</p>}
      <p className="text-xs text-gray-400">{q.model} · {new Date(q.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
    </li>
  );
}

export function PhotoQuestions({ photos }: { photos: QuestionPhoto[] }) {
  if (photos.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="font-semibold text-gray-900">Ask about a photo</h2>
      {photos.map((photo) => (
        <div key={photo.id} className="bg-white border rounded-xl px-4 py-4 flex flex-col sm:flex-row gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL */}
          <img src={photo.url} alt={`Photo ${photo.number}`} className="w-32 h-32 object-cover rounded-md border shrink-0" />
          <div className="flex-1 space-y-2">
            <p className="text-xs text-gray-500">Photo {photo.number}</p>
            <QuestionBox photoId={photo.id} />
            {photo.questions.length > 0 && <ul className="space-y-2">{photo.questions.map((q) => <Answer key={q.id} q={q} />)}</ul>}
          </div>
        </div>
      ))}
    </section>
  );
}
