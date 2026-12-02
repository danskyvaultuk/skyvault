import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { TEST_STYLES, styleOf } from "@/lib/testSurvey";
import { NewTestSurveyForm } from "./new-test-survey-form";

// The admin's test surveys (BL-089 / SPEC-038 A1, A2): every one, newest first,
// and the form to start another. Admin only.
export default async function TestSurveysPage() {
  const session = await auth();
  if (!session || session.user.role !== "admin") redirect("/login");

  const surveys = await prisma.survey.findMany({
    where: { isTest: true },
    orderBy: { createdAt: "desc" },
    include: {
      property: { select: { address: true, postcode: true } },
      _count: { select: { images: true, testRuns: true } },
    },
  });

  return (
    <div className="p-4 md:p-8 max-w-4xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Test surveys</h1>
      <p className="text-sm text-gray-500 mb-6">
        Try the AI on your own photos. Test surveys are never sent to a customer, emailed, queued for approval or counted.
      </p>

      <NewTestSurveyForm />

      <div className="bg-white border rounded-xl overflow-hidden overflow-x-auto mt-6">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="border-b bg-gray-50">
              {["Name", "Style", "Address", "Photos", "Runs", "Started"].map((h) => (
                <th key={h} className="text-left px-5 py-3 font-medium text-gray-600">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {surveys.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-6 text-gray-500">No test surveys yet.</td>
              </tr>
            )}
            {surveys.map((s) => {
              const name = s.testName ?? "Test survey";
              const address = s.property.address === name ? "" : [s.property.address, s.property.postcode].filter(Boolean).join(", ");
              return (
                <tr key={s.id}>
                  <td className="px-5 py-3">
                    <Link href={`/admin/test-surveys/${s.id}`} className="text-blue-600 hover:underline font-medium">{name}</Link>
                  </td>
                  <td className="px-5 py-3 text-gray-700">{TEST_STYLES[styleOf(s.type)].label}</td>
                  <td className="px-5 py-3 text-gray-700">{address || "—"}</td>
                  <td className="px-5 py-3 text-gray-700">{s._count.images}</td>
                  <td className="px-5 py-3 text-gray-700">{s._count.testRuns}</td>
                  <td className="px-5 py-3 text-gray-500">{new Date(s.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
