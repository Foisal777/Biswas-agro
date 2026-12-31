"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL, isSupabasePublicConfigured } from "@/lib/env";

/* ==========================================================================
   Browser Supabase client — the ONLY client a Client Component may use.
   --------------------------------------------------------------------------
   createBrowserClient stores the session in cookies (via @supabase/ssr), not
   localStorage, so the server can read the same session and the session
   survives a hard reload. The publishable/anon key is public by design; every
   real permission check happens in Postgres RLS.
   ========================================================================== */

let browserClient: SupabaseClient<Database> | null = null;

/* --------------------------------------------------------------------------
   "আমাকে মনে রাখুন" (remember me)
   --------------------------------------------------------------------------
   @supabase/ssr always writes the session cookie with a 400-day max-age, so the
   checkbox cannot change the cookie itself. Instead the choice is remembered
   here and AuthProvider signs the visitor out once per browser session when the
   box was left unchecked — session-only behaviour, no fake switch.
   -------------------------------------------------------------------------- */
const REMEMBER_KEY = "ba:remember";

/* "This browser session already booted" marker.
   --------------------------------------------------------------------------
   It used to live in sessionStorage — which is PER TAB. On a PC the owner
   works with many tabs/windows open: log in (unchecked) in tab 1, open tab 2
   and AuthProvider found no marker, concluded "new browser session", and
   called signOut() — deleting the SHARED session cookie, so every tab was
   logged out and a refresh anywhere looked like "login doesn't stick".
   Mobile (effectively one tab) never hit it.

   A cookie with NO Max-Age/Expires is a session cookie: one browser session
   (all windows/tabs), deleted when the browser closes — exactly the scope
   "once per browser session" means. sessionStorage is still written for
   same-tab back-compat, but the cookie is the marker that counts. */
const BOOT_COOKIE = "ba-boot";

export function markBooted() {
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${BOOT_COOKIE}=1; path=/; SameSite=Lax${secure}`;
  } catch {
    /* cookies blocked — sessionStorage below still covers this tab */
  }
  try {
    sessionStorage.setItem("ba:boot", "1");
  } catch {
    /* private mode — the cookie above still covers this browser session */
  }
}

export function hasBootMarker(): boolean {
  try {
    if (
      document.cookie
        .split(";")
        .some((part) => part.trim() === `${BOOT_COOKIE}=1`)
    ) {
      return true;
    }
  } catch {
    /* fall through to sessionStorage */
  }
  try {
    return sessionStorage.getItem("ba:boot") === "1";
  } catch {
    return false;
  }
}

export function setRememberSession(remember: boolean) {
  try {
    localStorage.setItem(REMEMBER_KEY, remember ? "1" : "0");
  } catch {
    /* private mode — the cookie still works, just always persistent */
  }
  /* Mark this browser session as already booted: AuthProvider's
     session-only sign-out must never kill a session that was created
     seconds ago in this same browser session (admin login as the first
     page, remember unchecked, then opening the storefront used to sign
     the owner straight back out). */
  markBooted();
}

/** null = never asked (treat as remembered) */
export function readRememberSession(): boolean | null {
  try {
    const raw = localStorage.getItem(REMEMBER_KEY);
    return raw === null ? null : raw === "1";
  } catch {
    return null;
  }
}

/** True when the public Supabase keys exist (hide Google login etc. if not). */
export const supabaseConfigured = isSupabasePublicConfigured;

export function createClient(): SupabaseClient<Database> {
  if (browserClient) return browserClient;

  if (!isSupabasePublicConfigured) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY."
    );
  }

  browserClient = createBrowserClient<Database>(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    auth: {
      /* Keep the access token fresh while a tab sits open. With auto-refresh
         OFF, a PC tab left idle past the 1-hour JWT expiry kept a dead token
         in memory and the next client read 401'd, so the session looked
         "logged out" even though the refresh token was still valid. supabase-js
         serialises refreshes across tabs with the Web Locks API and re-reads
         the stored session under that lock, so several PC tabs never redeem
         the same single-use refresh token. */
      autoRefreshToken: true,
    },
    cookieOptions: { path: "/", sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 400 },
  });
  return browserClient;
}

/** Alias kept for readable call sites: `supabase.auth.signInWithPassword(...)`. */
export const createBrowserSupabaseClient = createClient;
