import { describe, expect, it, vi } from "vitest";
import { removePhoto, savedPhotoRemoval, REMOVE_FAILED } from "./photoRemoval";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

describe("removePhoto (BL-086 / SPEC-034 B2, B5)", () => {
  it("asks the server to remove that photo, and answers ok", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, { removed: "img-1" }));
    expect(await removePhoto("img-1", fetchImpl)).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledWith("/api/photos/img-1", { method: "DELETE" });
  });

  it("passes on the server's short message when it refuses", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(409, { error: "Photos can only be removed before the survey is sent for analysis." }));
    expect(await removePhoto("img-1", fetchImpl)).toEqual({
      ok: false,
      message: "Photos can only be removed before the survey is sent for analysis.",
    });
  });

  it("gives a plain message when the answer has none", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("oops", { status: 502 }));
    expect(await removePhoto("img-1", fetchImpl)).toEqual({ ok: false, message: REMOVE_FAILED });
  });

  it("gives a plain message when the connection fails", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("offline"));
    expect(await removePhoto("img-1", fetchImpl)).toEqual({ ok: false, message: REMOVE_FAILED });
  });
});

describe("savedPhotoRemoval (BL-086 / SPEC-034 B1, B4)", () => {
  const onRemoved = () => {};
  const images = [{ id: "img-1" }, { id: "img-2" }];

  it("allows removal while the survey is a draft, naming the saved photos", () => {
    const removal = savedPhotoRemoval("draft", images, onRemoved);
    expect(removal?.onRemoved).toBe(onRemoved);
    expect([...(removal?.savedPhotoIds ?? [])]).toEqual(["img-1", "img-2"]);
  });

  it.each(["pending", "analysing", "complete", "failed"])("allows no removal once the survey is %s", (status) => {
    expect(savedPhotoRemoval(status, images, onRemoved)).toBeUndefined();
  });
});
