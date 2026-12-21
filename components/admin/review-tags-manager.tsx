"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Save, Send, Trash2 } from "lucide-react";
import { useToast } from "@/lib/toast";
import { BiText } from "@/components/i18n/bi-text";
import { useAdminAccess } from "./admin-access-context";

export type ReviewTagRow = {
  slug: string;
  label_bn: string;
  label_en: string;
  sentiment: "positive" | "neutral" | "negative";
  sort_order: number;
};

const EMPTY: ReviewTagRow = { slug: "", label_bn: "", label_en: "", sentiment: "positive", sort_order: 0 };

export function ReviewTagsManager({ initial }: { initial: ReviewTagRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const { canDelete, openRequestModal } = useAdminAccess();
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState<ReviewTagRow>(EMPTY);
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      const method = editingSlug ? "PATCH" : "POST";
      const res = await fetch("/api/foisal/review-tags", {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; data?: ReviewTagRow };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.message ?? "সেভ হয়নি");
      setRows((prev) => {
        const next = editingSlug
          ? prev.map((r) => (r.slug === editingSlug ? json.data! : r))
          : [...prev, json.data!];
        return next.sort((a, b) => a.sort_order - b.sort_order || a.slug.localeCompare(b.slug));
      });
      setForm(EMPTY);
      setEditingSlug(null);
      toast.success(editingSlug ? "ট্যাগ আপডেট হয়েছে" : "নতুন ট্যাগ যোগ হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(slug: string) {
    if (!window.confirm(`"${slug}" ট্যাগটি মুছে ফেলবেন?`)) return;
    setBusy(slug);
    try {
      const res = await fetch(`/api/foisal/review-tags?slug=${encodeURIComponent(slug)}`, { method: "DELETE" });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "মুছে ফেলা যায়নি");
      setRows((prev) => prev.filter((r) => r.slug !== slug));
      toast.success("ট্যাগ মুছে ফেলা হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const inputCls =
    "w-full rounded-xl border border-neu-line/70 bg-white/80 px-3 py-2 text-[12.5px] text-sand-100";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-sand-100">
          <BiText bn="রিভিউ ট্যাগ" en="Review Tags" />
        </h1>
        <p className="text-[12px] text-sand-100/65">
          <BiText
            bn="কাস্টমার রিভিউতে দেখানো দ্রুত ট্যাগগুলো যোগ, এডিট বা মুছে ফেলুন।"
            en="Create, edit, reorder, or delete quick-tags shown on customer reviews."
          />
        </p>
      </div>

      <form onSubmit={submit} className="card grid gap-2.5 p-4 sm:grid-cols-5">
        <input
          className={inputCls}
          required
          disabled={Boolean(editingSlug)}
          placeholder="slug (e.g. fresh)"
          value={form.slug}
          onChange={(e) => setForm((p) => ({ ...p, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") }))}
        />
        <input
          className={inputCls}
          required
          placeholder="বাংলা নাম (তাজা)"
          value={form.label_bn}
          onChange={(e) => setForm((p) => ({ ...p, label_bn: e.target.value }))}
        />
        <input
          className={inputCls}
          placeholder="English (Fresh)"
          value={form.label_en}
          onChange={(e) => setForm((p) => ({ ...p, label_en: e.target.value }))}
        />
        <select
          className={inputCls}
          value={form.sentiment}
          onChange={(e) => setForm((p) => ({ ...p, sentiment: e.target.value as ReviewTagRow["sentiment"] }))}
        >
          <option value="positive">পজিটিভ / Positive</option>
          <option value="neutral">নিরপেক্ষ / Neutral</option>
          <option value="negative">নেগেটিভ / Negative</option>
        </select>
        <div className="flex gap-1.5">
          <input
            type="number"
            min={0}
            className={`${inputCls} w-16`}
            value={form.sort_order}
            onChange={(e) => setForm((p) => ({ ...p, sort_order: Number(e.target.value) || 0 }))}
          />
          <button
            type="submit"
            disabled={busy === "save"}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-leaf-600 px-3 py-2 text-[12px] font-semibold text-white"
          >
            {editingSlug ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <BiText bn={editingSlug ? "আপডেট" : "যোগ"} en={editingSlug ? "Save" : "Add"} />
          </button>
        </div>
        {editingSlug && (
          <div className="sm:col-span-5">
            <button
              type="button"
              onClick={() => {
                setEditingSlug(null);
                setForm(EMPTY);
              }}
              className="text-[11.5px] font-semibold text-sand-100/70 underline"
            >
              <BiText bn="এডিট বাতিল করুন" en="Cancel editing" />
            </button>
          </div>
        )}
      </form>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-[12.5px]">
            <thead className="border-b border-neu-line/50 text-[10.5px] uppercase text-sand-100/60">
              <tr>
                <th className="px-4 py-2.5">Slug</th>
                <th className="px-4 py-2.5"><BiText bn="বাংলা" en="Bengali" /></th>
                <th className="px-4 py-2.5"><BiText bn="ইংরেজি" en="English" /></th>
                <th className="px-4 py-2.5"><BiText bn="ধরন" en="Sentiment" /></th>
                <th className="px-4 py-2.5"><BiText bn="ক্রম" en="Order" /></th>
                <th className="px-4 py-2.5 text-right"><BiText bn="অ্যাকশন" en="Actions" /></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neu-line/40">
              {rows.map((row) => (
                <tr key={row.slug}>
                  <td className="px-4 py-2.5 font-mono text-[11.5px] text-sand-100/75">{row.slug}</td>
                  <td className="px-4 py-2.5 font-medium text-sand-100">{row.label_bn}</td>
                  <td className="px-4 py-2.5 text-sand-100/75">{row.label_en || "—"}</td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        row.sentiment === "positive"
                          ? "bg-leaf-600/15 text-leaf-800"
                          : row.sentiment === "negative"
                            ? "bg-red-500/15 text-red-700"
                            : "bg-black/10 text-sand-100/70"
                      }`}
                    >
                      {row.sentiment}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-sand-100/70">{row.sort_order}</td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSlug(row.slug);
                          setForm(row);
                        }}
                        className="rounded-lg border border-neu-line/70 px-2.5 py-1 text-[11px] font-semibold text-sand-100/80"
                      >
                        <BiText bn="এডিট" en="Edit" />
                      </button>
                      {canDelete ? (
                        <button
                          type="button"
                          disabled={busy === row.slug}
                          onClick={() => void remove(row.slug)}
                          className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-700"
                          aria-label="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            openRequestModal({
                              requestType: "delete",
                              entity: "review_tags",
                              entityId: row.slug,
                              entityLabel: row.label_bn,
                            })
                          }
                          className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-700"
                          aria-label="Request delete"
                          title="ডিলিট অনুরোধ পাঠান"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sand-100/60">
                    <BiText bn="কোনো রিভিউ ট্যাগ নেই" en="No review tags yet" />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
