import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getSessionUser } from "./supabase/server";
import { isStaffRole } from "./permissions";
import { SUPABASE_SECRET_KEY, SUPABASE_URL } from "./env";

/* ==========================================================================
   Who may see an order's personal details
   --------------------------------------------------------------------------
   Order numbers are a date plus a counter (BA-261129-0001), so anyone can
   guess them. A page opened by order number must therefore never treat the
   number as proof of anything. Name, phone and address are shown only to:
     • the account that placed the order,
     • staff,
     • the browser that placed it (a signed, httpOnly cookie — covers guests).
   Everyone else uses /track, which also asks for the phone number.
   ========================================================================== */

const COOKIE = "agro_orders";
const KEEP = 10;
const MAX_AGE = 60 * 60 * 24 * 30;

function sign(orderNo: string): string {
  const key = createHash("sha256").update(`order-view:${SUPABASE_URL}|${SUPABASE_SECRET_KEY}`).digest();
  return createHmac("sha256", key).update(orderNo).digest("base64url");
}

function valid(orderNo: string, signature: string): boolean {
  const a = Buffer.from(sign(orderNo));
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Entries are `ORDERNO.signature`, joined with `~`. */
function readEntries(raw: string | undefined): string[] {
  return (raw ?? "").split("~").filter(Boolean).slice(0, KEEP);
}

/** Called by the route that just created an order. */
export async function rememberOrder(orderNo: string): Promise<void> {
  if (!SUPABASE_SECRET_KEY) return;
  const jar = await cookies();
  const no = orderNo.toUpperCase();
  const older = readEntries(jar.get(COOKIE)?.value).filter((e) => !e.startsWith(`${no}.`));
  jar.set(COOKIE, [`${no}.${sign(no)}`, ...older].slice(0, KEEP).join("~"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function canViewOrder(order: { order_no: string; user_id?: string | null }): Promise<boolean> {
  const user = await getSessionUser().catch(() => null);
  if (user && (order.user_id === user.id || isStaffRole(user.role))) return true;
  if (!SUPABASE_SECRET_KEY) return false;

  const jar = await cookies();
  const no = order.order_no.toUpperCase();
  return readEntries(jar.get(COOKIE)?.value).some((entry) => {
    const dot = entry.indexOf(".");
    return entry.slice(0, dot) === no && valid(no, entry.slice(dot + 1));
  });
}
