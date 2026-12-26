import { db, isDbConfigured } from "@/lib/db";
import { WalletManager, type ReferrerRow, type InvitedAccount } from "@/components/admin/wallet-manager";

export const dynamic = "force-dynamic";

/* /foisal/wallet — ওয়ালেট ও রেফারেল
   --------------------------------------------------------------------------
   ONLY the accounts that actually brought somebody in. A profile with a
   referral code but zero `referred_by` children is noise on this screen: it
   crowds out the people who did the work and hides how many each one brought.

   So the list is built backwards from the referral edges themselves:
     profiles.referred_by → the inviter,  profiles.referred_at → when.

   Each row then carries what the admin actually needs:
     • invited_count      — how many accounts this person referred
     • referral_earned    — commission they actually kept (referral ledger rows
                            net of the clawbacks a cancelled order caused)
     • referral_debt      — clawback that could not be taken because it had
                            already been spent; recovered from the next one
     • last_referred_at   — is the link still working?
     • invited[]          — who they were, for the expandable detail

   Money still only moves through wallet_apply(); this page never touches the
   arithmetic, it only lists and links to the adjustment modal.
   ------------------------------------------------------------------------ */

type LinkRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  referred_by: string | null;
  referred_at: string | null;
};

const ACCOUNT_COLS =
  "id, full_name, phone, email, wallet_balance, wallet_earned, wallet_spent, referral_code, referral_debt";

export default async function AdminWalletPage() {
  let rows: ReferrerRow[] = [];
  /* The wallet cap is an admin setting (সেটিংস → ওয়ালেট), never a constant.
     Showing a hard-coded 30 % next to a store configured for 50 % is exactly
     the kind of small lie that makes an operator distrust the panel. */
  let walletMaxPercent = 30;

  if (isDbConfigured()) {
    try {
      /* 1. every referral edge — the inviter is `referred_by`. Only these
            columns, because the count is all we need from the child side. */
      const { data: referralSetting } = await db()
        .from("site_settings")
        .select("value")
        .eq("key", "referral")
        .maybeSingle();
      const configured = Number(
        (referralSetting?.value as Record<string, unknown> | null)?.wallet_max_percent
      );
      if (Number.isFinite(configured) && configured > 0) walletMaxPercent = configured;

      const { data: links } = await db()
        .from("profiles")
        .select("id, full_name, phone, email, referred_by, referred_at")
        .not("referred_by", "is", null)
        .order("referred_at", { ascending: false })
        .limit(2000);

      const byReferrer = new Map<string, InvitedAccount[]>();
      for (const link of (links ?? []) as LinkRow[]) {
        const inviter = link.referred_by;
        if (!inviter) continue;
        const list = byReferrer.get(inviter) ?? [];
        list.push({
          id: link.id,
          full_name: link.full_name,
          phone: link.phone,
          email: link.email,
          referred_at: link.referred_at,
        });
        byReferrer.set(inviter, list);
      }

      const ids = [...byReferrer.keys()];
      if (ids.length) {
        /* 2. the inviters themselves, plus 3. what the referral programme has
              actually paid them (the ledger, not a guess). */
        const [{ data: people }, { data: credits }] = await Promise.all([
          db().from("profiles").select(ACCOUNT_COLS).in("id", ids),
          db()
            .from("wallet_transactions")
            .select("user_id, amount")
            /* The two clawback kinds are the same commission moving back, so
               the panel shows what the inviter actually kept — not a total
               that includes a commission a cancelled order took away. */
            .in("kind", ["referral", "referral_reversal", "referral_repay"])
            .in("user_id", ids)
            .limit(5000),
        ]);

        const earnedBy = new Map<string, number>();
        for (const t of credits ?? []) {
          earnedBy.set(t.user_id, (earnedBy.get(t.user_id) ?? 0) + Number(t.amount ?? 0));
        }

        rows = (
          (people ?? []) as Omit<
            ReferrerRow,
            "invited_count" | "referral_earned" | "last_referred_at" | "invited"
          >[]
        )
          .map((p) => {
            const invited = byReferrer.get(p.id) ?? [];
            return {
              ...p,
              invited_count: invited.length,
              referral_earned: earnedBy.get(p.id) ?? 0,
              last_referred_at: invited[0]?.referred_at ?? null,
              invited,
            };
          })
          .sort(
            (a, b) =>
              b.invited_count - a.invited_count ||
              Number(b.wallet_balance ?? 0) - Number(a.wallet_balance ?? 0)
          );
      }
    } catch {
      rows = [];
    }
  }

  return <WalletManager initial={rows} walletMaxPercent={walletMaxPercent} />;
}
