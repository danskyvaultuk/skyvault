"use client";

// The owner's work on one drone request (BL-088 / SPEC-035 C3): upload the
// drone photos, run the analysis, or cancel the request.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImageUploader } from "@/components/surveys/image-uploader";
import { photoLimitsFor } from "@/lib/photoLimits";
import type { SavedPhotoRemoval } from "@/lib/photoRemoval";
import { RemovePhotoControl } from "@/components/surveys/remove-photo-control";

type Props = {
  surveyId: string;
  /** The saved photos, with signed addresses to show them. */
  photos: { id: string; url: string }[];
  /** The survey is a draft and its request is open: photos may be added and the analysis run. */
  canWork: boolean;
  canCancel: boolean;
};

const BUTTON = "min-h-[44px] px-4 rounded-lg text-sm font-medium disabled:opacity-50";

export function DroneRequestActions({ surveyId, photos, canWork, canCancel }: Props) {
  const photoCount = photos.length;
  const router = useRouter();
  const [busy, setBusy] = useState<"analyse" | "cancel" | null>(null);
  const [message, setMessage] = useState("");
  const refresh = () => router.refresh();
  const removal: SavedPhotoRemoval | undefined = canWork ? { savedPhotoIds: new Set(photos.map((p) => p.id)), onRemoved: refresh } : undefined;

  async function act(kind: "analyse" | "cancel") {
    if (kind === "cancel" && !confirm("Cancel this drone request? The customer will see it as cancelled.")) return;
    setBusy(kind);
    setMessage("");
    const res =
      kind === "analyse"
        ? await fetch(`/api/surveys/${surveyId}/analyse`, { method: "POST" }).catch(() => null)
        : await fetch(`/api/admin/drone-requests/${surveyId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "cancelled" }),
          }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => ({}))) as { error?: unknown } | undefined;
      setMessage(typeof body?.error === "string" ? body.error : "That didn't work. Please try again.");
      return;
    }
    setMessage(kind === "analyse" ? "Analysis started. The report will appear in Reports to review." : "");
    refresh();
  }

  return (
    <div className="space-y-4">
      {photos.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {photos.map((photo) => (
            <div key={photo.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL */}
              <img src={photo.url} alt="" className="aspect-square w-full object-cover rounded-md border" />
              {canWork && <RemovePhotoControl photoId={photo.id} onRemoved={refresh} />}
            </div>
          ))}
        </div>
      )}
      {canWork && (
        <ImageUploader surveyId={surveyId} onUploadComplete={refresh} removal={removal} limits={photoLimitsFor("drone_capture")} />
      )}
      <div className="flex flex-wrap gap-3">
        {canWork && (
          <button type="button" disabled={photoCount < 1 || busy !== null} onClick={() => act("analyse")}
            className={`${BUTTON} bg-blue-700 text-white hover:bg-blue-800`}>
            {busy === "analyse" ? "Starting…" : `Run analysis (${photoCount} photo${photoCount === 1 ? "" : "s"})`}
          </button>
        )}
        {canCancel && (
          <button type="button" disabled={busy !== null} onClick={() => act("cancel")}
            className={`${BUTTON} border text-gray-700 hover:text-red-700`}>
            {busy === "cancel" ? "Cancelling…" : "Cancel request"}
          </button>
        )}
      </div>
      {message && <p role="status" className="text-sm text-gray-700">{message}</p>}
    </div>
  );
}
