import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PhotoTagGrid, gridHint } from "./photo-tag-grid";

const photos = [{ id: "img-1", url: "https://storage.test/1.jpg", roofParts: [], aspect: null }];

describe("PhotoTagGrid — removing a photo (BL-086 / SPEC-034 B1)", () => {
  it("says a photo can be tapped to remove it while removal is allowed", () => {
    expect(gridHint(true)).toMatch(/remove/i);
    const html = renderToStaticMarkup(<PhotoTagGrid photos={photos} removal={{ onRemoved: () => {} }} />);
    expect(html).toContain(gridHint(true));
  });

  it("does not mention removing once the survey has left draft", () => {
    expect(gridHint(false)).not.toMatch(/remove/i);
    const html = renderToStaticMarkup(<PhotoTagGrid photos={photos} />);
    expect(html).toContain(gridHint(false));
    expect(html).not.toMatch(/remove/i);
  });
});
