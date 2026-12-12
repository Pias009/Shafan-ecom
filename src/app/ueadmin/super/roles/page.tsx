import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/admin-session";
import { normalizePermissions } from "@/lib/admin-permissions";
import { PageHeader } from "../../_components/ui";
import { RolesManager, type RoleRow } from "./RolesManager";

export const metadata: Metadata = { title: "Roles & permissions" };
export const dynamic = "force-dynamic";

export default async function AdminRolesPage() {
  await requireAdminPage(); // super admins only (see admin-permissions.ts)

  const roles = await prisma.adminRole.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, description: true, permissions: true, _count: { select: { users: true } } },
  });
  const rows: RoleRow[] = roles.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description || "",
    permissions: normalizePermissions(r.permissions),
    userCount: r._count.users,
  }));

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Roles & permissions"
        description="A role is a set of sections an admin can open, either to view or to manage. Assign roles on the Admin team page."
      />
      <RolesManager roles={rows} />
    </div>
  );
}
