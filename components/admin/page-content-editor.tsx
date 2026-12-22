"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import { useToast } from "@/lib/toast";
import { adminHref } from "@/lib/paths";
import { Spinner } from "@/components/ui";
import { ImageField } from "@/components/admin/image-field";
import { useAdminAccess } from "@/components/admin/admin-access-context";
import { PageIcon } from "@/components/shared/page-icon";
import {
  PAGE_ICON_OPTIONS,
  type AboutPageContent,
  type EditablePageSlug,
  type FarmPageContent,
  type PageIconKey,
} from "@/lib/page-content-model";

type EditorRecord<T> = {
  content: T;
  updatedAt: string | null;
  isDefault: boolean;
};

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const next = index + dir;
  if (next < 0 || next >= list.length) return list;
  const copy = list.slice();
  [copy[index], copy[next]] = [copy[next], copy[index]];
  return copy;
}

function SectionCard({
  title,
  description,
  enabled,
  onToggle,
  children,
}: {
  title: string;
  description?: string;
  enabled?: boolean;
  onToggle?: (next: boolean) => void;
  children: ReactNode;
}) {
  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] pb-3">
        <div>
          <h2 className="text-[14.5px] font-bold">{title}</h2>
          {description ? <p className="mt-0.5 text-[11.5px] text-sand-100/60">{description}</p> : null}
        </div>
        {typeof enabled === "boolean" && onToggle ? (
          <button
            type="button"
            onClick={() => onToggle(!enabled)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              enabled
                ? "bg-leaf-600/20 text-leaf-200 ring-1 ring-leaf-500/30"
                : "bg-white/[0.06] text-sand-100/60 ring-1 ring-white/10"
            }`}
          >
            {enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {enabled ? "দৃশ্যমান" : "লুকানো"}
          </button>
        ) : null}
      </div>
      <div className={enabled === false ? "opacity-55" : ""}>{children}</div>
    </section>
  );
}

function ItemActions({
  index,
  length,
  onMove,
  onDelete,
  label,
}: {
  index: number;
  length: number;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => onMove(-1)}
        disabled={index === 0}
        className="rounded-lg p-1.5 text-sand-100/60 hover:bg-white/10 hover:text-white disabled:opacity-30"
        aria-label={`${label} উপরে নিন`}
      >
        <ArrowUp className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onMove(1)}
        disabled={index === length - 1}
        className="rounded-lg p-1.5 text-sand-100/60 hover:bg-white/10 hover:text-white disabled:opacity-30"
        aria-label={`${label} নিচে নিন`}
      >
        <ArrowDown className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/15 hover:text-red-300"
        aria-label={`${label} মুছুন`}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function IconSelect({
  value,
  onChange,
}: {
  value: PageIconKey;
  onChange: (next: PageIconKey) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-leaf-600/15 text-leaf-300">
        <PageIcon name={value} className="h-4 w-4" />
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as PageIconKey)}
        className="input flex-1"
      >
        {PAGE_ICON_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PageContentEditor({
  initialTab,
  initialFarm,
  initialAbout,
  dbReady,
}: {
  initialTab: EditablePageSlug;
  initialFarm: EditorRecord<FarmPageContent>;
  initialAbout: EditorRecord<AboutPageContent>;
  dbReady: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const { isAdmin, canDelete, openRequestModal } = useAdminAccess();

  const [tab, setTab] = useState<EditablePageSlug>(initialTab);
  const [farm, setFarm] = useState<FarmPageContent>(initialFarm.content);
  const [about, setAbout] = useState<AboutPageContent>(initialAbout.content);
  const [farmMeta, setFarmMeta] = useState({ updatedAt: initialFarm.updatedAt, isDefault: initialFarm.isDefault });
  const [aboutMeta, setAboutMeta] = useState({ updatedAt: initialAbout.updatedAt, isDefault: initialAbout.isDefault });
  const [dirty, setDirty] = useState<Record<EditablePageSlug, boolean>>({ farm: false, about: false });
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const canReset = isAdmin || canDelete;

  function patchFarm(patch: Partial<FarmPageContent>) {
    setFarm((prev) => ({ ...prev, ...patch }));
    setDirty((d) => ({ ...d, farm: true }));
  }

  function patchAbout(patch: Partial<AboutPageContent>) {
    setAbout((prev) => ({ ...prev, ...patch }));
    setDirty((d) => ({ ...d, about: true }));
  }

  function switchTab(next: EditablePageSlug) {
    setTab(next);
    setConfirmReset(false);
    router.replace(`${adminHref("pages")}?tab=${next}`, { scroll: false });
  }

  async function saveCurrent() {
    if (!dbReady) {
      toast.error("ডাটাবেস সংযুক্ত নয়");
      return;
    }
    setSaving(true);
    try {
      const payload = tab === "farm" ? farm : about;
      const res = await fetch(`/api/foisal/pages/${tab}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message ?? "সেভ করা যায়নি");
      }
      if (tab === "farm") {
        setFarm(json.data.content as FarmPageContent);
        setFarmMeta({ updatedAt: json.data.updatedAt, isDefault: false });
      } else {
        setAbout(json.data.content as AboutPageContent);
        setAboutMeta({ updatedAt: json.data.updatedAt, isDefault: false });
      }
      setDirty((d) => ({ ...d, [tab]: false }));
      toast.success(
        tab === "farm" ? "আমাদের খামার পেজ সেভ হয়েছে" : "আমাদের সম্পর্কে পেজ সেভ হয়েছে"
      );
      router.refresh();
    } catch (err) {
      toast.error("সেভ ব্যর্থ", (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function resetCurrent() {
    if (!dbReady) {
      toast.error("ডাটাবেস সংযুক্ত নয়");
      return;
    }
    if (!canReset) {
      openRequestModal({
        requestType: "delete",
        entity: "site_settings",
        entityId: tab === "farm" ? "farm_page" : "about_page",
        entityLabel: tab === "farm" ? "আমাদের খামার পেজ ডিফল্টে রিসেট" : "আমাদের সম্পর্কে পেজ ডিফল্টে রিসেট",
      });
      return;
    }

    setResetting(true);
    try {
      const res = await fetch(`/api/foisal/pages/${tab}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message ?? "রিসেট করা যায়নি");
      }
      if (tab === "farm") {
        setFarm(json.data.content as FarmPageContent);
        setFarmMeta({ updatedAt: null, isDefault: true });
      } else {
        setAbout(json.data.content as AboutPageContent);
        setAboutMeta({ updatedAt: null, isDefault: true });
      }
      setDirty((d) => ({ ...d, [tab]: false }));
      setConfirmReset(false);
      toast.success("ডিফল্ট কনটেন্টে রিসেট করা হয়েছে");
      router.refresh();
    } catch (err) {
      toast.error("রিসেট ব্যর্থ", (err as Error).message);
    } finally {
      setResetting(false);
    }
  }

  const activeMeta = tab === "farm" ? farmMeta : aboutMeta;
  const activeDirty = dirty[tab];
  const liveHref = tab === "farm" ? "/farm" : "/about";

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">খামার ও আমাদের পেজ</h1>
          <p className="mt-0.5 text-[12px] text-sand-100/60">
            /farm এবং /about পেজের প্রতিটি সেকশন, লেখা, ছবি, কার্ড, তালিকা ও বাটন যোগ, সম্পাদনা, সাজানো, লুকানো বা মুছুন
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={liveHref}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost inline-flex items-center gap-1.5"
          >
            <ExternalLink className="h-3.5 w-3.5" /> লাইভ পেজ দেখুন
          </Link>
          <button
            type="button"
            onClick={() => (confirmReset ? void resetCurrent() : setConfirmReset(true))}
            disabled={resetting || saving || !dbReady || activeMeta.isDefault}
            className={`btn-ghost inline-flex items-center gap-1.5 ${
              confirmReset ? "border-red-400/60 text-red-400 hover:bg-red-500/10" : ""
            }`}
          >
            {resetting ? <Spinner className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}
            {confirmReset ? "নিশ্চিত রিসেট" : "ডিফল্টে রিসেট"}
          </button>
          <button
            type="button"
            onClick={saveCurrent}
            disabled={saving || resetting || !dbReady}
            className="btn-primary inline-flex items-center gap-1.5"
          >
            {saving ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {activeDirty ? "পরিবর্তন সেভ করুন *" : "সেভ করুন"}
          </button>
        </div>
      </div>

      {confirmReset ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-2.5 text-[12px] text-red-200">
          <span>
            এই পেজের কাস্টম পরিবর্তন মুছে ফেলে বিল্ট-ইন ডিফল্ট কনটেন্ট ফিরিয়ে আনতে চান?
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirmReset(false)} className="btn-ghost py-1 text-[11px]">
              বাতিল
            </button>
            <button
              type="button"
              onClick={resetCurrent}
              disabled={resetting}
              className="rounded-xl bg-red-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
            >
              হ্যাঁ, রিসেট করুন
            </button>
          </div>
        </div>
      ) : null}

      {!dbReady ? (
        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-200">
          ডাটাবেস সংযুক্ত নয় — শুধু প্রিভিউ দেখা যাচ্ছে। সেভ বা রিসেট করতে Supabase কনফিগার করুন।
        </div>
      ) : null}

      {/* tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-2xl border border-white/10 bg-white/[0.03] p-1">
          <button
            type="button"
            onClick={() => switchTab("farm")}
            className={`rounded-xl px-4 py-2 text-[12.5px] font-semibold transition ${
              tab === "farm" ? "bg-leaf-600 text-white shadow" : "text-sand-100/70 hover:text-white"
            }`}
          >
            আমাদের খামার (/farm){dirty.farm ? " •" : ""}
          </button>
          <button
            type="button"
            onClick={() => switchTab("about")}
            className={`rounded-xl px-4 py-2 text-[12.5px] font-semibold transition ${
              tab === "about" ? "bg-leaf-600 text-white shadow" : "text-sand-100/70 hover:text-white"
            }`}
          >
            আমাদের সম্পর্কে (/about){dirty.about ? " •" : ""}
          </button>
        </div>
        <p className="text-[11px] text-sand-100/50">
          {activeMeta.isDefault
            ? "বর্তমানে ডিফল্ট কনটেন্ট চলছে"
            : activeMeta.updatedAt
              ? `সর্বশেষ আপডেট: ${new Date(activeMeta.updatedAt).toLocaleString("bn-BD")}`
              : "কাস্টম কনটেন্ট সক্রিয়"}
        </p>
      </div>

      {tab === "farm" ? (
        <div className="space-y-4">
          {/* SEO */}
          <SectionCard title="SEO তথ্য" description="গুগল সার্চ ও সোশ্যাল শেয়ার প্রিভিউ">
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="label">SEO শিরোনাম</span>
                <input
                  value={farm.seo_title}
                  onChange={(e) => patchFarm({ seo_title: e.target.value })}
                  className="input"
                />
              </label>
              <label>
                <span className="label">SEO বিবরণ</span>
                <input
                  value={farm.seo_description}
                  onChange={(e) => patchFarm({ seo_description: e.target.value })}
                  className="input"
                />
              </label>
            </div>
          </SectionCard>

          {/* Hero */}
          <SectionCard
            title="হিরো সেকশন"
            description="পেজের উপরের ব্যানার, শিরোনাম ও ব্যাকগ্রাউন্ড ছবি"
            enabled={farm.hero_enabled}
            onToggle={(v) => patchFarm({ hero_enabled: v })}
          >
            <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
              <div className="space-y-3">
                <label className="block">
                  <span className="label">ব্যাজ / Eyebrow</span>
                  <input
                    value={farm.hero_eyebrow}
                    onChange={(e) => patchFarm({ hero_eyebrow: e.target.value })}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">মূল শিরোনাম</span>
                  <input
                    value={farm.hero_title}
                    onChange={(e) => patchFarm({ hero_title: e.target.value })}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">সাবটাইটেল / বিবরণ</span>
                  <textarea
                    rows={3}
                    value={farm.hero_subtitle}
                    onChange={(e) => patchFarm({ hero_subtitle: e.target.value })}
                    className="input"
                  />
                </label>
              </div>
              <ImageField
                label="ব্যাকগ্রাউন্ড ছবি"
                value={farm.hero_image}
                onChange={(url) => patchFarm({ hero_image: url })}
                bucket="cms-media"
                ratio="wide"
              />
            </div>
          </SectionCard>

          {/* Stats */}
          <SectionCard
            title="পরিসংখ্যান কার্ড"
            description="হিরোর নিচের সংখ্যাভিত্তিক কার্ডসমূহ (যেমন: ২৩০+ কৃষক পরিবার)"
            enabled={farm.stats_enabled}
            onToggle={(v) => patchFarm({ stats_enabled: v })}
          >
            <div className="space-y-2.5">
              {farm.stats.map((item, idx) => (
                <div
                  key={item.id}
                  className="grid items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 sm:grid-cols-[160px_1fr_auto]"
                >
                  <input
                    value={item.value}
                    placeholder="যেমন: ২৩০+"
                    onChange={(e) => {
                      const next = farm.stats.slice();
                      next[idx] = { ...item, value: e.target.value };
                      patchFarm({ stats: next });
                    }}
                    className="input"
                  />
                  <input
                    value={item.label}
                    placeholder="যেমন: কৃষক পরিবার"
                    onChange={(e) => {
                      const next = farm.stats.slice();
                      next[idx] = { ...item, label: e.target.value };
                      patchFarm({ stats: next });
                    }}
                    className="input"
                  />
                  <ItemActions
                    index={idx}
                    length={farm.stats.length}
                    label="কার্ড"
                    onMove={(dir) => patchFarm({ stats: moveItem(farm.stats, idx, dir) })}
                    onDelete={() => patchFarm({ stats: farm.stats.filter((_, i) => i !== idx) })}
                  />
                </div>
              ))}
              {!farm.stats.length ? (
                <p className="py-3 text-center text-[12px] text-sand-100/50">কোনো পরিসংখ্যান কার্ড নেই</p>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  patchFarm({
                    stats: [...farm.stats, { id: uid("farm-stat"), value: "", label: "" }],
                  })
                }
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> নতুন পরিসংখ্যান যোগ করুন
              </button>
            </div>
          </SectionCard>

          {/* Journey */}
          <SectionCard
            title="প্রক্রিয়া / ধাপসমূহ"
            description="তোলা থেকে আপনার রান্নাঘর পর্যন্ত টাইমলাইন ধাপগুলো"
            enabled={farm.journey_enabled}
            onToggle={(v) => patchFarm({ journey_enabled: v })}
          >
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <label>
                <span className="label">Eyebrow</span>
                <input
                  value={farm.journey_eyebrow}
                  onChange={(e) => patchFarm({ journey_eyebrow: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="label">সেকশন শিরোনাম</span>
                <input
                  value={farm.journey_title}
                  onChange={(e) => patchFarm({ journey_title: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-3">
                <span className="label">সাবটাইটেল</span>
                <input
                  value={farm.journey_subtitle}
                  onChange={(e) => patchFarm({ journey_subtitle: e.target.value })}
                  className="input"
                />
              </label>
            </div>

            <div className="space-y-3">
              {farm.journey.map((step, idx) => (
                <div
                  key={step.id}
                  className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-leaf-300">ধাপ {idx + 1}</span>
                    <ItemActions
                      index={idx}
                      length={farm.journey.length}
                      label={`ধাপ ${idx + 1}`}
                      onMove={(dir) => patchFarm({ journey: moveItem(farm.journey, idx, dir) })}
                      onDelete={() => patchFarm({ journey: farm.journey.filter((_, i) => i !== idx) })}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      value={step.time}
                      placeholder="যেমন: ভোর ৫:০০"
                      onChange={(e) => {
                        const next = farm.journey.slice();
                        next[idx] = { ...step, time: e.target.value };
                        patchFarm({ journey: next });
                      }}
                      className="input"
                    />
                    <input
                      value={step.title}
                      placeholder="শিরোনাম"
                      onChange={(e) => {
                        const next = farm.journey.slice();
                        next[idx] = { ...step, title: e.target.value };
                        patchFarm({ journey: next });
                      }}
                      className="input"
                    />
                    <IconSelect
                      value={step.icon}
                      onChange={(icon) => {
                        const next = farm.journey.slice();
                        next[idx] = { ...step, icon };
                        patchFarm({ journey: next });
                      }}
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={step.body}
                    placeholder="বিবরণ"
                    onChange={(e) => {
                      const next = farm.journey.slice();
                      next[idx] = { ...step, body: e.target.value };
                      patchFarm({ journey: next });
                    }}
                    className="input"
                  />
                </div>
              ))}
              {!farm.journey.length ? (
                <p className="py-3 text-center text-[12px] text-sand-100/50">কোনো ধাপ যোগ করা হয়নি</p>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  patchFarm({
                    journey: [
                      ...farm.journey,
                      { id: uid("journey"), time: "", title: "", body: "", icon: "sprout" },
                    ],
                  })
                }
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> নতুন ধাপ যোগ করুন
              </button>
            </div>
          </SectionCard>

          {/* Promises */}
          <SectionCard
            title="আমাদের অঙ্গীকার"
            description="প্রতিশ্রুতি / গুণমানের কার্ডসমূহ"
            enabled={farm.promises_enabled}
            onToggle={(v) => patchFarm({ promises_enabled: v })}
          >
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <label>
                <span className="label">Eyebrow</span>
                <input
                  value={farm.promises_eyebrow}
                  onChange={(e) => patchFarm({ promises_eyebrow: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="label">সেকশন শিরোনাম</span>
                <input
                  value={farm.promises_title}
                  onChange={(e) => patchFarm({ promises_title: e.target.value })}
                  className="input"
                />
              </label>
            </div>

            <div className="space-y-3">
              {farm.promises.map((item, idx) => (
                <div
                  key={item.id}
                  className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-leaf-300">অঙ্গীকার {idx + 1}</span>
                    <ItemActions
                      index={idx}
                      length={farm.promises.length}
                      label={`অঙ্গীকার ${idx + 1}`}
                      onMove={(dir) => patchFarm({ promises: moveItem(farm.promises, idx, dir) })}
                      onDelete={() => patchFarm({ promises: farm.promises.filter((_, i) => i !== idx) })}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      value={item.title}
                      placeholder="শিরোনাম"
                      onChange={(e) => {
                        const next = farm.promises.slice();
                        next[idx] = { ...item, title: e.target.value };
                        patchFarm({ promises: next });
                      }}
                      className="input"
                    />
                    <IconSelect
                      value={item.icon}
                      onChange={(icon) => {
                        const next = farm.promises.slice();
                        next[idx] = { ...item, icon };
                        patchFarm({ promises: next });
                      }}
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={item.body}
                    placeholder="বিবরণ"
                    onChange={(e) => {
                      const next = farm.promises.slice();
                      next[idx] = { ...item, body: e.target.value };
                      patchFarm({ promises: next });
                    }}
                    className="input"
                  />
                </div>
              ))}
              {!farm.promises.length ? (
                <p className="py-3 text-center text-[12px] text-sand-100/50">কোনো অঙ্গীকার নেই</p>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  patchFarm({
                    promises: [
                      ...farm.promises,
                      { id: uid("promise"), title: "", body: "", icon: "shield" },
                    ],
                  })
                }
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> নতুন অঙ্গীকার যোগ করুন
              </button>
            </div>
          </SectionCard>

          {/* Farmers section */}
          <SectionCard
            title="কৃষক পরিচিতি সেকশন"
            description="কৃষকের কার্ডগুলো সরাসরি খামার তালিকা থেকে আসে"
            enabled={farm.farmers_enabled}
            onToggle={(v) => patchFarm({ farmers_enabled: v })}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label>
                <span className="label">Eyebrow</span>
                <input
                  value={farm.farmers_eyebrow}
                  onChange={(e) => patchFarm({ farmers_eyebrow: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="label">সেকশন শিরোনাম</span>
                <input
                  value={farm.farmers_title}
                  onChange={(e) => patchFarm({ farmers_title: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-3">
                <span className="label">সাবটাইটেল</span>
                <input
                  value={farm.farmers_subtitle}
                  onChange={(e) => patchFarm({ farmers_subtitle: e.target.value })}
                  className="input"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-leaf-500/20 bg-leaf-600/10 p-3 text-[12px]">
              <span className="text-sand-100/80">
                কৃষক/খামার কার্ড যোগ, সম্পাদনা বা মুছতে খামার ম্যানেজমেন্ট ব্যবহার করুন।
              </span>
              <Link href={adminHref("farms")} className="btn-primary py-1.5 text-[11.5px]">
                খামার ও কৃষক ম্যানেজ করুন →
              </Link>
            </div>
          </SectionCard>

          {/* Certifications */}
          <SectionCard
            title="গুণমান ও সার্টিফিকেশন"
            description="বুলেট পয়েন্ট ও ব্যাজসমূহ"
            enabled={farm.cert_enabled}
            onToggle={(v) => patchFarm({ cert_enabled: v })}
          >
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <label>
                <span className="label">Eyebrow</span>
                <input
                  value={farm.cert_eyebrow}
                  onChange={(e) => patchFarm({ cert_eyebrow: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="label">শিরোনাম</span>
                <input
                  value={farm.cert_title}
                  onChange={(e) => patchFarm({ cert_title: e.target.value })}
                  className="input"
                />
              </label>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-2">
                <p className="label">বুলেট পয়েন্ট</p>
                {farm.cert_points.map((point, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={point}
                      onChange={(e) => {
                        const next = farm.cert_points.slice();
                        next[idx] = e.target.value;
                        patchFarm({ cert_points: next });
                      }}
                      className="input flex-1"
                    />
                    <ItemActions
                      index={idx}
                      length={farm.cert_points.length}
                      label="পয়েন্ট"
                      onMove={(dir) => patchFarm({ cert_points: moveItem(farm.cert_points, idx, dir) })}
                      onDelete={() =>
                        patchFarm({ cert_points: farm.cert_points.filter((_, i) => i !== idx) })
                      }
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => patchFarm({ cert_points: [...farm.cert_points, ""] })}
                  className="btn-ghost inline-flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" /> পয়েন্ট যোগ করুন
                </button>
              </div>

              <div className="space-y-2">
                <p className="label">ব্যাজসমূহ</p>
                {farm.cert_badges.map((badge, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={badge}
                      onChange={(e) => {
                        const next = farm.cert_badges.slice();
                        next[idx] = e.target.value;
                        patchFarm({ cert_badges: next });
                      }}
                      className="input flex-1"
                    />
                    <ItemActions
                      index={idx}
                      length={farm.cert_badges.length}
                      label="ব্যাজ"
                      onMove={(dir) => patchFarm({ cert_badges: moveItem(farm.cert_badges, idx, dir) })}
                      onDelete={() =>
                        patchFarm({ cert_badges: farm.cert_badges.filter((_, i) => i !== idx) })
                      }
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => patchFarm({ cert_badges: [...farm.cert_badges, ""] })}
                  className="btn-ghost inline-flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" /> ব্যাজ যোগ করুন
                </button>
              </div>
            </div>
          </SectionCard>

          {/* CTA */}
          <SectionCard
            title="নিচের কল-টু-অ্যাকশন"
            description="পেজের একদম নিচের যোগাযোগ ব্যানার"
            enabled={farm.cta_enabled}
            onToggle={(v) => patchFarm({ cta_enabled: v })}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="label">শিরোনাম</span>
                <input
                  value={farm.cta_title}
                  onChange={(e) => patchFarm({ cta_title: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="label">সাবটাইটেল</span>
                <textarea
                  rows={2}
                  value={farm.cta_subtitle}
                  onChange={(e) => patchFarm({ cta_subtitle: e.target.value })}
                  className="input"
                />
              </label>
              <label>
                <span className="label">প্রধান বাটনের লেখা</span>
                <input
                  value={farm.cta_primary_label}
                  onChange={(e) => patchFarm({ cta_primary_label: e.target.value })}
                  className="input"
                />
              </label>
              <label>
                <span className="label">প্রধান বাটনের লিংক</span>
                <input
                  value={farm.cta_primary_href}
                  placeholder="/contact"
                  onChange={(e) => patchFarm({ cta_primary_href: e.target.value })}
                  className="input"
                />
              </label>
              <label>
                <span className="label">কল বাটনের লেখা</span>
                <input
                  value={farm.cta_secondary_label}
                  onChange={(e) => patchFarm({ cta_secondary_label: e.target.value })}
                  className="input"
                />
              </label>
              <label className="flex items-center gap-2 self-end pb-2 text-[12.5px]">
                <input
                  type="checkbox"
                  checked={farm.cta_show_phone}
                  onChange={(e) => patchFarm({ cta_show_phone: e.target.checked })}
                />
                স্টোর ফোন নম্বরে কল বাটন দেখান
              </label>
            </div>
          </SectionCard>
        </div>
      ) : (
        <div className="space-y-4">
          {/* About SEO */}
          <SectionCard title="SEO তথ্য" description="গুগল সার্চ ও সোশ্যাল শেয়ার প্রিভিউ">
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="label">SEO শিরোনাম</span>
                <input
                  value={about.seo_title}
                  onChange={(e) => patchAbout({ seo_title: e.target.value })}
                  className="input"
                />
              </label>
              <label>
                <span className="label">SEO বিবরণ</span>
                <input
                  value={about.seo_description}
                  onChange={(e) => patchAbout({ seo_description: e.target.value })}
                  className="input"
                />
              </label>
            </div>
          </SectionCard>

          {/* About Hero */}
          <SectionCard
            title="হিরো সেকশন"
            description="পেজের উপরের গল্প, শিরোনাম ও ব্যাকগ্রাউন্ড ছবি"
            enabled={about.hero_enabled}
            onToggle={(v) => patchAbout({ hero_enabled: v })}
          >
            <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
              <div className="space-y-3">
                <label className="block">
                  <span className="label">ব্যাজ / Eyebrow</span>
                  <input
                    value={about.hero_eyebrow}
                    onChange={(e) => patchAbout({ hero_eyebrow: e.target.value })}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">মূল শিরোনাম</span>
                  <input
                    value={about.hero_title}
                    onChange={(e) => patchAbout({ hero_title: e.target.value })}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">গল্প / বিবরণ</span>
                  <textarea
                    rows={4}
                    value={about.hero_subtitle}
                    onChange={(e) => patchAbout({ hero_subtitle: e.target.value })}
                    className="input"
                  />
                </label>
              </div>
              <ImageField
                label="ব্যাকগ্রাউন্ড ছবি"
                value={about.hero_image}
                onChange={(url) => patchAbout({ hero_image: url })}
                bucket="cms-media"
                ratio="wide"
              />
            </div>
          </SectionCard>

          {/* About Values */}
          <SectionCard
            title="আমরা কী আলাদা করি (মূল্যবোধ)"
            description="বাম পাশের মূল্যবোধের কার্ডসমূহ"
            enabled={about.values_enabled}
            onToggle={(v) => patchAbout({ values_enabled: v })}
          >
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <label>
                <span className="label">Eyebrow</span>
                <input
                  value={about.values_eyebrow}
                  onChange={(e) => patchAbout({ values_eyebrow: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="label">সেকশন শিরোনাম</span>
                <input
                  value={about.values_title}
                  onChange={(e) => patchAbout({ values_title: e.target.value })}
                  className="input"
                />
              </label>
            </div>
            <div className="space-y-3">
              {about.values.map((item, idx) => (
                <div
                  key={item.id}
                  className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-leaf-300">কার্ড {idx + 1}</span>
                    <ItemActions
                      index={idx}
                      length={about.values.length}
                      label={`কার্ড ${idx + 1}`}
                      onMove={(dir) => patchAbout({ values: moveItem(about.values, idx, dir) })}
                      onDelete={() => patchAbout({ values: about.values.filter((_, i) => i !== idx) })}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      value={item.title}
                      placeholder="শিরোনাম"
                      onChange={(e) => {
                        const next = about.values.slice();
                        next[idx] = { ...item, title: e.target.value };
                        patchAbout({ values: next });
                      }}
                      className="input"
                    />
                    <IconSelect
                      value={item.icon}
                      onChange={(icon) => {
                        const next = about.values.slice();
                        next[idx] = { ...item, icon };
                        patchAbout({ values: next });
                      }}
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={item.body}
                    placeholder="বিবরণ"
                    onChange={(e) => {
                      const next = about.values.slice();
                      next[idx] = { ...item, body: e.target.value };
                      patchAbout({ values: next });
                    }}
                    className="input"
                  />
                </div>
              ))}
              {!about.values.length ? (
                <p className="py-3 text-center text-[12px] text-sand-100/50">কোনো কার্ড যোগ করা হয়নি</p>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  patchAbout({
                    values: [...about.values, { id: uid("val"), title: "", body: "", icon: "leaf" }],
                  })
                }
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> নতুন মূল্যবোধ যোগ করুন
              </button>
            </div>
          </SectionCard>

          {/* Side image & founder quote */}
          <SectionCard
            title="পাশের ছবি ও উক্তি"
            description="মূল্যবোধ সেকশনের ডান পাশের ছবি ও প্রতিষ্ঠাতার উক্তি"
            enabled={about.side_image_enabled}
            onToggle={(v) => patchAbout({ side_image_enabled: v })}
          >
            <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
              <ImageField
                label="ছবি"
                value={about.side_image}
                onChange={(url) => patchAbout({ side_image: url })}
                bucket="cms-media"
                ratio="square"
              />
              <div className="space-y-3">
                <label className="block">
                  <span className="label">ছবির বিবরণ (Alt Text)</span>
                  <input
                    value={about.side_image_alt}
                    onChange={(e) => patchAbout({ side_image_alt: e.target.value })}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">উক্তি</span>
                  <textarea
                    rows={3}
                    value={about.quote_text}
                    onChange={(e) => patchAbout({ quote_text: e.target.value })}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">উক্তিকারী</span>
                  <input
                    value={about.quote_author}
                    onChange={(e) => patchAbout({ quote_author: e.target.value })}
                    className="input"
                  />
                </label>
              </div>
            </div>
          </SectionCard>

          {/* Timeline */}
          <SectionCard
            title="আমাদের পথচলা (টাইমলাইন)"
            description="সালভিত্তিক যাত্রার ইতিহাস"
            enabled={about.timeline_enabled}
            onToggle={(v) => patchAbout({ timeline_enabled: v })}
          >
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <label>
                <span className="label">Eyebrow</span>
                <input
                  value={about.timeline_eyebrow}
                  onChange={(e) => patchAbout({ timeline_eyebrow: e.target.value })}
                  className="input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="label">সেকশন শিরোনাম</span>
                <input
                  value={about.timeline_title}
                  onChange={(e) => patchAbout({ timeline_title: e.target.value })}
                  className="input"
                />
              </label>
            </div>
            <div className="space-y-3">
              {about.timeline.map((item, idx) => (
                <div
                  key={item.id}
                  className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-leaf-300">মাইলফলক {idx + 1}</span>
                    <ItemActions
                      index={idx}
                      length={about.timeline.length}
                      label={`মাইলফলক ${idx + 1}`}
                      onMove={(dir) => patchAbout({ timeline: moveItem(about.timeline, idx, dir) })}
                      onDelete={() =>
                        patchAbout({ timeline: about.timeline.filter((_, i) => i !== idx) })
                      }
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[140px_1fr]">
                    <input
                      value={item.year}
                      placeholder="সাল (যেমন: ২০২৬)"
                      onChange={(e) => {
                        const next = about.timeline.slice();
                        next[idx] = { ...item, year: e.target.value };
                        patchAbout({ timeline: next });
                      }}
                      className="input"
                    />
                    <input
                      value={item.title}
                      placeholder="শিরোনাম"
                      onChange={(e) => {
                        const next = about.timeline.slice();
                        next[idx] = { ...item, title: e.target.value };
                        patchAbout({ timeline: next });
                      }}
                      className="input"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={item.body}
                    placeholder="বিবরণ"
                    onChange={(e) => {
                      const next = about.timeline.slice();
                      next[idx] = { ...item, body: e.target.value };
                      patchAbout({ timeline: next });
                    }}
                    className="input"
                  />
                </div>
              ))}
              {!about.timeline.length ? (
                <p className="py-3 text-center text-[12px] text-sand-100/50">কোনো মাইলফলক নেই</p>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  patchAbout({
                    timeline: [...about.timeline, { id: uid("tl"), year: "", title: "", body: "" }],
                  })
                }
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> নতুন সাল/মাইলফলক যোগ করুন
              </button>
            </div>
          </SectionCard>

          {/* About Stats */}
          <SectionCard
            title="পরিসংখ্যান কার্ড"
            description="নিচের সংখ্যাভিত্তিক অর্জনসমূহ"
            enabled={about.stats_enabled}
            onToggle={(v) => patchAbout({ stats_enabled: v })}
          >
            <div className="space-y-2.5">
              {about.stats.map((item, idx) => (
                <div
                  key={item.id}
                  className="grid items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 sm:grid-cols-[160px_1fr_auto]"
                >
                  <input
                    value={item.value}
                    placeholder="যেমন: ৪,০০০+"
                    onChange={(e) => {
                      const next = about.stats.slice();
                      next[idx] = { ...item, value: e.target.value };
                      patchAbout({ stats: next });
                    }}
                    className="input"
                  />
                  <input
                    value={item.label}
                    placeholder="যেমন: মাসিক অর্ডার"
                    onChange={(e) => {
                      const next = about.stats.slice();
                      next[idx] = { ...item, label: e.target.value };
                      patchAbout({ stats: next });
                    }}
                    className="input"
                  />
                  <ItemActions
                    index={idx}
                    length={about.stats.length}
                    label="কার্ড"
                    onMove={(dir) => patchAbout({ stats: moveItem(about.stats, idx, dir) })}
                    onDelete={() => patchAbout({ stats: about.stats.filter((_, i) => i !== idx) })}
                  />
                </div>
              ))}
              {!about.stats.length ? (
                <p className="py-3 text-center text-[12px] text-sand-100/50">কোনো পরিসংখ্যান কার্ড নেই</p>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  patchAbout({
                    stats: [...about.stats, { id: uid("about-stat"), value: "", label: "" }],
                  })
                }
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> নতুন পরিসংখ্যান যোগ করুন
              </button>
            </div>
          </SectionCard>

          {/* About CTA buttons */}
          <SectionCard
            title="নিচের বাটনসমূহ"
            description="পেজের নিচে থাকা অ্যাকশন বাটনগুলো"
            enabled={about.cta_enabled}
            onToggle={(v) => patchAbout({ cta_enabled: v })}
          >
            <div className="space-y-2.5">
              {about.cta_buttons.map((btn, idx) => (
                <div
                  key={btn.id}
                  className="grid items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 sm:grid-cols-[1fr_1fr_130px_auto]"
                >
                  <input
                    value={btn.label}
                    placeholder="বাটনের লেখা"
                    onChange={(e) => {
                      const next = about.cta_buttons.slice();
                      next[idx] = { ...btn, label: e.target.value };
                      patchAbout({ cta_buttons: next });
                    }}
                    className="input"
                  />
                  <input
                    value={btn.href}
                    placeholder="/products"
                    onChange={(e) => {
                      const next = about.cta_buttons.slice();
                      next[idx] = { ...btn, href: e.target.value };
                      patchAbout({ cta_buttons: next });
                    }}
                    className="input"
                  />
                  <select
                    value={btn.style}
                    onChange={(e) => {
                      const next = about.cta_buttons.slice();
                      next[idx] = { ...btn, style: e.target.value === "primary" ? "primary" : "ghost" };
                      patchAbout({ cta_buttons: next });
                    }}
                    className="input"
                  >
                    <option value="primary">প্রধান (সবুজ)</option>
                    <option value="ghost">হালকা (Ghost)</option>
                  </select>
                  <ItemActions
                    index={idx}
                    length={about.cta_buttons.length}
                    label="বাটন"
                    onMove={(dir) => patchAbout({ cta_buttons: moveItem(about.cta_buttons, idx, dir) })}
                    onDelete={() =>
                      patchAbout({ cta_buttons: about.cta_buttons.filter((_, i) => i !== idx) })
                    }
                  />
                </div>
              ))}
              {!about.cta_buttons.length ? (
                <p className="py-3 text-center text-[12px] text-sand-100/50">কোনো বাটন নেই</p>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  patchAbout({
                    cta_buttons: [
                      ...about.cta_buttons,
                      { id: uid("about-cta"), label: "", href: "/products", style: "ghost" },
                    ],
                  })
                }
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" /> নতুন বাটন যোগ করুন
              </button>
            </div>
          </SectionCard>
        </div>
      )}

      {/* sticky bottom save bar when dirty */}
      {activeDirty && dbReady ? (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-leaf-500/40 bg-ink-950/90 px-4 py-3 shadow-lg backdrop-blur">
          <span className="text-[12.5px] font-medium text-leaf-200">
            অসংরক্ষিত পরিবর্তন রয়েছে — লাইভ সাইটে দেখাতে সেভ করুন।
          </span>
          <button
            type="button"
            onClick={saveCurrent}
            disabled={saving}
            className="btn-primary inline-flex items-center gap-1.5"
          >
            {saving ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            পরিবর্তন সেভ করুন
          </button>
        </div>
      ) : null}
    </div>
  );
}
