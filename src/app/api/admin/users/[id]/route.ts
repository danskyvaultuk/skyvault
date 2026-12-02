import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildTestCopyRemoval } from "@/lib/testSurveyCopyRuntime";
import type { Role } from "@prisma/client";

const VALID_ROLES: Role[] = ["customer", "roofer", "drone", "admin"];

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session || session.user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const body = await req.json();
  const data: { role?: Role; verified?: boolean } = {};

  if (body.role !== undefined) {
    if (!VALID_ROLES.includes(body.role)) {
      return NextResponse.json({ error: "Invalid role" }, { status: 400 });
    }
    data.role = body.role;
  }

  if (body.verified !== undefined) {
    data.verified = Boolean(body.verified);
  }

  const user = await prisma.user.update({ where: { id }, data });
  return NextResponse.json(user);
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session || session.user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;

  // Prevent admins from deleting themselves
  if (id === session.user.id) {
    return NextResponse.json({ error: "Cannot delete your own account" }, { status: 400 });
  }

  // Test copies of this customer's surveys go first, stored files included (BL-089 / SPEC-040 D1, D2).
  const copies = await buildTestCopyRemoval().removeCopiesOf({ customerId: id });
  if (!copies.ok) {
    return NextResponse.json({ error: "Couldn't remove this customer's test copies. Nothing was deleted; please try again." }, { status: 502 });
  }

  await prisma.user.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
