"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Send, X } from "lucide-react";
import { useToast } from "@/lib/toast";
import { Spinner } from "@/components/ui";
import type { Permission } from "@/lib/permissions";

/* ==========================================================================
   AdminAccessContext
   --------------------------------------------------------------------------
   Shares the signed-in panel user's effective authority (isAdmin + resolved
   permissions) AND provides one shared "Request delete/change to Main Admin"
   modal across every admin table so non-admin team members never see dead
   delete buttons — they can request approval in one click.
   ========================================================================== */

export type ChangeRequestPreset = {
  requestType?: "delete" | "change";
  entity: string;
  entityId?: string | null;
  entityLabel?: string | null;
  defaultReason?: string;
};

type AdminAccessValue = {
  isAdmin: boolean;
  canDelete: boolean;
  permissions: readonly string[];
  can: (perm: Permission) => boolean;
  openRequestModal: (preset: ChangeRequestPreset) => void;
};

const AdminAccessContext = createContext<AdminAccessValue>({
  isAdmin: false,
  canDelete: false,
  permissions: [],
  can: () => false,
  openRequestModal: () => undefined,
});

export function useAdminAccess(): AdminAccessValue {
  return useContext(AdminAccessContext);
}

const ENTITY_LABELS: Record<string, string> = {
  orders: "অর্ডার",
  subscriptions: "সাবস্ক্রিপশন",
  "subscription-plans": "ফুড প্ল্যান",
  products: "পণ্য",
  categories: "ক্যাটাগরি",
  combos: "কম্বো বক্স",
  coupons: "কুপন",
  reviews: "রিভিউ",
  review_tags: "রিভিউ ট্যাগ",
  contact_messages: "মেসেজ ইনবক্স",
  newsletter_subscribers: "নিউজলেটার সাবস্ক্রাইবার",
  hero_slides: "হিরো স্লাইডার",
  social_links: "সোশ্যাল লিংক",
  access_codes: "অ্যাক্সেস কোড",
  sellers: "সেলার পেমেন্ট",
  blog: "ব্লগ",
  banners: "ব্যানার",
  faq: "প্রশ্ন-উত্তর",
  "cms-pages": "সাইড পেজ",
  farms: "খামার",
  cameras: "ক্যামেরা",
  "premium-plans": "প্রিমিয়াম প্ল্যান",
  user_subscriptions: "প্রিমিয়াম সাবস্ক্রিপশন",
  other: "অন্যান্য",
};

export function entityLabelBn(entity: string): string {
  return ENTITY_LABELS[entity] ?? entity;
}

export function AdminAccessProvider({
  isAdmin,
  permissions,
  children,
}: {
  isAdmin: boolean;
  permissions: string[];
  children: ReactNode;
}) {
  const toast = useToast();
  const [preset, setPreset] = useState<ChangeRequestPreset | null>(null);
  const [requestType, setRequestType] = useState<"delete" | "change">("delete");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const permSet = useMemo(() => new Set(permissions), [permissions]);
  const canCheck = useCallback(
    (perm: Permission) => isAdmin || permSet.has(perm),
    [isAdmin, permSet]
  );

  const openRequestModal = useCallback((next: ChangeRequestPreset) => {
    setPreset(next);
    setRequestType(next.requestType ?? "delete");
    setReason(next.defaultReason ?? "");
  }, []);

  const canDelete = isAdmin || permSet.has("records.delete");
  const value = useMemo<AdminAccessValue>(
    () => ({ isAdmin, canDelete, permissions, can: canCheck, openRequestModal }),
    [isAdmin, canDelete, permissions, canCheck, openRequestModal]
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!preset) return;
    if (reason.trim().length < 2) {
      toast.error("কারণ লিখুন");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/foisal/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request_type: requestType,
          entity: preset.entity,
          entity_id: preset.entityId ?? null,
          entity_label: preset.entityLabel ?? null,
          reason: reason.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "অনুরোধ পাঠানো যায়নি");
      toast.success("মেইন অ্যাডমিনের কাছে অনুরোধ পাঠানো হয়েছে");
      setPreset(null);
      setReason("");
    } catch (err) {
      toast.error("অনুরোধ ব্যর্থ", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AdminAccessContext.Provider value={value}>
      {children}

      {preset ? (
        <div
          className="fixed inset-0 z-[98] flex items-center justify-center bg-ink-950/80 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="মেইন অ্যাডমিনের কাছে অনুরোধ"
        >
          <form onSubmit={submit} className="card w-full max-w-md space-y-3 p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-bold text-neu-ink">মেইন অ্যাডমিনের কাছে অনুরোধ</h2>
                <p className="mt-0.5 text-[11.5px] text-neu-muted">
                  {entityLabelBn(preset.entity)}
                  {preset.entityLabel ? ` · ${preset.entityLabel}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreset(null)}
                className="neu-icon-btn h-8 w-8"
                aria-label="বন্ধ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
              স্থায়ীভাবে মুছে ফেলা বা সীমাবদ্ধ পরিবর্তনের অনুমতি শুধু মেইন অ্যাডমিনের। আপনার অনুরোধ অ্যাডমিনের
              কাছে যাবে এবং সিদ্ধান্ত হলে নোটিফিকেশন পাবেন।
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRequestType("delete")}
                className={`rounded-xl border px-3 py-2 text-[12px] font-semibold transition ${
                  requestType === "delete"
                    ? "border-red-500/40 bg-red-500/15 text-red-700"
                    : "border-neu-line/70 bg-white/60 text-neu-muted"
                }`}
              >
                মুছে ফেলার অনুরোধ
              </button>
              <button
                type="button"
                onClick={() => setRequestType("change")}
                className={`rounded-xl border px-3 py-2 text-[12px] font-semibold transition ${
                  requestType === "change"
                    ? "border-leaf-600/40 bg-leaf-600/15 text-leaf-800"
                    : "border-neu-line/70 bg-white/60 text-neu-muted"
                }`}
              >
                পরিবর্তনের অনুরোধ
              </button>
            </div>

            <label className="block">
              <span className="label">কেন অনুরোধ করছেন? *</span>
              <textarea
                rows={3}
                required
                minLength={2}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="সংক্ষেপে কারণ লিখুন (যেমন: ডুপ্লিকেট অর্ডার / গ্রাহক বাতিল করতে বলেছেন)"
                className="input resize-none"
              />
            </label>

            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={submitting} className="btn-primary flex-1">
                {submitting ? <Spinner /> : <Send className="h-3.5 w-3.5" />}
                অনুরোধ পাঠান
              </button>
              <button type="button" onClick={() => setPreset(null)} className="btn-ghost">
                বাতিল
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </AdminAccessContext.Provider>
  );
}
