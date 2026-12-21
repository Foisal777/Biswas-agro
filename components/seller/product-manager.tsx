"use client";

import { useState } from "react";
import Image from "next/image";
import { Leaf, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { useToast } from "@/lib/toast";
import { money, toBn } from "@/lib/format";
import type { Product } from "@/lib/types";
import type { SellerFarmRow } from "@/lib/seller-farm";
import { PhotoGalleryField } from "@/components/seller/photo-gallery-field";

type Category = { id: string; name_bn: string };
type Row = Product & {
  approval_status?: string;
  approval_note?: string | null;
  farm_id?: string | null;
  weight_grams?: number | null;
};

const UNIT_OPTIONS = [
  { bn: "কেজি", en: "kg" },
  { bn: "গ্রাম", en: "g" },
  { bn: "৫০০ গ্রাম", en: "500g" },
  { bn: "লিটার", en: "litre" },
  { bn: "ডজন", en: "dozen" },
  { bn: "হালি", en: "4 pcs" },
  { bn: "পিস", en: "pcs" },
  { bn: "প্যাকেট", en: "pack" },
  { bn: "বস্তা", en: "sack" },
  { bn: "জার", en: "jar" },
  { bn: "বোতল", en: "bottle" },
];

const empty = {
  slug: "",
  category_id: "",
  farm_id: "",
  farm_source_bn: "",
  harvest_date: "",
  badge_bn: "",
  name_bn: "",
  name_en: "",
  description_bn: "",
  unit: "কেজি",
  unit_en: "kg",
  price: "",
  compare_price: "",
  stock: "",
  weight_grams: "",
  /** photo gallery from the device — [0] is the cover (products.image) */
  images: [] as string[],
  is_active: true,
  is_preorder: false,
  preorder_note_bn: "",
  preorder_available_from: "",
};

/* ==========================================================================
   SellerProductManager — full admin field parity for sellers, scoped to
   the seller's own products and farms.
   ========================================================================== */

export function SellerProductManager({
  initial,
  categories,
  farms = [],
  defaultFarmId = null,
  sellerName = "",
  canAdd,
}: {
  initial: Row[];
  categories: Category[];
  farms?: SellerFarmRow[];
  defaultFarmId?: string | null;
  sellerName?: string;
  canAdd: boolean;
}) {
  const { success, error: errorToast } = useToast();
  const [rows, setRows] = useState<Row[]>(initial);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [form, setForm] = useState({ ...empty });
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openNew = () => {
    const firstFarm = farms.find((f) => f.id === defaultFarmId) ?? farms[0];
    setEditing(null);
    setForm({
      ...empty,
      category_id: categories[0]?.id ?? "",
      farm_id: firstFarm?.id ?? "",
      farm_source_bn: firstFarm?.name_bn ?? sellerName,
    });
    setOpen(true);
  };

  const openEdit = (row: Row) => {
    const matchedFarm = farms.find((f) => f.id === row.farm_id);
    setEditing(row);
    setForm({
      slug: row.slug ?? "",
      category_id: row.category_id ?? "",
      farm_id: row.farm_id ?? "",
      farm_source_bn: row.farm_source_bn ?? matchedFarm?.name_bn ?? sellerName,
      harvest_date: row.harvest_date ? String(row.harvest_date).slice(0, 10) : "",
      badge_bn: row.badge_bn ?? "",
      name_bn: row.name_bn ?? "",
      name_en: row.name_en ?? "",
      description_bn: row.description_bn ?? "",
      unit: row.unit ?? "কেজি",
      unit_en: row.unit_en ?? "kg",
      price: String(row.price ?? ""),
      compare_price: row.compare_price ? String(row.compare_price) : "",
      stock: String(row.stock ?? 0),
      weight_grams: row.weight_grams ? String(row.weight_grams) : "",
      images: Array.from(new Set([row.image, ...(row.images ?? [])].filter(Boolean) as string[])),
      is_active: row.is_active !== false,
      is_preorder: Boolean(row.is_preorder),
      preorder_note_bn: row.preorder_note_bn ?? "",
      preorder_available_from: row.preorder_available_from ? String(row.preorder_available_from).slice(0, 10) : "",
    });
    setOpen(true);
  };

  const onFarmChange = (nextFarmId: string) => {
    const picked = farms.find((f) => f.id === nextFarmId);
    const prevFarm = farms.find((f) => f.id === form.farm_id);
    const canAutoFill =
      !form.farm_source_bn || form.farm_source_bn === prevFarm?.name_bn || form.farm_source_bn === sellerName;
    setForm({
      ...form,
      farm_id: nextFarmId,
      farm_source_bn: canAutoFill ? (picked?.name_bn ?? sellerName) : form.farm_source_bn,
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        slug: form.slug.trim() || undefined,
        farm_id: form.farm_id || null,
        farm_source_bn: form.farm_source_bn.trim(),
        harvest_date: form.harvest_date || "",
        badge_bn: form.badge_bn.trim(),
        price: Number(form.price),
        compare_price: form.compare_price ? Number(form.compare_price) : null,
        stock: Number(form.stock || 0),
        weight_grams: form.weight_grams ? Number(form.weight_grams) : null,
        image: form.images[0] ?? "",
        images: form.images,
        is_active: form.is_active,
        is_preorder: form.is_preorder,
        preorder_note_bn: form.preorder_note_bn,
        preorder_available_from: form.preorder_available_from,
      };

      const res = await fetch("/api/sellers/products", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(editing ? { ...payload, id: editing.id } : payload),
      });
      const json = await res.json();

      if (!res.ok || !json?.ok) {
        errorToast("সেভ হয়নি", json?.message ?? json?.error);
        return;
      }

      const saved = json.data.product ?? json.data;
      setRows((prev) =>
        editing ? prev.map((r) => (r.id === editing.id ? { ...r, ...saved } : r)) : [saved, ...prev]
      );
      const live = saved?.approval_status === "approved";
      success(
        editing ? "পণ্য আপডেট হয়েছে" : "পণ্য যোগ হয়েছে",
        live ? "এখনই আপনার স্টোর ও মেইন সাইটে দেখা যাচ্ছে" : "অ্যাডমিন অনুমোদনের অপেক্ষায়"
      );
      setOpen(false);
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (row: Row) => {
    setBusyId(row.id);
    try {
      const res = await fetch("/api/sellers/products", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: row.id }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        errorToast("মুছা যায়নি", json?.message ?? json?.error);
        return;
      }
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setConfirmDeleteId(null);
      success("পণ্য মুছে ফেলা হয়েছে");
    } finally {
      setBusyId(null);
    }
  };

  const toggleActive = async (row: Row) => {
    setBusyId(row.id);
    try {
      const res = await fetch("/api/sellers/products", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: row.id, is_active: !row.is_active }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, ...json.data } : r)));
      }
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = rows.filter((r) => r.approval_status === "pending").length;

  return (
    <div>
      {/* Live count: updates the moment a product is added or deleted. */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-[11.5px] text-sand-100/70">
          {toBn(rows.length)}টি পণ্য{pendingCount ? ` · ${toBn(pendingCount)}টি যাচাইয়ের অপেক্ষায়` : ""}
        </p>
        {canAdd && (
          <button type="button" onClick={openNew} className="btn-primary btn-sm">
            <Plus className="h-3.5 w-3.5" /> নতুন পণ্য
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="card border-dashed p-8 text-center">
          <p className="text-[13px] text-sand-100/70">এখনো কোনো পণ্য যোগ করা হয়নি</p>
          {canAdd && (
            <button type="button" onClick={openNew} className="btn-ghost btn-sm mt-3">
              প্রথম পণ্য যোগ করুন
            </button>
          )}
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => {
            const farmLabel = farms.find((f) => f.id === row.farm_id)?.name_bn ?? row.farm_source_bn;
            return (
              <li key={row.id} className="card flex items-center gap-3 p-3">
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-800">
                  {row.image || row.images?.[0] ? (
                    <Image
                      src={row.image ?? row.images![0]}
                      alt=""
                      fill
                      sizes="56px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="grid h-full place-items-center text-neu-accent/70">
                      <Leaf className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-[13px] font-semibold text-neu-ink">{row.name_bn}</p>
                    {row.badge_bn && (
                      <span className="shrink-0 rounded-full bg-neu-accent-soft px-1.5 py-0.5 text-[9.5px] font-semibold text-neu-accent-strong">
                        {row.badge_bn}
                      </span>
                    )}
                    {row.is_preorder && (
                      <span className="shrink-0 rounded-full bg-[#fceee6] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#c2410c]">
                        প্রি-অর্ডার
                      </span>
                    )}
                    {row.approval_status === "pending" && (
                      <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-600">
                        যাচাই
                      </span>
                    )}
                    {row.approval_status === "rejected" && (
                      <span className="shrink-0 rounded-full bg-red-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-red-600">
                        বাতিল
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-sand-100/60">
                    {money(Number(row.price), true)} / {row.unit} · স্টক {toBn(row.stock)}
                    {farmLabel ? ` · ${farmLabel}` : ""}
                    {row.is_active ? "" : " · নিষ্ক্রিয়"}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => toggleActive(row)}
                    disabled={busyId === row.id}
                    className="rounded-lg px-2 py-1 text-[10.5px] text-sand-100/70 hover:bg-black/5 disabled:opacity-40"
                  >
                    {row.is_active ? "লুকান" : "দেখান"}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(row)}
                    className="rounded-lg p-1.5 text-sand-100/70 hover:bg-black/5"
                    aria-label="এডিট"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {confirmDeleteId === row.id ? (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-red-400/40 bg-red-50 px-1.5 py-0.5">
                      <button
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => remove(row)}
                        className="text-[10.5px] font-semibold text-red-600 hover:underline disabled:opacity-50"
                      >
                        {busyId === row.id ? "মুছছে…" : "নিশ্চিত"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-[10.5px] text-sand-100/70"
                      >
                        না
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(row.id)}
                      disabled={busyId === row.id}
                      className="rounded-lg p-1.5 text-red-500/80 hover:bg-red-50 disabled:opacity-40"
                      aria-label="মুছুন"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-ink-950/80 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setOpen(false)}
        >
          <form
            onSubmit={save}
            onClick={(e) => e.stopPropagation()}
            className="card my-6 w-full max-w-xl p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-neu-ink">{editing ? "পণ্য এডিট" : "নতুন পণ্য"}</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="বন্ধ">
                <X className="h-4 w-4 text-sand-100/70" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">বাংলা নাম *</label>
                <input
                  required
                  value={form.name_bn}
                  onChange={(e) => setForm({ ...form, name_bn: e.target.value })}
                  className="input"
                  placeholder="সুন্দরবন মধু"
                />
              </div>
              <div>
                <label className="label">English name *</label>
                <input
                  required
                  value={form.name_en}
                  onChange={(e) => setForm({ ...form, name_en: e.target.value })}
                  className="input"
                  placeholder="Sundarbans Honey"
                />
              </div>
              <div>
                <label className="label">Slug (URL — খালি রাখলে অটো)</label>
                <input
                  value={form.slug}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
                    })
                  }
                  className="input font-mono text-xs"
                  placeholder="sundarbans-honey"
                />
              </div>
              <div>
                <label className="label">ক্যাটাগরি *</label>
                <select
                  value={form.category_id}
                  onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  className="input"
                  required
                >
                  <option value="">নির্বাচন করুন</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name_bn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">খামার নির্বাচন</label>
                <select
                  value={form.farm_id}
                  onChange={(e) => onFarmChange(e.target.value)}
                  className="input"
                >
                  <option value="">সাধারণ / আলাদা খামার নয়</option>
                  {farms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name_bn} ({f.district}){f.is_active ? "" : " — যাচাই চলছে"}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">খামার / সোর্স (প্রদর্শিত নাম)</label>
                <input
                  value={form.farm_source_bn}
                  onChange={(e) => setForm({ ...form, farm_source_bn: e.target.value })}
                  className="input"
                  placeholder={sellerName || "যেমন: ফয়সাল এগ্রো"}
                />
              </div>
              <div>
                <label className="label">দাম (৳) *</label>
                <input
                  required
                  type="number"
                  min="1"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="label">আগের দাম (ঐচ্ছিক)</label>
                <input
                  type="number"
                  min="0"
                  value={form.compare_price}
                  onChange={(e) => setForm({ ...form, compare_price: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="label">একক (বাংলা)</label>
                <input
                  list="seller-unit-bn-list"
                  value={form.unit}
                  onChange={(e) => {
                    const bn = e.target.value;
                    const hit = UNIT_OPTIONS.find((u) => u.bn === bn);
                    setForm({ ...form, unit: bn, unit_en: hit ? hit.en : form.unit_en });
                  }}
                  className="input"
                  placeholder="কেজি / ডজন / লিটার"
                />
                <datalist id="seller-unit-bn-list">
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u.bn} value={u.bn} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="label">একক (ইংরেজি)</label>
                <input
                  value={form.unit_en}
                  onChange={(e) => setForm({ ...form, unit_en: e.target.value })}
                  className="input"
                  placeholder="kg / dozen / litre"
                />
              </div>
              <div>
                <label className="label">স্টক *</label>
                <input
                  required
                  type="number"
                  min="0"
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="label">ওজন (গ্রাম, ঐচ্ছিক)</label>
                <input
                  type="number"
                  min="0"
                  value={form.weight_grams}
                  onChange={(e) => setForm({ ...form, weight_grams: e.target.value })}
                  className="input"
                  placeholder="1000"
                />
              </div>
              <div>
                <label className="label">তোলার তারিখ</label>
                <input
                  type="date"
                  value={form.harvest_date}
                  onChange={(e) => setForm({ ...form, harvest_date: e.target.value })}
                  className="input"
                />
              </div>
              <div>
                <label className="label">ব্যাজ (যেমন: Organic)</label>
                <input
                  maxLength={28}
                  value={form.badge_bn}
                  onChange={(e) => setForm({ ...form, badge_bn: e.target.value })}
                  className="input"
                  placeholder="Organic / তাজা"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">পণ্যের ছবি</label>
              </div>
              <PhotoGalleryField
                value={form.images}
                onChange={(images) => setForm({ ...form, images })}
              />
              <div className="sm:col-span-2">
                <label className="label">বিবরণ</label>
                <textarea
                  rows={3}
                  value={form.description_bn}
                  onChange={(e) => setForm({ ...form, description_bn: e.target.value })}
                  className="input"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-[12px] text-neu-ink">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                    className="h-4 w-4 rounded accent-[#15803d]"
                  />
                  সক্রিয় (সাইটে দেখাবে)
                </label>
              </div>
              <div className="sm:col-span-2 space-y-2 rounded-xl border border-neu-line bg-neu-surface-2/60 p-3">
                <label className="flex items-center gap-2 text-[12px] font-semibold text-neu-ink">
                  <input
                    type="checkbox"
                    checked={form.is_preorder}
                    onChange={(e) => setForm({ ...form, is_preorder: e.target.checked })}
                    className="h-4 w-4 accent-[#c2410c]"
                  />
                  প্রি-অর্ডার পণ্য (আগে থেকে বুকিং নেওয়া যাবে)
                </label>
                {form.is_preorder && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="label">কবে পাওয়া যাবে</label>
                      <input
                        type="date"
                        value={form.preorder_available_from}
                        onChange={(e) => setForm({ ...form, preorder_available_from: e.target.value })}
                        className="input"
                      />
                    </div>
                    <div>
                      <label className="label">প্রি-অর্ডার নোট</label>
                      <input
                        value={form.preorder_note_bn}
                        onChange={(e) => setForm({ ...form, preorder_note_bn: e.target.value })}
                        className="input"
                        placeholder="১৫ জুনের পর সংগ্রহ শুরু"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm">
                বাতিল
              </button>
              <button type="submit" disabled={saving} className="btn-primary btn-sm">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                সেভ করুন
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
