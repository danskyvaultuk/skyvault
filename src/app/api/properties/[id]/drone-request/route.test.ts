import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import type { DroneRequestResult } from "@/lib/droneRequest";
import { JourneyGuard } from "@/lib/journeyGuard";
import { JourneySwitches } from "@/lib/journeys";

// The route's answers (BL-088 / SPEC-035 A2–A5, B1, E1). The rules themselves are tested in droneRequest.test.ts.
const mockAuth = vi.fn();
const mockRequest = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/droneRequestRuntime", () => ({ buildDroneRequestService: () => ({ request: mockRequest }) }));

const { POST } = await import("./route");

function post(body: unknown) {
  return POST(new Request("http://localhost/api/properties/prop-1/drone-request", { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "prop-1" }),
  });
}

beforeEach(() => {
  mockAuth.mockReset().mockResolvedValue({ user: { id: "cust-1", role: "customer", name: "Sam", email: "sam@example.com" } });
  mockRequest.mockReset();
});

describe("POST /api/properties/[id]/drone-request (BL-088 / SPEC-035)", () => {
  it("answers 401 with no session, asking nothing", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await post({})).status).toBe(401);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it("passes the signed-in customer, the property and the body to the service", async () => {
    mockRequest.mockResolvedValue({ kind: "created", surveyId: "survey-9" });
    const res = await post({ contactPhone: "07700 900123" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ surveyId: "survey-9" });
    expect(mockRequest).toHaveBeenCalledWith({ id: "cust-1", name: "Sam", email: "sam@example.com" }, "prop-1", { contactPhone: "07700 900123" });
  });

  it.each<[DroneRequestResult, number, RegExp]>([
    [{ kind: "invalid", field: "contactPhone", message: "Please enter a UK phone number." }, 400, /UK phone/],
    [{ kind: "not-found" }, 404, /not found/i],
    [{ kind: "open-request" }, 409, /already in progress/],
    [{ kind: "limit" }, 429, /most surveys/],
    [{ kind: "out-of-area", message: "Sorry, drone surveys are only available in South Hams and Torbay at the moment." }, 422, /South Hams and Torbay/],
  ])("answers %j with %i", async (result, status, message) => {
    mockRequest.mockResolvedValue(result);
    const res = await post({});
    expect(res.status).toBe(status);
    expect((await res.json()).error).toMatch(message);
  });

  it("names the field for invalid input", async () => {
    mockRequest.mockResolvedValue({ kind: "invalid", field: "customerNote", message: "Your note must be 500 characters or fewer." });
    expect((await (await post({})).json()).field).toBe("customerNote");
  });

  it("E1: is reachable with the drone marketplace switched off, and takes no payment", () => {
    const off = new JourneyGuard(new JourneySwitches({ drone: undefined, roofer: undefined }));
    expect(off.apiDecision("/api/properties/prop-1/drone-request")).toBe("allow");
    const source = readFileSync("src/app/api/properties/[id]/drone-request/route.ts", "utf8");
    expect(source).not.toMatch(/STRIPE|journeys/i);
  });
});
