import { NextResponse } from "next/server";
import { clientKey, rateLimit } from "@/lib/api";
import { isSupabasePublicConfigured } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* ==========================================================================
   POST /api/auth/reset-password — set the new password on the SERVER
   --------------------------------------------------------------------------
   The reset form used to call supabase.auth.updateUser() from the browser
   client. In the owner's Chrome that client could not reliably read the
   session cookie (proven 2026-12-31: no sb-*-auth-token reached the
   server), and worse, if the browser was signed in as a different account
   (Google) the password was changed on THAT account while the page showed
   "successful".

   Native form POST here instead: the recovery session cookie is read by
   the server, updateUser runs against exactly that session, and success
   is only claimed after Supabase confirms. Then we sign the recovery
   session out and send the visitor to /login to prove the new password.
   ========================================================================== */

function back(req: Request, error: string) {
  const url = new URL("/reset-password", req.url);
  url.searchParams.set("error", error);
  const res = NextResponse.redirect(url, 303);
  res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  return res;
}

export async function POST(req: Request) {
  const limited = rateLimit(clientKey(req, "reset-password"), 10, 300_000);
  if (!limited.ok) return back(req, "rate_limited");
  if (!isSupabasePublicConfigured) return back(req, "not_configured");

  const form = await req.formData().catch(() => null);
  const password = String(form?.get("password") ?? "");
  const confirm = String(form?.get("confirm") ?? "");
  if (password.length < 8) return back(req, "too_short");
  if (password !== confirm) return back(req, "mismatch");

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return back(req, "session_missing");

    const { data, error } = await supabase.auth.updateUser({ password });
    if (error || !data.user || data.user.id !== user.id) {
      console.error("[reset-password] updateUser failed:", error?.message ?? "user mismatch");
      return back(req, "update_failed");
    }

    await supabase.auth.signOut().catch(() => undefined);
    const url = new URL("/login", req.url);
    url.searchParams.set("reset", "done");
    if (user.email) url.searchParams.set("email", user.email);
    const res = NextResponse.redirect(url, 303);
    res.headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
    return res;
  } catch (err) {
    console.error("[reset-password] unexpected failure:", (err as Error).message);
    return back(req, "update_failed");
  }
}
