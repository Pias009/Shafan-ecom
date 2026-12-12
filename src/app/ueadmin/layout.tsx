import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ADMIN_PATH_HEADER, AdminSessionUnavailableError, getAdminSession } from '@/lib/admin-session';
import { canAccessPath } from '@/lib/admin-permissions';
import { UeAdminLayoutContent } from './_components/UeAdminLayoutContent';
import { AdminUnavailable } from './_components/AdminUnavailable';
import './admin.css';

export const metadata: Metadata = {
  title: { default: 'Admin · SHANFA', template: '%s · SHANFA Admin' },
  robots: { index: false, follow: false },
};

export default async function UeAdminLayout({ children }: { children: React.ReactNode }) {
  // Resolved once per hard load; client navigations keep this layout mounted.
  let session;
  try {
    session = await getAdminSession();
  } catch (error) {
    // Valid login but the database didn't answer: show a retry screen, never "logged out".
    if (error instanceof AdminSessionUnavailableError) {
      return (
        <div className="admin-scope min-h-dvh bg-[#F6F7F9]" data-admin-panel="true">
          <AdminUnavailable />
        </div>
      );
    }
    throw error;
  }

  const user = session
    ? { id: session.id, email: session.email ?? null, name: session.name ?? null, role: session.role, access: session.access }
    : null;

  // Hard loads of a page this admin's role doesn't cover. (Client navigations
  // are caught by UeAdminLayoutContent, and the data by the API/page checks.)
  if (session) {
    const path = (await headers()).get(ADMIN_PATH_HEADER);
    if (path && !canAccessPath(session.access, path, 'GET')) redirect('/ueadmin/unauthorized');
  }

  return <UeAdminLayoutContent user={user}>{children}</UeAdminLayoutContent>;
}
