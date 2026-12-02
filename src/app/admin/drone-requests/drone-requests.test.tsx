import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { adminStatusLabel, areaLabel, isOpenRequest } from "@/lib/droneRequestStatus";

// The admin's drone request pages (BL-088 / SPEC-035 C2, C3).
const mockAuth = vi.fn();
const mockRedirect = vi.fn((to: string) => {
  throw new Error(`redirect ${to}`);
});
const mockJobs = vi.fn();
const mockSurvey = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => mockRedirect(to),
  notFound: () => {
    throw new Error("not found");
  },
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { droneJob: { findMany: () => mockJobs() }, survey: { findUnique: () => mockSurvey() } },
}));
vi.mock("@/lib/r2", () => ({ getPresignedReadUrl: vi.fn(async (key: string) => `https://storage.test/${key}`) }));

const { default: ListPage } = await import("./page");
const { default: RequestPage } = await import("./[id]/page");

const JOB = {
  id: "job-1", status: "posted", postcode: "TQ9 5RP", contactPhone: "07700 900123", preferredTimes: "Mornings",
  customerNote: "Side gate", areaCheck: "not_checked", areaDistrict: null, createdAt: new Date("2026-12-01T10:00:00Z"),
};

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockRedirect.mockClear();
  mockJobs.mockReset().mockResolvedValue([
    { ...JOB, survey: { id: "survey-9", property: { address: "1 Fore Street" }, customer: { name: "Sam", email: "sam@example.com" }, _count: { images: 3 } } },
  ]);
  mockSurvey.mockReset().mockResolvedValue({
    id: "survey-9", status: "draft", droneJob: JOB, property: { address: "1 Fore Street", postcode: "TQ9 5RP" },
    customer: { name: "Sam", email: "sam@example.com" }, images: [{ id: "img-1", s3Key: "k1", roofParts: ["chimney"], aspect: null }], report: null,
    notes: "Rear valley lead split", roofContext: { material: "slate" },
  });
});

describe("Drone requests list (BL-088 / SPEC-035 C2)", () => {
  it("refuses anyone but an admin", async () => {
    mockAuth.mockResolvedValue({ user: { id: "cust-1", role: "customer" } });
    await expect(ListPage()).rejects.toThrow("redirect /login");
    await expect(RequestPage({ params: Promise.resolve({ id: "survey-9" }) })).rejects.toThrow("redirect /login");
  });

  it("lists each request with address, customer, phone, area, photos and status", async () => {
    const html = renderToStaticMarkup((await ListPage()) as ReactElement);
    for (const text of ["1 Fore Street, TQ9 5RP", "Sam · sam@example.com · 07700 900123", "AREA NOT CHECKED", "3 photos", "Requested"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('href="/admin/drone-requests/survey-9"');
  });
});

describe("Drone request page (BL-088 / SPEC-035 C3)", () => {
  const render = async () => renderToStaticMarkup((await RequestPage({ params: Promise.resolve({ id: "survey-9" }) })) as ReactElement);

  it("shows every detail, flags an unchecked area, and offers upload, analysis and cancel while open", async () => {
    const html = await render();
    for (const text of ["07700 900123", "Mornings", "Side gate", "AREA NOT CHECKED", "Check the postcode is in South Hams or Torbay"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain("up to 50 MB each · up to 20 photos");
    expect(html).toContain("Run analysis (1 photo)");
    expect(html).toContain("Cancel request");
    expect(html).toContain("tap a photo to label what it shows and which way it faces, or to remove it");
  });

  it("offers nothing to do once the request is cancelled", async () => {
    mockSurvey.mockResolvedValue({ ...(await mockSurvey()), droneJob: { ...JOB, status: "cancelled" } });
    const html = await render();
    expect(html).not.toContain("Run analysis");
    expect(html).not.toContain("Cancel request");
    expect(html).not.toMatch(/remove/i);
    expect(html).not.toContain("Surveyor&#x27;s site notes");
    expect(html).not.toContain("Roof details");
    expect(html).not.toContain("tap a photo to label what it shows");
  });
});

describe("Drone request wording (BL-088 / SPEC-035 C2, C4)", () => {
  it("reads the job's status and area", () => {
    expect(adminStatusLabel("posted")).toBe("Requested");
    expect(adminStatusLabel("images_uploaded")).toBe("Photos uploaded");
    expect(adminStatusLabel("complete")).toBe("Complete");
    expect(adminStatusLabel("cancelled")).toBe("Cancelled");
    expect(areaLabel("in_area", "Torbay")).toBe("In area: Torbay");
    expect(areaLabel("not_checked", null)).toBe("AREA NOT CHECKED");
    expect(isOpenRequest("images_uploaded")).toBe(true);
    expect(isOpenRequest("complete")).toBe(false);
  });
});

describe("Drone request page — the surveyor's context (BL-088 / SPEC-036 A1, A2)", () => {
  const render = async () => renderToStaticMarkup((await RequestPage({ params: Promise.resolve({ id: "survey-9" }) })) as ReactElement);

  it("offers the roof questions, the photo labels and a 2,000-character site notes box starting with the saved notes", async () => {
    const html = await render();
    expect(html).toContain("Surveyor&#x27;s site notes");
    expect(html).toMatch(/<textarea[^>]*id="surveyor-notes"[^>]*maxLength="2000"[^>]*>Rear valley lead split<\/textarea>/);
    // Saved roof answers show as added, with Edit (A2).
    expect(html).toContain("Roof details added");
    expect(html).toContain("Chimney");
  });

  it("asks the roof questions when none are saved yet", async () => {
    mockSurvey.mockResolvedValue({ ...(await mockSurvey()), roofContext: null });
    expect(await render()).toContain("Tell us about the roof");
  });

  it("offers none of them once the survey has left draft", async () => {
    mockSurvey.mockResolvedValue({ ...(await mockSurvey()), status: "analysing" });
    const html = await render();
    expect(html).not.toContain("surveyor-notes");
    expect(html).not.toContain("Roof details");
    expect(html).not.toContain("tap a photo to label what it shows");
  });
});

describe("Drone request page — what was saved is shown again on reopening (BL-088 / SPEC-036 A2)", () => {
  const render = async () => renderToStaticMarkup((await RequestPage({ params: Promise.resolve({ id: "survey-9" }) })) as ReactElement);

  it("shows each photo's saved roof parts and slope direction, the saved notes, and the saved roof answers", async () => {
    mockSurvey.mockResolvedValue({
      ...(await mockSurvey()),
      images: [{ id: "img-1", s3Key: "k1", roofParts: ["chimney", "flashing"], aspect: "north" }],
    });
    const html = await render();
    expect(html).toMatch(/>Chimney, Flashing</);
    expect(html).toMatch(/>N</);
    expect(html).toContain(">Rear valley lead split</textarea>");
    expect(html).toContain("Roof details added");
  });
});

describe("Drone request page — the photo checklist (BL-088 / SPEC-037 Part B)", () => {
  const render = async () => renderToStaticMarkup((await RequestPage({ params: Promise.resolve({ id: "survey-9" }) })) as ReactElement);

  it("B1, B3: an open draft request shows the drone checklist, ticked from the saved labels, with labelled upload areas", async () => {
    const html = await render();
    // The saved chimney photo covers Chimney and flashings (B3).
    expect(html).toContain("1 of 8 done — missing: whole roof from above, front slope");
    expect(html).toContain("Whole roof from above");
    expect(html).toContain("Gutters and valleys");
    expect(html).toContain("Not applicable to this roof");
    expect(html).toContain("Anything else");
    // The label grid stays (B3).
    expect(html).toContain("tap a photo to label what it shows");
  });

  it("B4: Run analysis stays enabled with one photo while shots are missing", async () => {
    const html = await render();
    const button = html.match(/<button[^>]*>Run analysis \(1 photo\)<\/button>/)?.[0];
    expect(button).toBeDefined();
    expect(button).not.toContain('disabled=""');
  });

  it("B5: a cancelled request or a survey that has left draft shows no checklist", async () => {
    mockSurvey.mockResolvedValue({ ...(await mockSurvey()), status: "analysing" });
    expect(await render()).not.toContain("of 8 done");
    mockSurvey.mockResolvedValue({ ...(await mockSurvey()), status: "draft", droneJob: { ...JOB, status: "cancelled" } });
    const cancelled = await render();
    expect(cancelled).not.toContain("of 8 done");
    expect(cancelled).not.toContain("Whole roof from above");
  });
});
