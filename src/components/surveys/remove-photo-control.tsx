"use client";

// Remove a saved photo, after confirming (BL-086 / SPEC-034 B1, B5). Every
// control is at least 44px tall for thumbs.
import { useState } from "react";
import { cn } from "@/lib/utils";
import { removePhoto } from "@/lib/photoRemoval";

type Stage = "idle" | "confirming" | "removing";

const CONTROL = "min-h-[44px] px-3 rounded-lg text-sm font-medium";

type ViewProps = {
  stage: Stage;
  error?: string;
  onAsk: () => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export function RemovePhotoControlView({ stage, error, onAsk, onConfirm, onCancel }: ViewProps) {
  if (stage === "idle") {
    return (
      <div>
        <button type="button" onClick={onAsk} className={cn(CONTROL, "text-gray-600 hover:text-red-600")}>
          Remove
        </button>
        {error && (
          <p role="alert" className="text-xs text-red-600 mt-1">
            {error}
          </p>
        )}
      </div>
    );
  }
  const busy = stage === "removing";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-gray-800">{busy ? "Removing…" : "Remove this photo?"}</span>
      <button type="button" onClick={onConfirm} disabled={busy} className={cn(CONTROL, "bg-red-600 text-white hover:bg-red-700 disabled:opacity-50")}>
        Yes, remove
      </button>
      <button type="button" onClick={onCancel} disabled={busy} className={cn(CONTROL, "border text-gray-700 disabled:opacity-50")}>
        Cancel
      </button>
    </div>
  );
}

export function RemovePhotoControl({ photoId, onRemoved }: { photoId: string; onRemoved: () => void }) {
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | undefined>();

  async function confirm() {
    setStage("removing");
    const result = await removePhoto(photoId);
    if (result.ok) {
      onRemoved();
      return;
    }
    setError(result.message);
    setStage("idle");
  }

  return (
    <RemovePhotoControlView
      stage={stage}
      error={error}
      onAsk={() => {
        setError(undefined);
        setStage("confirming");
      }}
      onConfirm={confirm}
      onCancel={() => setStage("idle")}
    />
  );
}
