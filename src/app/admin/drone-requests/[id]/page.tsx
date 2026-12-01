import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPresignedReadUrl } from "@/lib/r2";
import { adminStatusLabel, areaLabel, isOpenRequest } from "@/lib/droneRequestStatus";
import { DroneRequestActions } from "./drone-request-actions";
import type { RoofContext } from "@/lib/roofContext";

// One drone request (BL-088 / SPEC-035 C3): the customer's details, the drone
// photos, and the owner's actions.
export default async function DroneRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session || session.user.role !== "admin") redirect("/login");

  const { id } = await params;
  const survey = await prisma.survey.findUnique({
    where: { id },
    include: {
      droneJob: true,
      property: { select: { address: true, postcode: true } },
      customer: { select: { name: true, email: true } },
      images: { orderBy: { sortOrder: "asc" }, select: { id: true, s3Key: true, roofParts: true, aspect: true } },
      report: { select: { id: true } },
    },
  });
  if (!survey || !survey.droneJob) notFound();

  const job = survey.droneJob;
  const open = isOpenRequest(job.status);
  const area = areaLabel(job.areaCheck, job.areaDistrict);
  const thumbs = await Promise.all(survey.images.map((img) => getPresignedReadUrl(img.s3Key, 3600)));

  const details: [string, string][] = [
    ["Customer", `${survey.customer.name ?? "—"} · ${survey.customer.email}`],
    ["Phone", job.contactPhone ?? "—"],
    ["Preferred days or times", job.preferredTimes ?? "—"],
    ["Note", job.customerNote ?? "—"],
    ["Area", area],
    ["Requested", new Date(job.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })],
  ];

  return (
    <div className="p-4 md:p-8 max-w-3xl">
      <Link href="/admin/drone-requests" className="text-sm text-blue-600 hover:underline mb-6 inline-block">← Drone requests</Link>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h1 className="text-2xl font-bold text-gray-900">{survey.property.address}, {survey.property.postcode}</h1>
        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-gray-100 text-gray-700">{adminStatusLabel(job.status)}</span>
      </div>
      {area === "AREA NOT CHECKED" && (
        <p className="text-sm text-red-700 font-semibold mb-2">Check the postcode is in South Hams or Torbay before arranging a visit.</p>
      )}

      <dl className="bg-white border rounded-xl px-5 py-4 my-6 grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-x-4 gap-y-2 text-sm">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-gray-500">{label}</dt>
            <dd className="text-gray-900 whitespace-pre-wrap break-words">{value}</dd>
          </div>
        ))}
      </dl>

      {survey.report && (
        <p className="mb-4 text-sm">
          <Link href={`/admin/reports/${survey.report.id}`} className="text-blue-600 hover:underline">Review the report →</Link>
        </p>
      )}

      <DroneRequestActions
        surveyId={survey.id}
        postcode={survey.property.postcode}
        photos={survey.images.map((img, i) => ({ id: img.id, url: thumbs[i], roofParts: img.roofParts, aspect: img.aspect }))}
        roofContext={survey.roofContext as RoofContext | null}
        notes={survey.notes}
        canWork={open && survey.status === "draft"}
        canCancel={open}
      />
    </div>
  );
}
