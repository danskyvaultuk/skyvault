import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { REAL_PROPERTIES } from "@/lib/testSurvey";

const createSchema = z.object({
  address: z.string().min(5),
  postcode: z.string().min(3).max(8),
  town: z.string().optional(),
  type: z.enum(["residential", "commercial"]).default("residential"),
});

export async function GET() {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const properties = await prisma.property.findMany({
    // Never an admin's test property (BL-089 / SPEC-038 F1).
    where: { ownerId: session.user.id, ...REAL_PROPERTIES },
    include: { surveys: { orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(properties);
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const property = await prisma.property.create({
    data: { ...parsed.data, ownerId: session.user.id },
  });

  return NextResponse.json(property, { status: 201 });
}
