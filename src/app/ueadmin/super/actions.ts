"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getAdminSession, invalidateAdminUser, type AdminUser } from "@/lib/admin-session";
import { EmailService } from "@/lib/email/service";
import {
  INVITE_TTL_MS, isValidEmail, newInviteToken, normalizeEmail, passwordProblem, type ActionResult,
} from "@/lib/admin-accounts";

/** "FULL" = every section except Super admin, "SUPER" = super admin, otherwise an AdminRole id. */
export type AdminAccessChoice = string;

async function requireSuper(): Promise<AdminUser> {
  const user = await getAdminSession();
  if (user?.role !== "SUPERADMIN") throw new Error("Only a super admin can manage the admin team.");
  return user;
}

function refresh() {
  revalidatePath("/ueadmin/super");
  revalidatePath("/ueadmin/super/admins");
  revalidatePath("/ueadmin/super/roles");
}

async function audit(actorId: string, action: string, subjectId: string | null, details: string) {
  try {
    await prisma.auditLog.create({ data: { action, actorId, subjectId, details } });
  } catch (error) {
    console.error("[admin-team] audit log failed:", error);
  }
}

/** Resolve an access choice into the user fields it sets. */
async function accessFields(choice: AdminAccessChoice): Promise<
  { ok: true; role: "ADMIN" | "SUPERADMIN"; adminRoleId: string | null; label: string } | { ok: false; error: string }
> {
  if (choice === "SUPER") return { ok: true, role: "SUPERADMIN", adminRoleId: null, label: "Super admin" };
  if (choice === "FULL" || !choice) return { ok: true, role: "ADMIN", adminRoleId: null, label: "Full access" };
  if (!/^[a-f0-9]{24}$/i.test(choice)) return { ok: false, error: "Choose a valid role." };
  const role = await prisma.adminRole.findUnique({ where: { id: choice }, select: { id: true, name: true } });
  if (!role) return { ok: false, error: "That role no longer exists. Reload and try again." };
  return { ok: true, role: "ADMIN", adminRoleId: role.id, label: role.name };
}

/** Load an admin the super admin may edit (not themselves, not another super admin). */
async function editableAdmin(me: AdminUser, userId: string) {
  if (!/^[a-f0-9]{24}$/i.test(userId)) return { error: "Admin not found." } as const;
  if (userId === me.id) return { error: "Change your own login from My account." } as const;
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, role: true } });
  if (!target || (target.role !== "ADMIN" && target.role !== "SUPERADMIN")) return { error: "Admin not found." } as const;
  if (target.role === "SUPERADMIN") {
    return { error: "Super admins can't be changed here. They manage their own login from My account." } as const;
  }
  return { target } as const;
}

// ── Create ────────────────────────────────────────────────────────────────

export async function createAdmin(input: {
  name: string;
  email: string;
  password: string;
  access: AdminAccessChoice;
}): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    const email = normalizeEmail(input.email);
    const name = (input.name || "").trim().slice(0, 80);
    if (!isValidEmail(email)) return { ok: false, error: "Enter a valid email address, like name@gmail.com." };
    const problem = passwordProblem(input.password);
    if (problem) return { ok: false, error: problem };
    const access = await accessFields(input.access);
    if (!access.ok) return access;

    const existing = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, role: true },
    });
    if (existing) {
      return {
        ok: false,
        error: existing.role === "USER"
          ? "This email already has a customer account. Use a different email for the admin login."
          : "This email is already an admin.",
      };
    }

    const user = await prisma.user.create({
      data: {
        email,
        name: name || null,
        role: access.role,
        adminRoleId: access.adminRoleId,
        passwordHash: await bcrypt.hash(input.password, 12),
        passwordChangedAt: new Date(),
        isVerified: true,
        signupProvider: "email",
      },
      select: { id: true },
    });
    await audit(me.id, "ADMIN_CREATED", user.id, `${email} created with ${access.label}`);
    refresh();
    return { ok: true, message: `${email} can now sign in at /ueadmin/login.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't create the admin." };
  }
}

// ── Change access, email, password ────────────────────────────────────────

export async function updateAdminAccess(userId: string, choice: AdminAccessChoice): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    const found = await editableAdmin(me, userId);
    if ("error" in found) return { ok: false, error: found.error as string };
    const access = await accessFields(choice);
    if (!access.ok) return access;

    await prisma.user.update({
      where: { id: userId },
      data: { role: access.role, adminRoleId: access.adminRoleId },
    });
    invalidateAdminUser(userId);
    await audit(me.id, "ADMIN_ACCESS_CHANGED", userId, `${found.target.email} → ${access.label}`);
    refresh();
    return { ok: true, message: `Access changed to ${access.label}.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't change access." };
  }
}

export async function setAdminPassword(userId: string, password: string): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    const found = await editableAdmin(me, userId);
    if ("error" in found) return { ok: false, error: found.error as string };
    const problem = passwordProblem(password);
    if (problem) return { ok: false, error: problem };

    await prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await bcrypt.hash(password, 12),
        // Signs them out everywhere; they log in again with the new password.
        passwordChangedAt: new Date(),
        isVerified: true,
        loginAttempts: 0,
        lockUntil: null,
      },
    });
    await prisma.passwordResetToken.deleteMany({ where: { userId } });
    invalidateAdminUser(userId);
    await audit(me.id, "ADMIN_PASSWORD_RESET", userId, `Password reset for ${found.target.email}`);
    refresh();
    return { ok: true, message: "Password changed. They've been signed out and must use the new password." };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't change the password." };
  }
}

export async function setAdminEmail(userId: string, rawEmail: string): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    const found = await editableAdmin(me, userId);
    if ("error" in found) return { ok: false, error: found.error as string };
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) return { ok: false, error: "Enter a valid email address, like name@gmail.com." };
    if (email === normalizeEmail(found.target.email)) return { ok: false, error: "That's already their login email." };

    const taken = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" }, NOT: { id: userId } },
      select: { id: true },
    });
    if (taken) return { ok: false, error: "Another account already uses this email." };

    await prisma.user.update({ where: { id: userId }, data: { email } });
    invalidateAdminUser(userId);
    await audit(me.id, "ADMIN_EMAIL_CHANGED", userId, `${found.target.email} → ${email}`);
    refresh();
    return { ok: true, message: `Login email changed to ${email}.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't change the email." };
  }
}

// ── Remove ────────────────────────────────────────────────────────────────

/** Takes admin access away (the account stays, as a customer account, so order history is kept). */
export async function removeAdmin(userId: string): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    const found = await editableAdmin(me, userId);
    if ("error" in found) return { ok: false, error: found.error as string };

    await prisma.user.update({
      where: { id: userId },
      data: { role: "USER", adminRoleId: null, passwordChangedAt: new Date() },
    });
    invalidateAdminUser(userId);
    await audit(me.id, "ADMIN_REMOVED", userId, `Admin access removed from ${found.target.email}`);
    refresh();
    return { ok: true, message: `${found.target.email} no longer has admin access.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't remove the admin." };
  }
}

// ── Invites (admin sets their own password from an emailed link) ─────────

async function sendInvite(me: AdminUser, userId: string, email: string, roleLabel: string) {
  const { token, hash } = newInviteToken();
  await prisma.passwordResetToken.deleteMany({ where: { userId } });
  await prisma.passwordResetToken.create({
    data: { userId, token: hash, expires: new Date(Date.now() + INVITE_TTL_MS) },
  });

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";
  const setupUrl = `${baseUrl}/ueadmin/setup?email=${encodeURIComponent(email)}&token=${token}`;
  await new EmailService().sendEmail({
    to: { email },
    subject: "You've been invited to SHANFA STORE Admin",
    template: "admin-invite",
    data: { email, inviterName: me.name || me.email || "Super Admin", setupUrl, role: roleLabel },
  });
}

/** Form action used by the Security overview page. */
export async function inviteAdmin(formData: FormData) {
  const me = await requireSuper();
  const email = normalizeEmail(formData.get("email"));
  if (!isValidEmail(email)) throw new Error("Enter a valid email address.");

  const existing = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, role: true, passwordHash: true },
  });
  if (existing?.role === "SUPERADMIN") throw new Error("This email is already a super admin.");
  if (existing && existing.role === "ADMIN" && existing.passwordHash) throw new Error("This email is already an admin.");
  if (existing && existing.role === "USER") {
    throw new Error("This email already has a customer account. Use a different email for the admin login.");
  }

  const user = existing ?? await prisma.user.create({
    data: { email, role: "ADMIN", isVerified: false },
    select: { id: true, role: true, passwordHash: true },
  });
  await sendInvite(me, user.id, email, "ADMIN");
  await audit(me.id, "ADMIN_INVITED", user.id, `Invite sent to ${email}`);
  refresh();
}

export async function resendInvite(userId: string): Promise<ActionResult> {
  try {
    const me = await requireSuper();
    const found = await editableAdmin(me, userId);
    if ("error" in found) return { ok: false, error: found.error as string };
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true, email: true } });
    if (!user?.email) return { ok: false, error: "This admin has no email." };
    if (user.passwordHash) return { ok: false, error: "They've already set a password." };
    await sendInvite(me, userId, user.email, "ADMIN");
    await audit(me.id, "ADMIN_INVITE_RESENT", userId, `Invite re-sent to ${user.email}`);
    refresh();
    return { ok: true, message: `Invite sent again to ${user.email}.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't send the invite." };
  }
}
