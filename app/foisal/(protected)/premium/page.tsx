import Link from "next/link";
import { db, isDbConfigured } from "@/lib/db";
import { toBn } from "@/lib/format";
import { premiumStatusLabelBn, tierLabelBn } from "@/lib/premium";
import { getPaymentSettings, defaultPaymentSettings } from "@/lib/site-settings";
import { adminHref } from "@/lib/paths";
import { PremiumManager, type AdminPremiumSub } from "@/components/admin/premium-manager";

export const dynamic = "force-dynamic";

type Sub = AdminPremiumSub & {
  started_at: string | null;
  expires_at: string | null;
};

export default async function AdminPremiumPage() {
  let subs: AdminPremiumSub[] = [];
  let trials = 0;
  let devices = 0;
  let sessions = 0;
  let maxAttemptsDefault = defaultPaymentSettings.max_reject_attempts;

  if (isDbConfigured()) {
    try {
      const client = db();
      const [paySettings, fullRes, trialRes, deviceRes, sessionRes] = await Promise.all([
        getPaymentSettings().catch(() => defaultPaymentSettings),
        client
          .from("user_subscriptions")
          .select(
            "id, sub_no, user_id, plan_name_bn, tier, amount, status, started_at, expires_at, payment_method, payment_ref, cancel_reason, reviewed_at, created_at, payment_reject_count, payment_reject_reason, payment_reject_history, payment_max_attempts"
          )
          .order("created_at", { ascending: false })
          .limit(200),
        client.from("trials").select("id", { count: "exact", head: true }),
        client.from("premium_devices").select("id", { count: "exact", head: true }),
        client
          .from("stream_tokens")
          .select("jti", { count: "exact", head: true })
          .gt("expires_at", new Date().toISOString()),
      ]);

      maxAttemptsDefault = paySettings.max_reject_attempts;

      let rawData = fullRes.data;
      if (fullRes.error) {
        const fallback = await client
          .from("user_subscriptions")
          .select(
            "id, sub_no, user_id, plan_name_bn, tier, amount, status, started_at, expires_at, payment_method, payment_ref, cancel_reason, reviewed_at, created_at"
          )
          .order("created_at", { ascending: false })
          .limit(200);
        rawData = fallback.data as typeof rawData;
      }

      const raw = (rawData ?? []) as unknown as Sub[];
      trials = trialRes.count ?? 0;
      devices = deviceRes.count ?? 0;
      sessions = sessionRes.count ?? 0;

      const ids = Array.from(new Set(raw.map((r) => r.user_id).filter(Boolean))) as string[];
      const map = new Map<string, { full_name: string | null; phone: string | null }>();
      if (ids.length) {
        const { data: users } = await client.from("profiles").select("id, full_name, phone").in("id", ids);
        for (const u of users ?? []) map.set(u.id, { full_name: u.full_name, phone: u.phone });
      }
      subs = raw.map((r) => ({
        ...r,
        amount: Number(r.amount),
        payment_reject_count: Math.max(0, Number(r.payment_reject_count ?? 0)),
        customer_name: r.user_id ? map.get(r.user_id)?.full_name ?? null : null,
        customer_phone: r.user_id ? map.get(r.user_id)?.phone ?? null : null,
      }));
    } catch {
      /* offline — the manager renders its empty state */
    }
  }

  const active = subs.filter((s) => s.status === "active" || s.status === "grace");
  const pending = subs.filter((s) => s.status === "pending");
  const mrr = active.reduce(
    (n, s) => n + Number(s.amount) / Math.max(1, Math.round(daysBetween(s.started_at, s.expires_at) / 30)),
    0
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-neu-ink">প্রিমিয়াম সাবস্ক্রিপশন</h1>
          <p className="text-[12px] text-neu-muted">
            {toBn(active.length)}টি সক্রিয় · আনুমানিক মাসিক আয় ৳{toBn(Math.round(mrr))}
          </p>
        </div>
        {pending.length > 0 ? (
          <span className="rounded-full border border-sky-300 bg-sky-50 px-3 py-1 text-[11.5px] font-semibold text-sky-900">
            {toBn(pending.length)}টি পেমেন্ট যাচাইয়ের অপেক্ষায়
          </span>
        ) : null}
      </div>

      {/* tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "সক্রিয় সাবস্ক্রিপশন", value: active.length, tone: "text-leaf-700" },
          { label: "ফ্রি ট্রায়াল শুরু হয়েছে", value: trials, tone: "text-amber-700" },
          { label: "রেজিস্টার্ড ডিভাইস", value: devices, tone: "text-sky-800" },
          { label: "এখন লাইভ দর্শক", value: sessions, tone: "text-neu-accent-strong" },
        ].map((t) => (
          <div key={t.label} className="card p-4">
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-neu-muted">{t.label}</p>
            <p className={`mt-1 text-xl font-bold ${t.tone}`}>{toBn(t.value)}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href={adminHref("plans")} className="btn-ghost btn-sm">
          প্ল্যান ও FAQ ম্যানেজ
        </Link>
        <Link href={adminHref("codes")} className="btn-ghost btn-sm">
          অ্যাক্সেস কোড
        </Link>
        <Link href="/account/premium" className="btn-ghost btn-sm">
          গ্রাহক যা দেখেন
        </Link>
      </div>

      {/* the payment queue — approve / retry (3–5 chances) / cancel / delete */}
      <PremiumManager initial={subs} defaultMaxAttempts={maxAttemptsDefault} />

      {/* legend */}
      <p className="px-1 text-[11.5px] leading-relaxed text-neu-muted">
        চালু করার নিয়ম: গ্রাহকের দেওয়া TrxID বিকাশ/নগদের এসএমএসের সাথে মিলিয়ে দেখুন → <b>যাচাই করে চালু করুন</b>।
        ভুল নম্বর বা TrxID হলে <b>ভুল তথ্য — রি-সাবমিট</b> চাপুন (৩–৫ বার সুযোগ দিতে পারবেন — গ্রাহক আবার ফর্ম পূরণ
        করে জমা দিতে পারবেন)। পুরোপুরি বাতিল করতে <b>বাতিল করুন</b> চাপুন; বাতিল করা বা পুরোনো ইতিহাস সারি{" "}
        <b>মুছুন</b> দিয়ে স্থায়ীভাবে ডিলিট করা যাবে। {premiumStatusLabelBn.cancelled} হওয়া সারিতেও{" "}
        <b>আবার সুযোগ দিন</b> চেপে পুনরায় পেমেন্ট নেওয়া যায়। টায়ার: {Object.values(tierLabelBn).join(" · ")}।
      </p>
    </div>
  );
}

function daysBetween(from: string | null, to: string | null): number {
  if (!from || !to) return 30;
  return Math.max(1, (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000);
}
