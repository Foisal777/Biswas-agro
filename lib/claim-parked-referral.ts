/* Fire-and-forget: ask the server to claim the `?ref=` code parked in a
   cookie (see components/referral-catcher.tsx) for the account that just
   signed in. Called from the signup and login forms — the moment a session
   exists — so a share link clicked earlier counts automatically.

   Never throws and never blocks: referral attribution is a courtesy, not a
   login requirement. A failure is silently ignored; the customer can still
   enter their code by hand from /account/wallet. */
export async function claimParkedReferral(): Promise<void> {
  try {
    await fetch("/api/referral/claim", { method: "POST", cache: "no-store" });
  } catch {
    /* referral must never break a login */
  }
}
