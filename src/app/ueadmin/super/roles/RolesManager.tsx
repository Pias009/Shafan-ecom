"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { BadgeCheck, Pencil, Plus, Trash2, Users } from "lucide-react";
import { PERMISSION_SECTIONS } from "@/lib/admin-permissions";
import { Badge, Card, EmptyState, btn } from "../../_components/ui";
import { Field, inputCls } from "../../_components/form-fields";
import { createRole, deleteRole, updateRole } from "./actions";

export type RoleRow = {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  userCount: number;
};

type Level = "none" | "view" | "manage";
type Matrix = Record<string, Level>;

const LEVELS: { value: Level; label: string }[] = [
  { value: "none", label: "No access" },
  { value: "view", label: "View" },
  { value: "manage", label: "Manage" },
];

function toMatrix(permissions: string[]): Matrix {
  const m: Matrix = {};
  for (const s of PERMISSION_SECTIONS) {
    m[s.key] = permissions.includes(`${s.key}:manage`) ? "manage" : permissions.includes(`${s.key}:view`) ? "view" : "none";
  }
  return m;
}

function toPermissions(m: Matrix): string[] {
  return PERMISSION_SECTIONS.flatMap((s) => (m[s.key] === "none" ? [] : [`${s.key}:${m[s.key]}`]));
}

function RoleSummary({ permissions }: { permissions: string[] }) {
  const m = toMatrix(permissions);
  const granted = PERMISSION_SECTIONS.filter((s) => m[s.key] !== "none");
  if (!granted.length) return <span className="text-xs text-slate-400">No sections</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {granted.map((s) => (
        <Badge key={s.key} tone={m[s.key] === "manage" ? "green" : "gray"}>
          {s.label}
          <span className="opacity-70">· {m[s.key] === "manage" ? "manage" : "view"}</span>
        </Badge>
      ))}
    </div>
  );
}

function RoleEditor({
  role,
  onClose,
}: {
  role: RoleRow | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(role?.name || "");
  const [description, setDescription] = useState(role?.description || "");
  const [matrix, setMatrix] = useState<Matrix>(() => toMatrix(role?.permissions || []));

  const setAll = (level: Level) =>
    setMatrix(Object.fromEntries(PERMISSION_SECTIONS.map((s) => [s.key, level])) as Matrix);

  const save = () =>
    startTransition(async () => {
      const input = { name, description, permissions: toPermissions(matrix) };
      const res = role ? await updateRole(role.id, input) : await createRole(input);
      if (res.ok) {
        toast.success(res.message || "Saved");
        onClose();
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });

  return (
    <Card
      title={role ? `Edit role: ${role.name}` : "New role"}
      description={role && role.userCount > 0 ? `Changes apply to ${role.userCount} admin${role.userCount === 1 ? "" : "s"} right away.` : undefined}
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Role name" htmlFor="role-name">
            <input
              id="role-name"
              className={inputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Order manager"
              maxLength={60}
              required
            />
          </Field>
          <Field label="Description (optional)" htmlFor="role-desc">
            <input
              id="role-desc"
              className={inputCls}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this role is for"
              maxLength={200}
            />
          </Field>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-medium text-slate-700">Permissions</h3>
            <div className="flex gap-1 text-xs">
              <button type="button" className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900" onClick={() => setAll("view")}>
                All view
              </button>
              <button type="button" className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900" onClick={() => setAll("manage")}>
                All manage
              </button>
              <button type="button" className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900" onClick={() => setAll("none")}>
                Clear
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
            {PERMISSION_SECTIONS.map((s) => (
              <div key={s.key} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">{s.label}</div>
                  <div className="text-xs text-slate-500">{s.description}</div>
                </div>
                <div role="radiogroup" aria-label={`${s.label} access`} className="inline-flex shrink-0 rounded-lg bg-slate-100 p-0.5">
                  {LEVELS.map((l) => {
                    const active = matrix[s.key] === l.value;
                    return (
                      <button
                        key={l.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setMatrix((m) => ({ ...m, [s.key]: l.value }))}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? l.value === "manage"
                              ? "bg-emerald-600 text-white shadow-sm"
                              : l.value === "view"
                                ? "bg-white text-slate-900 shadow-sm"
                                : "bg-white text-slate-500 shadow-sm"
                            : "text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        {l.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            <strong className="font-medium text-slate-700">View</strong> opens the pages and reads data.{" "}
            <strong className="font-medium text-slate-700">Manage</strong> also creates, edits and deletes. The Super admin
            area is never part of a role.
          </p>
        </div>

        <div className="flex gap-2">
          <button type="submit" className={btn.primary} disabled={pending}>
            {role ? "Save role" : "Create role"}
          </button>
          <button type="button" className={btn.ghost} onClick={onClose} disabled={pending}>
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}

export function RolesManager({ roles }: { roles: RoleRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<RoleRow | "new" | null>(null);
  const [pending, startTransition] = useTransition();

  const remove = (role: RoleRow) => {
    if (!confirm(`Delete the role "${role.name}"?`)) return;
    startTransition(async () => {
      const res = await deleteRole(role.id);
      if (res.ok) {
        toast.success(res.message || "Deleted");
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <div className="space-y-6">
      {editing ? (
        <RoleEditor
          key={editing === "new" ? "new" : editing.id}
          role={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : (
        <div className="flex justify-end">
          <button type="button" className={btn.primary} onClick={() => setEditing("new")}>
            <Plus size={16} /> New role
          </button>
        </div>
      )}

      <Card title="Roles" bodyClassName="p-0" action={<Link href="/ueadmin/super/admins" className="text-xs font-medium text-slate-500 hover:text-slate-900">Admin team →</Link>}>
        {roles.length === 0 ? (
          <EmptyState
            icon={<BadgeCheck size={20} />}
            title="No roles yet"
            description="Without a role, an admin has full access to every section except Super admin. Create a role to give someone less."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {roles.map((role) => (
              <li key={role.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{role.name}</span>
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                      <Users size={12} /> {role.userCount} admin{role.userCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  {role.description && <p className="text-xs text-slate-500">{role.description}</p>}
                  <RoleSummary permissions={role.permissions} />
                </div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" className={btn.ghost} onClick={() => setEditing(role)} disabled={pending}>
                    <Pencil size={14} /> Edit
                  </button>
                  <button
                    type="button"
                    className={`${btn.ghost} hover:!bg-rose-50 hover:!text-rose-700`}
                    onClick={() => remove(role)}
                    disabled={pending}
                    title={role.userCount ? "Move its admins to another role first" : "Delete role"}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
