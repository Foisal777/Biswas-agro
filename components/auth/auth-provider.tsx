"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AuthContext, useAuth, type AuthState } from "@/components/auth/auth-context";
import { isSupabasePublicConfigured } from "@/lib/env";
import { hasPanelShortcut } from "@/lib/permissions";
import { normalizeCustomRole, normalizeRole, type SessionUser } from "@/lib/session";
import { hasSupabaseSessionCookieInHeader, sessionIdentityFromCookies } from "@/lib/session-cookie";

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

  /* NO automatic sign-out here, ever. The old remember-me guard called
     supabase.auth.signOut() on mount when its boot marker was missing —
     the only automatic sign-out in the app, and signOut() defaults to
     GLOBAL scope, revoking the refresh-token family server-side. On a PC
     (many tabs, restored sessions, cookie cleanup) that read exactly as
     "sign in, refresh, logged out", repeatedly, while server-side cookie
     simulation proved the session itself was fine. Session-only login is
     not worth a guard that can kill a fresh session; the cookie's own
     expiry governs persistence now. */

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
      if (!disposed && localSession.session?.user) {
        const next = await loadProfile(localSession.session.user);
        if (!disposed) {
          setUser(next);
          setLoading(false);
        }
      }
      if (!disposed && !localSession.session?.user && hasSupabaseSessionCookie()) {
        /* Cookie present but the SDK could not restore a session from it
           (stale cookie group from another project ref, chunk damage).
           The header must not paint logged-out while a live session
           cookie is in the jar: decode display identity straight from
           the cookie, exactly like the server layout does. */
        const pairs = document.cookie.split(";").map((part) => {
          const eq = part.indexOf("=");
          return eq > 0
            ? { name: part.slice(0, eq).trim(), value: part.slice(eq + 1).trim() }
            : { name: part.trim(), value: "" };
        });
        const identity = sessionIdentityFromCookies(pairs);
        if (identity) {
          setUser({
            id: identity.id,
            name: identity.name,
            email: identity.email,
            phone: null,
            role: "customer",
            avatarUrl: null,
            isSeller: false,
          });
          setLoading(false);
        }
      }
      /* No auth.getUser() here: it is a second network validation racing
         middleware's session refresh on the same reload, and a failed/
         rotated-token answer painted the header logged-out. The cookie
         session above + the RLS-scoped profile read are the truth; a real
         sign-out arrives via SIGNED_OUT below. */
      if (!disposed) setLoading(false);
    })();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (disposed) return;

      /* A fresh sign-in in this browser session must never be ended by the
         session-only (remember-me unchecked) guard on the next refresh. */
      if (event === "SIGNED_IN") markBooted();
      /* A token refresh never changes the profile. Reloading it here made
         every refresh fire a profile read, and each read asks getSession()
         for a token, which refreshes again: a self-sustaining loop. On a PC
         whose clock ran ahead this produced ~9,000 refreshes in 3 s, the
         refresh chain was revoked, and the user was signed out seconds
         after login. */
      if (event === "TOKEN_REFRESHED") {
        setLoading(false);
        return;
      }
      if (event === "SIGNED_OUT") {
        /* Only clear when the cookie is actually gone. A refresh race can
           emit SIGNED_OUT in one client while the jar still holds a valid
           rotated session; clearing then paints logged-out on refresh. */
        /* NEVER clear here: owner report 2026-12-31 — header flipped to
           logged-out by itself before any refresh. A client null/SIGNED_OUT
           (no cookie visible to SDK, restore race) must not erase the
           server-cookie identity. Only explicit signOut() clears. */
        setLoading(false);
        return;
      }
      if (!session?.user) {
        /* INITIAL_SESSION / TOKEN_REFRESHED can fire with a null session
           while the cookie jar still holds a valid session (restore race
           on refresh). That is not a sign-out — only SIGNED_OUT above, or
           a genuinely absent cookie, clears the header. */
        setLoading(false);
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
      if (!authUser) return; // never clear identity on a null validation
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
