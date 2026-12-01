// A customer's request for the owner to fly a drone survey (BL-088 / SPEC-035
// Parts A and B). No payment: the owner agrees a price when arranging the
// visit. Every refusal happens before anything is created; the owner's alert
// is sent after, and its failure never undoes the request.
import { z } from "zod";
import { OUT_OF_AREA_MESSAGE, type AreaResult } from "@/lib/droneArea";

// A UK number: 0 then 9–10 digits, or +44 then 9–10 digits; spaces, dashes and brackets allowed.
const UK_PHONE = /^(?:\+44|0)\d{9,10}$/;

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .optional()
    .transform((v) => (v ? v : null));

const RequestSchema = z.object({
  contactPhone: z
    .string({ message: "Please enter a UK phone number." })
    .trim()
    .refine((v) => UK_PHONE.test(v.replace(/[\s\-()]/g, "")), "Please enter a UK phone number."),
  preferredTimes: optionalText(300, "Preferred days or times"),
  customerNote: optionalText(500, "Your note"),
});

export type DroneRequestInput = z.infer<typeof RequestSchema>;
type Field = keyof DroneRequestInput;

export function parseDroneRequest(
  body: unknown
): { ok: true; value: DroneRequestInput } | { ok: false; field: Field; message: string } {
  const parsed = RequestSchema.safeParse(body ?? {});
  if (parsed.success) return { ok: true, value: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, field: issue.path[0] as Field, message: issue.message };
}

export type NewDroneRequest = {
  propertyId: string;
  customerId: string;
  postcode: string;
  contactPhone: string;
  preferredTimes: string | null;
  customerNote: string | null;
  areaCheck: "in_area" | "not_checked";
  areaDistrict: string | null;
};

export type DroneRequestAlert = {
  surveyId: string;
  address: string;
  postcode: string;
  customer: string;
  email: string;
  contactPhone: string;
  preferredTimes: string | null;
  customerNote: string | null;
  area: AreaResult;
};

type Property = { id: string; ownerId: string; address: string; postcode: string };
type Customer = { id: string; name: string | null; email: string };

export type DroneRequestDeps = {
  findProperty(id: string): Promise<Property | null>;
  /** A drone request on this property that is neither complete nor cancelled. */
  hasOpenRequest(propertyId: string): Promise<boolean>;
  limitReached(customerId: string): Promise<boolean>;
  checkArea(postcode: string): Promise<AreaResult>;
  /** Creates the drone survey and its job together. */
  create(data: NewDroneRequest): Promise<{ surveyId: string }>;
  alert(details: DroneRequestAlert): Promise<void>;
};

export type DroneRequestResult =
  | { kind: "created"; surveyId: string }
  | { kind: "invalid"; field: Field; message: string }
  | { kind: "not-found" }
  | { kind: "open-request" }
  | { kind: "limit" }
  | { kind: "out-of-area"; message: string };

export class DroneRequestService {
  constructor(private readonly deps: DroneRequestDeps) {}

  async request(customer: Customer, propertyId: string, body: unknown): Promise<DroneRequestResult> {
    const input = parseDroneRequest(body);
    if (!input.ok) return { kind: "invalid", field: input.field, message: input.message };

    const property = await this.deps.findProperty(propertyId);
    if (!property || property.ownerId !== customer.id) return { kind: "not-found" };
    if (await this.deps.hasOpenRequest(property.id)) return { kind: "open-request" };
    if (await this.deps.limitReached(customer.id)) return { kind: "limit" };

    const area = await this.deps.checkArea(property.postcode);
    if (area.kind === "out-of-area") return { kind: "out-of-area", message: OUT_OF_AREA_MESSAGE };

    const { surveyId } = await this.deps.create({
      propertyId: property.id,
      customerId: customer.id,
      postcode: property.postcode,
      ...input.value,
      areaCheck: area.kind === "in-area" ? "in_area" : "not_checked",
      areaDistrict: area.kind === "in-area" ? area.district : null,
    });

    await this.alertOwner({
      surveyId,
      address: property.address,
      postcode: property.postcode,
      customer: customer.name ?? customer.email,
      email: customer.email,
      ...input.value,
      area,
    });
    return { kind: "created", surveyId };
  }

  private async alertOwner(details: DroneRequestAlert): Promise<void> {
    try {
      await this.deps.alert(details);
    } catch {
      // The alert reports its own failure (adminAlerts); the request stands.
    }
  }
}
