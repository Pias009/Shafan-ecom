"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Card, btn } from "../_components/ui";
import { Field, PasswordInput, inputCls } from "../_components/form-fields";
import { changeMyEmail, changeMyPassword, updateMyName } from "./actions";

export function AccountForms({
  name: initialName,
  email,
  hasPassword,
  passwordChangedAt,
}: {
  name: string;
  email: string;
  hasPassword: boolean;
  passwordChangedAt: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  // Profile
  const [name, setName] = useState(initialName);

  // Email
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");

  // Password
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, onDone?: () => void) =>
    startTransition(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(res.message || "Saved");
        onDone?.();
        router.refresh();
      } else {
        toast.error(res.error || "Something went wrong");
      }
    });

  return (
    <>
      <Card title="Profile">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => updateMyName(name));
          }}
        >
          <div className="flex-1">
            <Field label="Name" htmlFor="acc-name">
              <input id="acc-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </Field>
          </div>
          <button type="submit" className={btn.secondary} disabled={pending || name.trim() === initialName.trim()}>
            Save name
          </button>
        </form>
      </Card>

      <Card title="Login email" description={<>You sign in with <strong className="font-medium text-slate-700">{email}</strong>.</>}>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => changeMyEmail({ newEmail, currentPassword: emailPassword }), () => {
              setNewEmail("");
              setEmailPassword("");
            });
          }}
        >
          <Field label="New email" htmlFor="acc-email">
            <input
              id="acc-email"
              type="email"
              className={inputCls}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="name@gmail.com"
              autoComplete="email"
              required
            />
          </Field>
          <Field label="Current password" hint="To confirm it's you.">
            <PasswordInput value={emailPassword} onChange={setEmailPassword} autoComplete="current-password" required />
          </Field>
          <div className="sm:col-span-2">
            <button type="submit" className={btn.primary} disabled={pending || !newEmail || !emailPassword}>
              Change email
            </button>
          </div>
        </form>
      </Card>

      <Card
        title="Password"
        description={
          passwordChangedAt
            ? `Last changed ${new Date(passwordChangedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}.`
            : "Use at least 8 characters, with a letter and a number."
        }
      >
        {!hasPassword ? (
          <p className="text-sm text-slate-600">Your account has no password yet. Ask a super admin to set one for you.</p>
        ) : (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (newPassword !== confirmPassword) {
                toast.error("The new passwords don't match.");
                return;
              }
              run(() => changeMyPassword({ currentPassword, newPassword }), () => {
                setCurrentPassword("");
                setNewPassword("");
                setConfirmPassword("");
              });
            }}
          >
            <div className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
              <Field label="Current password">
                <PasswordInput value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" required />
              </Field>
            </div>
            <Field label="New password" hint="At least 8 characters, with a letter and a number.">
              <PasswordInput value={newPassword} onChange={setNewPassword} canGenerate required />
            </Field>
            <Field label="Confirm new password">
              <PasswordInput value={confirmPassword} onChange={setConfirmPassword} required />
            </Field>
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className={btn.primary}
                disabled={pending || !currentPassword || !newPassword || !confirmPassword}
              >
                Change password
              </button>
              <span className="text-xs text-slate-500">Other devices signed in to your account will be signed out.</span>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
