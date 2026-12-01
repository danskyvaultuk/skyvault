import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RemovePhotoControlView, RemovePhotoControl } from "./remove-photo-control";

const noop = () => {};
const view = (stage: "idle" | "confirming" | "removing", error?: string) =>
  renderToStaticMarkup(<RemovePhotoControlView stage={stage} error={error} onAsk={noop} onConfirm={noop} onCancel={noop} />);
const buttons = (html: string) => html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [];

describe("RemovePhotoControl (BL-086 / SPEC-034 B1, B5)", () => {
  it("B1: starts as a single 44px Remove, which deletes nothing by itself", () => {
    const html = view("idle");
    const all = buttons(html);
    expect(all).toHaveLength(1);
    expect(all[0]).toContain("Remove");
    expect(all[0]).toMatch(/min-h-\[44px\]/);
    // The stateful control starts idle, so nothing is removed until confirmed.
    expect(renderToStaticMarkup(<RemovePhotoControl photoId="img-1" onRemoved={noop} />)).toBe(html);
  });

  it("B1: asks for confirmation, with 44px Yes, remove and Cancel", () => {
    const html = view("confirming");
    expect(html).toContain("Remove this photo?");
    const all = buttons(html);
    expect(all.map((b) => b.replace(/<[^>]+>/g, ""))).toEqual(["Yes, remove", "Cancel"]);
    for (const b of all) expect(b).toMatch(/min-h-\[44px\]/);
  });

  it("shows that it is removing, with the buttons disabled", () => {
    const html = view("removing");
    expect(html).toContain("Removing");
    for (const b of buttons(html)) expect(b).toContain("disabled");
  });

  it("B5: shows a failure message beside the photo, and Remove again", () => {
    const html = view("idle", "We couldn't remove this photo. Please try again.");
    expect(html).toContain("We couldn&#x27;t remove this photo. Please try again.");
    expect(html).toContain('role="alert"');
    expect(buttons(html)[0]).toContain("Remove");
  });
});
