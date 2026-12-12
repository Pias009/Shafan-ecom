import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { hashInviteToken, normalizeEmail, passwordProblem } from '@/lib/admin-accounts';

// Invited admins set their first password here. Needs the token from the
// invite email: knowing an invited address is not enough.
export async function POST(req: Request) {
  try {
    const { email: rawEmail, password, token } = await req.json();
    const email = normalizeEmail(rawEmail);

    if (!email || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      return NextResponse.json({ error: 'This setup link is invalid. Ask a super admin to send a new invite.' }, { status: 400 });
    }
    const problem = passwordProblem(password);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });

    const invite = await prisma.passwordResetToken.findUnique({
      where: { token: hashInviteToken(token) },
      include: { user: { select: { id: true, email: true, role: true, passwordHash: true } } },
    });
    const user = invite?.user;
    if (
      !invite || !user || invite.expires < new Date() ||
      normalizeEmail(user.email) !== email ||
      (user.role !== 'ADMIN' && user.role !== 'SUPERADMIN') || user.passwordHash
    ) {
      return NextResponse.json({ error: 'Invitation not found, expired or already used. Ask a super admin for a new invite.' }, { status: 404 });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(password, 12),
        passwordChangedAt: new Date(),
        isVerified: true,
      },
    });
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });

    await prisma.auditLog.create({
      data: {
        action: 'ADMIN_SETUP_COMPLETE',
        actorId: user.id,
        details: `Admin account initialized for ${email}`,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('ADMIN_SETUP_FATAL:', error);
    return NextResponse.json({ error: 'Server error during setup' }, { status: 500 });
  }
}
