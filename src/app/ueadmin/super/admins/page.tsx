import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "../../_components/ui";
import { AdminTeam, type AdminRow, type RoleOption } from "./AdminTeam";

export const metadata: Metadata = { title: "Admin team" };
export const dynamic = "force-dynamic";

export default async function AdminTeamPage() {
  const me = await requireAdminPage(); // super admins only (see admin-permissions.ts)

  const [admins, roles] = await Promise.all([
    prisma.user.findMany({
      where: { role: { in: ["ADMIN", "SUPERADMIN"] } },
      orderBy: [{ role: "desc" }, { createdAt: "asc" }],
      select: {
        id: true, name: true, email: true, role: true, adminRoleId: true, passwordHash: true,
        lastActivityAt: true, createdAt: true,
        adminRole: { select: { name: true } },
      },
    }),
    prisma.adminRole.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const rows: AdminRow[] = admins.map((a) => ({
    id: a.id,
    name: a.name || "",
    email: a.email || "",
    isSuper: a.role === "SUPERADMIN",
    roleId: a.adminRoleId,
    roleName: a.adminRole?.name || null,
    hasPassword: !!a.passwordHash,
    lastActiveAt: a.lastActivityAt?.toISOString() || null,
    createdAt: a.createdAt.toISOString(),
  }));
  const roleOptions: RoleOption[] = roles.map((r) => ({ id: r.id, name: r.name }));

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Admin team"
        description="Create admin logins (email and password), choose what each admin can access, reset passwords and remove access."
      />
      <AdminTeam admins={rows} roles={roleOptions} meId={me.id} />
    </div>
  );
}
