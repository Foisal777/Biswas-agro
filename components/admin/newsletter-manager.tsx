"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Plus, Send, Trash2 } from "lucide-react";
import { useToast } from "@/lib/toast";
import { formatDateBn } from "@/lib/format";
import { BiText } from "@/components/i18n/bi-text";
import { useAdminAccess } from "./admin-access-context";

export type NewsletterRow = {
  id: string;
  email: string;
  is_active: boolean;
  created_at: string;
};

export function NewsletterManager({ initial }: { initial: NewsletterRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const { canDelete, openRequestModal } = useAdminAccess();
  const [rows, setRows] = useState(initial);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy("add");
    try {
      const res = await fetch("/api/foisal/newsletter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; data?: NewsletterRow };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.message ?? "যোগ করা যায়নি");
      setRows((prev) => [json.data!, ...prev.filter((r) => r.id !== json.data!.id)]);
      setEmail("");
      toast.success("সাবস্ক্রাইবার যোগ হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function toggle(row: NewsletterRow) {
    setBusy(row.id);
    try {
      const res = await fetch("/api/foisal/newsletter", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: row.id, is_active: !row.is_active }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; data?: NewsletterRow };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "আপডেট হয়নি");
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, is_active: !r.is_active } : r)));
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("এই সাবস্ক্রাইবার মুছে ফেলবেন?")) return;
    setBusy(id);
    try {
      const res = await fetch(`/api/foisal/newsletter?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "মুছে ফেলা যায়নি");
      setRows((prev) => prev.filter((r) => r.id !== id));
      toast.success("মুছে ফেলা হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function copyActive() {
    const active = rows.filter((r) => r.is_active).map((r) => r.email).join(", ");
    if (!active) return;
    void navigator.clipboard.writeText(active);
    toast.success("সক্রিয় ইমেইলগুলো কপি হয়েছে");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-sand-100">
            <BiText bn="নিউজলেটার সাবস্ক্রাইবার" en="Newsletter Subscribers" />
          </h1>
          <p className="text-[12px] text-sand-100/65">
            <BiText
              bn="ফুটার থেকে সাবস্ক্রাইব করা ইমেইল তালিকা — যোগ, বন্ধ বা মুছে ফেলুন।"
              en="Add, toggle, copy, or remove footer newsletter subscribers."
            />
          </p>
        </div>
        <button
          type="button"
          onClick={copyActive}
          className="inline-flex items-center gap-1.5 rounded-full border border-neu-line/70 bg-white/70 px-3 py-1.5 text-[11.5px] font-semibold text-sand-100"
        >
          <Copy className="h-3.5 w-3.5" />
          <BiText bn="সক্রিয় ইমেইল কপি" en="Copy Active Emails" />
        </button>
      </div>

      <form onSubmit={add} className="card flex flex-wrap gap-2 p-3">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="subscriber@example.com"
          className="min-w-0 flex-1 rounded-xl border border-neu-line/70 bg-white/80 px-3 py-2 text-[13px] text-sand-100"
        />
        <button
          type="submit"
          disabled={busy === "add"}
          className="inline-flex items-center gap-1.5 rounded-xl bg-leaf-600 px-4 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          <BiText bn="যোগ করুন" en="Add" />
        </button>
      </form>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-[12.5px]">
            <thead className="border-b border-neu-line/50 text-[10.5px] uppercase text-sand-100/60">
              <tr>
                <th className="px-4 py-2.5"><BiText bn="ইমেইল" en="Email" /></th>
                <th className="px-4 py-2.5"><BiText bn="তারিখ" en="Subscribed" /></th>
                <th className="px-4 py-2.5"><BiText bn="অবস্থা" en="Status" /></th>
                <th className="px-4 py-2.5 text-right"><BiText bn="অ্যাকশন" en="Actions" /></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neu-line/40">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-2.5 font-medium text-sand-100">{row.email}</td>
                  <td className="px-4 py-2.5 text-sand-100/65">{formatDateBn(row.created_at)}</td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      disabled={busy === row.id}
                      onClick={() => void toggle(row)}
                      className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                        row.is_active ? "bg-leaf-600/15 text-leaf-800" : "bg-black/10 text-sand-100/60"
                      }`}
                    >
                      <BiText bn={row.is_active ? "সক্রিয়" : "নিষ্ক্রিয়"} en={row.is_active ? "Active" : "Inactive"} />
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {canDelete ? (
                      <button
                        type="button"
                        disabled={busy === row.id}
                        onClick={() => void remove(row.id)}
                        className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-700 hover:bg-red-500/15"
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
                            entity: "newsletter_subscribers",
                            entityId: row.id,
                            entityLabel: row.email,
                          })
                        }
                        className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-700 hover:bg-amber-500/15"
                        aria-label="Request delete"
                        title="ডিলিট অনুরোধ পাঠান"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sand-100/60">
                    <BiText bn="এখনো কোনো সাবস্ক্রাইবার নেই" en="No subscribers yet" />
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
