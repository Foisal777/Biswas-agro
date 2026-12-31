"use server";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientKey, rateLimitShared } from "@/lib/api";
import { db } from "@/lib/db";
import { SUPABASE_SECRET_KEY, SUPABASE_URL } from "@/lib/env";
import { phoneDigits } from "@/lib/phone-account";

/* ==========================================================================
   Payment page: phone check for visitors who do not own the order
   --------------------------------------------------------------------------
   Order numbers are sequential, so the number alone must not reveal the
   amount, the discount or the coupon code. A visitor who is not the owner,
   not staff and not the browser that placed the order must type the order's
   phone number first, like /track. A match sets a short-lived signed cookie
   that only unlocks the payment summary for that one order number; it does
   NOT grant the full order view that lib/order-access.ts controls.
   ========================================================================== */

const COOKIE = "agro_pay_view";
const KEEP = 5;
const MAX_AGE = 60 * 60 * 2;

function sign(ref: string, issuedAt: number): string {
  const key = createHash("sha256").update(`payment-view:${SUPABASE_URL}|${SUPABASE_SECRET_KEY}`).digest();
  return createHmac("sha256", key).update(`${ref}|${issuedAt}`).digest("base64url");
}

/** Entries are `REF.issuedAt.signature`, joined with `~`. */
function readEntries(raw: string | undefined): string[] {
  return (raw ?? "").split("~").filter(Boolean).slice(0, KEEP);
}

export async function hasPaymentViewAccess(ref: string): Promise<boolean> {
  if (!SUPABASE_SECRET_KEY || !ref) return false;
  const no = ref.toUpperCase();
  const jar = await cookies();
  const now = Math.floor(Date.now() / 1000);
  return readEntries(jar.get(COOKIE)?.value).some((entry) => {
    const [entryRef, issued, signature] = entry.split(".");
    const issuedAt = Number(issued);
    if (entryRef !== no || !Number.isFinite(issuedAt) || !signature) return false;
    if (now - issuedAt > MAX_AGE || issuedAt > now + 60) return false;
    const a = Buffer.from(sign(no, issuedAt));
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

async function grant(ref: string): Promise<void> {
  const no = ref.toUpperCase();
  const issuedAt = Math.floor(Date.now() / 1000);
  const jar = await cookies();
  const older = readEntries(jar.get(COOKIE)?.value).filter((e) => !e.startsWith(`${no}.`));
  jar.set(COOKIE, [`${no}.${issuedAt}.${sign(no, issuedAt)}`, ...older].slice(0, KEEP).join("~"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/payment",
    maxAge: MAX_AGE,
  });
}

/** Server action behind the phone form on /payment/[method]. */
export async function verifyPaymentPhone(formData: FormData): Promise<void> {
  const method = String(formData.get("method") ?? "").replace(/[^a-z0-9_-]/gi, "").slice(0, 40);
  const kind = formData.get("kind") === "preorder" ? "preorder" : "order";
  const ref = String(formData.get("ref") ?? "").trim().toUpperCase().slice(0, 40);
  const phone = phoneDigits(String(formData.get("phone") ?? ""));

  const back = (error?: string): never => {
    const qs = new URLSearchParams({ [kind]: ref });
    if (error) qs.set("verify", error);
    redirect(`/payment/${encodeURIComponent(method || "cod")}?${qs.toString()}`);
  };

  if (!ref || !method || !SUPABASE_SECRET_KEY) back("failed");

  /* Same budget as /track: phone guesses are rate-limited per IP and per
     order number, in the shared (cross-instance) limiter. */
  const req = new Request("http://local/payment", { headers: await headers() });
  const byIp = await rateLimitShared(clientKey(req, "payment-view"), 10, 15 * 60_000);
  const byRef = await rateLimitShared(`payment-view-ref:${ref}`, 10, 15 * 60_000);
  if (!byIp.ok || !byRef.ok) back("limited");

  if (phone.length < 10) back("failed");

  const table = kind === "preorder" ? "pre_orders" : "orders";
  const refColumn = kind === "preorder" ? "preorder_no" : "order_no";
  const { data } = await db()
    .from(table as "orders")
    .select("customer_phone")
    .eq(refColumn as "order_no", ref)
    .maybeSingle();

  const stored = phoneDigits((data as { customer_phone?: string | null } | null)?.customer_phone ?? "");
  if (!stored || stored !== phone) back("failed");

  await grant(ref);
  back();
}
