// The admin starts a test survey (BL-089 / SPEC-038 A2): a test property and a
// draft test survey of the chosen style, owned by the admin. No area check,
// payment or daily limit.
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { TEST_STYLES, parseNewTestSurvey } from "@/lib/testSurvey";

export async function POST(req: Request) {
  const session = await auth();
  if (!session || session.user.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const input = parseNewTestSurvey(await req.json().catch(() => null));
  if (!input.ok) return NextResponse.json({ error: input.message, field: input.field }, { status: 400 });
  const { name, address, postcode, style } = input.value;

  // One write: the test property and its test survey exist together or not at all.
  const property = await prisma.property.create({
    data: {
      ownerId: session.user.id,
      address: address ?? name,
      postcode: postcode ?? "",
      isTest: true,
      surveys: {
        create: { customerId: session.user.id, type: TEST_STYLES[style].surveyType, isTest: true, testName: name },
      },
    },
    select: { surveys: { select: { id: true } } },
  });
  return NextResponse.json({ surveyId: property.surveys[0].id }, { status: 201 });
}
