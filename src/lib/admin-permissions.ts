// Admin roles and permissions. Pure data + helpers, safe to import on the
// server and in client components.
//
// Each section has two levels:
//   <key>:view    — open the pages and read data (GET requests)
//   <key>:manage  — also create, edit and delete (every other request). Implies view.
//
// Who gets what:
//   SUPERADMIN                 → everything, including the Super admin area.
//   ADMIN with a role          → only that role's permissions.
//   ADMIN without a role       → every section except the Super admin area
//                                ("Full access", how admins worked before roles).

export type PermissionLevel = "view" | "manage";

export type PermissionSection = {
  key: string;
  label: string;
  description: string;
  /** Admin page prefixes this section covers. */
  pages: string[];
  /** API prefixes this section covers. */
  apis: string[];
};

export const PERMISSION_SECTIONS: PermissionSection[] = [
  {
    key: "dashboard",
    label: "Dashboard & analytics",
    description: "Sales overview, reports and performance stats.",
    pages: ["/ueadmin/dashboard", "/ueadmin/analytics"],
    apis: ["/api/admin/dashboard", "/api/admin/mobile/dashboard", "/api/admin/cache-monitoring", "/api/performance"],
  },
  {
    key: "kira",
    label: "Agent Kira",
    description: "The AI operations assistant.",
    pages: ["/ueadmin/kira"],
    apis: ["/api/admin/kira"],
  },
  {
    key: "orders",
    label: "Orders",
    description: "Orders, manual orders, refunds and shipments.",
    pages: ["/ueadmin/orders"],
    apis: [
      "/api/admin/orders", "/api/orders", "/api/create-order", "/api/shipping",
      "/api/tamara/refund", "/api/payments/tamara/refund", "/api/tracking/log",
    ],
  },
  {
    key: "products",
    label: "Products & catalog",
    description: "Products, stock, brands, categories, skin tones and reviews.",
    pages: [
      "/ueadmin/products", "/ueadmin/brands", "/ueadmin/categories", "/ueadmin/sub-categories", "/ueadmin/skin-tones",
    ],
    apis: [
      "/api/admin/products", "/api/admin/inventory", "/api/admin/brands", "/api/admin/categories",
      "/api/admin/sub-categories", "/api/admin/skin-tones", "/api/admin/reviews",
    ],
  },
  {
    key: "customers",
    label: "Customers",
    description: "Customer accounts and addresses.",
    pages: ["/ueadmin/users"],
    apis: ["/api/admin/users"],
  },
  {
    key: "storefront",
    label: "Storefront content",
    description: "Homepage and offer sections, banners, notices and blog.",
    pages: [
      "/ueadmin/home-sections", "/ueadmin/offer-sections", "/ueadmin/flash-sales", "/ueadmin/fresh-from-shelf",
      "/ueadmin/trending", "/ueadmin/routine", "/ueadmin/rejuvenate-section", "/ueadmin/haircare-section",
      "/ueadmin/banners", "/ueadmin/notices", "/ueadmin/blog",
    ],
    apis: [
      "/api/admin/home-sections", "/api/admin/offer-sections", "/api/admin/flash-sales", "/api/admin/fresh-from-shelf",
      "/api/admin/trending", "/api/admin/routine-banner", "/api/admin/rejuvenate-section", "/api/admin/haircare-section",
      "/api/admin/banners", "/api/admin/offer-banners", "/api/admin/promotional/banners", "/api/admin/notices",
      "/api/admin/blog",
    ],
  },
  {
    key: "marketing",
    label: "Discounts & marketing",
    description: "Discounts and coupons, welcome offer, subscribers and tracking pixels.",
    pages: ["/ueadmin/discounts", "/ueadmin/welcome-subscribers", "/ueadmin/tracking"],
    apis: ["/api/admin/promotional/discounts", "/api/admin/welcome-offer", "/api/admin/welcome-subscribers"],
  },
  {
    key: "settings",
    label: "Store settings",
    description: "Shipping, VAT and delivery, store pickup, privacy policy and email test.",
    pages: ["/ueadmin/settings", "/ueadmin/privacy-policy", "/ueadmin/email-test"],
    apis: ["/api/admin/vat-delivery", "/api/admin/pickup", "/api/admin/privacy-policy"],
  },
];

/** Paths every signed-in admin can use, whatever their role. */
const SHARED_PREFIXES = [
  "/ueadmin/account", "/ueadmin/unauthorized", "/ueadmin/login", "/ueadmin/verify", "/ueadmin/setup",
  "/ueadmin/admin-face", "/api/admin/session", "/api/admin/logout", "/api/admin/login", "/api/admin/setup",
  "/api/admin/upload", "/api/admin/face",
];

/**
 * Catalog lists every admin can read (they're public on the storefront anyway):
 * product, brand and category pickers on coupons, sections and orders need them.
 * Changing them still needs Products → Manage.
 */
const SHARED_READ_PREFIXES = [
  "/api/admin/products", "/api/admin/brands", "/api/admin/categories", "/api/admin/sub-categories", "/api/admin/skin-tones",
];

/** Paths only a SUPERADMIN can use. */
const SUPER_PREFIXES = ["/ueadmin/super", "/api/admin/super", "/api/admin/login-approvals", "/api/admin/fix-master"];

export const ALL_PERMISSIONS: string[] = PERMISSION_SECTIONS.flatMap((s) => [`${s.key}:view`, `${s.key}:manage`]);

/** What an admin can do, computed on the server and handed to the client. */
export type AdminAccess = {
  isSuper: boolean;
  /** True for SUPERADMIN and for admins without a role. */
  full: boolean;
  roleId: string | null;
  roleName: string | null;
  permissions: string[];
};

function matches(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function sectionFor(path: string, kind: "pages" | "apis"): PermissionSection | null {
  let best: PermissionSection | null = null;
  let bestLen = -1;
  for (const s of PERMISSION_SECTIONS) {
    for (const p of s[kind]) {
      if (matches(path, p) && p.length > bestLen) {
        best = s;
        bestLen = p.length;
      }
    }
  }
  return best;
}

/** Keep only known permission strings, and add `view` wherever `manage` is granted. */
export function normalizePermissions(input: unknown): string[] {
  const list = Array.isArray(input) ? input.filter((p): p is string => typeof p === "string") : [];
  const set = new Set(list.filter((p) => ALL_PERMISSIONS.includes(p)));
  for (const s of PERMISSION_SECTIONS) if (set.has(`${s.key}:manage`)) set.add(`${s.key}:view`);
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}

export function hasPermission(access: AdminAccess, key: string, level: PermissionLevel = "view"): boolean {
  if (access.full) return true;
  if (level === "view" && access.permissions.includes(`${key}:view`)) return true;
  return access.permissions.includes(`${key}:manage`);
}

/**
 * Can this admin use `path` with `method`? Reads (GET/HEAD) need `view`;
 * anything else needs `manage`. Paths outside /ueadmin and /api/admin that no
 * section claims are left to the route's own checks.
 */
export function canAccessPath(access: AdminAccess, path: string, method = "GET"): boolean {
  if (access.isSuper) return true;
  if (SUPER_PREFIXES.some((p) => matches(path, p))) return false;
  if (SHARED_PREFIXES.some((p) => matches(path, p))) return true;
  if (access.full) return true;
  const isRead = method === "GET" || method === "HEAD";
  if (isRead && SHARED_READ_PREFIXES.some((p) => matches(path, p))) return true;

  const isAdminPage = matches(path, "/ueadmin");
  const section = sectionFor(path, isAdminPage ? "pages" : "apis");
  if (!section) {
    // An unlisted admin page or admin API is only for full-access admins.
    return !(isAdminPage || matches(path, "/api/admin"));
  }
  const level: PermissionLevel = isRead ? "view" : "manage";
  return hasPermission(access, section.key, level);
}

/** First admin page this admin can open (where to send them after login or a refusal). */
export function homePathFor(access: AdminAccess): string {
  if (access.full) return "/ueadmin/dashboard";
  for (const s of PERMISSION_SECTIONS) {
    if (hasPermission(access, s.key, "view")) return s.pages[0];
  }
  return "/ueadmin/account";
}
