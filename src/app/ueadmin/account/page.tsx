import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/admin-session";
import { PERMISSION_SECTIONS, hasPermission } from "@/lib/admin-permissions";
import { Badge, Card, PageHeader } from "../_components/ui";
import { AccountForms } from "./AccountForms";

export const metadata: Metadata = { title: "My account" };
export const dynamic = "force-dynamic";

export default async function AdminAccountPage() {
  const session = await requireAdminPage();
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { name: true, email: true, passwordChangedAt: true, passwordHash: true },
  });
  const { access } = session;

  return (
    <div className="max-w-3xl">
      <PageHeader title="My account" description="Your admin login: the email and password you sign in with." />

      <div className="space-y-6">
        <AccountForms
          name={user?.name || ""}
          email={user?.email || ""}
          hasPassword={!!user?.passwordHash}
          passwordChangedAt={user?.passwordChangedAt?.toISOString() || null}
        />

        <Card title="Your access" description="Set by a super admin. Ask one if you need more.">
          <div className="flex flex-wrap items-center gap-2">
            {access.isSuper ? (
              <Badge tone="violet">Super admin: everything</Badge>
            ) : access.full ? (
              <Badge tone="blue">Full access: every section except Super admin</Badge>
            ) : (
              <>
                <Badge tone="blue">Role: {access.roleName}</Badge>
                {PERMISSION_SECTIONS.filter((s) => hasPermission(access, s.key, "view")).map((s) => (
                  <Badge key={s.key} tone={hasPermission(access, s.key, "manage") ? "green" : "gray"}>
                    {s.label} · {hasPermission(access, s.key, "manage") ? "manage" : "view only"}
                  </Badge>
                ))}
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
