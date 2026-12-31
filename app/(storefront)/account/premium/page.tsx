import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, Clapperboard, Clock, CreditCard, MonitorSmartphone, RefreshCw, Video, XCircle } from "lucide-react";
import { currentUser } from "@/lib/api";
import { DbUnavailable } from "@/components/account/db-unavailable";
import { db, isDbConfigured } from "@/lib/db";
import { toBn } from "@/lib/format";
import { resolvePremiumState, premiumStatusLabelBn, tierLabelBn } from "@/lib/premium";
import { getPaymentSettings, defaultPaymentSettings } from "@/lib/site-settings";
import { PushOptIn } from "@/components/push-opt-in";
import { PremiumControls } from "@/components/live/premium-controls";

export const dynamic = "force-dynamic";

export const metadata = { title: "প্রিমিয়াম সাবস্ক্রিপশন", robots: { index: false } };

type SubExtra = {
  payment_reject_count?: number | null;
  payment_reject_reason?: string | null;
  payment_max_attempts?: number | null;
};

function payPageHref(sub: { payment_method?: string | null; sub_no: string }): string | null {
  const method = (sub.payment_method ?? "").trim().toLowerCase();
  if (!method || method === "cod" || method === "sslcommerz") return null;
  return `/payment/${encodeURIComponent(method)}?sub=${encodeURIComponent(sub.sub_no)}`;
}

export default async function AccountPremiumPage() {
  if (!isDbConfigured()) return <DbUnavailable />;

  const user = await currentUser().catch(() => null);
  if (!user) redirect("/login?next=/account/premium");

  const [state, paySettings, subsRes, devicesRes] = await Promise.all([
    resolvePremiumState(user.id, user.role, undefined),
    getPaymentSettings().catch(() => defaultPaymentSettings),
    db()
      .from("user_subscriptions")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    db().from("premium_devices").select("*").eq("user_id", user.id).order("last_seen", { ascending: false }),
  ]);

  const history = subsRes.data ?? [];
  const devices = devicesRes.data ?? [];
  const pendingSub =
    !state.subscription || state.subscription.status === "pending"
      ? (history.find((s) => s.status === "pending") ?? null)
      : null;
  const lastRejected =
    !state.subscription && !pendingSub && history.length && history[0]?.status === "cancelled"
      ? history[0]
      : null;

  const pendingExtra = (pendingSub ?? {}) as SubExtra;
  const pendingRejectCount = Math.max(0, Number(pendingExtra.payment_reject_count ?? 0));
  const pendingMaxAttempts =
    typeof pendingExtra.payment_max_attempts === "number" && pendingExtra.payment_max_attempts >= 1
      ? Math.min(10, Math.round(pendingExtra.payment_max_attempts))
      : paySettings.max_reject_attempts;
  const pendingRemaining = Math.max(0, pendingMaxAttempts - pendingRejectCount);
  const pendingPayUrl = pendingSub ? payPageHref(pendingSub) : null;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold text-neu-ink">প্রিমিয়াম সাবস্ক্রিপশন</h1>
        <p className="mt-1 text-[12.5px] text-neu-muted">
          লাইভ খামার ক্যামেরা, ২ডি/৩ডি ম্যাপ ও দুধ লাইভ মনিটরিং।
        </p>
      </div>

      {/* current active/grace plan OR pending retry/verification card */}
      {state.subscription && state.subscription.status !== "pending" ? (
        <div
          className={`card border-neu-accent/30 p-5 ${
            state.subscription.status === "grace" ? "bg-amber-50/70" : "bg-neu-accent-soft/40"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-neu-muted">বর্তমান প্ল্যান</p>
              <p className="mt-0.5 text-[16px] font-bold text-neu-ink">
                {tierLabelBn[state.subscription.tier] ?? state.subscription.tier} —{" "}
                {state.subscription.plan_name_bn}
              </p>
              <p className="mt-1 text-[12px] text-neu-muted">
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
              <p className="text-2xl font-bold text-leaf-700">{toBn(state.daysLeft ?? 0)}</p>
              <p className="text-[10.5px] text-neu-muted">দিন বাকি</p>
            </div>
          </div>

          {state.subscription.status !== "grace" && !state.subscription.auto_renew && (
            <p className="mt-3 flex items-center gap-2 rounded-lg border border-neu-line bg-neu-sunken px-3 py-2 text-[11.5px] leading-relaxed text-neu-muted">
              <Clock className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span>নবায়ন বন্ধ করা হয়েছে — মেয়াদ শেষ হওয়ার দিন পর্যন্ত সব সুবিধা চালু থাকবে, এরপর স্বয়ংক্রিয়ভাবে শেষ হবে।</span>
            </p>
          )}

          {state.subscription.status === "grace" && (
            <p className="mt-3 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11.5px] leading-relaxed text-amber-900">
              <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span>মেয়াদ শেষ হয়েছে, তাই লাইভ ক্যামেরা এখন বন্ধ। রিনিউ করলে সাথে সাথে আবার চালু হবে।</span>
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {state.isPremium ? (
              <>
                <Link href="/live/farms" className="btn-primary btn-sm">
                  <Video className="h-3.5 w-3.5" /> লাইভ দেখুন
                </Link>
                <Link href="/live/plans" className="btn-ghost btn-sm">
                  রিনিউ / আপগ্রেড
                </Link>
              </>
            ) : (
              <Link href="/live/plans" className="btn-primary btn-sm">
                এখনই রিনিউ করুন
              </Link>
            )}
          </div>

          <PremiumControls
            subNo={state.subscription.sub_no}
            canCancel={state.subscription.status === "active" && Boolean(state.subscription.auto_renew)}
            autoRenew={Boolean(state.subscription.auto_renew)}
            daysLeft={state.daysLeft ?? 0}
          />
        </div>
      ) : pendingSub ? (
        <div
          className={`card p-5 ${
            pendingRejectCount > 0 ? "border-amber-300 bg-amber-50/70" : "border-sky-300 bg-sky-50/60"
          }`}
        >
          <div className="flex items-start gap-3">
            <span
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                pendingRejectCount > 0 ? "bg-amber-200/70 text-amber-900" : "bg-sky-200/70 text-sky-900"
              }`}
            >
              {pendingRejectCount > 0 ? (
                <RefreshCw className="h-4.5 w-4.5" strokeWidth={2} aria-hidden />
              ) : (
                <Clock className="h-4.5 w-4.5" strokeWidth={2} aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[14px] font-bold text-neu-ink">
                  {pendingRejectCount > 0
                    ? pendingRemaining > 0
                      ? "পেমেন্ট তথ্য মেলেনি — আবার জমা দিন"
                      : "সর্বোচ্চ ভুল চেষ্টা শেষ — হেল্পলাইনে যোগাযোগ করুন"
                    : pendingSub.payment_ref
                      ? "পেমেন্ট যাচাই চলছে"
                      : "পেমেন্ট তথ্য জমা দিন"}
                </p>
                <span className="font-mono text-[11px] font-semibold text-neu-muted">{pendingSub.sub_no}</span>
              </div>
              <p className="mt-1 text-[12px] text-neu-muted">
                প্ল্যান: <span className="font-semibold text-neu-ink">{pendingSub.plan_name_bn}</span> · ৳
                {toBn(Number(pendingSub.amount))}
              </p>

              {pendingRejectCount > 0 ? (
                <div className="mt-2.5 space-y-1.5 rounded-xl border border-amber-300 bg-white/80 p-3 text-[12px] leading-relaxed text-amber-950">
                  {pendingExtra.payment_reject_reason ? (
                    <p>
                      <span className="font-semibold">অ্যাডমিনের নোট:</span> {pendingExtra.payment_reject_reason}
                    </p>
                  ) : null}
                  <p className="font-semibold">
                    {pendingRemaining > 0
                      ? `বাকি সুযোগ: ${toBn(pendingRemaining)}/${toBn(pendingMaxAttempts)} বার (ভুল হয়েছে: ${toBn(pendingRejectCount)} বার)`
                      : `চেষ্টা শেষ: ${toBn(pendingRejectCount)}/${toBn(pendingMaxAttempts)} বার`}
                  </p>
                </div>
              ) : pendingSub.payment_ref ? (
                <p className="mt-2 text-[12px] leading-relaxed text-sky-900">
                  আপনার TrxID জমা হয়েছে (
                  <span className="font-mono font-semibold">{pendingSub.payment_ref.split(" | ")[0]}</span>) — অ্যাডমিন
                  মিলিয়ে দেখে চালু করে দিলেই লাইভ ক্যামেরা খুলে যাবে।
                </p>
              ) : (
                <p className="mt-2 text-[12px] leading-relaxed text-sky-900">
                  প্ল্যানটি চালু করতে আপনার পাঠানো মোবাইল নম্বর ও TrxID জমা দিন।
                </p>
              )}

              <div className="mt-3.5 flex flex-wrap gap-2">
                {pendingPayUrl && (pendingRemaining > 0 || pendingRejectCount === 0) ? (
                  <Link href={pendingPayUrl} className="btn-primary btn-sm">
                    <RefreshCw className="h-3.5 w-3.5" />
                    {pendingRejectCount > 0
                      ? "সঠিক নম্বর ও TrxID আবার জমা দিন"
                      : pendingSub.payment_ref
                        ? "পেমেন্ট স্ট্যাটাস দেখুন"
                        : "পেমেন্ট তথ্য জমা দিন"}
                  </Link>
                ) : null}
                <Link href="/contact" className="btn-ghost btn-sm">
                  হেল্পলাইন / যোগাযোগ
                </Link>
              </div>
            </div>
          </div>
        </div>
      ) : lastRejected ? (
        <div className="card border-red-300 bg-red-50/70 p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-red-200/70 text-red-800">
              <XCircle className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[13.5px] font-bold text-neu-ink">
                পেমেন্ট যাচাই হয়নি — {lastRejected.sub_no}
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-red-900">
                {lastRejected.cancel_reason ?? "TrxID মিলানো যায়নি।"}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-neu-muted">
                টাকা কেটে নেওয়া হয়ে থাকলে হেল্পলাইনে যোগাযোগ করুন, অথবা আবার সঠিক TrxID দিয়ে নতুন করে প্ল্যান নিন।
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
          {state.trial?.expiresAt && !state.trial.active ? (
            <>
              <p className="mx-auto mt-1 max-w-sm text-[12px] leading-relaxed text-amber-900/80">
                আপনি ইতিমধ্যে আপনার ফ্রি ট্রায়াল ব্যবহার করেছেন। সব লাইভ ক্যামেরা দেখতে প্রিমিয়াম প্ল্যান নিন।
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Link href="/live/plans" className="btn-primary btn-sm">
                  <CreditCard className="h-3.5 w-3.5" /> প্রিমিয়াম প্ল্যান দেখুন
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="mx-auto mt-1 max-w-sm text-[12px] leading-relaxed text-neu-muted">
                ফ্রি ট্রায়াল নিয়ে দেখুন, তারপর পছন্দের প্ল্যান নিন।
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Link href="/live/plans" className="btn-primary btn-sm">
                  <CreditCard className="h-3.5 w-3.5" /> প্ল্যান দেখুন
                </Link>
                <Link href="/live/trial" className="btn-ghost btn-sm">
                  ফ্রি ট্রায়াল
                </Link>
              </div>
            </>
          )}
        </div>
      )}

      <PushOptIn signedIn />

      {/* devices */}
      <div className="card p-5">
        <p className="flex items-center gap-1.5 text-[13px] font-bold text-neu-ink">
          <MonitorSmartphone className="h-4 w-4 text-leaf-700" /> ডিভাইস
        </p>
        <p className="mt-1 text-[11.5px] text-neu-muted">
          আপনার প্ল্যানে সর্বোচ্চ {toBn(state.deviceLimit)}টি ডিভাইস চলবে।
        </p>
        <ul className="mt-3 space-y-1.5">
          {devices.length === 0 ? (
            <li className="text-[11.5px] text-neu-muted">এখনো কোনো ডিভাইস রেজিস্টার হয়নি</li>
          ) : (
            devices.map((d) => (
              <li key={d.id} className="neu-inset-sm flex items-center justify-between rounded-lg px-3 py-2">
                <span className="min-w-0 truncate text-[11.5px] text-neu-ink">{d.label ?? "অজানা ডিভাইস"}</span>
                <span className="shrink-0 text-[10.5px] text-neu-muted">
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
            <thead className="bg-black/[0.025] text-[10.5px] uppercase tracking-wider text-neu-muted">
              <tr>
                <th className="px-4 py-2 font-semibold">সাব নং</th>
                <th className="px-4 py-2 font-semibold">স্টেটাস</th>
                <th className="px-4 py-2 font-semibold">শেষ</th>
                <th className="px-4 py-2 font-semibold">টাকা</th>
                <th className="px-4 py-2 font-semibold">নোট / অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neu-line/40">
              {history.map((s) => {
                const ex = s as SubExtra;
                const retryHref = s.status === "pending" ? payPageHref(s) : null;
                const rejects = Math.max(0, Number(ex.payment_reject_count ?? 0));
                const cap =
                  typeof ex.payment_max_attempts === "number" && ex.payment_max_attempts >= 1
                    ? ex.payment_max_attempts
                    : paySettings.max_reject_attempts;
                return (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-neu-ink">{s.sub_no}</td>
                    <td className="px-4 py-2.5 text-neu-ink">{premiumStatusLabelBn[s.status] ?? s.status}</td>
                    <td className="px-4 py-2.5 text-neu-muted">
                      {s.expires_at ? new Date(s.expires_at).toLocaleDateString("bn-BD") : "—"}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-leaf-700">৳{toBn(Number(s.amount))}</td>
                    <td className="max-w-[220px] px-4 py-2.5 text-[11px] text-neu-muted">
                      {s.status === "pending" && retryHref && rejects < cap ? (
                        <Link href={retryHref} className="font-semibold text-leaf-700 hover:underline">
                          {rejects > 0
                            ? `পুনরায় জমা দিন (বাকি ${toBn(cap - rejects)} বার)`
                            : s.payment_ref
                              ? "স্ট্যাটাস দেখুন"
                              : "পেমেন্ট জমা দিন"}
                        </Link>
                      ) : s.status === "cancelled" && s.cancel_reason ? (
                        s.cancel_reason
                      ) : ex.payment_reject_reason ? (
                        ex.payment_reject_reason
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
              {history.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-neu-muted">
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
