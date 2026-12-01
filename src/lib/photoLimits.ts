// How many photos a survey takes, how large each may be, and who may add them
// (BL-088 / SPEC-035 C5). A customer's own survey keeps the limits it has
// always had; a drone survey, flown by the owner, takes more and larger photos,
// and only an admin adds them. The presign route, the images route, the upload
// check and the upload area's help text all read this one definition.

export type SurveyKind = "self_upload" | "drone_capture";

export type PhotoLimits = {
  maxPhotos: number;
  maxBytes: number;
  uploader: "owner-or-admin" | "admin";
};

const MB = 1024 * 1024;

const LIMITS: Record<SurveyKind, PhotoLimits> = {
  self_upload: { maxPhotos: 10, maxBytes: 20 * MB, uploader: "owner-or-admin" },
  drone_capture: { maxPhotos: 20, maxBytes: 50 * MB, uploader: "admin" },
};

export function photoLimitsFor(type: string): PhotoLimits {
  return type === "drone_capture" ? LIMITS.drone_capture : LIMITS.self_upload;
}

type SurveyForUpload = { type: string; customerId: string; droneJob: { operatorId: string | null } | null };
type Uploader = { id: string; role: string };

/** Whether this person may add a photo to this survey. */
export function mayUpload(survey: SurveyForUpload, user: Uploader): boolean {
  if (user.role === "admin") return true;
  if (photoLimitsFor(survey.type).uploader === "admin") return false;
  const isOwner = survey.customerId === user.id;
  // The marketplace operator's access, unchanged while its switch is off (BL-058).
  const isOperator = user.role === "drone" && survey.droneJob?.operatorId === user.id;
  return isOwner || isOperator;
}
