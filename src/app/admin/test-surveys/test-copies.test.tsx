import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

// Copying a customer's survey into a test survey (BL-089 / SPEC-040 A1, C1, E).
const mockAuth = vi.fn();
const mockSurveyFindMany = vi.fn();
const mockSurveyFindUnique = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { survey: { findMany: (a: unknown) => mockSurveyFindMany(a), findUnique: (a: unknown) => mockSurveyFindUnique(a) } },
}));
vi.mock("@/lib/r2", () => ({ getPresignedReadUrl: vi.fn(async (key: string) => `https://storage.test/${key}`) }));

const { default: SurveysPage } = await import("../surveys/page");
const { default: WorkbenchPage } = await import("./[id]/page");
const { default: PrivacyPage } = await import("../../privacy/page");
const { COPY_TO_TEST } = await import("../surveys/copy-to-test-button");

const html = async (page: unknown) => renderToStaticMarkup((await page) as ReactElement);

const customerSurvey = (id: string, images: number, name: string) => ({
  id, type: "self_upload", status: "complete", createdAt: new Date("2026-11-30"),
  property: { address: "1 Fore Street", postcode: "TQ9 5RP" }, customer: { name, email: `${name.toLowerCase()}@example.com` },
  report: null, _count: { images },
});

function testSurvey(over: Record<string, unknown> = {}) {
  return {
    id: "copy-1", isTest: true, type: "self_upload", testName: "Copy of customer survey abc123 · 2 Dec 2026", notes: "Leak",
    roofContext: null, createdAt: new Date("2026-12-02T15:00:00Z"),
    property: { address: "Copy of customer survey abc123 · 2 Dec 2026", postcode: "" },
    images: [], testRuns: [], copiedFrom: null, ...over,
  };
}

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockSurveyFindMany.mockReset().mockResolvedValue([customerSurvey("with-photos", 3, "Pat"), customerSurvey("no-photos", 0, "Sam")]);
  mockSurveyFindUnique.mockReset().mockResolvedValue(testSurvey());
});

describe("All Surveys offers the copy (SPEC-040 A1)", () => {
  it("offers Copy to test surveys on a survey with photos, and not on one without", async () => {
    const page = await html(SurveysPage());
    // Rows in order: Pat's survey (3 photos), then Sam's (none). The one offer sits in Pat's row.
    expect(page.split(COPY_TO_TEST)).toHaveLength(2);
    const offer = page.indexOf(COPY_TO_TEST);
    expect(offer).toBeGreaterThan(page.indexOf("pat@example.com"));
    expect(offer).toBeLessThan(page.indexOf("sam@example.com"));
  });
});

describe("the copy shows where it came from (SPEC-040 C1)", () => {
  it("says it is a copy of a customer's survey, when, and links to the customer's report", async () => {
    mockSurveyFindUnique.mockResolvedValue(testSurvey({ copiedFrom: { report: { id: "report-9" } } }));
    const page = await html(WorkbenchPage({ params: Promise.resolve({ id: "copy-1" }) }));
    expect(page).toContain("A copy of a customer&#x27;s survey, made 2 December 2026. The customer&#x27;s survey is unchanged.");
    expect(page).toContain('href="/admin/reports/report-9"');
  });

  it("says nothing of the kind on a test survey that is not a copy", async () => {
    const page = await html(WorkbenchPage({ params: Promise.resolve({ id: "copy-1" }) }));
    expect(page).not.toContain("A copy of a customer");
    expect(page).not.toContain("/admin/reports/");
  });
});

describe("the privacy notice (SPEC-040 E1–E3)", () => {
  const notice = renderToStaticMarkup(PrivacyPage() as ReactElement);

  it("E1: lists checking the AI's accuracy on copies, what they hold, who sees them, their deletion and the lawful basis", () => {
    expect(notice).toContain("Checking our AI&#x27;s accuracy");
    expect(notice).toContain("private test area that only SkyVault staff can see");
    expect(notice).toContain("never include your name or address");
    expect(notice).toContain("deleted when the survey, its property or your account is deleted");
    expect(notice).toContain("Lawful basis: our legitimate interest in making our reports accurate");
  });

  it("E2: says Anthropic receives the copies, and how long copies are kept", () => {
    expect(notice).toContain("It also includes copies we analyse again when checking our AI&#x27;s accuracy");
    expect(notice).toContain("Any test copies of your surveys are deleted with the survey, property or account they came from");
  });

  it("E3: shows the new date", () => {
    expect(notice).toContain("Last updated 2 December 2026");
  });
});
