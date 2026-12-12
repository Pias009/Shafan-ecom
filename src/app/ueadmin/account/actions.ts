"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getAdminSession, invalidateAdminUser } from "@/lib/admin-session";
import {
  isValidEmail, normalizeEmail, passwordProblem, reissueAdminCookie, type ActionResult,
} from "@/lib/admin-accounts";

async function me() {
  const admin = await getAdminSession();
  if (!admin) throw new Error("Your session has ended. Sign in again.");
  const user = await prisma.user.findUnique({
    where: { id: admin.id },
    select: { id: true, email: true, passwordHash: true },
  });
  if (!user) throw new Error("Your account wasn't found.");
  return user;
}

async function checkCurrentPassword(hash: string | null, password: string): Promise<string | null> {
  if (!hash) return "Your account has no password yet. Ask a super admin to set one.";
  if (!password) return "Enter your current password.";
  return (await bcrypt.compare(password, hash)) ? null : "Your current password is incorrect.";
}

export async function changeMyPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<ActionResult> {
  try {
    const user = await me();
    const wrong = await checkCurrentPassword(user.passwordHash, input.currentPassword);
    if (wrong) return { ok: false, error: wrong };
    const problem = passwordProblem(input.newPassword);
    if (problem) return { ok: false, error: problem };
    if (input.newPassword === input.currentPassword) {
      return { ok: false, error: "The new password must be different from the current one." };
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(input.newPassword, 12), passwordChangedAt: new Date() },
    });
    invalidateAdminUser(user.id);
    // Every other signed-in device is now logged out; keep this one signed in.
    await reissueAdminCookie(user.id);
    await prisma.auditLog
      .create({ data: { action: "ADMIN_PASSWORD_CHANGED", actorId: user.id, subjectId: user.id, details: "Changed own password" } })
      .catch(() => {});
    return { ok: true, message: "Password changed. Other devices have been signed out." };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't change your password." };
  }
}

export async function changeMyEmail(input: { newEmail: string; currentPassword: string }): Promise<ActionResult> {
  try {
    const user = await me();
    const wrong = await checkCurrentPassword(user.passwordHash, input.currentPassword);
    if (wrong) return { ok: false, error: wrong };
    const email = normalizeEmail(input.newEmail);
    if (!isValidEmail(email)) return { ok: false, error: "Enter a valid email address, like name@gmail.com." };
    if (email === normalizeEmail(user.email)) return { ok: false, error: "That's already your login email." };

    const taken = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" }, NOT: { id: user.id } },
      select: { id: true },
    });
    if (taken) return { ok: false, error: "Another account already uses this email." };

    await prisma.user.update({ where: { id: user.id }, data: { email } });
    invalidateAdminUser(user.id);
    await prisma.auditLog
      .create({ data: { action: "ADMIN_EMAIL_CHANGED", actorId: user.id, subjectId: user.id, details: `${user.email} → ${email}` } })
      .catch(() => {});
    revalidatePath("/ueadmin", "layout");
    return { ok: true, message: `Your login email is now ${email}.` };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't change your email." };
  }
}

export async function updateMyName(name: string): Promise<ActionResult> {
  try {
    const user = await me();
    const clean = (name || "").trim().slice(0, 80);
    await prisma.user.update({ where: { id: user.id }, data: { name: clean || null } });
    invalidateAdminUser(user.id);
    revalidatePath("/ueadmin", "layout");
    return { ok: true, message: "Name saved." };
  } catch (error) {
    return { ok: false, error: (error as Error).message || "Couldn't save your name." };
  }
}
