// The roof condition score as the customer report shows it, shared with the
// admin's test run reports (BL-089 / SPEC-038 D2).
export function ScoreGauge({ score }: { score: number }) {
  const colour =
    score <= 3 ? "text-red-600" :
    score <= 6 ? "text-amber-500" :
    score <= 9 ? "text-blue-600" : "text-green-600";

  const label =
    score <= 3 ? "Replace soon" :
    score <= 6 ? "Repair needed" :
    score <= 9 ? "Maintenance recommended" : "Excellent condition";

  return (
    <div className="flex items-center gap-6">
      <div className={`text-6xl font-bold ${colour}`}>{score}<span className="text-2xl text-gray-400">/10</span></div>
      <div>
        <p className={`text-lg font-semibold ${colour}`}>{label}</p>
        <p className="text-sm text-gray-500">Roof condition score</p>
      </div>
    </div>
  );
}
