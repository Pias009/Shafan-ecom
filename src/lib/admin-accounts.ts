import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { ADMIN_COOKIE, ADMIN_SESSION_MAX_AGE, signAdminToken } from "@/lib/admin-token";

// Shared rules for admin logins: email/password validation, invite tokens and
// re-issuing the session cookie after a password change.

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

export const PASSWORD_MIN_LENGTH = 8;

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

/** Null when the password is acceptable, otherwise the reason it isn't. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (password.length > 128) return "Password must be at most 128 characters.";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}

/** Invite links carry a random token; only its hash is stored. */
export function newInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("hex");
  return { token, hash: hashInviteToken(token) };
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(`admin-invite:${token}`).digest("hex");
}

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Sign the current admin in again after their password changed (older sessions are rejected). */
export async function reissueAdminCookie(userId: string) {
  const token = await signAdminToken(userId);
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ADMIN_SESSION_MAX_AGE,
  });
}
