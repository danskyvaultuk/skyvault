// Wires DroneRequestService to the database, the address service, the daily
// survey limit and the admin alert (BL-088 / SPEC-035).
import { prisma } from "@/lib/prisma";
import { findAddresses } from "@/lib/idealPostcodes";
import { DroneAreaCheck } from "@/lib/droneArea";
import { DroneRequestService } from "@/lib/droneRequest";
import { surveyCreationLimitReached } from "@/lib/surveyLimit";
import { alertDroneRequest } from "@/lib/adminAlerts";

/** Drone job states that still count as an open request. */
export const OPEN_DRONE_JOB_STATUSES = ["posted", "accepted", "in_progress", "images_uploaded"] as const;

const areaCheck = new DroneAreaCheck(async (postcode) => {
  const apiKey = process.env.IDEAL_POSTCODES_API_KEY?.trim();
  if (!apiKey) return { kind: "failed", reason: "IDEAL_POSTCODES_API_KEY is not set" };
  return findAddresses(postcode, apiKey, (url) => fetch(url));
});

export function buildDroneRequestService(): DroneRequestService {
  return new DroneRequestService({
    findProperty: (id) =>
      prisma.property.findUnique({ where: { id }, select: { id: true, ownerId: true, address: true, postcode: true } }),
    hasOpenRequest: async (propertyId) =>
      (await prisma.droneJob.count({
        where: { survey: { propertyId }, status: { in: [...OPEN_DRONE_JOB_STATUSES] } },
      })) > 0,
    limitReached: (customerId) => surveyCreationLimitReached(customerId),
    checkArea: (postcode) => areaCheck.check(postcode),
    // One write: the survey and its drone job exist together or not at all.
    create: async (data) => {
      const { propertyId, customerId, ...job } = data;
      const survey = await prisma.survey.create({
        data: { propertyId, customerId, type: "drone_capture", droneJob: { create: job } },
        select: { id: true },
      });
      return { surveyId: survey.id };
    },
    alert: alertDroneRequest,
  });
}
