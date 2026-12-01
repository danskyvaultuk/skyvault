import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageUploader, TAKE_PHOTO_LABEL, CHOOSE_PHOTOS_LABEL } from "./image-uploader";

const inputs = (html: string) => html.match(/<input[^>]*>/g) ?? [];
const buttons = (html: string) => html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [];

describe("ImageUploader (BL-078 / SPEC-027 A1, B2)", () => {
  const html = renderToStaticMarkup(<ImageUploader surveyId="s1" />);

  it("B2: never says drop or click", () => {
    expect(html).not.toMatch(/drop/i);
    expect(html).not.toMatch(/click/i);
  });

  it("A1: has no separate upload button; choosing photos adds them to the upload queue", () => {
    expect(html).not.toMatch(/Upload \d+ image/);
    const source = readFileSync("src/components/surveys/image-uploader.tsx", "utf8");
    expect(source).toContain("if (e.target.files) addFiles(Array.from(e.target.files));");
    expect(source).not.toContain("uploadAll");
  });
});

describe("ImageUploader camera choice (BL-086 / SPEC-034 Part A)", () => {
  const full = renderToStaticMarkup(<ImageUploader surveyId="s1" />);
  const compact = renderToStaticMarkup(<ImageUploader surveyId="s1" compact />);

  it("A1: every area offers 'Take a photo' and 'Choose photos', each at least 44px tall", () => {
    expect(TAKE_PHOTO_LABEL).toBe("Take a photo");
    expect(CHOOSE_PHOTOS_LABEL).toBe("Choose photos");
    for (const html of [full, compact]) {
      const choices = buttons(html);
      const take = choices.find((b) => b.includes(TAKE_PHOTO_LABEL));
      const choose = choices.find((b) => b.includes(CHOOSE_PHOTOS_LABEL));
      expect(take).toMatch(/min-h-\[44px\]/);
      expect(choose).toMatch(/min-h-\[44px\]/);
    }
  });

  it("A1: exactly one input opens the rear camera, for one photo at a time", () => {
    for (const html of [full, compact]) {
      const camera = inputs(html).filter((i) => i.includes('capture="environment"'));
      expect(camera).toHaveLength(1);
      expect(camera[0]).not.toMatch(/multiple/);
      expect(camera[0]).toContain('accept="image/jpeg,image/png,image/webp"');
    }
  });

  it("A1: the gallery input keeps multi-select and the same accepted types", () => {
    for (const html of [full, compact]) {
      const gallery = inputs(html).filter((i) => !i.includes("capture="));
      expect(gallery).toHaveLength(1);
      expect(gallery[0]).toMatch(/multiple/);
      expect(gallery[0]).toContain('accept="image/jpeg,image/png,image/webp"');
    }
  });

  it("A2/A3: both inputs feed the one upload queue, and dropping photos still adds them", () => {
    const source = readFileSync("src/components/surveys/image-uploader.tsx", "utf8");
    expect(source.match(/onChange=\{handleFileChange\}/g)).toHaveLength(2);
    expect(source).toContain("onDrop={handleDrop}");
    expect(source).toContain("addFiles(Array.from(e.dataTransfer.files)");
  });
});

describe("ImageUploader help text follows the survey's limits (BL-088 / SPEC-035 C5)", () => {
  it("says 20 MB and 10 photos for a customer's survey", () => {
    expect(renderToStaticMarkup(<ImageUploader surveyId="s1" />)).toContain("up to 20 MB each · up to 10 photos");
  });

  it("says 50 MB and 20 photos for a drone survey", () => {
    const html = renderToStaticMarkup(<ImageUploader surveyId="s1" limits={{ maxPhotos: 20, maxBytes: 50 * 1024 * 1024 }} />);
    expect(html).toContain("up to 50 MB each · up to 20 photos");
  });
});
