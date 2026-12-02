import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

// Test surveys and their properties never appear in a customer list or Admin → Surveys (BL-089 / SPEC-038 F1).
const mockAuth = vi.fn();
const surveyFindMany = vi.fn();
const propertyFindMany = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    survey: { findMany: (a: unknown) => surveyFindMany(a) },
    property: { findMany: (a: unknown) => propertyFindMany(a) },
    leadClaim: { count: async () => 0 },
  },
}));

const whereOf = (fn: ReturnType<typeof vi.fn>) => (fn.mock.calls[0][0] as { where: Record<string, unknown> }).where;

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "user-1", role: "customer", name: "Sam" } });
  surveyFindMany.mockReset().mockResolvedValue([]);
  propertyFindMany.mockReset().mockResolvedValue([]);
});

describe("customer lists leave test surveys and properties out (SPEC-038 F1)", () => {
  it("/surveys", async () => {
    const { default: Page } = await import("@/app/(customer)/surveys/page");
    renderToStaticMarkup((await Page()) as ReactElement);
    expect(whereOf(surveyFindMany)).toEqual({ customerId: "user-1", isTest: false });
  });

  it("/dashboard", async () => {
    const { default: Page } = await import("@/app/(customer)/dashboard/page");
    renderToStaticMarkup((await Page()) as ReactElement);
    expect(whereOf(propertyFindMany)).toEqual({ ownerId: "user-1", isTest: false });
    expect(whereOf(surveyFindMany)).toEqual({ customerId: "user-1", isTest: false });
  });

  it("/properties", async () => {
    const { default: Page } = await import("@/app/(customer)/properties/page");
    renderToStaticMarkup((await Page()) as ReactElement);
    expect(whereOf(propertyFindMany)).toEqual({ ownerId: "user-1", isTest: false });
  });

  it("GET /api/surveys, for a customer and for an admin", async () => {
    const { GET } = await import("@/app/api/surveys/route");
    await GET();
    expect(whereOf(surveyFindMany)).toEqual({ customerId: "user-1", isTest: false });
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    surveyFindMany.mockClear();
    await GET();
    expect(whereOf(surveyFindMany)).toEqual({ isTest: false });
  });

  it("GET /api/properties", async () => {
    const { GET } = await import("@/app/api/properties/route");
    await GET();
    expect(whereOf(propertyFindMany)).toEqual({ ownerId: "user-1", isTest: false });
  });
});

describe("Admin → Surveys leaves test surveys out (SPEC-038 F1)", () => {
  it("lists real surveys only", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    const { default: Page } = await import("@/app/admin/surveys/page");
    renderToStaticMarkup((await Page()) as ReactElement);
    expect(whereOf(surveyFindMany)).toEqual({ isTest: false });
  });
});
