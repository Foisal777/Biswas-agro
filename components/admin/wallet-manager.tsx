"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Minus, Plus, Search, Users, Wallet as WalletIcon } from "lucide-react";
import { useToast } from "@/lib/toast";
import { formatDateBn, money, toBn } from "@/lib/format";
import { Spinner } from "@/components/ui";
import { adminHref } from "@/lib/paths";

/* ==========================================================================
   ওয়ালেট ও রেফারেল — admin
   --------------------------------------------------------------------------
   WHO IS ON THIS SCREEN: only the accounts that actually referred somebody.
   Every other account still owns a wallet and can still be credited by hand
   (that lives in /foisal/customers), but listing all of them here buried the
   people who did the referring — the whole point of the screen.

   WHAT EACH ROW SHOWS: how many accounts this person brought in, what the
   programme has paid them (from the `referral` ledger rows), and — expanded —
   exactly who they brought, so an unexplained signup can be traced.

   WRITE: one manual adjustment (credit or debit) with a note. The arithmetic
   happens in `wallet_apply()`, never here — this form only says how much and
   why. Mistakes are corrected with a second adjustment: the ledger is
   append-only, so there is always a history to point at.
   ========================================================================== */

export type InvitedAccount = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  referred_at: string | null;
};

export type ReferrerRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  wallet_balance: number;
  wallet_earned: number;
  wallet_spent: number;
  referral_code: string | null;
  invited_count: number;
  referral_earned: number;
  /** Commission clawed back after a cancel that the inviter had already spent
   *  — recovered from their next commission, never by a negative balance. */
  referral_debt?: number;
  last_referred_at: string | null;
  invited: InvitedAccount[];
};

/** "বিশ্বাস" — the account's display name, never empty. */
function accountName(r: { full_name: string | null; phone: string | null; email: string | null }) {
  return r.full_name || r.phone || r.email || "নাম নেই";
}

function contactOf(r: { phone: string | null; email: string | null }) {
  return r.phone || r.email || "—";
}

/** The subset an adjustment needs — a referrer row, or any account found by
 *  the lookup box below the table. */
type AdjustTarget = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  wallet_balance: number;
};

export type LookupAccount = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  wallet_balance: number;
  referral_code: string | null;
};

export function WalletManager({
  initial,
  walletMaxPercent = 30,
}: {
  initial: ReferrerRow[];
  walletMaxPercent?: number;
}) {
  const router = useRouter();
  const toast = useToast();

  const [rows] = useState<ReferrerRow[]>(initial);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [target, setTarget] = useState<AdjustTarget | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [sign, setSign] = useState<1 | -1>(1);

  /* Every account still owns a wallet — this screen only lists the ones who
     referred somebody. Crediting anyone else happens through this lookup, so
     narrowing the table never takes a capability away. */
  const [anyTerm, setAnyTerm] = useState("");
  const [anyRows, setAnyRows] = useState<LookupAccount[]>([]);
  const [anyBusy, setAnyBusy] = useState(false);
  const [anyTouched, setAnyTouched] = useState(false);

  async function findAnyone(e: React.FormEvent) {
    e.preventDefault();
    const term = anyTerm.trim();
    if (term.length < 2) {
      toast.error("খোঁজ ছোট", "কমপক্ষে ২ অক্ষরের নাম, ফোন বা ইমেইল দিন");
      return;
    }
    setAnyBusy(true);
    setAnyTouched(true);
    try {
      const res = await fetch(`/api/foisal/wallet?q=${encodeURIComponent(term)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "খোঁজা যায়নি");
      setAnyRows((Array.isArray(json.data) ? json.data : []).slice(0, 6) as LookupAccount[]);
    } catch (err) {
      setAnyRows([]);
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setAnyBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((r) => {
      const own = [r.full_name, r.phone, r.email, r.referral_code]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
      if (own) return true;
      /* searching a customer's name should still find whoever brought them */
      return r.invited.some((i) =>
        [i.full_name, i.phone, i.email]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term))
      );
    });
  }, [q, rows]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        balance: acc.balance + Number(r.wallet_balance ?? 0),
        invited: acc.invited + Number(r.invited_count ?? 0),
        earned: acc.earned + Number(r.referral_earned ?? 0),
      }),
      { balance: 0, invited: 0, earned: 0 }
    );
  }, [rows]);

  function openAdjust(row: AdjustTarget, direction: 1 | -1) {
    setTarget(row);
    setAmount("");
    setNote("");
    setSign(direction);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    const value = Math.abs(Number(amount));
    if (!value) {
      toast.error("অঙ্ক দিন", "শূন্যের বেশি একটি সংখ্যা লিখুন");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/foisal/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: target.id, amount: sign * value, note_bn: note }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "সেভ হয়নি");
      toast.success(
        sign === 1 ? "ব্যালেন্স বাড়ানো হয়েছে" : "ব্যালেন্স কমানো হয়েছে",
        `${accountName(target)} — নতুন ব্যালেন্স ${money(Number(json.data?.balance ?? 0), true)}`
      );
      setTarget(null);
      router.refresh();
    } catch (err) {
      toast.error("ব্যর্থ", (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <WalletIcon className="h-5 w-5 text-leaf-400" /> ওয়ালেট ও রেফারেল
        </h1>
        <p className="text-[12px] text-sand-100/60">
          {toBn(rows.length)} জন রেফার করেছেন · মোট {toBn(totals.invited)} জন রেফার হয়েছে · রেফারেল
          আয় {money(totals.earned, true)} · মোট ব্যালেন্স {money(totals.balance, true)}
        </p>
        <p className="text-[11px] text-sand-100/50">
          শুধু যাঁরা রেফার করেছেন তাঁদেরই তালিকা · এক অর্ডারে সর্বোচ্চ{" "}
          {toBn(walletMaxPercent)}% ব্যালেন্স ব্যবহারযোগ্য{" "}
          <a href={adminHref("/wallet-settings")} className="text-leaf-300 underline decoration-dotted">
            (সেটিংস থেকে বদলান)
          </a>
        </p>
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3">
        <Search className="h-4 w-4 shrink-0 text-sand-100/60" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-full bg-transparent py-2.5 text-[12.5px] outline-none"
          placeholder="রেফারারের নাম, ফোন, ইমেইল, কোড — অথবা যাকে রেফার করেছেন তার নাম"
        />
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] text-[12px]">
          <thead>
            <tr className="border-b border-white/10 text-left text-sand-100/60">
              <th className="px-3 py-2">রেফারার</th>
              <th className="px-3 py-2">রেফারেল কোড</th>
              <th className="px-3 py-2">কতজন রেফার করেছেন</th>
              <th className="px-3 py-2">রেফারেল আয়</th>
              <th className="px-3 py-2">ব্যালেন্স</th>
              <th className="px-3 py-2">জমা / খরচ</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const expanded = openId === r.id;
              return (
                <Fragment key={r.id}>
                  <tr className="border-b border-white/[0.06] last:border-0">
                    <td className="px-3 py-2">
                      <p className="font-medium text-sand-100/90">{r.full_name || "নাম নেই"}</p>
                      <p className="text-[10.5px] text-sand-100/60">{contactOf(r)}</p>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11.5px] text-leaf-300">
                      {r.referral_code || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <button
                        type="button"
                        onClick={() => setOpenId(expanded ? null : r.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-leaf-500/30 bg-leaf-500/10 px-2 py-0.5 text-[11.5px] font-semibold text-leaf-200 hover:bg-leaf-500/20"
                        aria-expanded={expanded}
                        title="কাদের রেফার করেছেন দেখুন"
                      >
                        <Users className="h-3 w-3" />
                        {toBn(r.invited_count)} জন
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`}
                        />
                      </button>
                      <p className="mt-0.5 text-[10px] text-sand-100/45">
                        সর্বশেষ {formatDateBn(r.last_referred_at)}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold text-leaf-300">
                      {money(Number(r.referral_earned ?? 0), true)}
                      {Number(r.referral_debt ?? 0) > 0 ? (
                        <span className="ml-1 text-[9.5px] font-normal text-amber-700">
                          ({money(Number(r.referral_debt ?? 0), true)} বাকি)
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold">
                      {money(Number(r.wallet_balance ?? 0), true)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-[11px] text-sand-100/70">
                      ↑{money(Number(r.wallet_earned ?? 0), true)} · ↓
                      {money(Number(r.wallet_spent ?? 0), true)}
                      <span className="ml-1 text-[9.5px] text-sand-100/40">(সব জমা)</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button
                        onClick={() => openAdjust(r, 1)}
                        className="rounded p-1.5 text-leaf-300 hover:bg-leaf-500/10"
                        aria-label="ক্রেডিট"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => openAdjust(r, -1)}
                        className="rounded p-1.5 text-red-300 hover:bg-red-500/10"
                        aria-label="ডেবিট"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                  {expanded ? (
                    <tr className="border-b border-white/[0.06] bg-white/[0.02]">
                      <td colSpan={7} className="px-3 py-2.5">
                        <p className="mb-1.5 text-[11px] font-semibold text-sand-100/70">
                          {accountName(r)} যাদের রেফার করেছেন ({toBn(r.invited_count)} জন)
                        </p>
                        <ul className="space-y-1">
                          {r.invited.map((i) => (
                            <li
                              key={i.id}
                              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded border border-white/[0.06] bg-ink-950/40 px-2 py-1 text-[11px]"
                            >
                              <span className="font-medium text-sand-100/90">
                                {i.full_name || "নাম নেই"}
                              </span>
                              <span className="text-sand-100/55">{contactOf(i)}</span>
                              <span className="text-sand-100/40">
                                যোগ দিয়েছেন {formatDateBn(i.referred_at)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!filtered.length ? (
          <p className="py-10 text-center text-[12px] text-sand-100/60">
            {rows.length
              ? "এই খোঁজে কোনো রেফারার পাওয়া যায়নি"
              : "এখনো কেউ কাউকে রেফার করেননি — রেফারেল কোড শেয়ার করলে এখানে দেখা যাবে"}
          </p>
        ) : null}
      </div>

      <form
        onSubmit={findAnyone}
        className="card space-y-2 p-3"
      >
        <p className="text-[11.5px] font-semibold text-sand-100/70">
          অন্য কারও ব্যালেন্স বাড়ান / কমান (যিনি কাউকে রেফার করেননি)
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3">
            <Search className="h-4 w-4 shrink-0 text-sand-100/60" />
            <input
              value={anyTerm}
              onChange={(e) => setAnyTerm(e.target.value)}
              className="w-full bg-transparent py-2 text-[12.5px] outline-none"
              placeholder="ফোন, ইমেইল বা নাম"
            />
          </div>
          <button type="submit" className="btn-ghost btn-sm" disabled={anyBusy}>
            {anyBusy ? <Spinner className="h-4 w-4" /> : null} খুঁজুন
          </button>
        </div>

        {anyRows.length ? (
          <ul className="divide-y divide-white/[0.06]">
            {anyRows.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="font-medium text-sand-100/90">{a.full_name || "নাম নেই"}</span>
                <span className="text-[11px] text-sand-100/55">{contactOf(a)}</span>
                {a.referral_code ? (
                  <span className="font-mono text-[10.5px] text-leaf-300">{a.referral_code}</span>
                ) : null}
                <span className="text-[11px] text-sand-100/70">
                  ব্যালেন্স {money(Number(a.wallet_balance ?? 0), true)}
                </span>
                <span className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openAdjust(a, 1)}
                    className="rounded p-1.5 text-leaf-300 hover:bg-leaf-500/10"
                    aria-label="ক্রেডিট"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openAdjust(a, -1)}
                    className="rounded p-1.5 text-red-300 hover:bg-red-500/10"
                    aria-label="ডেবিট"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : anyTouched && !anyBusy ? (
          <p className="text-[11.5px] text-sand-100/55">এই খোঁজে কোনো অ্যাকাউন্ট পাওয়া যায়নি</p>
        ) : null}
      </form>

      {target ? (
        <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-ink-950/80 p-3 backdrop-blur-sm sm:p-6">
          <form onSubmit={save} className="card my-10 w-full max-w-md p-5">
            <h2 className="text-[15px] font-bold">
              {sign === 1 ? "ব্যালেন্স বাড়ান" : "ব্যালেন্স কমান"} — {accountName(target)}
            </h2>
            <p className="mt-1 text-[11.5px] text-sand-100/60">
              বর্তমান ব্যালেন্স {money(Number(target.wallet_balance ?? 0), true)}। প্রতিটি সমন্বয়
              লেজারে লেখা থাকবে।
            </p>

            <label className="mt-4 block">
              <span className="label">অঙ্ক (৳)</span>
              <input
                type="number"
                min={1}
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="input"
                autoFocus
                required
              />
            </label>
            <label className="mt-3 block">
              <span className="label">কারণ (বাধ্যতামূলক নয়)</span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="input"
                placeholder={sign === 1 ? "যেমন: ক্যাম্পেইন বোনাস" : "যেমন: ভুল বোনাস ফেরত"}
              />
            </label>

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setTarget(null)} className="btn-ghost btn-sm">
                বাতিল
              </button>
              <button
                type="submit"
                className={`btn-sm ${sign === 1 ? "btn-primary" : "bg-red-600 text-white"}`}
                disabled={saving}
              >
                {saving ? <Spinner className="h-4 w-4" /> : null}
                {sign === 1 ? "যোগ করুন" : "কমান"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
