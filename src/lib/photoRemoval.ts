// Removing a saved photo from the browser (BL-086 / SPEC-034 B1, B4, B5).
// The server route decides who may remove and when; this asks it and turns the
// answer into a short message the customer can act on.

export const REMOVE_FAILED = "We couldn't remove this photo. Please try again.";

export type RemovalResult = { ok: true } | { ok: false; message: string };

export async function removePhoto(photoId: string, fetchImpl: typeof fetch = fetch): Promise<RemovalResult> {
  try {
    const res = await fetchImpl(`/api/photos/${photoId}`, { method: "DELETE" });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as { error?: unknown };
    return { ok: false, message: typeof body.error === "string" ? body.error : REMOVE_FAILED };
  } catch {
    return { ok: false, message: REMOVE_FAILED };
  }
}

/** What an upload area needs to offer Remove, and to drop a photo removed elsewhere on the page. */
export type SavedPhotoRemoval = {
  savedPhotoIds: ReadonlySet<string>;
  onRemoved: () => void;
};

/** Removal is offered only while the survey is a draft (SPEC-034 B1). */
export function savedPhotoRemoval(
  status: string,
  images: readonly { id: string }[],
  onRemoved: () => void
): SavedPhotoRemoval | undefined {
  if (status !== "draft") return undefined;
  return { savedPhotoIds: new Set(images.map((i) => i.id)), onRemoved };
}
