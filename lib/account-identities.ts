import { emailToPhone } from "./phone-account";

/* ==========================================================================
   lib/account-identities.ts — pure shared types & helpers for linked logins
   --------------------------------------------------------------------------
   Safe to import from both client components and server routes (no DB import).
   ========================================================================== */

export type IdentitySummary = {
  /** Real verified email (from auth.users.email or linked Google identity). */
  email: string | null;
  /** Raw auth.users.email (may be synthetic @phone.bishwasagro.local). */
  authEmail: string | null;
  /** True when the account was created as a phone-only synthetic account. */
  isPhoneSyntheticEmail: boolean;
  /** True when auth.users.email_confirmed_at is set on a real email. */
  emailConfirmed: boolean;
  /** Pending email awaiting inbox confirmation click, if any. */
  pendingEmail: string | null;
  /** BD mobile saved on public.profiles.phone (or derived from synthetic login). */
  phone: string | null;
  /** Whether SMS OTP verified the phone (false while no SMS provider is active). */
  phoneVerified: boolean;
  google: {
    linked: boolean;
    email: string | null;
    identityId: string | null;
  };
  /** True when auth.users has a password hash (from login_help or email identity). */
  hasPassword: boolean;
  /** False when unlinking Google would leave the user locked out. */
  canUnlinkGoogle: boolean;
  /** False when removing the phone would leave a phone-only user without phone display. */
  canRemovePhone: boolean;
  identitiesCount: number;
};

export function isRealEmail(value: string | null | undefined): boolean {
  const clean = String(value ?? "").trim().toLowerCase();
  if (!clean || emailToPhone(clean)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export const LINK_ERROR_MESSAGES: Record<string, string> = {
  already_linked:
    "এই Google অ্যাকাউন্টটি ইতিমধ্যে অন্য একটি বিশ্বাস এগ্রো অ্যাকাউন্টের সাথে যুক্ত আছে।",
  manual_linking_disabled:
    "সার্ভারে অ্যাকাউন্ট লিঙ্কিং এখনো চালু নেই — অ্যাডমিনকে Supabase Authentication থেকে Enable Manual Linking চালু করতে বলুন।",
  access_denied: "Google অনুমতি বাতিল করা হয়েছে।",
  link_expired: "ভেরিফিকেশন লিঙ্কের মেয়াদ শেষ হয়ে গেছে — আবার চেষ্টা করুন।",
  link_failed: "অ্যাকাউন্ট যুক্ত করা যায়নি — আবার চেষ্টা করুন।",
};

type MinimalIdentity = {
  id?: string;
  identity_id?: string;
  provider?: string;
  identity_data?: Record<string, unknown> | null;
};

type MinimalAuthUser = {
  email?: string | null;
  new_email?: string | null;
  email_confirmed_at?: string | null;
  identities?: MinimalIdentity[] | null;
};

export function extractGoogleIdentity(user: MinimalAuthUser): {
  linked: boolean;
  email: string | null;
  identityId: string | null;
  avatarUrl: string | null;
} {
  const match = (user.identities ?? []).find((i) => i.provider === "google");
  if (!match) {
    return { linked: false, email: null, identityId: null, avatarUrl: null };
  }
  const data = match.identity_data ?? {};
  const rawEmail = typeof data.email === "string" ? data.email.trim().toLowerCase() : null;
  const rawAvatar =
    typeof data.avatar_url === "string"
      ? data.avatar_url
      : typeof data.picture === "string"
        ? data.picture
        : null;
  return {
    linked: true,
    email: rawEmail && isRealEmail(rawEmail) ? rawEmail : null,
    identityId: match.identity_id ?? match.id ?? null,
    avatarUrl: rawAvatar,
  };
}

export function buildIdentitySummary(params: {
  authUser: MinimalAuthUser;
  profilePhone: string | null;
  profileEmail: string | null;
  hasPassword: boolean;
}): IdentitySummary {
  const { authUser, profilePhone, profileEmail, hasPassword } = params;
  const authEmail = authUser.email?.trim().toLowerCase() ?? null;
  const syntheticPhone = emailToPhone(authEmail);
  const isPhoneSyntheticEmail = syntheticPhone !== null;
  const google = extractGoogleIdentity(authUser);

  const realEmail = isRealEmail(authEmail)
    ? authEmail
    : google.email ?? (isRealEmail(profileEmail) ? profileEmail!.trim().toLowerCase() : null);

  const phone = profilePhone?.trim() || syntheticPhone || null;
  const pendingEmail =
    authUser.new_email && isRealEmail(authUser.new_email)
      ? authUser.new_email.trim().toLowerCase()
      : null;

  const identitiesCount = (authUser.identities ?? []).length;
  const hasOtherLoginBesidesGoogle =
    (isRealEmail(authEmail) && hasPassword) || (isPhoneSyntheticEmail && hasPassword);
  const canUnlinkGoogle = google.linked && (identitiesCount >= 2 || hasOtherLoginBesidesGoogle);
  const canRemovePhone = Boolean(phone) && !(isPhoneSyntheticEmail && !google.linked);

  return {
    email: realEmail,
    authEmail,
    isPhoneSyntheticEmail,
    emailConfirmed: isRealEmail(authEmail) ? Boolean(authUser.email_confirmed_at) : Boolean(google.email),
    pendingEmail,
    phone,
    phoneVerified: false,
    google: {
      linked: google.linked,
      email: google.email,
      identityId: google.identityId,
    },
    hasPassword,
    canUnlinkGoogle,
    canRemovePhone,
    identitiesCount,
  };
}
