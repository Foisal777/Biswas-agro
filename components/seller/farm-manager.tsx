"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MapPin, Pencil, Phone, Plus, Tractor, X } from "lucide-react";
import { ImageField } from "@/components/admin/image-field";
import { divisions as DIVISION_MAP, divisionNames } from "@/lib/bd-locations";
import { toBn } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { FarmType } from "@/lib/types";
import type { SellerFarmRow } from "@/lib/seller-farm";

const FARM_TYPES: { id: FarmType; label: string }[] = [
  { id: "vegetables", label: "শাকসবজি" },
  { id: "fruits", label: "ফল" },
  { id: "dairy", label: "দুগ্ধ" },
  { id: "poultry", label: "মুরগি ও ডিম" },
  { id: "fish", label: "মাছ" },
];

const TYPE_LABEL = Object.fromEntries(FARM_TYPES.map((t) => [t.id, t.label])) as Record<FarmType, string>;

type Draft = {
  id?: string;
  name_bn: string;
  name_en: string;
  type: FarmType;
  owner_name_bn: string;
  owner_phone: string;
  division: string;
  district: string;
  upazila: string;
  address_bn: string;
  description_bn: string;
  established_year: string;
  cover: string;
};

export function SellerFarmManager({
  initial,
  defaultOwnerName,
  defaultPhone,
  defaultDivision,
  defaultDistrict,
  approved,
}: {
  initial: SellerFarmRow[];
  defaultOwnerName: string;
  defaultPhone: string;
  defaultDivision: string;
  defaultDistrict: string;
  approved: boolean;
}) {
  const router = useRouter();
  const { success, error: errorToast } = useToast();
  const [farms, setFarms] = useState<SellerFarmRow[]>(initial);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft());
  const [saving, setSaving] = useState(false);

  function emptyDraft(): Draft {
    const div = defaultDivision && DIVISION_MAP[defaultDivision] ? defaultDivision : "ঢাকা";
    const distList = Object.keys(DIVISION_MAP[div] ?? {});
    const dist = defaultDistrict && distList.includes(defaultDistrict) ? defaultDistrict : distList[0] ?? "ঢাকা";
    return {
      name_bn: "",
      name_en: "",
      type: "vegetables",
      owner_name_bn: defaultOwnerName,
      owner_phone: defaultPhone,
      division: div,
      district: dist,
      upazila: "",
      address_bn: "",
      description_bn: "",
      established_year: "",
      cover: "",
    };
  }

  function openCreate() {
    setDraft(emptyDraft());
    setOpen(true);
  }

  function openEdit(f: SellerFarmRow) {
    const div = f.division && DIVISION_MAP[f.division] ? f.division : "ঢাকা";
    setDraft({
      id: f.id,
      name_bn: f.name_bn,
      name_en: f.name_en ?? "",
      type: f.type,
      owner_name_bn: f.owner_name_bn ?? defaultOwnerName,
      owner_phone: f.owner_phone ?? defaultPhone,
      division: div,
      district: f.district,
      upazila: f.upazila ?? "",
      address_bn: f.address_bn ?? "",
      description_bn: f.description_bn ?? "",
      established_year: f.established_year ? String(f.established_year) : "",
      cover: f.cover ?? "",
    });
    setOpen(true);
  }

  const districts = Object.keys(DIVISION_MAP[draft.division] ?? {});

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/sellers/farms", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: draft.id,
          name_bn: draft.name_bn,
          name_en: draft.name_en,
          type: draft.type,
          owner_name_bn: draft.owner_name_bn,
          owner_phone: draft.owner_phone,
          division: draft.division,
          district: draft.district,
          upazila: draft.upazila,
          address_bn: draft.address_bn,
          description_bn: draft.description_bn,
          established_year: draft.established_year ? Number(draft.established_year) : null,
          cover: draft.cover,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        errorToast("সংরক্ষণ হয়নি", json?.message ?? json?.error);
        return;
      }
      const saved = json.data as SellerFarmRow;
      setFarms((prev) => (draft.id ? prev.map((f) => (f.id === saved.id ? saved : f)) : [...prev, saved]));
      setOpen(false);
      success(
        draft.id ? "খামারের তথ্য আপডেট হয়েছে" : "নতুন খামারের আবেদন জমা হয়েছে",
        draft.id ? undefined : "অ্যাডমিন যাচাই করে সক্রিয় করবেন"
      );
      router.refresh();
    } catch {
      errorToast("নেটওয়ার্ক সমস্যা");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-mint/20 bg-leaf-900/20 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[12.5px] font-bold text-neu-ink">আপনার খামারসমূহ ({toBn(farms.length)})</p>
          <p className="mt-0.5 text-[10.5px] text-sand-100/65">
            একাধিক খামার নিবন্ধনের আবেদন করুন — পণ্য যোগের সময় খামার বেছে নিতে পারবেন।
          </p>
        </div>
      </div>

      {farms.length === 0 ? (
        <p className="mt-3 text-[11px] leading-relaxed text-sand-100/70">
          অনুমোদিত হলে আপনার খামার স্বয়ংক্রিয়ভাবে &ldquo;আমাদের খামার&rdquo;-এ যুক্ত হবে।
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {farms.map((f) => (
            <li key={f.id} className="rounded-lg border border-neu-line bg-white/70 p-2.5">
              <div className="flex items-start gap-2.5">
                {f.cover ? (
                  <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-ink-800">
                    <Image src={f.cover} alt="" fill sizes="40px" className="object-cover" />
                  </div>
                ) : (
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-neu-accent-soft text-neu-accent">
                    <Tractor className="h-4 w-4" aria-hidden />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-[12px] font-semibold text-neu-ink">{f.name_bn}</p>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ${
                        f.is_active
                          ? "bg-leaf-500/15 text-leaf-700"
                          : "bg-amber-500/15 text-amber-700"
                      }`}
                    >
                      {f.is_active ? "সক্রিয়" : "যাচাই চলছে"}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-sand-100/65">
                    {TYPE_LABEL[f.type] ?? f.type} · {f.owner_name_bn || defaultOwnerName}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-[10px] text-sand-100/60">
                    <MapPin className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate">{[f.upazila, f.district].filter(Boolean).join(", ")}</span>
                  </p>
                  {f.owner_phone ? (
                    <p className="flex items-center gap-1 text-[10px] text-sand-100/60">
                      <Phone className="h-2.5 w-2.5 shrink-0" /> {f.owner_phone}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {approved ? (
                  <button
                    type="button"
                    onClick={() => openEdit(f)}
                    className="btn-ghost btn-sm text-[10.5px]"
                  >
                    <Pencil className="h-3 w-3" /> এডিট
                  </button>
                ) : null}
                {f.is_active ? (
                  <Link href={`/live/farms/${f.slug}`} className="btn-ghost btn-sm text-[10.5px]">
                    লাইভ পৃষ্ঠা →
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 grid gap-1.5">
        {approved ? (
          <button type="button" onClick={openCreate} className="btn-ghost btn-sm w-full">
            <Plus className="h-3.5 w-3.5" /> আরেকটি খামার যোগ করুন
          </button>
        ) : null}
        <Link href="/farm" className="btn-ghost btn-sm w-full">
          &ldquo;আমাদের খামার&rdquo; পৃষ্ঠায় দেখুন →
        </Link>
        <Link href="/seller/cameras" className="btn-primary btn-sm w-full">
          লাইভ ক্যামেরা রিকোয়েস্ট
        </Link>
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-ink-950/80 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setOpen(false)}
        >
          <form
            onSubmit={save}
            onClick={(e) => e.stopPropagation()}
            className="card my-6 w-full max-w-lg p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-neu-ink">
                {draft.id ? "খামারের তথ্য সম্পাদনা" : "নতুন খামার নিবন্ধনের আবেদন"}
              </h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="বন্ধ">
                <X className="h-4 w-4 text-sand-100/70" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="label">খামারের নাম (বাংলা) *</label>
                <input
                  required
                  value={draft.name_bn}
                  onChange={(e) => setDraft({ ...draft, name_bn: e.target.value })}
                  className="input"
                  placeholder="যেমন: পদ্মা ডেইরি খামার"
                />
              </div>

              <div>
                <label className="label">ইংরেজি নাম (ঐচ্ছিক)</label>
                <input
                  value={draft.name_en}
                  onChange={(e) => setDraft({ ...draft, name_en: e.target.value })}
                  className="input"
                  placeholder="Padma Dairy Farm"
                />
              </div>

              <div>
                <label className="label">ধরন *</label>
                <select
                  value={draft.type}
                  onChange={(e) => setDraft({ ...draft, type: e.target.value as FarmType })}
                  className="input"
                >
                  {FARM_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label">খামারি / মালিকের নাম *</label>
                <input
                  required
                  value={draft.owner_name_bn}
                  onChange={(e) => setDraft({ ...draft, owner_name_bn: e.target.value })}
                  className="input"
                />
              </div>

              <div>
                <label className="label">মোবাইল নম্বর *</label>
                <input
                  required
                  inputMode="tel"
                  value={draft.owner_phone}
                  onChange={(e) => setDraft({ ...draft, owner_phone: e.target.value })}
                  className="input"
                  placeholder="017XXXXXXXX"
                />
              </div>

              <div>
                <label className="label">বিভাগ *</label>
                <select
                  value={draft.division}
                  onChange={(e) => {
                    const next = e.target.value;
                    const first = Object.keys(DIVISION_MAP[next] ?? {})[0] ?? draft.district;
                    setDraft({ ...draft, division: next, district: first });
                  }}
                  className="input"
                >
                  {divisionNames.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label">জেলা *</label>
                <select
                  value={draft.district}
                  onChange={(e) => setDraft({ ...draft, district: e.target.value })}
                  className="input"
                >
                  {districts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label">উপজেলা / থানা</label>
                <input
                  value={draft.upazila}
                  onChange={(e) => setDraft({ ...draft, upazila: e.target.value })}
                  className="input"
                  placeholder="যেমন: সাভার"
                />
              </div>

              <div>
                <label className="label">প্রতিষ্ঠা সাল</label>
                <input
                  type="number"
                  min="1900"
                  max="2100"
                  inputMode="numeric"
                  value={draft.established_year}
                  onChange={(e) => setDraft({ ...draft, established_year: e.target.value })}
                  className="input"
                  placeholder="2021"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="label">ঠিকানা *</label>
                <textarea
                  required
                  rows={2}
                  value={draft.address_bn}
                  onChange={(e) => setDraft({ ...draft, address_bn: e.target.value })}
                  className="input"
                  placeholder="গ্রাম, পোস্ট অফিস, উপজেলা, জেলা"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="label">খামারের বিবরণ</label>
                <textarea
                  rows={2}
                  value={draft.description_bn}
                  onChange={(e) => setDraft({ ...draft, description_bn: e.target.value })}
                  className="input"
                  placeholder="খামারের উৎপাদন ও বিশেষত্ব"
                />
              </div>

              <div className="sm:col-span-2">
                <ImageField
                  value={draft.cover}
                  onChange={(url) => setDraft({ ...draft, cover: url })}
                  label="খামারের কভার ছবি (ঐচ্ছিক)"
                  bucket="product-images"
                  endpoint="/api/upload"
                  allowUrl={false}
                  ratio="wide"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="btn-ghost btn-sm">
                বাতিল
              </button>
              <button type="submit" disabled={saving} className="btn-primary btn-sm">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {draft.id ? "পরিবর্তন সেভ করুন" : "আবেদন জমা দিন"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
