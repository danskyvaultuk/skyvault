import { describe, expect, it } from "vitest";
import { photoLimitsFor, mayUpload } from "./photoLimits";

describe("photoLimitsFor (BL-088 / SPEC-035 C5)", () => {
  it("keeps a self-upload survey at 10 photos of up to 20 MB, uploaded by the owner or an admin", () => {
    expect(photoLimitsFor("self_upload")).toEqual({ maxPhotos: 10, maxBytes: 20 * 1024 * 1024, uploader: "owner-or-admin" });
  });

  it("lets a drone survey take 20 photos of up to 50 MB, uploaded by an admin only", () => {
    expect(photoLimitsFor("drone_capture")).toEqual({ maxPhotos: 20, maxBytes: 50 * 1024 * 1024, uploader: "admin" });
  });
});

describe("mayUpload (BL-088 / SPEC-035 C5)", () => {
  const owner = { id: "cust-1", role: "customer" };
  const admin = { id: "admin-1", role: "admin" };
  const stranger = { id: "cust-2", role: "customer" };
  const self = { type: "self_upload", customerId: "cust-1", droneJob: null };
  const drone = { type: "drone_capture", customerId: "cust-1", droneJob: { operatorId: null } };

  it("lets the owner or an admin add photos to a self-upload survey, and no one else", () => {
    expect(mayUpload(self, owner)).toBe(true);
    expect(mayUpload(self, admin)).toBe(true);
    expect(mayUpload(self, stranger)).toBe(false);
  });

  it("keeps the assigned drone operator's existing access to a self-upload survey's photos unchanged", () => {
    const operated = { ...self, droneJob: { operatorId: "drone-1" } };
    expect(mayUpload(operated, { id: "drone-1", role: "drone" })).toBe(true);
  });

  it("lets only an admin add photos to a drone survey, not its customer", () => {
    expect(mayUpload(drone, admin)).toBe(true);
    expect(mayUpload(drone, owner)).toBe(false);
    expect(mayUpload({ ...drone, droneJob: { operatorId: "drone-1" } }, { id: "drone-1", role: "drone" })).toBe(false);
  });
});
