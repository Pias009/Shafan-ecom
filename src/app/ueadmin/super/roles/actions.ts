"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getAdminSession, invalidateAllAdminUsers } from "@/lib/admin-session";
import { normalizePermissions } from "@/lib/admin-permissions";
import type { ActionResult } from "@/lib/admin-accounts";

export type RoleInput = { name: string; description: string; permissions: string[] };

async function requireSuper() {
  const user = await getAdminSession();
  if (user?.role !== "SUPERADMIN") throw new Error("Only a super admin can manage roles.");
  return user;
}

function clean(input: RoleInput) {
  const name = (input.name || "").trim().replace(/\s+/g, " ").slice(0, 60);
  const description = (input.description || "").trim().slice(0, 200) || null;
  const permissions = normalizePermissions(input.permissions);
  return { name, description, permissions };
}

async function nameTaken(name: string, exceptId?: string) {
  const hit = await prisma.adminRole.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  return !!hit;
}

function refresh() {
  revalidatePath("/ueadmin/super/roles");
  revalidatePath("/ueadmin/super/admins");
}

async function audit(actorId: string, action: string, subjectId: string | null, details: string) {
  try {
    await prisma.auditLog.create({ data: { action, actorId, subjectId, details } });
  } catch (error) {
    console.error("[admin-roles] audit log failed:", error);
  }
}

export async function createRole(input: RoleInput): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    const data = clean(input);
    if (!data.name) return { ok: false, error: "Give the role a name." };
    if (!data.permissions.length) return { ok: false, error: "Give the role at least one permission." };
    if (await nameTaken(data.name)) return { ok: false, error: "A role with this name already exists." };

    const role = await prisma.adminRole.create({ data: { ...data, createdBy: me.email } });
    await audit(me.id, "ADMIN_ROLE_CREATED", role.id, `${data.name}: ${data.permissions.join(", ")}`);
    refresh();
    return { ok: true, message: `Role "${data.name}" created.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't create the role." };
  }
}

export async function updateRole(id: string, input: RoleInput): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    if (!/^[a-f0-9]{24}$/i.test(id)) return { ok: false, error: "Role not found." };
    const data = clean(input);
    if (!data.name) return { ok: false, error: "Give the role a name." };
    if (!data.permissions.length) return { ok: false, error: "Give the role at least one permission." };
    if (await nameTaken(data.name, id)) return { ok: false, error: "A role with this name already exists." };

    const existing = await prisma.adminRole.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return { ok: false, error: "Role not found. It may have been deleted." };

    await prisma.adminRole.update({ where: { id }, data });
    // Admins with this role get the new permissions on their next request.
    invalidateAllAdminUsers();
    await audit(me.id, "ADMIN_ROLE_UPDATED", id, `${data.name}: ${data.permissions.join(", ")}`);
    refresh();
    return { ok: true, message: `Role "${data.name}" saved.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't save the role." };
  }
}

export async function deleteRole(id: string): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    if (!/^[a-f0-9]{24}$/i.test(id)) return { ok: false, error: "Role not found." };
    const role = await prisma.adminRole.findUnique({
      where: { id },
      select: { name: true, _count: { select: { users: true } } },
    });
    if (!role) return { ok: false, error: "Role not found. It may have been deleted." };
    if (role._count.users > 0) {
      // Deleting it would silently give these admins full access.
      return {
        ok: false,
        error: `${role._count.users} admin${role._count.users === 1 ? " has" : "s have"} this role. Move them to another role first.`,
      };
    }
    await prisma.adminRole.delete({ where: { id } });
    await audit(me.id, "ADMIN_ROLE_DELETED", id, role.name);
    refresh();
    return { ok: true, message: `Role "${role.name}" deleted.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't delete the role." };
  }
}
