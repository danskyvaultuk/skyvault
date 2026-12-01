import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { adminStatusLabel, areaLabel } from "@/lib/droneRequestStatus";

// Customers' drone survey requests (BL-088 / SPEC-035 C2), newest first. The
// owner arranges each visit by phone or email, then uploads the photos.
export default async function DroneRequestsPage() {
  const session = await auth();
  if (!session || session.user.role !== "admin") redirect("/login");

  const requests = await prisma.droneJob.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      survey: {
        select: {
          id: true,
          property: { select: { address: true } },
          customer: { select: { name: true, email: true } },
          _count: { select: { images: true } },
        },
      },
    },
  });

  return (
    <div className="p-4 md:p-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Drone requests</h1>
      <p className="text-gray-500 mb-6">Customers who asked for a drone survey. Newest first. No payment has been taken.</p>

      {requests.length === 0 ? (
        <div className="bg-white border rounded-xl p-10 text-center text-gray-500">No requests yet.</div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => {
            const area = areaLabel(r.areaCheck, r.areaDistrict);
            return (
              <Link key={r.id} href={`/admin/drone-requests/${r.survey.id}`}
                className="block bg-white border rounded-xl px-5 py-4 hover:border-blue-300">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-medium text-gray-900">{r.survey.property.address}, {r.postcode}</p>
                  <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-gray-100 text-gray-700">{adminStatusLabel(r.status)}</span>
                </div>
                <p className="text-sm text-gray-600">
                  {r.survey.customer.name ?? "—"} · {r.survey.customer.email} · {r.contactPhone ?? "no phone"}
                </p>
                <p className="text-xs mt-1">
                  <span className={area === "AREA NOT CHECKED" ? "text-red-700 font-semibold" : "text-gray-500"}>{area}</span>
                  <span className="text-gray-400">
                    {" · "}{r.survey._count.images} photo{r.survey._count.images === 1 ? "" : "s"}
                    {" · "}Requested {new Date(r.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
