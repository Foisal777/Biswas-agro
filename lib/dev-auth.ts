import { normalizeRole } from "./session";
import type { UserRole } from "./types";

/* ==========================================================================
   lib/dev-auth.ts — a LOCAL-ONLY stand-in for a Supabase session
   --------------------------------------------------------------------------
   Why this file exists
   --------------------
   Without a real Supabase project (a fresh clone, a laptop with no .env.local,
   a preview sandbox) there is no way to obtain a session cookie, so the admin
   panel can never be opened: every request is "signed out" and the login form
   can only ever answer "Supabase is not configured". That is correct for
   production, but it made the panel impossible to work on locally — and it is
   indistinguishable from "admin login is broken" for whoever is testing.

   Turning it on (development only)
   --------------------------------
     SUPABASE_DEV_USER_ID=11111111-1111-1111-1111-111111111111
     SUPABASE_DEV_USER_ROLE=admin          # admin | manager | staff | seller | premium | customer
     SUPABASE_DEV_USER_EMAIL=dev@local     # optional, shown in the panel
     SUPABASE_DEV_USER_NAME="ডেভ অ্যাডমিন"  # optional

   With SUPABASE_DEV_USER_ID set, every request is treated as that person —
   middleware, server components and the panel APIs all agree, so /foisal opens
   straight into the dashboard with no password.

   Why this is SAFE
   ----------------
     • `NODE_ENV === "production"` returns null FIRST. A variable that leaks
       into a production environment is inert; it cannot grant a session.
     • DEV_AUTH_DISABLED=1 switches it off without deleting the variable.
     • The identity is read from the server environment; nothing in the browser
       can set it (no cookie, no query parameter, no header).
     • It never talks to Supabase — no token is minted, nothing is written.

   The old version of this override lived inline in two files and always
   produced role "customer", so even with it switched on the panel answered
   "not_admin". One helper, one role, one place.
   ========================================================================== */

export type DevIdentity = {
  /** Stands in for auth.users.id (profiles.id). */
  id: string;
  email: string;
  name: string;
  role: UserRole;
};

/**
 * The dev identity for this request, or null when the override is off.
 *
 * Called per request (not cached at module scope) so `next dev` picks up an
 * .env.local edit after a restart and a production build can never see it.
 */
export function devAuthIdentity(): DevIdentity | null {
  /* Hard production guard — first statement, before any env read. */
  if (process.env.NODE_ENV === "production") return null;
  if (process.env.DEV_AUTH_DISABLED === "1") return null;

  const id = (process.env.SUPABASE_DEV_USER_ID ?? "").trim();
  if (!id) return null;

  return {
    id,
    email: (process.env.SUPABASE_DEV_USER_EMAIL ?? "dev-admin@local").trim(),
    name: (process.env.SUPABASE_DEV_USER_NAME ?? "ডেভ অ্যাডমিন").trim(),
    /* Default to admin: the point of the override is to open the panel. */
    role: normalizeRole((process.env.SUPABASE_DEV_USER_ROLE ?? "admin").trim()),
  };
}

/** True when the panel is running on the local stand-in session. */
export function isDevAuthEnabled(): boolean {
  return devAuthIdentity() !== null;
}
