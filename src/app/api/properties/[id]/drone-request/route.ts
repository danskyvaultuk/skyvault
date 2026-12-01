// A customer asks for a drone survey of one of their properties (BL-088 /
// SPEC-035 Parts A and B). No payment is taken. Works with the drone
// marketplace switched off: this is the owner flying, not the marketplace.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { buildDroneRequestService } from "@/lib/droneRequestRuntime";
import type { DroneRequestResult } from "@/lib/droneRequest";

function answer(result: DroneRequestResult): NextResponse {
  switch (result.kind) {
    case "created":
      return NextResponse.json({ surveyId: result.surveyId }, { status: 201 });
    case "invalid":
      return NextResponse.json({ error: result.message, field: result.field }, { status: 400 });
    case "not-found":
      return NextResponse.json({ error: "Property not found" }, { status: 404 });
    case "open-request":
      return NextResponse.json({ error: "A drone survey request for this property is already in progress." }, { status: 409 });
    case "limit":
      return NextResponse.json({ error: "You've started the most surveys allowed in one day. Please try again tomorrow." }, { status: 429 });
    case "out-of-area":
      return NextResponse.json({ error: result.message }, { status: 422 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id: propertyId } = await params;
  const body: unknown = await req.json().catch(() => ({}));
  const customer = { id: session.user.id, name: session.user.name ?? null, email: session.user.email ?? "" };
  return answer(await buildDroneRequestService().request(customer, propertyId, body));
}
