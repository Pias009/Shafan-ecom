import { redirect } from "next/navigation";
import { requireAdminSession } from "@/lib/admin-session";
import { homePathFor } from "@/lib/admin-permissions";

// Middleware has already sent visitors without a valid admin token to /ueadmin/login.
// Send each admin to the first section their role allows (the dashboard for full access).
export default async function AdminRoot() {
  const session = await requireAdminSession();
  redirect(homePathFor(session.access));
}
