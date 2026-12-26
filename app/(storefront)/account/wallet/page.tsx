import type { Metadata } from "next";
import { currentUser } from "@/lib/api";
import { DbUnavailable } from "@/components/account/db-unavailable";
import { db, isDbConfigured } from "@/lib/db";
import {
  getReferralSettings,
  getWalletBreakdown,
  getWalletLedger,
  getWalletSummary,
} from "@/lib/referral";
import { WalletPanel, type ReferredAccount } from "@/components/account/wallet-panel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "ওয়ালেট ও রেফারেল",
  robots: { index: false, follow: false, nocache: true },
};

/* /account/wallet
   --------------------------------------------------------------------------
   The page `credit_referral()`'s notification links to. Without it the "you
   earned ৳45" message opened a 404, which is worse than not sending it.

   Read-only on the server: balance, ledger and the referral settings that make
   the copy truthful. The code claim posts to /api/referral.
   ------------------------------------------------------------------------ */
export default async function AccountWalletPage() {
  /* No database → do not crash; the panel explains why. */
  if (!isDbConfigured()) return <DbUnavailable />;

  const user = await currentUser();
  if (!user) return null;

  const [summary, breakdown, ledger, settings] = await Promise.all([
    getWalletSummary(user.id),
    getWalletBreakdown(user.id),
    getWalletLedger(user.id, 30),
    getReferralSettings(),
  ]);

  let code: string | null = null;
  let referredBy: string | null = null;
  let invited = 0;
  let invitees: ReferredAccount[] = [];

  try {
    const { data } = await db()
      .from("profiles")
      .select("referral_code, referred_by")
      .eq("id", user.id)
      .maybeSingle();
    code = data?.referral_code ?? null;
    referredBy = data?.referred_by ?? null;

    /* ONE query answers both questions: the exact total (count) and — up to
       the cap — who they are. Asking twice was how the number and the list
       could disagree. */
    const { data: joined, count } = await db()
      .from("profiles")
      .select("id, full_name, phone, email, referred_at", { count: "exact" })
      .eq("referred_by", user.id)
      .order("referred_at", { ascending: false })
      .limit(60);

    invitees = (joined ?? []).map((p) => ({
      id: p.id,
      full_name: p.full_name ?? null,
      phone: p.phone ?? null,
      email: p.email ?? null,
      referred_at: p.referred_at ?? null,
    }));
    invited = Math.max(count ?? 0, invitees.length);
  } catch {
    /* a DB blip must not blank the balance the customer opened the page for */
  }

  /* An influencer sees their promo code here too — that is the thing they
     actually paste into posts. */
  let promo: { code: string; share_token: string | null; value: number; type: string } | null = null;
  try {
    const { data } = await db()
      .from("coupons")
      .select("code, share_token, value, type")
      .eq("funder_user_id", user.id)
      .eq("audience", "influencer")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) {
      promo = {
        code: data.code,
        share_token: data.share_token ?? null,
        value: Number(data.value),
        type: data.type,
      };
    }
  } catch {
    /* no promo — the page is still complete without it */
  }

  return (
    <WalletPanel
      code={code}
      promo={promo}
      balance={summary.balance}
      breakdown={breakdown}
      maxPercent={summary.max_percent}
      invited={invited}
      invitees={invitees}
      commissionPercent={settings.commission_percent}
      minOrder={settings.min_order}
      enabled={settings.enabled}
      alreadyReferred={Boolean(referredBy)}
      ledger={ledger}
    />
  );
}
