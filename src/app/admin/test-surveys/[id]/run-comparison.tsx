// The runs of a test survey side by side (BL-089 / SPEC-038 D1): newest first,
// what changed since the run before, and each complete run's result.
import Link from "next/link";
import { differedLabel, type ComparisonRow } from "@/lib/testSurvey";
import { modelName } from "@/lib/testRunOptions";

const SEVERITY = {
  critical: "bg-red-100 text-red-700",
  high: "bg-orange-100 text-orange-700",
  medium: "bg-amber-100 text-amber-700",
  low: "bg-gray-100 text-gray-700",
} as const;

const STATE = { running: "Running…", complete: "Complete", failed: "Failed" } as const;

const when = (d: Date) =>
  new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** A defect type in plain words, e.g. "valley_damage" → "Valley damage". */
export function defectTypeLabel(type: string): string {
  const words = type.replace(/_/g, " ");
  return `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}`;
}

function RunCard({ row, surveyId, pdfUrl }: { row: ComparisonRow; surveyId: string; pdfUrl: string | null }) {
  const r = row.result;
  return (
    <div data-run={row.id} className="bg-white border rounded-xl px-4 py-4 w-72 shrink-0 text-sm space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-gray-900">{when(row.createdAt)}</p>
        <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">{STATE[row.status]}</span>
      </div>
      <p className="text-xs text-gray-500">{modelName(row.model)} · {differedLabel(row.differed)}</p>
      {row.customInstructions === null ? (
        <p className="text-xs text-gray-500">Standard instructions</p>
      ) : (
        <details className="text-xs">
          <summary className="cursor-pointer text-amber-700 font-medium">Edited instructions</summary>
          <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap bg-gray-50 border rounded p-2">{row.customInstructions}</pre>
        </details>
      )}
      {row.status === "failed" && <p className="text-red-600">{row.error ?? "The analysis failed"}</p>}
      {r && (
        <>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
            <dt className="text-gray-500">Score</dt><dd className="font-semibold">{r.condition_score}/10</dd>
            <dt className="text-gray-500">Confidence</dt><dd className="capitalize">{r.confidence}</dd>
            <dt className="text-gray-500">Remaining life</dt><dd>{r.estimated_remaining_life_years === null ? "—" : `${r.estimated_remaining_life_years} years`}</dd>
            <dt className="text-gray-500">Urgent</dt><dd>{r.urgent_action_required ? "Yes" : "No"}</dd>
          </dl>
          <p className="text-gray-500 pt-1">Defects ({r.defects.length})</p>
          <ul className="space-y-1">
            {r.defects.map((d, i) => (
              <li key={i}>
                <span className={`text-xs px-1.5 py-0.5 rounded ${SEVERITY[d.severity]}`}>{d.severity}</span>{" "}
                <span className="font-medium">{defectTypeLabel(d.type)}</span>: {d.description}
              </li>
            ))}
          </ul>
          <div className="flex gap-3 pt-1">
            <Link href={`/admin/test-surveys/${surveyId}/runs/${row.id}`} className="text-blue-600 hover:underline">View report</Link>
            {pdfUrl && <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">PDF</a>}
          </div>
        </>
      )}
    </div>
  );
}

export function RunComparison({ rows, surveyId, pdfUrls }: { rows: ComparisonRow[]; surveyId: string; pdfUrls: Record<string, string> }) {
  return (
    <section className="space-y-3">
      <h2 className="font-semibold text-gray-900">Runs ({rows.length})</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-500">No runs yet. Add photos, then run the analysis.</p>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {rows.map((row) => <RunCard key={row.id} row={row} surveyId={surveyId} pdfUrl={pdfUrls[row.id] ?? null} />)}
        </div>
      )}
    </section>
  );
}
