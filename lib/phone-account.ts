/**
 * lib/phone-account.ts — mobile-number accounts, without OTP
 * --------------------------------------------------------------------------
 * Supabase's phone provider can only prove a number with an SMS OTP. The owner
 * asked for phone signup with no OTP, so the number becomes the *identifier*
 * and a password proves the account — exactly how the app already treats an
 * e-mail address:
 *
 *     01712345678  →  phone account
 *
 * Supabase still needs something address-shaped as the primary key, so the
 * number is mapped to a synthetic address on a reserved, non-routable TLD:
 *
 *     01712345678@phone.bishwasagro.local
 *
 * `.local` (RFC 6762) can never receive mail, so nothing is ever sent to it and
 * no real inbox can collide with it. The user only ever types the mobile
 * number; this mapping stays an implementation detail of the two forms and of
 * api/auth/phone-signup.
 *
 * Consequence the owner should know: a number signup cannot receive Supabase's
 * "confirm your address" mail. The account is created already confirmed
 * server-side (see app/api/auth/phone-signup/route.ts), which is the behaviour
 * asked for — and the password reset for such an account goes through support,
 * not e-mail. Numbers collected here are still stored on public.profiles so the
 * panel, invoices and SMS can use them.
 */

export const PHONE_ACCOUNT_DOMAIN = "phone.bishwasagro.local";

/** Every digit, with the +88 country prefix reduced to the local form. */
export function phoneDigits(input: string | null | undefined): string {
  const digits = String(input ?? "").replace(/\D/g, "");
  if (digits.startsWith("880") && digits.length === 13) return `0${digits.slice(3)}`;
  if (digits.startsWith("88") && digits.length === 12) return `0${digits.slice(2)}`;
  return digits;
}

/** 01[3-9] + 8 digits — the only shape the owner's couriers accept. */
export function isBdMobile(input: string | null | undefined): boolean {
  return /^01[3-9]\d{8}$/.test(phoneDigits(input));
}

/** "01712345678" → "01712345678@phone.bishwasagro.local" (throws on bad input). */
export function phoneToEmail(input: string): string {
  const digits = phoneDigits(input);
  if (!/^01[3-9]\d{8}$/.test(digits)) {
    throw new Error("সঠিক মোবাইল নম্বর দিন (যেমন: 01712345678)");
  }
  return `${digits}@${PHONE_ACCOUNT_DOMAIN}`;
}

/** The inverse, for showing "মোবাইল দিয়ে খোলা অ্যাকাউন্ট" in the panel. */
export function emailToPhone(email: string | null | undefined): string | null {
  const value = String(email ?? "").trim().toLowerCase();
  if (!value.endsWith(`@${PHONE_ACCOUNT_DOMAIN}`)) return null;
  return value.slice(0, -(`@${PHONE_ACCOUNT_DOMAIN}`.length));
}

/** Pretty copy for the two forms: 01712-345678 */
export function prettyPhone(input: string | null | undefined): string {
  const digits = phoneDigits(input);
  if (digits.length !== 11) return String(input ?? "");
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

/** What the login field accepts: an e-mail address, or a mobile number. */
export function identifierToEmail(identifier: string): string {
  const value = identifier.trim();
  if (value.includes("@")) return value.toLowerCase();
  if (isBdMobile(value)) return phoneToEmail(value);
  return value.toLowerCase();
}
