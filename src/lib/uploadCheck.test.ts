import { describe, expect, it, vi, beforeEach } from "vitest";

// The size limit is the survey's own (BL-088 / SPEC-035 C5).
const mockAssess = vi.fn();
vi.mock("@/lib/r2", () => ({ getPresignedReadUrl: vi.fn(async () => "https://storage.test/signed") }));
vi.mock("@/lib/monitoring", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/photoQuality", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/photoQuality")>()),
  assessPhotoQuality: (...args: unknown[]) => mockAssess(...args),
}));

const { checkUploadedPhoto } = await import("./uploadCheck");
const MB = 1024 * 1024;

function stored(bytes: number) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(bytes) })));
}

beforeEach(() => {
  mockAssess.mockReset().mockResolvedValue({ outcome: "accepted", width: 5472, height: 3648, sharpness: 300 });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("checkUploadedPhoto — size limit by survey type (BL-088 / SPEC-035 C5)", () => {
  it("keeps the 20 MB limit by default, for a customer's survey", async () => {
    stored(20 * MB + 1);
    const result = await checkUploadedPhoto("s1", "k");
    expect(result).toMatchObject({ kind: "rejected", reason: "too-large" });
  });

  it("accepts a 50 MB drone photo, and refuses a larger one, with a drone survey's limit", async () => {
    stored(50 * MB);
    expect((await checkUploadedPhoto("s1", "k", 50 * MB)).kind).toBe("saved");
    stored(50 * MB + 1);
    const refused = await checkUploadedPhoto("s1", "k", 50 * MB);
    expect(refused).toMatchObject({ kind: "rejected", reason: "too-large" });
    if (refused.kind === "rejected") expect(refused.guidance).toMatch(/50 MB/);
  });
});
