"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AuthContext, useAuth, type AuthState } from "@/components/auth/auth-context";
import { isSupabasePublicConfigured } from "@/lib/env";
import { hasPanelShortcut } from "@/lib/permissions";
import { normalizeCustomRole, normalizeRole, type SessionUser } from "@/lib/session";
import { hasSupabaseSessionCookieInHeader } from "@/lib/session-cookie";

/* ==========================================================================
   AuthProvider — one source of truth for "who is signed in" in the browser
   --------------------------------------------------------------------------
   The server renders the first paint with the session it already read, so
   there is no flash of the logged-out header. From then on Supabase's
   `onAuthStateChange` keeps it live: signing in or out in any tab updates the
   header immediately, with no page reload.

   The role and display name come from the user's OWN `profiles` row (RLS
   allows `id = auth.uid()` only), never from a token we minted ourselves.
   ========================================================================== */

type ProfileRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  role: string | null;
  custom_role?: string | null;
  is_seller?: boolean | null;
};

/** True when a Supabase SSR session cookie exists in the browser.
 *
 *  The rule lives in lib/session-cookie.ts, shared with the Edge middleware —
 *  one definition of "signed in". Reading the cookie does NOT import
 *  supabase-js: anonymous visitors still never download it. */
function hasSupabaseSessionCookie(): boolean {
  if (typeof document === "undefined") return false;
  return hasSupabaseSessionCookieInHeader(document.cookie);
}

export function AuthProvider({
  initialUser,
  children,
}: {
  initialUser: SessionUser | null;
  children: ReactNode;
}) {
  const [user, setUser] = useState<SessionUser | null>(initialUser);
  /* Always start `false` so SSR HTML and initial client hydration match even
     when a browser carries an `sb-*-auth-token` cookie (storefront layouts pass
     `initialUser={null}` for edge caching). Reading `document.cookie` inside
     `useState` caused React hydration mismatch #418 on logged-in visits. */
  const [loading, setLoading] = useState(false);

  /*
   * "আমাকে মনে রাখুন" unchecked → session-only login.
   * The cookie from @supabase/ssr is always long-lived, so a fresh browser
   * session signs the visitor out once. Doing it here, not in the login form,
   * also covers a tab that was merely reopened.
   *
   * The "already booted" marker is a browser-SESSION cookie (see
   * hasBootMarker/markBooted in lib/supabase/client.ts), shared by every tab
   * and window. It used to be sessionStorage — per-tab — so on a PC simply
   * opening a second tab looked like a new browser session and this effect
   * signed the owner out of everywhere, cookie included.
   */
  useEffect(() => {
    if (!isSupabasePublicConfigured || !hasSupabaseSessionCookie()) return;
    let disposed = false;
    // supabase-js is ~180 KB, so skip importing it completely for anonymous
    // visitors who have no session cookie.
    void (async () => {
      const { createClient, readRememberSession, hasBootMarker, markBooted } =
        await import("@/lib/supabase/client");
      if (disposed || readRememberSession() !== false) return;
      if (hasBootMarker()) return;
      /* Fresh-session guard: the boot marker is a session cookie, and on a PC
         it can be missing for reasons that are NOT a browser restart (cookie
         cleanup, a sign-in path that never set it — magic link, restored
         tab). Killing the session then reads as "sign in, refresh, logged
         out". A session whose actual sign-in (last_sign_in_at, unaffected by
         token refresh) is recent is never ended here; only a genuinely old
         session in a new browser session gets the session-only sign-out. */
      const supabase = createClient();
      const { data: sessionData } = await supabase.auth
        .getSession()
        .catch(() => ({ data: { session: null } }));
      const lastSignIn = sessionData.session?.user?.last_sign_in_at;
      const lastSignInMs = lastSignIn ? new Date(lastSignIn).getTime() : NaN;
      /* Unknown sign-in time (admin-created / phone accounts can carry a
         null last_sign_in_at) is NOT proof of an old session — never end
         a session on missing evidence. */
      const signedInRecently =
        !Number.isFinite(lastSignInMs) ||
        Date.now() - lastSignInMs < 12 * 60 * 60 * 1000;
      markBooted();
      if (disposed || signedInRecently) return;
      await supabase.auth.signOut().catch(() => {
        /* nothing to end */
      });
    })();
    return () => {
      disposed = true;
    };
  }, []);

  const loadProfile = useCallback(async (authUser: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }) => {
    const fallback: SessionUser = {
      id: authUser.id,
      name: (authUser.user_metadata?.full_name as string | undefined) ?? null,
      email: authUser.email ?? null,
      phone: null,
      role: "customer",
      avatarUrl: null,
      isSeller: false,
    };

    if (!isSupabasePublicConfigured) return fallback;

    try {
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      let { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, phone, avatar_url, role, custom_role, is_seller")
        .eq("id", authUser.id)
        .maybeSingle<ProfileRow>();

      /* Retry without custom_role on older schemas missing that column. */
      if (error) {
        const retry = await supabase
          .from("profiles")
          .select("id, full_name, phone, avatar_url, role, is_seller")
          .eq("id", authUser.id)
          .maybeSingle<ProfileRow>();
        data = retry.data;
        error = retry.error;
      }

      if (!data) return fallback;

      const resolvedRole = normalizeRole(data.role);
      const customRole = resolvedRole === "admin" ? null : normalizeCustomRole(data.custom_role);
      let customRoleLabelBn: string | null = null;
      let customRoleLabelEn: string | null = null;

      /* Only team members with a custom designation pay for this single-row lookup. */
      if (customRole) {
        try {
          type UntypedLookup = {
            from: (table: string) => {
              select: (cols: string) => {
                eq: (col: string, val: string) => {
                  maybeSingle: <T>() => Promise<{ data: T | null }>;
                };
              };
            };
          };
          const { data: cr } = await (supabase as unknown as UntypedLookup)
            .from("custom_roles")
            .select("label_bn, label_en")
            .eq("slug", customRole)
            .maybeSingle<{ label_bn?: string | null; label_en?: string | null }>();
          customRoleLabelBn = cr?.label_bn ?? null;
          customRoleLabelEn = cr?.label_en ?? null;
        } catch {
          /* fall back to slug formatting if custom_roles is unavailable */
        }
      }

      return {
        id: authUser.id,
        name: data.full_name ?? fallback.name,
        email: authUser.email ?? null,
        phone: data.phone ?? null,
        role: resolvedRole,
        customRole,
        customRoleLabelBn,
        customRoleLabelEn,
        canAccessPanel: hasPanelShortcut(resolvedRole, customRole),
        avatarUrl: data.avatar_url ?? null,
        isSeller: Boolean(data.is_seller) || resolvedRole === "seller",
      } satisfies SessionUser;
    } catch {
      return fallback;
    }
  }, []);

  const initialUserId = initialUser?.id ?? null;

  useEffect(() => {
    /* Anonymous first-time visitors have no sb-*-auth-token cookie, so avoid
       downloading and executing the ~180 KB Supabase SDK on mobile page load.
       Signed-in visitors (or anyone arriving after login) always have the
       cookie and immediately hydrate their live session & avatar. */
    if (!isSupabasePublicConfigured || (!initialUserId && !hasSupabaseSessionCookie())) {
      setLoading(false);
      return;
    }

    if (!initialUserId) setLoading(true);
    let disposed = false;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      const { createClient, markBooted } = await import("@/lib/supabase/client");
      if (disposed) return;
      const supabase = createClient();

    // Initial read: covers a page that was cached, or a session restored in
    // another tab before this one mounted.
    void (async () => {
      /* Local cookie session first: it needs no network, so the header
         shows the signed-in user immediately on refresh instead of
         waiting on (or being cleared by) a validation round-trip. */
      const { data: localSession } = await supabase.auth
        .getSession()
        .catch(() => ({ data: { session: null } }));
      if (!disposed && localSession.session?.user && localSession.session.user.id !== initialUserId) {
        const next = await loadProfile(localSession.session.user);
        if (!disposed) {
          setUser(next);
          setLoading(false);
        }
      }
      let { data, error } = await supabase.auth.getUser();
      /* A transient failure (network/timeout, or a refresh-token rotation
         racing middleware/another tab on this very reload) must not paint
         the header as logged out while the session cookie is still here —
         that is exactly "refresh → automatically logged out" on a PC.
         Retry once, then fall back to the cookie session for display; a
         definitive auth rejection with no session still signs out below. */
      if (!data.user && hasSupabaseSessionCookie()) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        if (disposed) return;
        ({ data, error } = await supabase.auth.getUser());
        if (!data.user) {
          const { data: sessionData } = await supabase.auth
            .getSession()
            .catch(() => ({ data: { session: null } }));
          if (sessionData.session?.user) {
            data = { user: sessionData.session.user };
            error = null;
          }
        }
      }
      if (disposed) return;
      if (!data.user) {
        void error;
        /* A failed validation while the session cookie is still in the
           jar must not paint logged-out — the cookie session above is
           the display truth until a real SIGNED_OUT. */
        if (!hasSupabaseSessionCookie()) setUser(null);
        setLoading(false);
        return;
      }
      if (data.user.id !== initialUserId) {
        const next = await loadProfile(data.user);
        if (!disposed) setUser(next);
      }
      if (!disposed) setLoading(false);
    })();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (disposed) return;

      /* A fresh sign-in in this browser session must never be ended by the
         session-only (remember-me unchecked) guard on the next refresh. */
      if (event === "SIGNED_IN") markBooted();
      if (event === "SIGNED_OUT") {
        setUser(null);
        setLoading(false);
        return;
      }
      if (!session?.user) {
        /* INITIAL_SESSION / TOKEN_REFRESHED can fire with a null session
           while the cookie jar still holds a valid session (restore race
           on refresh). That is not a sign-out — only SIGNED_OUT above, or
           a genuinely absent cookie, clears the header. */
        if (!hasSupabaseSessionCookie()) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      // Defer the query one tick: Supabase is still writing the session cookie
      // when the callback fires, and a PostgREST call in that instant 401s.
      setTimeout(() => {
        void loadProfile(session.user).then((next) => {
          if (!disposed) {
            setUser(next);
            setLoading(false);
          }
        });
      }, 0);

      if (event === "SIGNED_IN") setLoading(false);
    });

    unsubscribe = () => subscription.unsubscribe();
    })().catch(() => {
      if (!disposed) setLoading(false);
    });

    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [initialUserId, loadProfile]);

  const refresh = useCallback(async () => {
    if (!isSupabasePublicConfigured) return;
    try {
      const { createClient } = await import("@/lib/supabase/client");
      const {
        data: { user: authUser },
      } = await createClient().auth.getUser();
      if (!authUser) {
        setUser(null);
        return;
      }
      setUser(await loadProfile(authUser));
    } catch {
      /* keep the current user on a transient failure */
    }
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/auth/signout", { method: "POST" });
    } catch {
      /* cookie may already be gone */
    }
    setUser(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, loading, refresh, signOut }),
    [user, loading, refresh, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/* Re-exported so existing `@/components/auth/auth-provider` imports keep working. */
export { useAuth, type AuthState };
