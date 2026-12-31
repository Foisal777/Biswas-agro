"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { BiText } from "@/components/i18n/bi-text";
import type { RoleAccessSummary } from "@/lib/role-access";
import type { Permission } from "@/lib/permissions";

type CatalogRow = {
  permission: string;
  group_key: string;
  group_bn: string;
  label_bn: string;
  hint_bn: string | null;
  is_sensitive: boolean;
  sort_order: number;
};

type Overrides = Record<string, Record<string, boolean>>;

const GROUP_EN: Record<string, string> = {
  catalog: "Products & Catalog",
  content: "Content & Design",
  insight: "Reports & Security",
  orders: "Orders & Payments",
  people: "Customers, Sellers & Team",
  service: "Customer Service",
};

const PERM_LABEL_EN: Record<string, { label: string; hint: string }> = {
  "admin.access": { label: "Panel Access", hint: "Core right to open the admin panel" },
  "dashboard.view": { label: "View Dashboard", hint: "See overview cards on the dashboard" },
  "products.read": { label: "View Products", hint: "Browse product list and stock levels" },
  "products.write": { label: "Add / Edit Products", hint: "Create products, edit prices and images" },
  "categories.write": { label: "Categories", hint: "Create, edit, and organize categories" },
  "combos.write": { label: "Combo Boxes", hint: "Manage multi-product bundle packages" },
  "inventory.write": { label: "Stock / Inventory", hint: "Adjust product stock quantities" },
  "content.write": { label: "Blog, Pages, Banners & FAQ", hint: "Edit site copy, pages, banners, and FAQs" },
  "content.layout": { label: "Homepage Layout", hint: "Order homepage sections and hero slider" },
  "content.social": { label: "Social Links", hint: "Edit header and footer social links" },
  "media.write": { label: "Media Library", hint: "Upload and delete site images" },
  "seo.write": { label: "SEO", hint: "Edit meta titles, descriptions, and keywords" },
  "reports.view": { label: "Reports & Dashboard", hint: "View daily/weekly sales and financial summaries" },
  "premium.manage": { label: "Premium & Plans", hint: "Approve subscriptions and manage plans" },
  "audit.read": { label: "Audit Log", hint: "See who changed what across the panel" },
  "data.export": { label: "Export Data", hint: "Download CSV / backup exports" },
  "records.delete": { label: "Delete Records", hint: "Delete orders, products, coupons, reviews, and other records in allowed sections (OFF by default — main admin only unless enabled)" },
  "settings.write": { label: "Site Settings", hint: "Delivery charges, commissions, login rules" },
  "orders.read": { label: "View Orders", hint: "View order list & details only (not food plans, subscriptions, or coupons)" },
  "orders.write": { label: "Update Order Status", hint: "Move orders through received/packing/shipped/delivered — no cancel, payment, or delete" },
  "orders.refund": { label: "Cancel, Verify Payments & Refund", hint: "Cancel orders, verify/reject payments, and issue refunds" },
  "subscriptions.manage": { label: "Manage Food Subscriptions", hint: "View and edit running food subscriptions (not food plan pricing, delete is main admin only)" },
  "payments.manage": { label: "Payment Receiving Numbers", hint: "Edit bKash/Nagad/bank numbers — highest risk" },
  "coupons.write": { label: "Manage Coupons", hint: "Create and disable discount codes" },
  "payouts.read": { label: "View Seller Payouts", hint: "See how much each seller is owed" },
  "payouts.write": { label: "Mark Seller Payouts Paid", hint: "Record payouts as completed" },
  "customers.read": { label: "View Customers", hint: "View customer names, phones, and wallets" },
  "sellers.read": { label: "View Sellers", hint: "View seller profiles and products" },
  "sellers.approve": { label: "Approve Sellers", hint: "Approve or reject seller applications" },
  "team.read": { label: "View Team", hint: "See team members and their roles" },
  "team.invite": { label: "Add Team Members", hint: "Promote users or invite new staff" },
  "team.role": { label: "Manage Roles & Permissions", hint: "Create/delete roles and change permissions" },
  "team.suspend": { label: "Suspend Team Members", hint: "Deactivate staff accounts" },
  "reviews.moderate": { label: "Moderate Reviews", hint: "Show, hide, or remove customer reviews" },
  "complaints.handle": { label: "Handle Complaints & Inbox", hint: "Resolve complaints and contact messages" },
  "chats.handle": { label: "Live Chat", hint: "Claim and reply to customer chats" },
  "orders.lookup": { label: "Order & Customer Lookup", hint: "Search full order and customer details by phone or order ID" },
  "cams.manage": { label: "Cameras & Farms", hint: "Add, edit, or toggle farm livestreams" },
};

function makeSlugSuggestion(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^[0-9]+/, "")
    .slice(0, 32);
}

export function AccessEditor({
  catalog,
  defaults,
  initialOverrides,
  initialRoles,
  canEdit,
}: {
  catalog: CatalogRow[];
  defaults: Record<string, string[]>;
  initialOverrides: Overrides;
  initialRoles: RoleAccessSummary[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [roles, setRoles] = useState<RoleAccessSummary[]>(initialRoles);
  const [selectedRole, setSelectedRole] = useState<string>("all");

  const [drafts, setDrafts] = useState<Record<string, Set<string>>>(() => {
    const out: Record<string, Set<string>> = {};
    for (const row of initialRoles) {
      const held = new Set(defaults[row.role] ?? []);
      for (const [permission, granted] of Object.entries(initialOverrides[row.role] ?? {})) {
        if (granted) held.add(permission);
        else held.delete(permission);
      }
      out[row.role] = held;
    }
    return out;
  });

  const [saved, setSaved] = useState<Record<string, Set<string>>>(() => {
    const out: Record<string, Set<string>> = {};
    for (const row of initialRoles) out[row.role] = new Set(drafts[row.role] ?? []);
    return out;
  });

  const [busy, setBusy] = useState<string | null>(null);

  /* Create role form */
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newRole, setNewRole] = useState({
    label_bn: "",
    label_en: "",
    slug: "",
    description_bn: "",
    clone_from: "none",
  });

  /* Inline rename state for custom roles */
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ label_bn: "", label_en: "", description_bn: "" });

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; titleBn: string; titleEn: string; rows: CatalogRow[] }>();
    for (const row of catalog) {
      const existing = map.get(row.group_key);
      if (existing) existing.rows.push(row);
      else {
        map.set(row.group_key, {
          key: row.group_key,
          titleBn: row.group_bn,
          titleEn: GROUP_EN[row.group_key] ?? row.group_key,
          rows: [row],
        });
      }
    }
    for (const group of map.values()) group.rows.sort((a, b) => a.sort_order - b.sort_order);
    return [...map.values()];
  }, [catalog]);

  function toggle(role: string, permission: string) {
    setDrafts((prev) => {
      const next = new Set(prev[role] ?? []);
      if (next.has(permission)) next.delete(permission);
      else next.add(permission);
      return { ...prev, [role]: next };
    });
  }

  function isDirty(role: string) {
    const draft = drafts[role];
    const base = saved[role];
    if (!draft || !base) return false;
    if (draft.size !== base.size) return true;
    for (const permission of draft) if (!base.has(permission)) return true;
    return false;
  }

  function revert(role: string) {
    setDrafts((prev) => ({ ...prev, [role]: new Set(saved[role] ?? []) }));
  }

  async function save(role: string) {
    const defaultSet = new Set(defaults[role] ?? []);
    const held = drafts[role] ?? new Set<string>();
    const grants = [...held].filter((permission) => !defaultSet.has(permission));
    const revokes = [...defaultSet].filter((permission) => !held.has(permission));

    setBusy(role);
    try {
      const res = await fetch("/api/foisal/access", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role, grants, revokes }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "সেভ করা যায়নি");

      setSaved((prev) => ({ ...prev, [role]: new Set(held) }));
      toast.success("অ্যাক্সেস সেভ হয়েছে — পরের পেজ লোডেই কার্যকর");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function reset(role: string) {
    setBusy(role);
    try {
      const res = await fetch(`/api/foisal/access?role=${encodeURIComponent(role)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: { effective?: string[] };
      };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "রিসেট করা যায়নি");

      const restored = new Set(json.data?.effective ?? defaults[role] ?? []);
      setDrafts((prev) => ({ ...prev, [role]: restored }));
      setSaved((prev) => ({ ...prev, [role]: new Set(restored) }));
      toast.success("ডিফল্টে ফেরানো হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function createRole(e: React.FormEvent) {
    e.preventDefault();
    const labelBn = newRole.label_bn.trim();
    if (labelBn.length < 2) {
      toast.error("রোলের নাম লিখুন");
      return;
    }
    const slug = newRole.slug.trim() || makeSlugSuggestion(newRole.label_en || labelBn);
    setCreating(true);
    try {
      const res = await fetch("/api/foisal/access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label_bn: labelBn,
          label_en: newRole.label_en.trim(),
          slug,
          description_bn: newRole.description_bn.trim(),
          clone_from: newRole.clone_from === "none" ? "" : newRole.clone_from,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        data?: {
          role: { slug: string; label_bn: string; label_en: string | null; description_bn: string | null };
          effective: string[];
          cloneError?: string | null;
        };
      };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.message ?? "রোল তৈরি হয়নি");

      const created = json.data.role;
      const eff = new Set(json.data.effective ?? []);
      setRoles((prev) => [
        ...prev,
        {
          role: created.slug,
          labelBn: created.label_bn,
          labelEn: created.label_en,
          descriptionBn: created.description_bn,
          isSystem: false,
          hasDefaults: false,
          memberCount: 0,
          effective: [...eff] as Permission[],
          overrides: Object.fromEntries([...eff].map((p) => [p, true])),
          changed: eff.size,
        },
      ]);
      setDrafts((prev) => ({ ...prev, [created.slug]: new Set(eff) }));
      setSaved((prev) => ({ ...prev, [created.slug]: new Set(eff) }));
      setSelectedRole(created.slug);
      setNewRole({ label_bn: "", label_en: "", slug: "", description_bn: "", clone_from: "none" });
      setShowCreate(false);
      if (json.data.cloneError) toast.error(json.data.cloneError);
      else toast.success(`"${created.label_bn}" রোল তৈরি হয়েছে`);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function saveRoleMeta(slug: string) {
    if (editDraft.label_bn.trim().length < 2) {
      toast.error("রোলের নাম লিখুন");
      return;
    }
    setBusy(slug);
    try {
      const res = await fetch("/api/foisal/access", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug,
          label_bn: editDraft.label_bn.trim(),
          label_en: editDraft.label_en.trim(),
          description_bn: editDraft.description_bn.trim(),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "আপডেট হয়নি");

      setRoles((prev) =>
        prev.map((r) =>
          r.role === slug
            ? {
                ...r,
                labelBn: editDraft.label_bn.trim(),
                labelEn: editDraft.label_en.trim() || null,
                descriptionBn: editDraft.description_bn.trim() || null,
              }
            : r
        )
      );
      setEditingRole(null);
      toast.success("রোলের তথ্য আপডেট হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function deleteRole(roleRow: RoleAccessSummary) {
    const warnMembers =
      roleRow.memberCount > 0
        ? ` (${roleRow.memberCount} জন সদস্যকে নিরাপদে customer-এ সরিয়ে দেওয়া হবে)`
        : "";
    if (!window.confirm(`"${roleRow.labelBn}" রোলটি মুছে ফেলবেন?${warnMembers}`)) return;

    setBusy(roleRow.role);
    try {
      const res = await fetch(`/api/foisal/access?deleteRole=${encodeURIComponent(roleRow.role)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; data?: { demotedUsers?: number } };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "মুছে ফেলা যায়নি");

      setRoles((prev) => prev.filter((r) => r.role !== roleRow.role));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[roleRow.role];
        return next;
      });
      setSaved((prev) => {
        const next = { ...prev };
        delete next[roleRow.role];
        return next;
      });
      if (selectedRole === roleRow.role) setSelectedRole("all");
      toast.success(
        json.data?.demotedUsers
          ? `রোল মুছে ফেলা হয়েছে (${json.data.demotedUsers} জন কাস্টমারে সরানো হয়েছে)`
          : "রোল মুছে ফেলা হয়েছে"
      );
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const visibleRoles = selectedRole === "all" ? roles : roles.filter((r) => r.role === selectedRole);
  const inputCls =
    "w-full rounded-xl border border-neu-line/70 bg-white/80 px-3 py-2 text-[13px] text-sand-100 placeholder:text-sand-100/40 focus:border-leaf-600 focus:outline-none";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-sand-100">
            <BiText bn="রোল ও প্যানেল অ্যাক্সেস" en="Roles & Panel Access" />
          </h1>
          <p className="mt-0.5 text-[12px] text-sand-100/65">
            <BiText
              bn="নতুন রোল তৈরি বা মুছে ফেলুন এবং প্রতিটি রোল কী কী অ্যাক্সেস পাবে এখান থেকেই ঠিক করুন — কোড ছোঁয়া লাগবে না।"
              en="Create or delete roles and choose the exact permissions each role gets — no code changes needed."
            />
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-leaf-600 px-4 py-2 text-[12.5px] font-semibold text-white shadow-sm transition hover:bg-leaf-700"
          >
            {showCreate ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <BiText bn={showCreate ? "বন্ধ করুন" : "নতুন রোল তৈরি"} en={showCreate ? "Close" : "Create Role"} />
          </button>
        )}
      </div>

      {/* Create role drawer/card */}
      {canEdit && showCreate && (
        <form onSubmit={createRole} className="card space-y-3 border border-leaf-600/25 p-4">
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-leaf-700" />
            <h2 className="text-[14px] font-bold text-sand-100">
              <BiText bn="নতুন কাস্টম রোল তৈরি করুন" en="Create a New Custom Role" />
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-sand-100/75">
                <BiText bn="নাম (বাংলা) *" en="Display Name (Bengali) *" />
              </label>
              <input
                className={inputCls}
                required
                placeholder="যেমন: ডেলিভারি ম্যান"
                value={newRole.label_bn}
                onChange={(e) => setNewRole((prev) => ({ ...prev, label_bn: e.target.value }))}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-sand-100/75">
                <BiText bn="নাম (ইংরেজি)" en="Display Name (English)" />
              </label>
              <input
                className={inputCls}
                placeholder="e.g. Delivery Man"
                value={newRole.label_en}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewRole((prev) => ({
                    ...prev,
                    label_en: val,
                    slug: prev.slug ? prev.slug : makeSlugSuggestion(val),
                  }));
                }}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-sand-100/75">
                <BiText bn="স্লাগ আইডি (ঐচ্ছিক)" en="Role Slug (optional)" />
              </label>
              <input
                className={inputCls}
                placeholder="delivery_man"
                value={newRole.slug}
                onChange={(e) => setNewRole((prev) => ({ ...prev, slug: makeSlugSuggestion(e.target.value) }))}
              />
              <p className="mt-0.5 text-[10px] text-sand-100/55">
                <BiText
                  bn="শুধু ছোট ইংরেজি অক্ষর, সংখ্যা ও _ ব্যবহার করুন"
                  en="Lowercase letters, numbers, and underscores only"
                />
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-sand-100/75">
                <BiText bn="অনুমতি কপি করুন (ঐচ্ছিক)" en="Copy Permissions From (optional)" />
              </label>
              <select
                className={inputCls}
                value={newRole.clone_from}
                onChange={(e) => setNewRole((prev) => ({ ...prev, clone_from: e.target.value }))}
              >
                <option value="none">খালি থেকে শুরু করুন / Start empty</option>
                {roles.map((r) => (
                  <option key={r.role} value={r.role}>
                    {r.labelBn} ({r.labelEn ?? r.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-sand-100/75">
                <BiText bn="সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)" en="Short Description (optional)" />
              </label>
              <input
                className={inputCls}
                placeholder="যেমন: শুধু অর্ডার দেখা ও ডেলিভারি স্ট্যাটাস আপডেট করা"
                value={newRole.description_bn}
                onChange={(e) => setNewRole((prev) => ({ ...prev, description_bn: e.target.value }))}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-leaf-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-leaf-700 disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <BiText bn="রোল তৈরি করুন" en="Create Role" />
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-full border border-neu-line/70 px-4 py-1.5 text-[12px] font-medium text-sand-100/70 hover:bg-black/5"
            >
              <BiText bn="বাতিল" en="Cancel" />
            </button>
          </div>
        </form>
      )}

      {/* Safety notice */}
      <div className="flex gap-2.5 rounded-2xl border border-leaf-600/25 bg-leaf-600/[0.08] px-3.5 py-3">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-leaf-700" />
        <p className="text-[11.5px] leading-relaxed text-sand-100/75">
          <BiText
            bn="অ্যাডমিন সবসময় সবকিছু করতে পারবেন। এই পাতা থেকে অ্যাডমিনের অ্যাক্সেস বদলানো বা মুছে ফেলা যায় না — যেন একটি ভুল ক্লিকেও আপনি নিজের প্যানেলের বাইরে না পড়ে যান।"
            en="Admin always keeps full access. The Admin role cannot be edited or deleted here, preventing accidental lockout. Configure Staff, Manager, Seller, or any custom role below."
          />
        </p>
      </div>

      {!canEdit && (
        <div className="flex gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p className="text-[11.5px] text-amber-900">
            <BiText
              bn="আপনি শুধু দেখতে পারছেন — রোল তৈরি, মুছে ফেলা বা অনুমতি বদলাতে শুধু অ্যাডমিন পারেন।"
              en="Read-only view — only an Admin can create, delete, or edit role permissions."
            />
          </p>
        </div>
      )}

      {/* Role filter pills */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedRole("all")}
          className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition ${
            selectedRole === "all"
              ? "bg-leaf-600 text-white shadow-sm"
              : "border border-neu-line/70 bg-white/60 text-sand-100/75 hover:bg-white"
          }`}
        >
          <BiText bn={`সব রোল (${roles.length})`} en={`All Roles (${roles.length})`} />
        </button>
        {roles.map((r) => (
          <button
            key={r.role}
            type="button"
            onClick={() => setSelectedRole(r.role)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition ${
              selectedRole === r.role
                ? "bg-leaf-600 text-white shadow-sm"
                : "border border-neu-line/70 bg-white/60 text-sand-100/75 hover:bg-white"
            }`}
          >
            <BiText bn={r.labelBn} en={r.labelEn || r.labelBn} />
            <span
              className={`rounded-full px-1.5 py-0.5 text-[9.5px] ${
                selectedRole === r.role ? "bg-white/20 text-white" : "bg-black/[0.06] text-sand-100/65"
              }`}
            >
              {(drafts[r.role] ?? new Set()).size}
            </span>
          </button>
        ))}
      </div>

      {/* Role cards */}
      {visibleRoles.map((roleMeta) => {
        const { role, labelBn, labelEn, descriptionBn, isSystem, hasDefaults, memberCount } = roleMeta;
        const held = drafts[role] ?? new Set<string>();
        const defaultSet = new Set(defaults[role] ?? []);
        const changedCount = catalog.filter((row) => defaultSet.has(row.permission) !== held.has(row.permission)).length;

        return (
          <section key={role} className="card overflow-hidden p-0">
            <header className="space-y-2 border-b border-neu-line/50 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-bold text-sand-100">
                    <BiText bn={labelBn} en={labelEn || labelBn} />
                  </span>
                  <span className="rounded-full bg-black/[0.06] px-2 py-0.5 font-mono text-[10px] text-sand-100/70">
                    {role}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      isSystem ? "bg-sky-500/15 text-sky-800" : "bg-leaf-600/15 text-leaf-800"
                    }`}
                  >
                    <BiText
                      bn={isSystem ? "সিস্টেম রোল" : "কাস্টম রোল"}
                      en={isSystem ? "System" : "Custom"}
                    />
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] text-sand-100/70">
                    <Users className="h-3 w-3" /> {memberCount}
                  </span>
                  <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10.5px] text-sand-100/70">
                    <BiText bn={`${held.size}টি অনুমতি`} en={`${held.size} permissions`} />
                  </span>
                  {hasDefaults && changedCount > 0 && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      <BiText bn={`ডিফল্ট থেকে ${changedCount}টি বদল`} en={`${changedCount} changed`} />
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canEdit && !isSystem && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRole(editingRole === role ? null : role);
                          setEditDraft({
                            label_bn: labelBn,
                            label_en: labelEn ?? "",
                            description_bn: descriptionBn ?? "",
                          });
                        }}
                        disabled={!!busy}
                        className="inline-flex items-center gap-1 rounded-full border border-neu-line/70 px-2.5 py-1.5 text-[11px] font-semibold text-sand-100/75 hover:bg-black/5 disabled:opacity-40"
                      >
                        <Pencil className="h-3 w-3" />
                        <BiText bn="নাম বদলান" en="Rename" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteRole(roleMeta)}
                        disabled={!!busy}
                        className="inline-flex items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-500/15 disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" />
                        <BiText bn="মুছুন" en="Delete" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => reset(role)}
                    disabled={!canEdit || !!busy}
                    className="inline-flex items-center gap-1 rounded-full border border-neu-line/70 px-2.5 py-1.5 text-[11px] font-semibold text-sand-100/75 hover:bg-black/5 disabled:opacity-40"
                  >
                    <Undo2 className="h-3 w-3" />
                    <BiText bn={hasDefaults ? "ডিফল্টে ফেরাও" : "সব বন্ধ করুন"} en={hasDefaults ? "Reset" : "Clear All"} />
                  </button>
                  <button
                    type="button"
                    onClick={() => save(role)}
                    disabled={!canEdit || !!busy || !isDirty(role)}
                    className="inline-flex items-center gap-1 rounded-full bg-leaf-600 px-3 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-leaf-700 disabled:opacity-40"
                  >
                    {busy === role ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    <BiText bn="সেভ" en="Save" />
                  </button>
                </div>
              </div>

              {descriptionBn && editingRole !== role && (
                <p className="text-[11.5px] text-sand-100/65">{descriptionBn}</p>
              )}

              {editingRole === role && (
                <div className="mt-2 grid gap-2 rounded-xl border border-neu-line/60 bg-white/70 p-3 sm:grid-cols-3">
                  <input
                    className={inputCls}
                    placeholder="বাংলা নাম"
                    value={editDraft.label_bn}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, label_bn: e.target.value }))}
                  />
                  <input
                    className={inputCls}
                    placeholder="English Name"
                    value={editDraft.label_en}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, label_en: e.target.value }))}
                  />
                  <input
                    className={inputCls}
                    placeholder="বিবরণ (ঐচ্ছিক)"
                    value={editDraft.description_bn}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, description_bn: e.target.value }))}
                  />
                  <div className="flex gap-1.5 sm:col-span-3">
                    <button
                      type="button"
                      onClick={() => void saveRoleMeta(role)}
                      disabled={busy === role}
                      className="rounded-full bg-leaf-600 px-3.5 py-1 text-[11.5px] font-semibold text-white"
                    >
                      <BiText bn="আপডেট করুন" en="Update Role" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingRole(null)}
                      className="rounded-full border border-neu-line/70 px-3 py-1 text-[11.5px] text-sand-100/70"
                    >
                      <BiText bn="বাতিল" en="Cancel" />
                    </button>
                  </div>
                </div>
              )}
            </header>

            <div className="divide-y divide-neu-line/40">
              {groups.map((group) => (
                <div key={group.key} className="px-4 py-3">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-neu-faint">
                    <BiText bn={group.titleBn} en={group.titleEn} />
                  </p>
                  <ul className="grid gap-1 sm:grid-cols-2">
                    {group.rows.map((row) => {
                      const on = held.has(row.permission);
                      const inDefault = defaultSet.has(row.permission);
                      const differs = hasDefaults && inDefault !== on;
                      const enMeta = PERM_LABEL_EN[row.permission];

                      return (
                        <li key={row.permission}>
                          <label
                            className={`flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 transition ${
                              canEdit ? "hover:bg-black/[0.03]" : "cursor-default"
                            } ${on ? "bg-leaf-600/[0.05]" : ""}`}
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                                on
                                  ? "border-leaf-600 bg-leaf-600 text-white"
                                  : "border-sand-100/30 bg-white/80"
                              }`}
                            >
                              {on && <Check className="h-3 w-3" strokeWidth={3} />}
                            </span>
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={on}
                              disabled={!canEdit}
                              onChange={() => toggle(role, row.permission)}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[12.5px] font-semibold text-sand-100">
                                  <BiText bn={row.label_bn} en={enMeta?.label ?? row.permission} />
                                </span>
                                {row.is_sensitive && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-red-500/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-red-700">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    <BiText bn="সাবধান" en="Sensitive" />
                                  </span>
                                )}
                                {differs && (
                                  <span
                                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                      on ? "bg-leaf-600/15 text-leaf-800" : "bg-amber-500/15 text-amber-800"
                                    }`}
                                  >
                                    <BiText
                                      bn={on ? "অতিরিক্ত দেওয়া" : "ডিফল্ট থেকে বন্ধ"}
                                      en={on ? "Added" : "Removed"}
                                    />
                                  </span>
                                )}
                              </span>
                              {(row.hint_bn || enMeta?.hint) && (
                                <span className="mt-0.5 block text-[11px] leading-relaxed text-sand-100/65">
                                  <BiText bn={row.hint_bn ?? enMeta?.hint ?? ""} en={enMeta?.hint ?? row.hint_bn ?? ""} />
                                </span>
                              )}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>

            {isDirty(role) && (
              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/30 bg-amber-500/10 px-4 py-2.5">
                <p className="text-[11.5px] font-medium text-amber-900">
                  <BiText bn="পরিবর্তন সেভ করা হয়নি — সেভ করুন" en="Unsaved changes — click Save to apply" />
                </p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => revert(role)}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-600/30 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-500/15"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <BiText bn="বাতিল" en="Discard" />
                  </button>
                  <button
                    type="button"
                    onClick={() => save(role)}
                    disabled={!canEdit || !!busy}
                    className="rounded-full bg-leaf-600 px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-40"
                  >
                    <BiText bn="সেভ করুন" en="Save Changes" />
                  </button>
                </div>
              </footer>
            )}
          </section>
        );
      })}

      <p className="text-[11px] leading-relaxed text-sand-100/60">
        <BiText
          bn="একটি টিক বদলালে সেটি সেই রোলের সব সদস্যের জন্য পরের পেজ লোডেই কার্যকর হবে। টিম ও রোল পেজ থেকে যেকোনো ব্যবহারকারীকে আপনার তৈরি কাস্টম রোল দিতে পারবেন।"
          en="Changes apply to every member in that role on their next page load. Assign any custom role to a user from Team & Roles."
        />
      </p>
    </div>
  );
}

export type AccessPermission = Permission;
