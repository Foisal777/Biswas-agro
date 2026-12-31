import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { authCookieGroups, sessionIdentityFromCookies } from "@/lib/session-cookie";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/* GET /api/auth/session-check — "why does refresh log me out?" diagnostic.
   Returns cookie NAMES, group/chunk counts and booleans only. Never token
   values, never user data beyond presence. */
export async function GET() {
  const all = (await cookies()).getAll();
  const groups = authCookieGroups(all);
  const identity = sessionIdentityFromCookies(all);
  return NextResponse.json(
    {
      ok: true,
      data: {
        authCookieNames: all.filter((c) => c.name.startsWith("sb-")).map((c) => c.name),
        groups: groups.map((g) => ({ base: g.base, chunks: g.chunks.length })),
        identityPresent: Boolean(identity),
        totalCookies: all.length,
        allCookieNames: all.map((c) => c.name),
      },
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
