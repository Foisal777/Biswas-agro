"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ExternalLink, Plus, Send, Trash2, XCircle } from "lucide-react";
import { useToast } from "@/lib/toast";
import { formatDateTimeBn, toBn } from "@/lib/format";
import { adminHref } from "@/lib/paths";
import { entityLabelBn, useAdminAccess } from "./admin-access-context";

export type ChangeRequestItem = {
  id: string;
  requester_id: string;
  requester_name: string | null;
  requester_role: string;
  request_type: "delete" | "change";
  entity: string;
  entity_id: string | null;
  entity_label: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected";
  admin_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

const ENTITY_LINK: Record<string, string> = {
  orders: "orders",
  subscriptions: "subscriptions",
  "subscription-plans": "food-plans",
  products: "products",
  categories: "categories",
  combos: "combos",
  coupons: "coupons",
  reviews: "reviews",
  review_tags: "review-tags",
  contact_messages: "messages",
  newsletter_subscribers: "newsletter",
  hero_slides: "slides",
  social_links: "social",
  access_codes: "codes",
  sellers: "seller-sales",
  blog: "blog",
  banners: "banners",
  faq: "faq",
  "cms-pages": "cms",
  farms: "farms",
  cameras: "cameras",
  "premium-plans": "plans",
};

const STATUS_META: Record<ChangeRequestItem["status"], { label: string; cls: string }> = {
  pending: { label: "অপেক্ষমাণ", cls: "bg-amber-500/15 text-amber-800" },
  approved: { label: "অনুমোদিত", cls: "bg-leaf-600/15 text-leaf-800" },
  rejected: { label: "প্রত্যাখ্যাত", cls: "bg-red-500/15 text-red-700" },
};

export function RequestsManager({
  initial,
  isAdmin,
  dbReady,
}: {
  initial: ChangeRequestItem[];
  isAdmin: boolean;
  dbReady: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const { openRequestModal } = useAdminAccess();
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const visible = useMemo(
    () => (filter === "all" ? rows : rows.filter((r) => r.status === filter)),
    [rows, filter]
  );

  const pendingCount = useMemo(() => rows.filter((r) => r.status === "pending").length, [rows]);

  async function decide(id: string, status: "approved" | "rejected") {
    setBusy(id);
    try {
      const res = await fetch("/api/foisal/requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status, admin_note: notes[id]?.trim() || undefined }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string; data?: ChangeRequestItem } | null;
      if (!res.ok || !json?.ok || !json.data) throw new Error(json?.message ?? "সিদ্ধান্ত সংরক্ষণ ব্যর্থ");
      setRows((prev) => prev.map((r) => (r.id === id ? json.data! : r)));
      toast.success(status === "approved" ? "অনুরোধ অনুমোদিত" : "অনুরোধ প্রত্যাখ্যাত");
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/foisal/requests?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "মুছে ফেলা যায়নি");
      setRows((prev) => prev.filter((r) => r.id !== id));
      toast.success("অনুরোধ মুছে ফেলা হয়েছে");
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">
            {isAdmin ? "টিম ডিলিট ও পরিবর্তনের অনুরোধ" : "অ্যাডমিনের কাছে আমার অনুরোধ"}
          </h1>
          <p className="text-[12px] text-neu-muted">
            {isAdmin
              ? `${toBn(pendingCount)}টি অপেক্ষমাণ · মোট ${toBn(rows.length)}টি অনুরোধ`
              : "কোনো অর্ডার/তথ্য মুছতে বা সীমাবদ্ধ পরিবর্তন করতে এখান থেকে মেইন অ্যাডমিনের অনুমতি নিন।"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => openRequestModal({ requestType: "change", entity: "other" })}
          className="btn-primary btn-sm"
        >
          <Plus className="h-4 w-4" /> নতুন অনুরোধ
        </button>
      </div>

      {!dbReady ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-800">
          ডেটাবেস সংযুক্ত নেই।
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["all", `সব (${toBn(rows.length)})`],
            ["pending", `অপেক্ষমাণ (${toBn(pendingCount)})`],
            ["approved", `অনুমোদিত (${toBn(rows.filter((r) => r.status === "approved").length)})`],
            ["rejected", `প্রত্যাখ্যাত (${toBn(rows.filter((r) => r.status === "rejected").length)})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`chip ${filter === key ? "chip-active" : ""}`}
          >
            {label}
          </button>
        ))}
      </div>

      {!visible.length ? (
        <div className="card p-10 text-center text-[12.5px] text-neu-muted">
          <Send className="mx-auto mb-2 h-5 w-5 opacity-40" />
          কোনো অনুরোধ নেই
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((r) => {
            const meta = STATUS_META[r.status];
            const routeSlug = ENTITY_LINK[r.entity];
            return (
              <article key={r.id} className="card space-y-2.5 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          r.request_type === "delete"
                            ? "bg-red-500/15 text-red-700"
                            : "bg-sky-500/15 text-sky-700"
                        }`}
                      >
                        {r.request_type === "delete" ? "ডিলিট অনুরোধ" : "পরিবর্তন অনুরোধ"}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}>
                        {meta.label}
                      </span>
                      <span className="text-[11px] font-semibold text-neu-ink">
                        {entityLabelBn(r.entity)}
                        {r.entity_label ? ` · ${r.entity_label}` : ""}
                      </span>
                    </div>
                    <p className="text-[11px] text-neu-muted">
                      {r.requester_name ?? "টিম সদস্য"} ({r.requester_role}) · {formatDateTimeBn(r.created_at)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isAdmin && routeSlug ? (
                      <Link
                        href={adminHref(routeSlug)}
                        className="btn-ghost btn-sm !py-1.5 !text-[11px]"
                      >
                        পেজ খুলুন <ExternalLink className="h-3 w-3" />
                      </Link>
                    ) : null}
                    {isAdmin ? (
                      <button
                        type="button"
                        disabled={busy === r.id}
                        onClick={() => void remove(r.id)}
                        className="rounded-lg p-1.5 text-neu-muted hover:bg-red-500/15 hover:text-red-700"
                        aria-label="অনুরোধ মুছুন"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <p className="rounded-xl bg-neu-sunken/50 px-3 py-2 text-[12px] leading-relaxed text-neu-ink">
                  {r.reason}
                </p>

                {r.admin_note ? (
                  <p className="text-[11.5px] text-neu-muted">
                    <span className="font-semibold text-neu-ink">অ্যাডমিন নোট:</span> {r.admin_note}
                  </p>
                ) : null}

                {isAdmin && r.status === "pending" ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-neu-line/50 pt-2.5">
                    <input
                      value={notes[r.id] ?? ""}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="অ্যাডমিন নোট (ঐচ্ছিক)"
                      className="input min-w-0 flex-1 !py-1.5 !text-[12px]"
                    />
                    <button
                      type="button"
                      disabled={busy === r.id}
                      onClick={() => void decide(r.id, "approved")}
                      className="btn-primary btn-sm"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> অনুমোদন
                    </button>
                    <button
                      type="button"
                      disabled={busy === r.id}
                      onClick={() => void decide(r.id, "rejected")}
                      className="btn-ghost btn-sm !border-red-500/35 !text-red-700"
                    >
                      <XCircle className="h-3.5 w-3.5" /> প্রত্যাখ্যান
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
