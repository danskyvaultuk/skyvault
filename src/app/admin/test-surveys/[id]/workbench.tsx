"use client";

// A test survey's workbench (BL-089 / SPEC-038 B1, C1, C6, F2): the photo
// checklist of its style, labels, roof questions and notes, Run analysis, and
// delete. While a run or a question is waiting, the page refreshes itself.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PhotoChecklist } from "@/components/surveys/photo-checklist";
import { PhotoTagGrid, type TaggablePhoto } from "@/components/surveys/photo-tag-grid";
import { RoofContextCard } from "@/components/surveys/roof-context-card";
import { checklistStatus, type ChecklistId } from "@/lib/photoChecklist";
import { photoLimitsFor } from "@/lib/photoLimits";
import type { SavedPhotoRemoval } from "@/lib/photoRemoval";
import type { RoofContext } from "@/lib/roofContext";
import { TEST_STYLES, checklistFor, styleOf } from "@/lib/testSurvey";
import { SurveyorNotes } from "@/app/admin/drone-requests/[id]/surveyor-notes";

export const REFRESH_MS = 5000;
export const RUNNING_MESSAGE = "A run is in progress. This page refreshes itself until it finishes.";

const CUSTOMER_NOTES_HINT =
  "What a customer would tell us: concerns, leaks, anything they've noticed. The AI reads the first 500 characters, as it does for a customer.";

type Props = {
  surveyId: string;
  surveyType: string;
  postcode: string;
  photos: TaggablePhoto[];
  roofContext: RoofContext | null;
  notes: string | null;
  /** A run is in progress: the details are not changed under it (SPEC-038 B1). */
  running: boolean;
  /** A run or a question is waiting for the AI (SPEC-038 C6, E3). */
  waiting: boolean;
};

const BUTTON = "min-h-[44px] px-4 rounded-lg text-sm font-medium disabled:opacity-50";

/** The refusal a route gave, or a general message. */
async function errorFrom(res: Response | null): Promise<string> {
  const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
  return body?.error ?? "That didn't work. Please try again.";
}

function useAutoRefresh(active: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, router]);
}

export function Workbench({ surveyId, surveyType, postcode, photos, roofContext, notes, running, waiting }: Props) {
  const router = useRouter();
  const refresh = () => router.refresh();
  const style = TEST_STYLES[styleOf(surveyType)];
  const [notApplicable, setNotApplicable] = useState<ChecklistId[]>([]);
  const [busy, setBusy] = useState<"run" | "delete" | null>(null);
  const [message, setMessage] = useState("");
  useAutoRefresh(waiting);

  const toggleNotApplicable = (id: ChecklistId) =>
    setNotApplicable((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  const removal: SavedPhotoRemoval = { savedPhotoIds: new Set(photos.map((p) => p.id)), onRemoved: refresh };

  async function runAnalysis() {
    setBusy("run");
    setMessage("");
    const res = await fetch(`/api/admin/test-surveys/${surveyId}/runs`, { method: "POST" }).catch(() => null);
    setBusy(null);
    if (!res?.ok) return setMessage(await errorFrom(res));
    refresh();
  }

  async function deleteSurvey() {
    if (!confirm("Delete this test survey, its photos and all its runs? This can't be undone.")) return;
    setBusy("delete");
    const res = await fetch(`/api/admin/test-surveys/${surveyId}`, { method: "DELETE" }).catch(() => null);
    setBusy(null);
    if (!res?.ok) return setMessage(await errorFrom(res));
    router.push("/admin/test-surveys");
  }

  const photoCount = photos.length;
  return (
    <div className="space-y-4">
      {running ? (
        <p role="status" className="bg-blue-50 border border-blue-200 rounded-xl px-5 py-4 text-sm text-blue-800">{RUNNING_MESSAGE}</p>
      ) : (
        <>
          <PhotoChecklist
            surveyId={surveyId}
            status={checklistStatus(photos, notApplicable, checklistFor(surveyType))}
            onToggleNotApplicable={toggleNotApplicable}
            onUploadComplete={refresh}
            removal={removal}
            limits={photoLimitsFor(surveyType)}
            audience={style.instructions}
          />
          <PhotoTagGrid photos={photos} removal={{ onRemoved: refresh }} />
          <RoofContextCard surveyId={surveyId} postcode={postcode} initial={roofContext} />
          <SurveyorNotes
            surveyId={surveyId}
            initial={notes}
            label={style.notesLabel}
            {...(style.instructions === "customer" ? { hint: CUSTOMER_NOTES_HINT } : {})}
          />
        </>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={running || photoCount < 1 || busy !== null} onClick={runAnalysis}
          className={`${BUTTON} bg-blue-700 text-white hover:bg-blue-800`}>
          {busy === "run" ? "Starting…" : `Run analysis (${photoCount} photo${photoCount === 1 ? "" : "s"})`}
        </button>
        <button type="button" disabled={running || busy !== null} onClick={deleteSurvey}
          className={`${BUTTON} border text-gray-700 hover:text-red-700`}>
          {busy === "delete" ? "Deleting…" : "Delete test survey"}
        </button>
      </div>
      {message && <p role="alert" className="text-sm text-red-600">{message}</p>}
    </div>
  );
}
