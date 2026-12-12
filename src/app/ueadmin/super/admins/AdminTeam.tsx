"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Check, ChevronDown, Copy, Mail, UserPlus, UserX } from "lucide-react";
import { Badge, Card, btn, initials } from "../../_components/ui";
import { Field, PasswordInput, inputCls } from "../../_components/form-fields";
import {
  createAdmin, removeAdmin, resendInvite, setAdminEmail, setAdminPassword, updateAdminAccess,
} from "../actions";

export type AdminRow = {
  id: string;
  name: string;
  email: string;
  isSuper: boolean;
  roleId: string | null;
  roleName: string | null;
  hasPassword: boolean;
  lastActiveAt: string | null;
  createdAt: string;
};

export type RoleOption = { id: string; name: string };

type Result = { ok: true; message?: string } | { ok: false; error: string };

function accessValue(a: Pick<AdminRow, "isSuper" | "roleId">) {
  return a.isSuper ? "SUPER" : a.roleId || "FULL";
}

function AccessSelect({
  value,
  onChange,
  roles,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  roles: RoleOption[];
  id?: string;
}) {
  return (
    <select id={id} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
      <optgroup label="Built in">
        <option value="FULL">Full access (every section except Super admin)</option>
        <option value="SUPER">Super admin (everything, including the admin team)</option>
      </optgroup>
      {roles.length > 0 && (
        <optgroup label="Roles">
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

function AccessBadge({ admin }: { admin: AdminRow }) {
  if (admin.isSuper) return <Badge tone="violet">Super admin</Badge>;
  if (admin.roleName) return <Badge tone="blue">{admin.roleName}</Badge>;
  return <Badge tone="gray">Full access</Badge>;
}

function timeAgo(iso: string | null) {
  if (!iso) return "Never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 120) return "Just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function useRunner() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<Result>, onDone?: () => void) =>
    startTransition(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(res.message || "Saved");
        onDone?.();
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  return { pending, run };
}

// ── Create ────────────────────────────────────────────────────────────────

function CreatedNotice({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Admin login: ${typeof window !== "undefined" ? window.location.origin : ""}/ueadmin/login\nEmail: ${email}\nPassword: ${password}`;
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
          <Check size={16} />
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-emerald-900">Admin created</h3>
            <p className="text-xs text-emerald-800">
              Send them these sign-in details privately. This is the only time the password is shown; they can change it
              from My account.
            </p>
          </div>
          <pre className="overflow-x-auto rounded-lg bg-white px-3 py-2 font-mono text-xs leading-relaxed text-slate-800 ring-1 ring-emerald-200">
            {text}
          </pre>
          <div className="flex gap-2">
            <button
              type="button"
              className={btn.secondary}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text);
                  setCopied(true);
                } catch {
                  toast.error("Couldn't copy. Select the text instead.");
                }
              }}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy details"}
            </button>
            <button type="button" className={btn.ghost} onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CreateAdminForm({ roles, onClose }: { roles: RoleOption[]; onClose: () => void }) {
  const { pending, run } = useRunner();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [access, setAccess] = useState(roles[0]?.id || "FULL");
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);

  if (created) return <CreatedNotice {...created} onClose={onClose} />;

  return (
    <Card title="Add admin" description="They sign in at /ueadmin/login with this email and password.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (access === "SUPER" && !confirm("Make this person a super admin? They'll be able to manage every admin, including you.")) return;
          run(
            () => createAdmin({ name, email, password, access }),
            () => setCreated({ email: email.trim().toLowerCase(), password }),
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="new-admin-name">
            <input
              id="new-admin-name"
              className={inputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Their full name"
              maxLength={80}
            />
          </Field>
          <Field label="Email (Gmail or any email)" htmlFor="new-admin-email">
            <input
              id="new-admin-email"
              type="email"
              className={inputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              autoComplete="off"
              required
            />
          </Field>
          <Field label="Password" hint="At least 8 characters, with a letter and a number.">
            <PasswordInput value={password} onChange={setPassword} canGenerate required />
          </Field>
          <Field
            label="Access"
            htmlFor="new-admin-access"
            hint={
              <>
                Need a different mix of sections?{" "}
                <Link href="/ueadmin/super/roles" className="font-medium text-slate-700 underline underline-offset-2">
                  Create a role
                </Link>
                .
              </>
            }
          >
            <AccessSelect id="new-admin-access" value={access} onChange={setAccess} roles={roles} />
          </Field>
        </div>
        <div className="flex gap-2">
          <button type="submit" className={btn.primary} disabled={pending || !email || !password}>
            <UserPlus size={16} /> Create admin
          </button>
          <button type="button" className={btn.ghost} onClick={onClose} disabled={pending}>
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}

// ── Manage one admin ──────────────────────────────────────────────────────

function ManagePanel({ admin, roles }: { admin: AdminRow; roles: RoleOption[] }) {
  const { pending, run } = useRunner();
  const [access, setAccess] = useState(accessValue(admin));
  const [email, setEmail] = useState(admin.email);
  const [password, setPassword] = useState("");

  return (
    <div className="grid gap-5 border-t border-slate-100 bg-slate-50/60 px-5 py-5 lg:grid-cols-3">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (access === "SUPER" && !confirm(`Make ${admin.email} a super admin? They'll be able to manage every admin.`)) return;
          run(() => updateAdminAccess(admin.id, access));
        }}
      >
        <Field label="Access" htmlFor={`access-${admin.id}`}>
          <AccessSelect id={`access-${admin.id}`} value={access} onChange={setAccess} roles={roles} />
        </Field>
        <button type="submit" className={btn.secondary} disabled={pending || access === accessValue(admin)}>
          Save access
        </button>
      </form>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setAdminEmail(admin.id, email));
        }}
      >
        <Field label="Login email" htmlFor={`email-${admin.id}`}>
          <input
            id={`email-${admin.id}`}
            type="email"
            className={inputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            required
          />
        </Field>
        <button type="submit" className={btn.secondary} disabled={pending || email.trim().toLowerCase() === admin.email.toLowerCase()}>
          Change email
        </button>
      </form>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setAdminPassword(admin.id, password), () => {
            const copy = password;
            setPassword("");
            navigator.clipboard?.writeText(copy).then(
              () => toast.success("New password copied. Send it to them privately."),
              () => {},
            );
          });
        }}
      >
        <Field label={admin.hasPassword ? "Set a new password" : "Set their password"}>
          <PasswordInput value={password} onChange={setPassword} canGenerate />
        </Field>
        <button type="submit" className={btn.secondary} disabled={pending || !password}>
          {admin.hasPassword ? "Reset password" : "Set password"}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 lg:col-span-3">
        <p className="text-xs text-slate-500">
          A new password or removing access signs them out on every device.
        </p>
        <div className="flex gap-2">
          {!admin.hasPassword && (
            <button type="button" className={btn.ghost} disabled={pending} onClick={() => run(() => resendInvite(admin.id))}>
              <Mail size={15} /> Resend invite
            </button>
          )}
          <button
            type="button"
            className={`${btn.ghost} text-rose-600 hover:!bg-rose-50 hover:!text-rose-700`}
            disabled={pending}
            onClick={() => {
              if (!confirm(`Remove admin access from ${admin.email}? Their account stays as a normal customer account.`)) return;
              run(() => removeAdmin(admin.id));
            }}
          >
            <UserX size={15} /> Remove admin
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────

export function AdminTeam({ admins, roles, meId }: { admins: AdminRow[]; roles: RoleOption[]; meId: string }) {
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      {adding ? (
        <CreateAdminForm roles={roles} onClose={() => setAdding(false)} />
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Link href="/ueadmin/super/roles" className={btn.secondary}>
            Roles & permissions
          </Link>
          <button type="button" className={btn.primary} onClick={() => setAdding(true)}>
            <UserPlus size={16} /> Add admin
          </button>
        </div>
      )}

      <Card title={`Admins (${admins.length})`} bodyClassName="p-0">
        <ul className="divide-y divide-slate-100">
          {admins.map((admin) => {
            const isMe = admin.id === meId;
            const editable = !isMe && !admin.isSuper;
            const open = openId === admin.id;
            return (
              <li key={admin.id}>
                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
                      {initials(admin.name, admin.email)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-900">{admin.name || admin.email}</span>
                        {isMe && <Badge tone="indigo">You</Badge>}
                      </div>
                      <div className="truncate text-xs text-slate-500">{admin.email}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <AccessBadge admin={admin} />
                    {admin.hasPassword ? (
                      <span className="text-xs text-slate-500">Active {timeAgo(admin.lastActiveAt)}</span>
                    ) : (
                      <Badge tone="amber" dot>
                        No password yet
                      </Badge>
                    )}
                    {isMe ? (
                      <Link href="/ueadmin/account" className={btn.ghost}>
                        My account
                      </Link>
                    ) : editable ? (
                      <button
                        type="button"
                        className={btn.ghost}
                        aria-expanded={open}
                        onClick={() => setOpenId(open ? null : admin.id)}
                      >
                        Manage <ChevronDown size={15} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                      </button>
                    ) : (
                      <span className="px-3 text-xs text-slate-400" title="Super admins manage their own login from My account">
                        Locked
                      </span>
                    )}
                  </div>
                </div>
                {open && editable && <ManagePanel admin={admin} roles={roles} />}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
