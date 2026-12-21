"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Mail, Phone, Clock, Send } from "lucide-react";
import { useToast } from "@/lib/toast";
import { formatDateBn } from "@/lib/format";
import { BiText } from "@/components/i18n/bi-text";
import { useAdminAccess } from "./admin-access-context";

export type ContactMessageRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  message: string;
  status: string;
  created_at: string;
};

const STATUS_META: Record<string, { bn: string; en: string; cls: string }> = {
  new: { bn: "নতুন", en: "New", cls: "bg-sky-500/15 text-sky-800" },
  read: { bn: "পড়া হয়েছে", en: "Read", cls: "bg-amber-500/15 text-amber-800" },
  replied: { bn: "উত্তর দেওয়া হয়েছে", en: "Replied", cls: "bg-leaf-600/15 text-leaf-800" },
  archived: { bn: "আর্কাইভ", en: "Archived", cls: "bg-black/10 text-sand-100/70" },
};

export function MessagesManager({ initial }: { initial: ContactMessageRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const { canDelete, openRequestModal } = useAdminAccess();
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<string>("all");
  const [busy, setBusy] = useState<string | null>(null);

  const visible = filter === "all" ? rows : rows.filter((r) => r.status === filter);

  async function setStatus(id: string, status: string) {
    setBusy(id);
    try {
      const res = await fetch("/api/foisal/messages", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "আপডেট হয়নি");
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      toast.success("অবস্থা আপডেট হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("এই মেসেজটি মুছে ফেলবেন?")) return;
    setBusy(id);
    try {
      const res = await fetch(`/api/foisal/messages?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) throw new Error(json.message ?? "মুছে ফেলা যায়নি");
      setRows((prev) => prev.filter((r) => r.id !== id));
      toast.success("মেসেজ মুছে ফেলা হয়েছে");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-sand-100">
          <BiText bn="মেসেজ ইনবক্স" en="Contact Inbox" />
        </h1>
        <p className="text-[12px] text-sand-100/65">
          <BiText
            bn="ওয়েবসাইটের যোগাযোগ ফর্ম থেকে আসা সব মেসেজ এখানে দেখুন, অবস্থা বদলান বা মুছে ফেলুন।"
            en="Review, update status, or delete messages submitted from the website contact form."
          />
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {["all", "new", "read", "replied", "archived"].map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition ${
              filter === key
                ? "bg-leaf-600 text-white"
                : "border border-neu-line/70 bg-white/60 text-sand-100/75 hover:bg-white"
            }`}
          >
            {key === "all" ? (
              <BiText bn={`সব (${rows.length})`} en={`All (${rows.length})`} />
            ) : (
              <BiText bn={STATUS_META[key].bn} en={STATUS_META[key].en} />
            )}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="card p-8 text-center text-[12.5px] text-sand-100/60">
          <BiText bn="কোনো মেসেজ পাওয়া যায়নি" en="No messages found" />
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((row) => {
            const meta = STATUS_META[row.status] ?? STATUS_META.new;
            return (
              <article key={row.id} className="card space-y-2.5 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[14px] font-bold text-sand-100">{row.name}</h2>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}>
                        <BiText bn={meta.bn} en={meta.en} />
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11.5px] text-sand-100/65">
                      {row.phone && (
                        <a href={`tel:${row.phone}`} className="inline-flex items-center gap-1 hover:underline">
                          <Phone className="h-3 w-3" /> {row.phone}
                        </a>
                      )}
                      {row.email && (
                        <a href={`mailto:${row.email}`} className="inline-flex items-center gap-1 hover:underline">
                          <Mail className="h-3 w-3" /> {row.email}
                        </a>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {formatDateBn(row.created_at)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      disabled={busy === row.id}
                      value={row.status}
                      onChange={(e) => void setStatus(row.id, e.target.value)}
                      className="rounded-lg border border-neu-line/70 bg-white/80 px-2 py-1 text-[11.5px] text-sand-100"
                    >
                      <option value="new">নতুন / New</option>
                      <option value="read">পড়া হয়েছে / Read</option>
                      <option value="replied">উত্তর দেওয়া হয়েছে / Replied</option>
                      <option value="archived">আর্কাইভ / Archived</option>
                    </select>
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
                            entity: "contact_messages",
                            entityId: row.id,
                            entityLabel: row.name,
                          })
                        }
                        className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-700 hover:bg-amber-500/15"
                        aria-label="Request delete"
                        title="ডিলিট অনুরোধ পাঠান"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="whitespace-pre-wrap rounded-xl bg-black/[0.03] px-3 py-2.5 text-[12.5px] leading-relaxed text-sand-100/85">
                  {row.message}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
