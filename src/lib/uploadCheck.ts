// Checks a just-uploaded photo before it joins a survey (BL-018). Reads the
// file back from storage and assesses it; a rejection is logged with its
// measurements so the limits can be tuned. A storage hiccup never blocks the
// customer: the photo is then saved unchecked (`pending`).
import type { ImageValidationStatus } from "@prisma/client";
import { getPresignedReadUrl } from "@/lib/r2";
import { assessPhotoQuality, MAX_PHOTO_BYTES, photoQualityLimits, PHOTO_GUIDANCE, type RejectionReason } from "@/lib/photoQuality";
import { reportError } from "@/lib/monitoring";

export type UploadCheck =
  | { kind: "rejected"; reason: RejectionReason; guidance: string }
  | { kind: "saved"; validation: { validationStatus: ImageValidationStatus; validationNotes: string | null } };

async function readStoredFile(s3Key: string): Promise<Buffer | null> {
  try {
    const response = await fetch(await getPresignedReadUrl(s3Key));
    if (!response.ok) throw new Error(`storage answered ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } catch (err) {
    reportError(err, { what: "photo-check-unreadable", s3Key, note: "saved unchecked" });
    return null;
  }
}

/** `maxBytes` is the survey's own limit (BL-088 / SPEC-035 C5): larger for a drone survey. */
export async function checkUploadedPhoto(surveyId: string, s3Key: string, maxBytes: number = MAX_PHOTO_BYTES): Promise<UploadCheck> {
  const bytes = await readStoredFile(s3Key);
  if (!bytes) return { kind: "saved", validation: { validationStatus: "pending", validationNotes: null } };

  // The size the browser declared is not trusted: the stored file is measured (BL-066 / SPEC-021 C1).
  if (bytes.length > maxBytes) {
    console.warn("[photo-quality] rejected", JSON.stringify({ surveyId, s3Key, reason: "too-large", bytes: bytes.length }));
    const guidance = maxBytes === MAX_PHOTO_BYTES ? PHOTO_GUIDANCE["too-large"] : `This photo is over ${Math.round(maxBytes / (1024 * 1024))} MB. Please upload a smaller copy of it.`;
    return { kind: "rejected", reason: "too-large", guidance };
  }

  const limits = photoQualityLimits({
    SKYVAULT_PHOTO_MIN_SIDE: process.env.SKYVAULT_PHOTO_MIN_SIDE,
    SKYVAULT_PHOTO_MIN_SHARPNESS: process.env.SKYVAULT_PHOTO_MIN_SHARPNESS,
  });
  const result = await assessPhotoQuality(bytes, limits);

  if (result.outcome === "rejected") {
    console.warn("[photo-quality] rejected", JSON.stringify({ surveyId, s3Key, ...result, limits }));
    return { kind: "rejected", reason: result.reason, guidance: PHOTO_GUIDANCE[result.reason] };
  }
  const notes = `checked: ${result.width}x${result.height}, sharpness ${result.sharpness}`;
  return { kind: "saved", validation: { validationStatus: "valid", validationNotes: notes } };
}
