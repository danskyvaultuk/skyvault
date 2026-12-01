// The customer's view of their drone survey request (BL-088 / SPEC-035 D1, D3).
import type { DroneSurveyView } from "@/lib/droneSurveyView";

export function DroneSurveyStatus({ view }: { view: Exclude<DroneSurveyView, { kind: "marketplace" }> }) {
  if (view.kind === "cancelled") {
    return (
      <div className="bg-gray-50 border rounded-xl px-6 py-5 mb-6">
        <p className="font-semibold text-gray-900 mb-1">{view.heading}</p>
        <p className="text-sm text-gray-600">{view.body}</p>
      </div>
    );
  }
  return (
    <div className="bg-blue-50 border border-blue-200 rounded-xl px-6 py-5 mb-6">
      <div className="flex items-start gap-4">
        <span className="text-3xl">🚁</span>
        <div className="min-w-0">
          <p className="font-semibold text-blue-900 mb-2">{view.heading}</p>
          <dl className="text-sm text-blue-800 space-y-1">
            {view.details.map(([label, value]) => (
              <div key={label}>
                <dt className="inline font-medium">{label}: </dt>
                <dd className="inline break-words">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-blue-700 mt-3">
            There&apos;s nothing to pay now. Once we&apos;ve flown the survey, we&apos;ll email you when your report is ready.
          </p>
        </div>
      </div>
    </div>
  );
}
