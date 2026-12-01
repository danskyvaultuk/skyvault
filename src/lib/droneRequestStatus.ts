// How a drone request reads, for the admin and the customer (BL-088 /
// SPEC-035 C2, C4, D1, D3).

export type JobStatus = "posted" | "accepted" | "in_progress" | "images_uploaded" | "complete" | "cancelled";

const ADMIN_LABELS: Record<JobStatus, string> = {
  posted: "Requested",
  accepted: "Requested",
  in_progress: "Requested",
  images_uploaded: "Photos uploaded",
  complete: "Complete",
  cancelled: "Cancelled",
};

export function adminStatusLabel(status: string): string {
  return ADMIN_LABELS[status as JobStatus] ?? status;
}

/** The area-check result as the admin reads it. */
export function areaLabel(areaCheck: string | null, district: string | null): string {
  return areaCheck === "in_area" && district ? `In area: ${district}` : "AREA NOT CHECKED";
}

/** A request the admin can still cancel or add photos to. */
export function isOpenRequest(status: string): boolean {
  return status !== "complete" && status !== "cancelled";
}
