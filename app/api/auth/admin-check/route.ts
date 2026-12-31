import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  SUPABASE_PROJECT_REF,
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured,
  missingEnvNames,
} from "@/lib/env";
import { ADMIN_BASE } from "@/lib/paths";
import { normalizeRole } from "@/lib/session";
import { devAuthIdentity } from "@/lib/dev-auth";
import { createServerSupabaseClient, supabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/* ==========================================================================
   GET /api/auth/admin-check — "কেন প্যানেল খুলছে না?" self-diagnostic
   --------------------------------------------------------------------------
   The admin login page calls this after a sign-in that did not enter the
   panel (and on demand from its diagnostic box). It answers, for the
   CALLER'S OWN session only:

     • is Supabase configured on the server, and which project is it?
     • did a session cookie reach the server at all?
     • does the server validate that session (getUser)?
     • does a profiles row exist, what role/is_active does it carry —
       read once as the user (RLS) and once with the secret key, so an
       RLS/grant problem is distinguishable from a missing row?
     • what role does the service-written app_metadata carry?

   No secrets, no other user's data. Only a signed-in panel role (admin /
   manager / staff / seller / custom role) gets the deployment details
   (adminBase, missingEnv, projectRef, buildId, raw authError, profile
   probes). Everyone else gets just the verdict, the cookie counts and their
   own role, which is all components/auth/login-form.tsx reads. Handing the
   hidden panel path to anonymous callers undid the middleware's 404 (audit F9).
   ========================================================================== */

/** Fields a non-panel caller may see. */
function publicView(data: Record<string, unknown>): Record<string, unknown> {
  const keep = [
    "devMode",
    "configured",
    "secretConfigured",
    "sessionCookieReceived",
    "sessionCookieCount",
    "serverSession",
    "effectiveRole",
    "isActive",
    "verdict",
  ];
  return Object.fromEntries(keep.filter((key) => key in data).map((key) => [key, data[key]]));
}

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

type ProfileProbe = {
  found: boolean;
  role: string | null;
  isActive: boolean | null;
  error: string | null;
};

async function probeProfile(
  client: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  userId: string
): Promise<ProfileProbe> {
  let { data, error } = await client
    .from("profiles")
    .select("role, is_active")
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    const retry = await client.from("profiles").select("role").eq("id", userId).maybeSingle();
    data = retry.data as typeof data;
    error = retry.error;
  }
  if (error) return { found: false, role: null, isActive: null, error: error.message };
  const row = data as { role?: string; is_active?: boolean | null } | null;
  if (!row) return { found: false, role: null, isActive: null, error: null };
  return {
    found: true,
    role: row.role ?? null,
    isActive: row.is_active ?? null,
    error: null,
  };
}

export async function GET() {
  const cookieStore = await cookies();
  const authCookieNames = cookieStore
    .getAll()
    .map((c) => c.name)
    .filter((name) => /^sb-.*-auth-token/.test(name));

  /* Local stand-in session (lib/dev-auth.ts). Reported honestly so the
     diagnostic box on the login page never claims a real Supabase session. */
  const dev = devAuthIdentity();

  const base = {
    devMode: Boolean(dev),
    configured: isSupabasePublicConfigured,
    secretConfigured: isSupabaseAdminConfigured,
    missingEnv: missingEnvNames("server"),
    projectRef: SUPABASE_PROJECT_REF,
    adminBase: ADMIN_BASE,
    buildId: (process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev").slice(0, 12),
    sessionCookieReceived: authCookieNames.length > 0,
    sessionCookieCount: authCookieNames.length,
  };

  if (dev) {
    return NextResponse.json(
      {
        ok: true,
        data: {
          ...base,
          serverSession: true,
          sessionCookieReceived: false,
          email: dev.email,
          metadataRole: dev.role,
          profileAsUser: null,
          profileAsService: null,
          effectiveRole: dev.role,
          isActive: true,
          verdict: "ok",
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!isSupabasePublicConfigured) {
    return NextResponse.json(
      { ok: true, data: publicView({ ...base, serverSession: false, verdict: "not_configured" }) },
      NO_STORE
    );
  }

  let user = null;
  let authError: string | null = null;
  try {
    const supabase = await createServerSupabaseClient();
    const result = await supabase.auth.getUser();
    user = result.data.user ?? null;
    authError = result.error?.message ?? null;

    if (!user) {
      if (authError) console.warn("[admin-check] session rejected:", authError);
      return NextResponse.json(
        {
          ok: true,
          data: publicView({
            ...base,
            serverSession: false,
            verdict: base.sessionCookieReceived ? "session_rejected" : "no_session_cookie",
          }),
        },
        NO_STORE
      );
    }

    const metadataRole = normalizeRole(
      (user.app_metadata as { role?: unknown } | undefined)?.role
    );
    const asUser = await probeProfile(supabase, user.id);
    const asService = isSupabaseAdminConfigured
      ? await probeProfile(supabaseAdmin(), user.id)
      : null;

    const effectiveRole =
      asService?.role ?? asUser.role ?? (metadataRole !== "customer" ? metadataRole : null);
    const isActive = asService?.isActive ?? asUser.isActive;
    const panelRoles = ["admin", "staff", "manager"];
    const verdict =
      isActive === false
        ? "inactive"
        : effectiveRole && panelRoles.includes(effectiveRole)
          ? "ok"
          : !asUser.found && !asService?.found
            ? "profile_missing"
            : "not_admin";

    const full = {
      ...base,
      serverSession: true,
      email: user.email ?? null,
      metadataRole,
      profileAsUser: asUser,
      profileAsService: asService,
      effectiveRole,
      isActive,
      verdict,
    };
    /* Panel candidates (same test as middleware.ts) see the full diagnostic;
       a customer only learns the verdict and their own role. */
    let customRole: string | null = null;
    if (isSupabaseAdminConfigured) {
      const { data: row } = await supabaseAdmin()
        .from("profiles")
        .select("custom_role")
        .eq("id", user.id)
        .maybeSingle()
        .then((r) => r, () => ({ data: null }));
      customRole = (row as { custom_role?: string | null } | null)?.custom_role ?? null;
    }
    const panelCandidate =
      isActive !== false &&
      (["admin", "manager", "staff", "seller"].includes(effectiveRole ?? "") || Boolean(customRole));
    return NextResponse.json({ ok: true, data: panelCandidate ? full : publicView(full) }, NO_STORE);
  } catch (error) {
    console.error("[admin-check] check failed:", authError ?? (error as Error)?.message ?? "unknown");
    return NextResponse.json(
      { ok: true, data: publicView({ ...base, serverSession: false, verdict: "check_failed" }) },
      NO_STORE
    );
  }
}
