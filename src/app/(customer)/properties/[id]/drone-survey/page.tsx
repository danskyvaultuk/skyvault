// Request a drone survey of one property (BL-088 / SPEC-035 A2, A4).
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DroneRequestForm } from "@/components/drone/drone-request-form";
import { OPEN_DRONE_JOB_STATUSES } from "@/lib/droneRequestRuntime";

export default async function DroneSurveyRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) redirect("/login");

  const property = await prisma.property.findUnique({ where: { id }, select: { id: true, ownerId: true, address: true, postcode: true } });
  if (!property || property.ownerId !== session.user.id) notFound();

  const open = await prisma.droneJob.findFirst({
    where: { survey: { propertyId: id }, status: { in: [...OPEN_DRONE_JOB_STATUSES] } },
    select: { surveyId: true },
  });

  return (
    <div className="p-4 md:p-8 max-w-xl">
      <Link href={`/properties/${property.id}`} className="text-sm text-blue-600 hover:underline mb-6 inline-block">
        ← {property.address}
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Request a drone survey</h1>
      <p className="text-gray-500 mb-6">
        {property.address}, {property.postcode}
      </p>
      <p className="text-sm text-gray-700 mb-6">
        We fly a drone over your roof and take close, clear photos of every part of it, then send you a full report.
        Drone surveys are available in South Hams and Torbay.
      </p>
      {open ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-4">
          <p className="text-amber-800 font-medium">A drone survey request for this property is already in progress.</p>
          <Link href={`/surveys/${open.surveyId}`} className="text-sm text-blue-700 hover:underline">View the request →</Link>
        </div>
      ) : (
        <DroneRequestForm propertyId={property.id} />
      )}
    </div>
  );
}
