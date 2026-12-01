"use client";

// One upload area (BL-078 / SPEC-027). Choosing photos starts their upload at
// once, a few at a time; there is no separate upload button.
// Two choices (BL-086 / SPEC-034 A1): "Take a photo" opens the phone's rear
// camera (Android offers no camera for a multi-select input; iOS does), and
// "Choose photos" picks several from the gallery or files.
import { useRef, useCallback } from "react";
import { useUpload } from "@/hooks/use-upload";
import { cn } from "@/lib/utils";
import type { RoofPart } from "@/lib/photoTag";
import { UploadFileList, visibleUploads } from "@/components/surveys/upload-file-list";
import type { SavedPhotoRemoval } from "@/lib/photoRemoval";
import { photoLimitsFor, type PhotoLimits } from "@/lib/photoLimits";

interface Props {
  surveyId: string;
  onUploadComplete?: (count: number) => void;
  /** Labels every photo uploaded here, e.g. a checklist item's roof parts (BL-021). */
  roofParts?: readonly RoofPart[];
  /** A smaller area, for use inside a checklist item. */
  compact?: boolean;
  /** Present while saved photos may be removed (BL-086 / SPEC-034 B1, B4). */
  removal?: SavedPhotoRemoval;
  /** The survey's own limits, for the help text (BL-088 / SPEC-035 C5); a customer's by default. */
  limits?: Pick<PhotoLimits, "maxPhotos" | "maxBytes">;
}

export const TAKE_PHOTO_LABEL = "Take a photo";
export const CHOOSE_PHOTOS_LABEL = "Choose photos";
const ACCEPTED_TYPES = "image/jpeg,image/png,image/webp";
const CHOICE = "flex-1 min-h-[44px] rounded-xl font-medium transition";

export function ImageUploader({ surveyId, onUploadComplete, roofParts, compact = false, removal, limits = photoLimitsFor("self_upload") }: Props) {
  const { files, addFiles, retry, removeFile } = useUpload(surveyId, roofParts, onUploadComplete);
  // A photo removed anywhere on the page no longer counts as uploaded here (SPEC-034 B4).
  const doneCount = visibleUploads(files, removal?.savedPhotoIds).filter((f) => f.status === "done").length;
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      addFiles(Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/")));
    },
    [addFiles]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addFiles(Array.from(e.target.files));
    // Let the same photo be chosen again after it is removed.
    e.target.value = "";
  };

  return (
    <div className="space-y-3">
      <div
        onDrop={handleDrop}
        onDragOver={(e) => e.preventDefault()}
        className={cn("w-full border-2 border-dashed border-gray-300 rounded-xl text-center", compact ? "p-3" : "p-6")}
      >
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className={cn(CHOICE, "bg-blue-700 text-white hover:bg-blue-800", compact ? "px-3 text-sm" : "px-4")}
          >
            📷 {TAKE_PHOTO_LABEL}
          </button>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            className={cn(CHOICE, "border border-gray-300 text-gray-700 hover:border-blue-400 hover:bg-blue-50", compact ? "px-3 text-sm" : "px-4")}
          >
            🖼️ {CHOOSE_PHOTOS_LABEL}
          </button>
        </div>
        {!compact && <span className="block text-sm text-gray-500 mt-2">JPEG, PNG or WebP · up to {Math.round(limits.maxBytes / (1024 * 1024))} MB each · up to {limits.maxPhotos} photos</span>}
      </div>
      <input ref={cameraRef} type="file" accept={ACCEPTED_TYPES} capture="environment" className="hidden" onChange={handleFileChange} />
      <input ref={galleryRef} type="file" accept={ACCEPTED_TYPES} multiple className="hidden" onChange={handleFileChange} />

      <UploadFileList files={files} onRetry={retry} onRemove={removeFile} removal={removal} />

      {doneCount >= 1 && (
        <p className="text-sm text-green-600 font-medium text-center">
          {doneCount} photo{doneCount !== 1 ? "s" : ""} uploaded
        </p>
      )}
    </div>
  );
}
