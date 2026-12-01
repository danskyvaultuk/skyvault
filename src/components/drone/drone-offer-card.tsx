// The drone survey offer on a report (BL-088 / SPEC-035 A1). The page decides
// whether to show it, with offersDroneSurvey.
import Link from "next/link";
import { DRONE_OFFER, droneSurveyPath, DRONE_START_LINK } from "@/lib/droneOffer";

export function DroneOfferCard({ propertyId }: { propertyId: string }) {
  return (
    <div className="bg-sky-50 border border-sky-200 rounded-xl px-5 py-4 mb-6">
      <p className="font-semibold text-sky-900">🚁 {DRONE_OFFER.title}</p>
      <p className="text-sm text-sky-800 mt-1">{DRONE_OFFER.body}</p>
      <Link href={droneSurveyPath(propertyId)}
        className="mt-3 inline-flex items-center min-h-[44px] px-4 rounded-lg bg-sky-700 text-white text-sm font-medium hover:bg-sky-800">
        {DRONE_OFFER.action} →
      </Link>
    </div>
  );
}

/** The new-survey page's link, for a customer who cannot photograph their roof. */
export function DroneStartLink({ propertyId }: { propertyId: string }) {
  return (
    <Link href={droneSurveyPath(propertyId)} className="inline-flex items-center min-h-[44px] text-sm text-blue-700 hover:underline">
      🚁 {DRONE_START_LINK}
    </Link>
  );
}
