import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Stands in for the uploader so the test can read which roof parts each
// checklist row hands it; the real uploader saves its photos with those parts.
vi.mock("@/components/surveys/image-uploader", () => ({
  ImageUploader: ({ roofParts, limits }: { roofParts?: readonly string[]; limits?: { maxPhotos: number; maxBytes: number } }) => (
    <div data-testid="uploader" data-roof-parts={(roofParts ?? []).join(",")} data-max-photos={limits?.maxPhotos ?? "default"} />
  ),
}));

const { PhotoChecklist } = await import("./photo-checklist");
const { checklistStatus, DRONE_CHECKLIST } = await import("@/lib/photoChecklist");
const { photoLimitsFor } = await import("@/lib/photoLimits");

function render(notApplicable: Parameters<typeof checklistStatus>[1] = []) {
  return renderToStaticMarkup(
    <PhotoChecklist surveyId="survey-1" status={checklistStatus([], notApplicable)} onToggleNotApplicable={() => {}} onUploadComplete={() => {}} />
  );
}

describe("PhotoChecklist — side slopes and other roof parts (BL-076 / SPEC-023)", () => {
  it("A2/B2: uploads under Side slopes are labelled side, and under the other-parts item secondary_roof", () => {
    const html = render();
    expect(html).toContain("Side slopes");
    expect(html).toContain('data-roof-parts="side"');
    expect(html).toContain("Flat roofs, dormers, bays and porches");
    expect(html).toContain('data-roof-parts="secondary_roof"');
  });

  it("A2: both new items show as needed, with a not-applicable button", () => {
    const html = render();
    const row = (label: string) => html.slice(html.indexOf(label), html.indexOf(label) + 2000);
    for (const label of ["Side slopes", "Flat roofs, dormers, bays and porches"]) {
      expect(row(label)).toContain("Needed");
      expect(row(label)).toContain("Not applicable to my roof");
    }
  });

  it("A2: marked not applicable, a new item shows so and offers no upload", () => {
    const html = render(["side_slopes"]);
    expect(html).not.toContain('data-roof-parts="side"');
    expect(html).toContain("Actually, I can add this");
  });
});

describe("PhotoChecklist tap targets (BL-078 / SPEC-027 E1)", () => {
  it("the not-applicable toggle is at least 44px tall, either way round", () => {
    expect(render()).toMatch(/<button[^>]*min-h-\[44px\][^>]*>Not applicable to my roof<\/button>/);
    expect(render(["side_slopes"])).toMatch(/<button[^>]*min-h-\[44px\][^>]*>Actually, I can add this<\/button>/);
  });
});

describe("PhotoChecklist for a drone surveyor (BL-088 / SPEC-037 B1, B2)", () => {
  const renderDrone = (notApplicable: Parameters<typeof checklistStatus>[1] = []) =>
    renderToStaticMarkup(
      <PhotoChecklist
        surveyId="survey-9"
        status={checklistStatus([], notApplicable, DRONE_CHECKLIST)}
        onToggleNotApplicable={() => {}}
        onUploadComplete={() => {}}
        limits={photoLimitsFor("drone_capture")}
        audience="surveyor"
      />
    );

  it("B1: one upload area per drone item with its roof parts and the drone limits, plus Anything else", () => {
    const html = renderDrone();
    expect(html).toContain("0 of 8 done");
    for (const parts of ["overview", "front", "back", "side", "ridge", "chimney,flashing", "gutter,valley", "secondary_roof"]) {
      expect(html).toContain(`data-roof-parts="${parts}" data-max-photos="20"`);
    }
    expect(html).toContain("Anything else");
    expect(html).toContain('data-roof-parts="" data-max-photos="20"');
    expect(html).toContain("Close-ups of any damage you found.");
  });

  it("B2: an item offers Not applicable to this roof, and once marked offers to undo it", () => {
    expect(renderDrone()).toMatch(/<button[^>]*min-h-\[44px\][^>]*>Not applicable to this roof<\/button>/);
    const marked = renderDrone(["side_slopes"]);
    expect(marked).not.toContain('data-roof-parts="side"');
    expect(marked).toContain("Actually, I can add this");
  });

  it("the customer's wording and limits are unchanged by default", () => {
    const html = render();
    expect(html).toContain("Not applicable to my roof");
    expect(html).not.toContain("Not applicable to this roof");
    expect(html).toContain('data-max-photos="default"');
    expect(html).toContain("Close-ups of any damage or areas you&#x27;re worried about.");
  });
});
