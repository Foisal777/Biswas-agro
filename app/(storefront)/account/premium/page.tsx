import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, Clapperboard, Clock, CreditCard, MonitorSmartphone, Video } from "lucide-react";
import { currentUser } from "@/lib/api";
import { DbUnavailable } from "@/components/account/db-unavailable";
import { db, isDbConfigured } from "@/lib/db";
import { resolvePremiumState, premiumStatusLabelBn, tierLabelBn } from "@/lib/premium";
import { PushOptIn } from "@/components/push-opt-in";
import { PremiumControls } from "@/components/live/premium-controls";

export const dynamic = "force-dynamic";

export const metadata = { title: "প্রিমিয়াম সাবস্ক্রিপশন", robots: { index: false } };

export default async function AccountPremiumPage() {
  /* No database → do not crash; the panel explains why. */
  if (!isDbConfigured()) return <DbUnavailable />;

  const user = await currentUser().catch(() => null);
  if (!user) redirect("/login?next=/account/premium");

  const state = await resolvePremiumState(user.id, user.role, undefined);

  const [{ data: subs }, { data: devices }] = await Promise.all([
    db()
      .from("user_subscriptions")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    db().from("premium_devices").select("*").eq("user_id", user.id).order("last_seen", { ascending: false }),
  ]);

  const history = subs ?? [];
  /* The last rejected payment, if it is the newest thing that happened and
     nothing live replaced it — the customer needs the owner's reason. */
  const lastRejected =
    !state.subscription && history.length && history[0]?.status === "cancelled" ? history[0] : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold">প্রিমিয়াম সাবস্ক্রিপশন</h1>
        <p className="mt-1 text-[12.5px] text-sand-100/70">লাইভ খামার ক্যামেরা, ২ডি/৩ডি ম্যাপ ও দুধ লাইভ মনিটরিং।</p>
      </div>

      {/* current plan */}
      {state.subscription ? (
        <div
          className={`card border-mint/25 p-5 ${
            state.subscription.status === "grace" ? "bg-amber-500/5" : "bg-leaf-900/20"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-sand-100/60">বর্তমান প্ল্যান</p>
              <p className="mt-0.5 text-[16px] font-bold text-neu-ink">
                {tierLabelBn[state.subscription.tier] ?? state.subscription.tier} —{" "}
                {state.subscription.plan_name_bn}
              </p>
              <p className="mt-1 text-[12px] text-sand-100/70">
                {premiumStatusLabelBn[state.subscription.status]} · শেষ হবে{" "}
                {state.subscription.expires_at
                  ? new Date(state.subscription.expires_at).toLocaleDateString("bn-BD", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })
                  : "—"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold text-mint">{state.daysLeft ?? 0}</p>
              <p className="text-[10.5px] text-sand-100/60">দিন বাকি</p>
            </div>
          </div>

          {state.subscription.status === "grace" && (
            <p className="mt-3 flex items-center gap-2 rounded-lg bg-amber-500/12 px-3 py-2 text-[11.5px] leading-relaxed text-[#a35c07]">
              <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span>মেয়াদ শেষ হয়েছে, গ্রেস পিরিয়ড চলছে। এখনই রিনিউ করলে ক্যামেরা বন্ধ হবে না।</span>
            </p>
          )}

          {/* The manual-payment states. `pending` means the TrxID has been
              reported and an admin is checking it; `cancelled` means it was
              checked and did not match — the reason is shown verbatim. */}
          {state.subscription.status === "pending" && (
            <div className="mt-3 rounded-lg bg-sky-500/10 px-3 py-2.5 text-[11.5px] leading-relaxed text-[#1c5b7a]">
              <p className="flex items-center gap-1.5 font-semibold">
                <Clock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
                <span>পেমেন্ট যাচাই চলছে</span>
              </p>
              <p className="mt-0.5">
                আপনার TrxID জমা হয়েছে
                {state.subscription.payment_ref ? (
                  <> (<span className="font-mono">{state.subscription.payment_ref.split(" | ")[0]}</span>)</>
                ) : null}
                — অ্যাডমিন মিলিয়ে দেখে চালু করে দিলেই লাইভ ক্যামেরা খুলে যাবে। সাধারণত কিছুক্ষণের ব্যাপার।
              </p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/live/farms" className="btn-primary btn-sm">
              <Video className="h-3.5 w-3.5" /> লাইভ দেখুন
            </Link>
            <Link href="/live/plans" className="btn-ghost btn-sm">
              রিনিউ / আপগ্রেড
            </Link>
          </div>

          <PremiumControls
            subNo={state.subscription.sub_no}
            canCancel={state.subscription.status === "active"}
            autoRenew={Boolean(state.subscription.auto_renew)}
          />
        </div>
      ) : lastRejected ? (
        /* The most recent purchase was checked and did not match. The reason
           the owner wrote is the whole point of keeping the row — show it
           instead of the generic "no plan" card. */
        <div className="card border-red-500/25 p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-red-500/12 text-[#a02b21]">
              ✕
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-neu-ink">
                পেমেন্ট যাচাই হয়নি — {lastRejected.sub_no}
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-sand-100/60">
                {lastRejected.cancel_reason ?? "TrxID মিলানো যায়নি।"}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-sand-100/60">
                টাকা কেটে নেওয়া হয়ে থাকলে পেমেন্ট মাধ্যমের সহায়তা নম্বরে যোগাযোগ করুন, অথবা সঠিক TrxID দিয়ে আবার
                পেমেন্ট করুন — অ্যাডমিন যাচাই করে চালু করে দেবেন।
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href="/live/plans" className="btn-primary btn-sm">
                  <CreditCard className="h-3.5 w-3.5" /> আবার পেমেন্ট করুন
                </Link>
                <Link href="/contact" className="btn-ghost btn-sm">
                  যোগাযোগ করুন
                </Link>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="card p-5 text-center">
          <Clapperboard className="mx-auto h-6 w-6 text-neu-accent" strokeWidth={1.75} aria-hidden />
          <p className="mt-2 text-[14px] font-semibold text-neu-ink">আপনার কোনো প্রিমিয়াম প্ল্যান নেই</p>
          <p className="mx-auto mt-1 max-w-sm text-[12px] leading-relaxed text-sand-100/70">
            ১০ মিনিট ফ্রি ট্রায়াল নিয়ে দেখুন, তারপর মাসিক ৳১৪৯ থেকে প্ল্যান নিন।
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href="/live/plans" className="btn-primary btn-sm">
              <CreditCard className="h-3.5 w-3.5" /> প্ল্যান দেখুন
            </Link>
            <Link href="/live/trial" className="btn-ghost btn-sm">
              ফ্রি ট্রায়াল
            </Link>
          </div>
        </div>
      )}

      <PushOptIn signedIn />

      {/* devices */}
      <div className="card p-5">
        <p className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
          <MonitorSmartphone className="h-4 w-4 text-mint" /> ডিভাইস
        </p>
        <p className="mt-1 text-[11.5px] text-sand-100/60">
          আপনার প্ল্যানে সর্বোচ্চ {state.deviceLimit}টি ডিভাইস চলবে।
        </p>
        <ul className="mt-3 space-y-1.5">
          {(devices ?? []).length === 0 ? (
            <li className="text-[11.5px] text-sand-100/60">এখনো কোনো ডিভাইস রেজিস্টার হয়নি</li>
          ) : (
            (devices ?? []).map((d) => (
              <li key={d.id} className="neu-inset-sm flex items-center justify-between rounded-lg px-3 py-2">
                <span className="min-w-0 truncate text-[11.5px] text-sand-100/70">{d.label ?? "অজানা ডিভাইস"}</span>
                <span className="shrink-0 text-[10.5px] text-sand-100/60">
                  {d.last_seen ? new Date(d.last_seen).toLocaleDateString("bn-BD") : ""}
                </span>
              </li>
            ))
          )}
        </ul>
      </div>

      {/* history */}
      <div className="card overflow-hidden">
        <p className="border-b border-neu-line/50 px-4 py-3 text-[13px] font-bold text-neu-ink">সাবস্ক্রিপশন ইতিহাস</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11.5px]">
            <thead className="bg-white/[0.02] text-[10px] uppercase tracking-wider text-sand-100/60">
              <tr>
                <th className="px-4 py-2 font-medium">সাব নং</th>
                <th className="px-4 py-2 font-medium">স্টেটাস</th>
                <th className="px-4 py-2 font-medium">শেষ</th>
                <th className="px-4 py-2 font-medium">টাকা</th>
                <th className="px-4 py-2 font-medium">নোট</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {history.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2 font-mono text-[10.5px]">{s.sub_no}</td>
                  <td className="px-4 py-2">{premiumStatusLabelBn[s.status] ?? s.status}</td>
                  <td className="px-4 py-2 text-sand-100/60">
                    {s.expires_at ? new Date(s.expires_at).toLocaleDateString("bn-BD") : "—"}
                  </td>
                  <td className="px-4 py-2 text-mint">৳{Number(s.amount)}</td>
                  <td className="max-w-[190px] px-4 py-2 text-[10.5px] text-sand-100/60">
                    {s.status === "cancelled" && s.cancel_reason ? s.cancel_reason : "—"}
                  </td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-sand-100/60">
                    কোনো ইতিহাস নেই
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
