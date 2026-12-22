"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Edit3, ImagePlus, Plus, Search, Send, Trash2, X } from "lucide-react";
import { useToast } from "@/lib/toast";
import { money, toBn } from "@/lib/format";
import { ADMIN_BASE } from "@/lib/paths";
import { Spinner } from "@/components/ui";
import { DemoCatalogueBanner } from "@/components/admin/demo-catalogue-banner";
import type { Product } from "@/lib/types";
import { useAdminAccess } from "./admin-access-context";

type CategoryRef = { id: string; name_bn: string };
export type SellerRef = { id: string; name_bn: string; farm_id: string | null; status: string };
export type FarmRef = { id: string; name_bn: string };

const emptyForm = {
  id: undefined as string | undefined,
  slug: "",
  category_id: "",
  seller_id: "" as string,
  farm_id: "" as string,
  name_bn: "",
  name_en: "",
  description_bn: "",
  unit: "কেজি",
  unit_en: "kg",
  price: 0,
  compare_price: null as number | null,
  stock: 0,
  image: "",
  farm_source_bn: "",
  harvest_date: "",
  badge_bn: "",
  is_featured: false,
  is_active: true,
  is_preorder: false,
  preorder_note_bn: "",
  preorder_available_from: "",
};

type FormState = typeof emptyForm;

export function ProductManager({
  initial,
  categories,
  sellers = [],
  farms = [],
  dbReady,
  stored,
  mode = "regular",
}: {
  initial: Product[];
  categories: CategoryRef[];
  sellers?: SellerRef[];
  farms?: FarmRef[];
  dbReady: boolean;
  /** How many products are really in the database (0 = the list is demo data). */
  stored: number;
  mode?: "regular" | "preorder";
}) {
  const isPreorderMode = mode === "preorder";
  const router = useRouter();
  const toast = useToast();
  const { canDelete, openRequestModal } = useAdminAccess();

  const [products, setProducts] = useState(initial);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmPurgeInactive, setConfirmPurgeInactive] = useState(false);
  const [purging, setPurging] = useState(false);

  const isDemoRow = (id: string) => id.startsWith("fallback-");

  const realCategories = categories.filter((c) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.id)
  );
  const linkedFarmIds = new Set(sellers.map((s) => s.farm_id).filter(Boolean) as string[]);
  const standaloneFarms = farms.filter((f) => !linkedFarmIds.has(f.id));
  const sellerNameById = useMemo(
    () => new Map(sellers.map((s) => [s.id, s.name_bn])),
    [sellers]
  );

  const demoRows = products.filter((p) => isDemoRow(p.id)).length;
  const inactiveRows = products.filter((p) => !isDemoRow(p.id) && !p.is_active).length;
  const canImportDemo = !isPreorderMode && dbReady && stored === 0 && demoRows > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name_bn.toLowerCase().includes(q) ||
        p.name_en.toLowerCase().includes(q) ||
        p.slug.includes(q) ||
        (p.farm_source_bn ?? "").toLowerCase().includes(q)
    );
  }, [products, query]);

  const dialogTitleId = useId();
  const dialogRef = useRef<HTMLFormElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const savingRef = useRef(false);
  savingRef.current = saving;
  const dialogOpen = Boolean(editing);

  useEffect(() => {
    if (!dialogOpen) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => dialogRef.current?.focus(), 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingRef.current) setEditing(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      openerRef.current?.focus();
    };
  }, [dialogOpen]);

  const assignmentValue = (f: FormState) => {
    if (f.seller_id) return `seller:${f.seller_id}`;
    if (f.farm_id) return `farm:${f.farm_id}`;
    return "";
  };

  function onAssignmentChange(raw: string) {
    setEditing((prev) => {
      if (!prev) return prev;
      if (!raw) {
        return { ...prev, seller_id: "", farm_id: "" };
      }
      if (raw.startsWith("seller:")) {
        const sid = raw.slice(7);
        const s = sellers.find((x) => x.id === sid);
        return {
          ...prev,
          seller_id: sid,
          farm_id: s?.farm_id ?? "",
          farm_source_bn: s?.name_bn || prev.farm_source_bn,
        };
      }
      if (raw.startsWith("farm:")) {
        const fid = raw.slice(5);
        const fm = farms.find((x) => x.id === fid);
        return {
          ...prev,
          seller_id: "",
          farm_id: fid,
          farm_source_bn: fm?.name_bn || prev.farm_source_bn,
        };
      }
      return prev;
    });
  }

  function openNew() {
    if (!realCategories.length) {
      toast.error(
        "ক্যাটাগরি এখনো ডেটাবেসে নেই",
        "আগে “ডেমো ক্যাটালগ ডেটাবেসে আনুন” চাপুন — তারপর নতুন পণ্য যোগ করা যাবে।"
      );
      return;
    }
    setEditing({
      ...emptyForm,
      category_id: realCategories[0].id,
      is_preorder: isPreorderMode,
    });
    setErrors({});
  }

  function openEdit(p: Product) {
    if (isDemoRow(p.id)) {
      toast.error(
        "এটি ডেমো পণ্য",
        "আগে উপরের \"ডেটাবেসে আনুন\" বাটনে চাপ দিন — তারপর এডিট করা যাবে।"
      );
      return;
    }
    setEditing({
      id: p.id,
      slug: p.slug,
      category_id: p.category_id ?? "",
      seller_id: p.seller_id ?? "",
      farm_id: p.farm_id ?? "",
      name_bn: p.name_bn,
      name_en: p.name_en,
      description_bn: p.description_bn ?? "",
      unit: p.unit,
      unit_en: p.unit_en ?? "kg",
      price: Number(p.price),
      compare_price: p.compare_price ? Number(p.compare_price) : null,
      stock: p.stock,
      image: p.image ?? "",
      farm_source_bn: p.farm_source_bn ?? "",
      harvest_date: p.harvest_date ?? "",
      badge_bn: p.badge_bn ?? "",
      is_featured: p.is_featured,
      is_active: p.is_active,
      is_preorder: isPreorderMode,
      preorder_note_bn: p.preorder_note_bn ?? "",
      preorder_available_from: p.preorder_available_from ?? "",
    });
    setErrors({});
  }

  async function uploadImage(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/foisal/upload", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "আপলোড ব্যর্থ");
      setEditing((f) => (f ? { ...f, image: json.data.url } : f));
      toast.success("ছবি আপলোড হয়েছে", json.data.url);
    } catch (err) {
      toast.error("আপলোড ব্যর্থ", (err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setErrors({});
    try {
      const payloadBody = {
        ...editing,
        is_preorder: isPreorderMode,
        seller_id: editing.seller_id || null,
        farm_id: editing.farm_id || null,
      };
      const res = await fetch("/api/foisal/products", {
        method: editing.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.errors) setErrors(json.errors);
        throw new Error(json.message ?? "সংরক্ষণ ব্যর্থ");
      }

      setProducts((prev) =>
        editing.id
          ? prev.map((p) => (p.id === editing.id ? { ...p, ...json.data } : p))
          : [json.data, ...prev]
      );
      toast.success(
        editing.id
          ? isPreorderMode
            ? "প্রি-অর্ডার পণ্য আপডেট হয়েছে"
            : "পণ্য আপডেট হয়েছে"
          : isPreorderMode
            ? "নতুন প্রি-অর্ডার পণ্য যোগ হয়েছে"
            : "পণ্য যোগ হয়েছে",
        json.data.name_bn
      );
      setEditing(null);
      router.refresh();
    } catch (err) {
      toast.error("সংরক্ষণ ব্যর্থ", (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    try {
      const res = await fetch(`/api/foisal/products?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "মুছে ফেলা যায়নি");
      setProducts((prev) => prev.filter((p) => p.id !== id));
      setConfirmDelete(null);
      toast.success("পণ্য স্থায়ীভাবে মুছে ফেলা হয়েছে");
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    }
  }

  async function purgeInactive() {
    setPurging(true);
    try {
      const scope = isPreorderMode ? "true" : "false";
      const res = await fetch(`/api/foisal/products?inactive=true&preorder=${scope}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "মুছে ফেলা যায়নি");
      const removed = Number(json.data?.deletedCount ?? 0);
      setProducts((prev) => prev.filter((p) => isDemoRow(p.id) || p.is_active));
      setConfirmPurgeInactive(false);
      toast.success(`${toBn(removed)}টি নিষ্ক্রিয় পণ্য স্থায়ীভাবে মুছে ফেলা হয়েছে`);
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setPurging(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">
            {isPreorderMode ? "প্রি-অর্ডার পণ্য ব্যবস্থাপনা" : "সাধারণ পণ্য ব্যবস্থাপনা"}
          </h1>
          <p className="text-[12px] text-sand-100/60">
            {toBn(products.length)}টি {isPreorderMode ? "প্রি-অর্ডার পণ্য" : "পণ্য"}
            {inactiveRows > 0 ? ` · ${toBn(inactiveRows)}টি নিষ্ক্রিয়` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canDelete && dbReady && inactiveRows > 0 ? (
            confirmPurgeInactive ? (
              <span className="flex flex-wrap items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11.5px] text-red-700">
                <span>সব {toBn(inactiveRows)}টি নিষ্ক্রিয় পণ্য স্থায়ীভাবে মুছবেন?</span>
                <button
                  type="button"
                  onClick={purgeInactive}
                  disabled={purging}
                  className="rounded-lg bg-[#c0392b] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#a93226] disabled:opacity-60"
                >
                  {purging ? "মুছছে…" : "নিশ্চিত"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPurgeInactive(false)}
                  disabled={purging}
                  className="rounded-lg px-2 py-1 text-[11px] font-medium hover:bg-red-500/10"
                >
                  না
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmPurgeInactive(true)}
                className="btn-ghost btn-sm !border-red-500/25 !bg-red-500/[0.06] !text-[#c0392b] hover:!bg-red-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" /> নিষ্ক্রিয় সব মুছুন ({toBn(inactiveRows)})
              </button>
            )
          ) : null}
          <button onClick={openNew} className="btn-primary btn-sm" disabled={!dbReady}>
            <Plus className="h-4 w-4" />
            {isPreorderMode ? "নতুন প্রি-অর্ডার পণ্য" : "নতুন পণ্য"}
          </button>
        </div>
      </div>

      {!isPreorderMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#c2410c]/25 bg-[#fceee6]/60 px-3.5 py-2.5 text-[12px] text-[#9a3412]">
          <span className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 shrink-0" aria-hidden />
            এখানে শুধু <strong>সাধারণ পণ্য</strong> থাকে। প্রি-অর্ডার পণ্য আলাদাভাবে যোগ ও পরিচালনা করুন যাতে তালিকা মিশে না যায়।
          </span>
          <Link
            href={`${ADMIN_BASE}/pre-orders?tab=products`}
            className="shrink-0 font-bold underline-offset-4 hover:underline"
          >
            প্রি-অর্ডার পণ্য সেকশনে যান →
          </Link>
        </div>
      ) : (
        <div className="rounded-xl border border-[#c2410c]/25 bg-[#fceee6]/60 px-3.5 py-2.5 text-[12px] text-[#9a3412]">
          এখান থেকে যোগ করা প্রতিটি পণ্য <strong>শুধু প্রি-অর্ডার সেকশনে</strong> দেখাবে (সাধারণ ক্যাটাগরি বা সব পণ্যের তালিকায় মিশবে না)।
        </div>
      )}

      {!dbReady ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-800">
          ডেটাবেস সংযুক্ত নেই — পড়া যাচ্ছে, কিন্তু সংরক্ষণ করা যাবে না।
        </p>
      ) : null}

      {canImportDemo ? <DemoCatalogueBanner rows={demoRows} what="পণ্য" /> : null}

      {dbReady && !isPreorderMode && stored === 0 && !demoRows ? (
        <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11.5px] text-sand-100/70">
          ডেটাবেসে কোনো পণ্য নেই — <strong>নতুন পণ্য</strong> দিয়ে শুরু করুন, অথবা
          Supabase SQL Editor-এ <span className="font-mono">supabase/sql/11_seed_sample_data.sql</span> চালান।
        </p>
      ) : null}

      <label className="relative block max-w-sm">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sand-100/30" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="পণ্য খুঁজুন…"
          className="input !rounded-full !py-2.5 !pl-10 text-[12.5px]"
        />
      </label>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-white/[0.02] text-[10.5px] uppercase tracking-wider text-sand-100/60">
              <tr>
                <th className="px-3 py-2.5 font-medium">পণ্য</th>
                <th className="px-2 py-2.5 font-medium">সেলার / খামার</th>
                <th className="px-2 py-2.5 font-medium">দাম</th>
                <th className="px-2 py-2.5 font-medium">স্টক</th>
                <th className="px-2 py-2.5 font-medium">স্টেটাস</th>
                <th className="px-3 py-2.5 text-right font-medium">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {filtered.map((p) => {
                const assignedSeller = p.seller_id ? sellerNameById.get(p.seller_id) : null;
                return (
                  <tr key={p.id} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-ink-800">
                          {p.image ? <Image src={p.image} alt="" fill sizes="36px" className="object-cover" /> : null}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{p.name_bn}</p>
                          <p className="truncate text-[9.5px] text-sand-100/40">{p.name_en}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2">
                      {assignedSeller ? (
                        <span className="inline-flex items-center rounded-full bg-leaf-600/15 px-2 py-0.5 text-[10px] font-semibold text-leaf-700">
                          {assignedSeller}
                        </span>
                      ) : (
                        <span className="text-[11px] text-sand-100/50">{p.farm_source_bn || "নিজস্ব"}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2">
                      {money(Number(p.price), true)}
                      <span className="text-[9.5px] text-sand-100/40">/{p.unit}</span>
                    </td>
                    <td className="px-2 py-2">
                      <span className={p.stock <= 0 ? "text-red-600" : p.stock <= 10 ? "text-amber-700" : ""}>
                        {toBn(p.stock)}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-wrap gap-1">
                        <span className={`badge !text-[9px] ${p.is_active ? "bg-leaf-600/20 text-leaf-700" : "bg-white/[0.07] text-sand-100/70"}`}>
                          {p.is_active ? "সক্রিয়" : "নিষ্ক্রিয়"}
                        </span>
                        {p.is_featured ? <span className="badge !text-[9px] bg-amber-500/15 text-amber-700">ফিচার্ড</span> : null}
                        {isPreorderMode || p.is_preorder ? (
                          <span className="badge !text-[9px] bg-[#fceee6] text-[#c2410c]">প্রি-অর্ডার</span>
                        ) : null}
                        {isDemoRow(p.id) ? (
                          <span className="badge !text-[9px] bg-sky-500/15 text-sky-700" title="ডেমো ক্যাটালগ — ডেটাবেসে নেই">
                            ডেমো
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openEdit(p)}
                          className={`rounded-lg p-1.5 hover:bg-white/10 hover:text-sand-100 ${
                            isDemoRow(p.id) ? "text-sand-100/25" : "text-sand-100/70"
                          }`}
                          aria-label={isDemoRow(p.id) ? "ডেমো সারি — আগে ডেটাবেসে আনুন" : "এডিট"}
                          title={isDemoRow(p.id) ? "ডেমো সারি — আগে ডেটাবেসে আনুন" : "এডিট"}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {isDemoRow(p.id) ? null : canDelete ? (
                          confirmDelete === p.id ? (
                            <span className="flex items-center gap-1">
                              <button onClick={() => remove(p.id)} className="rounded-lg bg-red-500/20 px-2 py-1 text-[10px] text-red-700">নিশ্চিত</button>
                              <button onClick={() => setConfirmDelete(null)} className="rounded-lg px-1.5 py-1 text-[10px] text-sand-100/70">না</button>
                            </span>
                          ) : (
                            <button onClick={() => setConfirmDelete(p.id)} className="rounded-lg p-1.5 text-sand-100/60 hover:bg-red-500/15 hover:text-red-600" aria-label="মুছুন">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )
                        ) : (
                          <button
                            onClick={() =>
                              openRequestModal({
                                requestType: "delete",
                                entity: "products",
                                entityId: p.id,
                                entityLabel: p.name_bn,
                              })
                            }
                            className="rounded-lg p-1.5 text-sand-100/50 hover:bg-amber-500/15 hover:text-amber-700"
                            aria-label="মুছতে অ্যাডমিনের কাছে অনুরোধ"
                            title="ডিলিট বা পরিবর্তনের অনুরোধ পাঠান"
                          >
                            <Send className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!filtered.length ? (
          <p className="py-10 text-center text-[12px] text-sand-100/60">
            {isPreorderMode ? "এখনো কোনো প্রি-অর্ডার পণ্য যোগ করা হয়নি" : "কোনো পণ্য পাওয়া যায়নি"}
          </p>
        ) : null}
      </div>

      {/* editor modal */}
      {editing ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={dialogTitleId}
          className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-ink-950/80 p-3 backdrop-blur-sm sm:p-6"
        >
          <form ref={dialogRef} tabIndex={-1} onSubmit={save} className="card my-4 w-full max-w-2xl p-5 outline-none">
            <div className="flex items-center justify-between">
              <h2 id={dialogTitleId} className="text-[15px] font-bold">
                {editing.id
                  ? isPreorderMode
                    ? "প্রি-অর্ডার পণ্য সম্পাদনা"
                    : "পণ্য সম্পাদনা"
                  : isPreorderMode
                    ? "নতুন প্রি-অর্ডার পণ্য"
                    : "নতুন পণ্য"}
              </h2>
              <button type="button" onClick={() => setEditing(null)} className="rounded-full p-1.5 hover:bg-white/10" aria-label="বন্ধ">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label>
                <span className="label">বাংলা নাম *</span>
                <input required value={editing.name_bn} onChange={(e) => setEditing({ ...editing, name_bn: e.target.value })} className="input" />
                {errors.name_bn ? <p className="mt-1 text-[11px] text-red-600">{errors.name_bn}</p> : null}
              </label>
              <label>
                <span className="label">English name *</span>
                <input required value={editing.name_en} onChange={(e) => setEditing({ ...editing, name_en: e.target.value })} className="input" />
                {errors.name_en ? <p className="mt-1 text-[11px] text-red-600">{errors.name_en}</p> : null}
              </label>
              <label>
                <span className="label">Slug * (ইংরেজি, হাইফেন)</span>
                <input
                  required
                  value={editing.slug}
                  onChange={(e) => setEditing({ ...editing, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
                  className="input font-mono text-[12px]"
                  placeholder="bogurar-doi"
                />
                {errors.slug ? <p className="mt-1 text-[11px] text-red-600">{errors.slug}</p> : null}
              </label>
              <label>
                <span className="label">ক্যাটাগরি *</span>
                <select required value={editing.category_id} onChange={(e) => setEditing({ ...editing, category_id: e.target.value })} className="input">
                  <option value="">নির্বাচন করুন</option>
                  {realCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name_bn}</option>
                  ))}
                </select>
                {errors.category_id ? <p className="mt-1 text-[11px] text-red-600">{errors.category_id}</p> : null}
              </label>

              <label>
                <span className="label">দাম (৳) *</span>
                <input type="number" min={0} step="0.01" required value={editing.price} onChange={(e) => setEditing({ ...editing, price: Number(e.target.value) })} className="input" />
                {errors.price ? <p className="mt-1 text-[11px] text-red-600">{errors.price}</p> : null}
              </label>
              <label>
                <span className="label">আগের দাম (৳)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editing.compare_price ?? ""}
                  onChange={(e) => setEditing({ ...editing, compare_price: e.target.value ? Number(e.target.value) : null })}
                  className="input"
                  placeholder="ঐচ্ছিক"
                />
              </label>
              <label>
                <span className="label">স্টক *</span>
                <input type="number" min={0} required value={editing.stock} onChange={(e) => setEditing({ ...editing, stock: Number(e.target.value) })} className="input" />
                {errors.stock ? <p className="mt-1 text-[11px] text-red-600">{errors.stock}</p> : null}
              </label>
              <label>
                <span className="label">ইউনিট</span>
                <select value={editing.unit} onChange={(e) => setEditing({ ...editing, unit: e.target.value })} className="input">
                  {["কেজি", "গ্রাম", "আঁটি", "ডজন", "পিস", "লিটার", "প্যাকেট", "বক্স"].map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </label>

              <label className="sm:col-span-2">
                <span className="label">ছবি</span>
                <div className="flex gap-2">
                  <input
                    value={editing.image}
                    onChange={(e) => setEditing({ ...editing, image: e.target.value })}
                    className="input font-mono text-[11.5px]"
                    placeholder="Unsplash ছবির URL অথবা https://…"
                  />
                  <label className="btn-ghost btn-sm shrink-0 cursor-pointer">
                    {uploading ? <Spinner /> : <ImagePlus className="h-4 w-4" />}
                    <span className="hidden sm:inline">আপলোড</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadImage(file);
                      }}
                    />
                  </label>
                </div>
                {editing.image ? (
                  <div className="relative mt-2 h-20 w-28 overflow-hidden rounded-lg bg-ink-800">
                    <Image src={editing.image} alt="" fill sizes="112px" className="object-cover" />
                  </div>
                ) : null}
              </label>

              <label className="sm:col-span-2">
                <span className="label">সেলার / খামার নির্বাচন (অ্যাসাইন)</span>
                <select
                  value={assignmentValue(editing)}
                  onChange={(e) => onAssignmentChange(e.target.value)}
                  className="input"
                >
                  <option value="">নিজস্ব / বিশ্বাস এগ্রো (কোনো নির্দিষ্ট সেলার নয়)</option>
                  {sellers.length ? (
                    <optgroup label="সেলার (সেলার ড্যাশবোর্ডেও যুক্ত হবে)">
                      {sellers.map((s) => (
                        <option key={s.id} value={`seller:${s.id}`}>
                          {s.name_bn}
                          {s.status !== "approved" ? ` (${s.status})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  {standaloneFarms.length ? (
                    <optgroup label="অন্যান্য খামার">
                      {standaloneFarms.map((f) => (
                        <option key={f.id} value={`farm:${f.id}`}>
                          {f.name_bn}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                <p className="mt-1 text-[10.5px] text-sand-100/55">
                  কোনো সেলার নির্বাচন করলে এই পণ্যটি সেই সেলারের ড্যাশবোর্ডেও যোগ হবে — তিনি নিজে এডিট, স্টক আপডেট ও ডিলিট করতে পারবেন।
                </p>
                {errors.seller_id ? <p className="mt-1 text-[11px] text-red-600">{errors.seller_id}</p> : null}
                {errors.farm_id ? <p className="mt-1 text-[11px] text-red-600">{errors.farm_id}</p> : null}
              </label>

              <label>
                <span className="label">খামার / সোর্স (প্রদর্শিত নাম)</span>
                <input
                  value={editing.farm_source_bn}
                  onChange={(e) => setEditing({ ...editing, farm_source_bn: e.target.value })}
                  className="input"
                  placeholder="ফয়সাল এগ্রো"
                />
              </label>
              <label>
                <span className="label">তোলার তারিখ</span>
                <input type="date" value={editing.harvest_date ?? ""} onChange={(e) => setEditing({ ...editing, harvest_date: e.target.value })} className="input" />
              </label>
              <label>
                <span className="label">ব্যাজ</span>
                <input value={editing.badge_bn} onChange={(e) => setEditing({ ...editing, badge_bn: e.target.value })} className="input" placeholder="তাজা / অর্গানিক" />
              </label>
              <label className="sm:col-span-2">
                <span className="label">বিবরণ</span>
                <textarea rows={3} value={editing.description_bn} onChange={(e) => setEditing({ ...editing, description_bn: e.target.value })} className="input resize-none" />
              </label>

              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editing.is_featured} onChange={(e) => setEditing({ ...editing, is_featured: e.target.checked })} className="h-4 w-4 rounded border-white/20 bg-ink-800 accent-leaf-500" />
                <span className="text-[12.5px] text-sand-100/70">হোমপেজে ফিচার করুন</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editing.is_active} onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })} className="h-4 w-4 rounded border-white/20 bg-ink-800 accent-leaf-500" />
                <span className="text-[12.5px] text-sand-100/70">সক্রিয় (সাইটে দেখাবে)</span>
              </label>

              {isPreorderMode ? (
                <div className="sm:col-span-2 rounded-xl border border-[#c2410c]/25 bg-[#fceee6]/50 p-3">
                  <p className="text-[12.5px] font-semibold text-[#9a3412]">
                    প্রি-অর্ডার তথ্য (শুধু প্রি-অর্ডার সেকশনে দেখাবে)
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label>
                      <span className="label">প্রি-অর্ডার নোট (ঐচ্ছিক)</span>
                      <input
                        value={editing.preorder_note_bn}
                        onChange={(e) => setEditing({ ...editing, preorder_note_bn: e.target.value })}
                        className="input"
                        placeholder="আগামী শুক্রবার ডেলিভারি"
                      />
                    </label>
                    <label>
                      <span className="label">সম্ভাব্য পাওয়া যাবে (তারিখ)</span>
                      <input
                        type="date"
                        value={editing.preorder_available_from}
                        onChange={(e) => setEditing({ ...editing, preorder_available_from: e.target.value })}
                        className="input"
                      />
                    </label>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="mt-5 flex gap-2">
              <button type="submit" disabled={saving} className="btn-primary flex-1">
                {saving ? <Spinner /> : null}
                সংরক্ষণ করুন
              </button>
              <button type="button" onClick={() => setEditing(null)} className="btn-ghost">বাতিল</button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
