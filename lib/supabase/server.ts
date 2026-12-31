import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { cache } from "react";
import {
  SUPABASE_PUBLIC_KEY,
  SUPABASE_SECRET_KEY,
  SUPABASE_URL,
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured,
} from "@/lib/env";
import { normalizeCustomRole, normalizeRole, type SessionUser } from "@/lib/session";
import { devAuthIdentity } from "@/lib/dev-auth";
import type { Database } from "@/lib/database.types";
import { withDeadline, withDeadlineFallback } from "@/lib/fetch-deadline";

/* ==========================================================================
   Server Supabase clients
   --------------------------------------------------------------------------
   createServerSupabaseClient()  — reads/writes the auth cookies. This is the
                                   client every Server Component, Route
                                   Handler and middleware should use to ask
                                   "who is this?" (via auth.getUser()).
   supabaseAdmin()               — secret key, bypasses RLS. SERVER ONLY, and
                                   only where the code has already authorised
                                   the caller.

   Never import this module from a "use client" file.
   ========================================================================== */

/** Cookie-bound client. Sets/removes auth cookies through Next's cookie store. */
export async function createServerSupabaseClient(): Promise<SupabaseClient<Database>> {
  if (!isSupabasePublicConfigured) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY."
    );
  }

  const cookieStore = await cookies();

  return createServerClient<Database>(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    /* Every request through this client — auth.getUser(), the profile read, any
       RLS-scoped query — now has a deadline. Without it a slow Supabase held the
       whole tree open and the visitor watched the route skeleton. */
    global: { fetch: withDeadline() },
    cookieOptions: { path: "/", sameSite: "lax", secure: true, maxAge: 60 * 60 * 24 * 400 },
    cookies: {
      getAll() {
        return cookieStore.getAll().map(({ name, value }) => ({ name, value }));
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          /* Called from a Server Component render: the response headers are
             already flushed, so the rotated cookie cannot be written here.
             middleware.ts refreshes the session on the next request, so this
             is safe to ignore. */
        }
      },
    },
  });
}

let adminClient: SupabaseClient<Database> | null = null;

/** Secret-key client. Bypasses RLS — every call site must authorise first. */
export function supabaseAdmin(): SupabaseClient<Database> {
  if (adminClient) return adminClient;

  if (!isSupabaseAdminConfigured) {
    throw new Error(
      "Supabase secret key is not configured. Set SUPABASE_SECRET_KEY (server-only)."
    );
  }

  adminClient = createClient<Database>(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "X-Client-Info": "bishwas-agro-server" }, fetch: withDeadline() },
  });
  return adminClient;
}

/**
 * Keep the service-written `app_metadata.role` in step with `profiles.role`.
 * The session only falls back to it when the profile row is unreadable, but a
 * stale elevated value would still resurface in that case, so every server-side
 * role change (team PATCH, custom-role delete, seller delete) must call this.
 * Returns an error message, or null on success.
 */
export async function syncAuthRoleMetadata(
  userId: string,
  role: string,
  customRole: string | null = null
): Promise<string | null> {
  let admin: SupabaseClient<Database>;
  try {
    admin = supabaseAdmin();
  } catch (error) {
    return (error as Error)?.message || "service key missing";
  }
  try {
    const { error } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: { role, custom_role: customRole },
    });
    return error ? error.message || "auth update failed" : null;
  } catch (error) {
    return (error as Error)?.message || "auth update failed";
  }
}

/** Cached per request: one auth round-trip even if ten components ask. */
export const getServerUser = cache(async () => {
  /* Local stand-in session (lib/dev-auth.ts) — see lib/supabase/middleware.ts.
     It is checked before the configuration guard so a laptop with no Supabase
     project can still open the panel, and it is inert in production. */
  const dev = devAuthIdentity();
  if (dev) {
    return {
      id: dev.id,
      email: dev.email,
      app_metadata: { role: dev.role },
      user_metadata: { full_name: dev.name },
      aud: "authenticated",
      created_at: new Date().toISOString(),
    } as unknown as User;
  }

  if (!isSupabasePublicConfigured) return null;

  try {
    const supabase = await createServerSupabaseClient();
    /* `auth.getUser()` is a network call to /auth/v1/user, and the SDK builds
       that request itself — the client-level fetch deadline does not always
       apply to it. Racing it is the only way to guarantee a ceiling: without
       this, a Supabase auth endpoint that accepts the connection and then
       stalls kept the entire page render waiting indefinitely. */
    const result = await withDeadlineFallback(
      supabase.auth.getUser(),
      { data: { user: null }, error: null } as unknown as Awaited<ReturnType<typeof supabase.auth.getUser>>
    );
    if (result.error || !result.data?.user) return null;
    return result.data.user;
  } catch {
    return null;
  }
});

type ProfileRow = {
  id: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  role: string | null;
  custom_role?: string | null;
  email: string | null;
  is_seller?: boolean | null;
  is_active?: boolean | null;
};

/**
 * The signed-in user, joined with their own profile row.
 *
 * The profile read uses the user's own client, so `profiles_select` RLS is what
 * authorises it. If the row is somehow missing (a signup that predates the
 * trigger) it is repaired once with the service client — the trigger also does
 * this on insert, so this is belt-and-braces only.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  /* Dev override: role comes from SUPABASE_DEV_USER_ROLE, not from a profiles
     row that may not exist. Without this the override always resolved to
     "customer" and the panel guard answered not_admin even locally. */
  const dev = devAuthIdentity();
  if (dev) {
    return {
      id: dev.id,
      name: dev.name,
      email: dev.email,
      phone: null,
      role: dev.role,
      avatarUrl: null,
      isSeller: dev.role === "seller",
    };
  }

  const user = await getServerUser();
  if (!user) return null;

  const fallback: SessionUser = {
    id: user.id,
    name: (user.user_metadata?.full_name as string | undefined) ?? null,
    email: user.email ?? null,
    phone: null,
    role: "customer",
    avatarUrl: null,
  };

  try {
    const supabase = await createServerSupabaseClient();
    let { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, phone, avatar_url, role, custom_role, email, is_seller, is_active")
      .eq("id", user.id)
      .maybeSingle<ProfileRow>();

    /* An older/hand-edited profiles table missing one of the optional
       columns (custom_role, is_seller, is_active, …) retries safely. */
    if (error) {
      const retry = await supabase
        .from("profiles")
        .select("id, full_name, phone, avatar_url, role, email, is_seller, is_active")
        .eq("id", user.id)
        .maybeSingle<ProfileRow>();
      data = retry.data;
      error = retry.error;
    }
    if (error) {
      const retry2 = await supabase
        .from("profiles")
        .select("id, role")
        .eq("id", user.id)
        .maybeSingle<ProfileRow>();
      data = retry2.data;
      error = retry2.error;
    }

    /* Service-written app_metadata role (MAKE_ADMINS.sql sets it; only the
       secret key / direct SQL can). Trusted ONLY as a fallback when the
       profile row is missing or unreadable — never as an override of the
       row's role, and never over an is_active=false suspension. */
    const metadataRole = normalizeRole(
      (user.app_metadata as { role?: unknown } | undefined)?.role
    );

    /* A suspended account is signed out, even while its old token is still valid. */
    if (data?.is_active === false) return null;

    if (data) {
      /* profiles.role is the source of truth whenever the row exists. The
         app_metadata role used to override an explicit "customer", so a
         demoted account (custom role deleted, seller removed, admin demoted
         in SQL) kept its old elevated role from the JWT. */
      const resolvedRole = normalizeRole(data.role);
      return {
        id: user.id,
        name: data.full_name ?? fallback.name,
        email: user.email ?? data.email ?? null,
        phone: data.phone ?? null,
        role: resolvedRole,
        customRole: resolvedRole === "admin" ? null : normalizeCustomRole(data.custom_role),
        avatarUrl: data.avatar_url ?? null,
        isSeller: Boolean(data.is_seller) || data.role === "seller",
      };
    }

    if (error && metadataRole !== "customer") {
      return { ...fallback, role: metadataRole };
    }

    // Repair: create the missing profile once (service key, server-side only).
    if (isSupabaseAdminConfigured) {
      /* No email-handle fallback. It used to write "foysaliqbal09" straight
         into profiles.full_name, and every customer-facing surface then treated
         that login identifier as the person's name — including the live-chat
         sentence that announces who picked the chat up. A missing name stays
         null; the UI has an honest label for that, and /foisal/team can set it. */
      const name =
        (user.user_metadata?.full_name as string | undefined) ??
        (user.user_metadata?.name as string | undefined) ??
        null;
      const { data: created } = await supabaseAdmin()
        .from("profiles")
        .upsert(
          {
            id: user.id,
            full_name: name,
            email: user.email ?? "",
            avatar_url: (user.user_metadata?.avatar_url as string | undefined) ?? "",
            /* Heal the row with the service-written metadata role: an admin
               whose profile row never existed (created before the trigger,
               or MAKE_ADMINS ran in a project where the row was later
               recreated as customer) must not stay locked out forever. */
            ...(metadataRole !== "customer" ? { role: metadataRole } : {}),
          },
          { onConflict: "id", ignoreDuplicates: true }
        )
        .select("id, full_name, phone, avatar_url, role, email, is_seller")
        .maybeSingle<ProfileRow>();

      if (created) {
        const createdRole = normalizeRole(created.role);
        return {
          id: user.id,
          name: created.full_name ?? name,
          email: user.email ?? created.email ?? null,
          phone: created.phone ?? null,
          role: createdRole,
          avatarUrl: created.avatar_url ?? null,
          isSeller: Boolean(created.is_seller) || created.role === "seller",
        };
      }
    }
    /* Only reached when no profile row could be read or created. */
    if (metadataRole !== "customer") return { ...fallback, role: metadataRole };
  } catch {
    /* fall through to the metadata-only shape */
  }

  return fallback;
});
