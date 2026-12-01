import { describe, expect, it, vi } from "vitest";
import { DroneRequestService, parseDroneRequest, type DroneRequestDeps } from "./droneRequest";
import { OUT_OF_AREA_MESSAGE, type AreaResult } from "./droneArea";

const PROPERTY = { id: "prop-1", ownerId: "cust-1", address: "1 Fore Street, Totnes", postcode: "TQ9 5RP" };
const CUSTOMER = { id: "cust-1", name: "Sam", email: "sam@example.com" };
const VALID = { contactPhone: "07700 900123", preferredTimes: "Weekday mornings", customerNote: "Side gate is open" };

function deps(over: Partial<DroneRequestDeps> = {}) {
  const created: unknown[] = [];
  const d: DroneRequestDeps = {
    findProperty: vi.fn(async () => PROPERTY),
    hasOpenRequest: vi.fn(async () => false),
    limitReached: vi.fn(async () => false),
    checkArea: vi.fn(async (): Promise<AreaResult> => ({ kind: "in-area", district: "South Hams" })),
    create: vi.fn(async (data) => {
      created.push(data);
      return { surveyId: "survey-9" };
    }),
    alert: vi.fn(async () => {}),
    ...over,
  };
  return { d, created };
}

describe("parseDroneRequest (BL-088 / SPEC-035 A2, A5)", () => {
  it("accepts a UK phone with spaces, and trims the text", () => {
    expect(parseDroneRequest({ contactPhone: " 07700 900123 ", preferredTimes: " mornings ", customerNote: "" })).toEqual({
      ok: true,
      value: { contactPhone: "07700 900123", preferredTimes: "mornings", customerNote: null },
    });
    expect(parseDroneRequest({ contactPhone: "+44 7700 900123" }).ok).toBe(true);
    expect(parseDroneRequest({ contactPhone: "01803 862 000" }).ok).toBe(true);
  });

  it.each([undefined, "", "12345", "07700 9001234567", "phone me", "+1 212 555 0100"])("refuses the phone %j, naming the field", (contactPhone) => {
    const result = parseDroneRequest({ contactPhone });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("contactPhone");
  });

  it("refuses preferred times over 300 characters and a note over 500", () => {
    const times = parseDroneRequest({ contactPhone: "07700 900123", preferredTimes: "x".repeat(301) });
    expect(times).toMatchObject({ ok: false, field: "preferredTimes" });
    const note = parseDroneRequest({ contactPhone: "07700 900123", customerNote: "x".repeat(501) });
    expect(note).toMatchObject({ ok: false, field: "customerNote" });
    expect(parseDroneRequest({ contactPhone: "07700 900123", preferredTimes: "x".repeat(300), customerNote: "y".repeat(500) }).ok).toBe(true);
  });
});

describe("DroneRequestService (BL-088 / SPEC-035 A3–A5, B1, B2)", () => {
  it("A3: creates a draft drone survey with every detail, in area, and alerts the owner", async () => {
    const { d, created } = deps();
    const result = await new DroneRequestService(d).request(CUSTOMER, "prop-1", VALID);
    expect(result).toEqual({ kind: "created", surveyId: "survey-9" });
    expect(created).toEqual([
      {
        propertyId: "prop-1",
        customerId: "cust-1",
        postcode: "TQ9 5RP",
        contactPhone: "07700 900123",
        preferredTimes: "Weekday mornings",
        customerNote: "Side gate is open",
        areaCheck: "in_area",
        areaDistrict: "South Hams",
      },
    ]);
    expect(d.alert).toHaveBeenCalledWith({
      surveyId: "survey-9",
      address: PROPERTY.address,
      postcode: PROPERTY.postcode,
      customer: "Sam",
      email: "sam@example.com",
      contactPhone: "07700 900123",
      preferredTimes: "Weekday mornings",
      customerNote: "Side gate is open",
      area: { kind: "in-area", district: "South Hams" },
    });
  });

  it("B2: accepts a request whose area could not be checked, and flags it", async () => {
    const { d, created } = deps({ checkArea: vi.fn(async (): Promise<AreaResult> => ({ kind: "not-checked" })) });
    expect((await new DroneRequestService(d).request(CUSTOMER, "prop-1", VALID)).kind).toBe("created");
    expect(created[0]).toMatchObject({ areaCheck: "not_checked", areaDistrict: null });
  });

  it("B1: refuses a property outside South Hams and Torbay, creating nothing", async () => {
    const { d, created } = deps({ checkArea: vi.fn(async (): Promise<AreaResult> => ({ kind: "out-of-area", district: "Teignbridge" })) });
    expect(await new DroneRequestService(d).request(CUSTOMER, "prop-1", VALID)).toEqual({ kind: "out-of-area", message: OUT_OF_AREA_MESSAGE });
    expect(created).toEqual([]);
    expect(d.alert).not.toHaveBeenCalled();
  });

  it("A2: answers not found for a property the customer does not own, or none", async () => {
    const other = deps({ findProperty: vi.fn(async () => ({ ...PROPERTY, ownerId: "cust-2" })) });
    expect(await new DroneRequestService(other.d).request(CUSTOMER, "prop-1", VALID)).toEqual({ kind: "not-found" });
    const none = deps({ findProperty: vi.fn(async () => null) });
    expect(await new DroneRequestService(none.d).request(CUSTOMER, "prop-x", VALID)).toEqual({ kind: "not-found" });
    expect([...other.created, ...none.created]).toEqual([]);
  });

  it("A4: refuses a second open request for the property", async () => {
    const { d, created } = deps({ hasOpenRequest: vi.fn(async () => true) });
    expect(await new DroneRequestService(d).request(CUSTOMER, "prop-1", VALID)).toEqual({ kind: "open-request" });
    expect(created).toEqual([]);
  });

  it("A4: counts towards the daily survey limit", async () => {
    const { d, created } = deps({ limitReached: vi.fn(async () => true) });
    expect(await new DroneRequestService(d).request(CUSTOMER, "prop-1", VALID)).toEqual({ kind: "limit" });
    expect(d.limitReached).toHaveBeenCalledWith("cust-1");
    expect(created).toEqual([]);
  });

  it("A5: refuses invalid input before looking anything up", async () => {
    const { d, created } = deps();
    const result = await new DroneRequestService(d).request(CUSTOMER, "prop-1", { contactPhone: "nope" });
    expect(result).toMatchObject({ kind: "invalid", field: "contactPhone" });
    expect(d.checkArea).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });

  it("C1: a failing alert leaves the request created", async () => {
    const { d } = deps({ alert: vi.fn(async () => { throw new Error("mail down"); }) });
    expect(await new DroneRequestService(d).request(CUSTOMER, "prop-1", VALID)).toEqual({ kind: "created", surveyId: "survey-9" });
  });

  it("names the customer by email when they have no name", async () => {
    const { d } = deps();
    await new DroneRequestService(d).request({ ...CUSTOMER, name: null }, "prop-1", VALID);
    expect(vi.mocked(d.alert).mock.calls[0][0].customer).toBe("sam@example.com");
  });
});
