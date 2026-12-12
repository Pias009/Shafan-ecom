import { prisma, prismaWithRetry } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { cache } from 'react';
import { ADMIN_COOKIE, verifyAdminToken } from '@/lib/admin-token';
import { canAccessPath, normalizePermissions, type AdminAccess } from '@/lib/admin-permissions';

/** Set by middleware on every request (overwriting anything the client sent). */
export const ADMIN_PATH_HEADER = 'x-admin-path';
export const ADMIN_METHOD_HEADER = 'x-admin-method';

export type AdminStoreAccess = {
  storeIds: string[];
  isSuperAdmin: boolean;
  isGlobalAdmin: boolean;
  allowedStores: string[];
  userCountry?: string;
};

export type AdminUser = {
  id: string;
  email: string | null;
  name: string | null;
  role: 'ADMIN' | 'SUPERADMIN';
  access: AdminAccess;
  /** Sessions issued before this (ms since epoch) are rejected. */
  passwordChangedAt: number | null;
};

// Warm serverless instances reuse these maps, so most admin API calls skip the
// user/store lookups entirely. TTLs are short so role changes apply quickly.
const USER_TTL_MS = 20_000;
/** If the database is briefly unreachable, keep trusting a recently verified admin this long. */
const USER_STALE_OK_MS = 15 * 60_000;
const STORES_TTL_MS = 60_000;
const userCache = new Map<string, { user: AdminUser | null; expires: number; verifiedAt: number }>();

/** The admin's token is valid but the database could not be reached to check the account. */
export class AdminSessionUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Admin session could not be verified: database temporarily unavailable');
    this.name = 'AdminSessionUnavailableError';
    (this as any).cause = cause;
  }
}
let storesCache: { stores: { id: string; code: string }[]; expires: number } | null = null;

function isAdminRole(role: unknown): role is AdminUser['role'] {
  return role === 'ADMIN' || role === 'SUPERADMIN';
}

async function readToken(): Promise<string | null> {
  try {
    const authHeader = (await headers()).get('authorization');
    if (authHeader?.startsWith('Bearer ')) return authHeader.substring(7).trim();
  } catch {}
  try {
    return (await cookies()).get(ADMIN_COOKIE)?.value ?? null;
  } catch {}
  return null;
}

function buildAccess(role: AdminUser['role'], adminRole: { id: string; name: string; permissions: string[] } | null): AdminAccess {
  if (role === 'SUPERADMIN' || !adminRole) {
    return { isSuper: role === 'SUPERADMIN', full: true, roleId: null, roleName: null, permissions: [] };
  }
  return {
    isSuper: false,
    full: false,
    roleId: adminRole.id,
    roleName: adminRole.name,
    permissions: normalizePermissions(adminRole.permissions),
  };
}

async function loadAdminUser(userId: string): Promise<AdminUser | null> {
  const hit = userCache.get(userId);
  if (hit && hit.expires > Date.now()) return hit.user;

  let row;
  try {
    row = await prismaWithRetry(
      () => prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true, email: true, name: true, role: true, passwordChangedAt: true,
          adminRole: { select: { id: true, name: true, permissions: true } },
        },
      }),
      2,
    );
  } catch (error) {
    // Database blip: keep a recently verified admin signed in instead of logging them out.
    if (hit?.user && Date.now() - hit.verifiedAt < USER_STALE_OK_MS) {
      console.warn('[admin-session] user lookup failed; using recently verified session:', (error as Error)?.message?.split('\n').pop());
      return hit.user;
    }
    throw new AdminSessionUnavailableError(error);
  }
  const admin: AdminUser | null = row && isAdminRole(row.role)
    ? {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
        access: buildAccess(row.role, row.adminRole),
        passwordChangedAt: row.passwordChangedAt ? row.passwordChangedAt.getTime() : null,
      }
    : null;

  if (userCache.size > 500) userCache.clear();
  const now = Date.now();
  userCache.set(userId, { user: admin, expires: now + USER_TTL_MS, verifiedAt: now });
  return admin;
}

/** Drop a cached admin lookup, e.g. after changing a user's role. */
export function invalidateAdminUser(userId: string) {
  userCache.delete(userId);
}

/** Drop every cached admin lookup, e.g. after editing a role many admins share. */
export function invalidateAllAdminUsers() {
  userCache.clear();
}

/** A token signed before the password was last changed is no longer valid. */
function issuedBeforePasswordChange(iatSeconds: number, user: AdminUser): boolean {
  return !!user.passwordChangedAt && iatSeconds < Math.floor(user.passwordChangedAt / 1000);
}

// Deduplicated per request: layouts, pages and helpers can all call this freely.
const resolveAdmin = cache(async (): Promise<AdminUser | null> => {
  const payload = await verifyAdminToken(await readToken());
  if (payload) {
    // Throws AdminSessionUnavailableError on a database outage: a valid login must not
    // be treated as "logged out" just because the account could not be checked.
    const user = await loadAdminUser(payload.uid);
    if (user && !issuedBeforePasswordChange(payload.iat, user)) return user;
  }

  // Storefront NextAuth session belonging to an admin (same role and permissions).
  try {
    const { getServerAuthSession } = await import('@/lib/auth');
    const authSession = await getServerAuthSession();
    const authUser = authSession?.user as { id?: string; role?: string } | undefined;
    if (authUser?.id && isAdminRole(authUser.role)) {
      return await loadAdminUser(authUser.id);
    }
  } catch {}

  return null;
});

/** The path and method of the current request, as middleware recorded them. */
async function currentRequest(): Promise<{ path: string | null; method: string }> {
  try {
    const h = await headers();
    return { path: h.get(ADMIN_PATH_HEADER), method: h.get(ADMIN_METHOD_HEADER) || 'GET' };
  } catch {
    return { path: null, method: 'GET' };
  }
}

/** Does the signed-in admin's role allow the current request? */
async function allowedHere(user: AdminUser): Promise<boolean> {
  const { path, method } = await currentRequest();
  // Without the middleware header we can't tell what is being asked for: only full access passes.
  if (!path) return user.access.full;
  return canAccessPath(user.access, path, method);
}

export async function getAdminSession() {
  return resolveAdmin();
}

export async function requireAdminSession() {
  const session = await resolveAdmin();
  if (!session) redirect('/ueadmin/login');
  return session;
}

/**
 * For admin pages that load data on the server: signed in, and the admin's
 * role covers this page. Otherwise redirect (to login, or the no-access page).
 */
export async function requireAdminPage() {
  const session = await requireAdminSession();
  if (!(await allowedHere(session))) redirect('/ueadmin/unauthorized');
  return session;
}

/** Admin session for API routes; null when signed out or the role doesn't cover this route. */
export async function getAdminApiSession() {
  const user = await resolveAdmin();
  if (!user || !(await allowedHere(user))) return null;
  return { user };
}

/**
 * Guard for admin route handlers.
 *   const auth = await requireAdminApi();
 *   if (auth instanceof NextResponse) return auth;
 */
export async function requireAdminApi(opts: { superAdmin?: boolean } = {}) {
  let user: AdminUser | null;
  try {
    user = await resolveAdmin();
  } catch (error) {
    if (error instanceof AdminSessionUnavailableError) {
      return NextResponse.json({ error: 'Temporarily unavailable, please retry' }, { status: 503, headers: { 'Retry-After': '5' } });
    }
    throw error;
  }
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (opts.superAdmin && user.role !== 'SUPERADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (!(await allowedHere(user))) {
    return NextResponse.json({ error: "Your admin role doesn't allow this" }, { status: 403 });
  }
  return { user };
}

async function getActiveStores() {
  if (storesCache && storesCache.expires > Date.now()) return storesCache.stores;
  const stores = await prisma.store.findMany({
    where: { active: true },
    select: { id: true, code: true },
  });
  storesCache = { stores, expires: Date.now() + STORES_TTL_MS };
  return stores;
}

export const getAdminStoreAccess = cache(async (): Promise<AdminStoreAccess | null> => {
  const session = await resolveAdmin();
  if (!session) return null;

  const allStores = await getActiveStores();
  return {
    storeIds: allStores.map((s) => s.id),
    isSuperAdmin: session.role === 'SUPERADMIN',
    isGlobalAdmin: true,
    allowedStores: allStores.map((s) => s.code),
    userCountry: undefined,
  };
});

export async function getAccessibleStoreIds(): Promise<string[]> {
  const access = await getAdminStoreAccess();
  return access?.storeIds || [];
}
