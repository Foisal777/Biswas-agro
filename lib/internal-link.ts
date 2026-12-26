/* ==========================================================================
   lib/internal-link.ts — the only links a notification may carry
   --------------------------------------------------------------------------
   An in-app notification is rendered inside the product as a link the
   customer taps. That link is written by whoever creates the row:

     • server code (lib/notify.ts) — always a path inside this app, e.g.
       "/account/orders" or "/track?order=BA-…";
     • the admin panel through the generic resource API, where the value comes
       from a form field and used to be stored verbatim.

   A stored `https://…` would take the customer off-site from a message they
   believe came from us (a phishing page wearing our bell icon), and a stored
   `javascript:` would run in this origin when the bell renders it. Neither is
   ever something the shop needs, so only a same-site absolute path survives.

   Anything else becomes `null`: the notification still exists, it simply has
   no link to follow.
   ========================================================================== */

/** Longest path we keep — the same ceiling the notifications UI assumes. */
const MAX_LEN = 300;

/**
 * Returns `value` when it is a safe in-app path, otherwise `null`.
 *
 * Safe means: starts with a single "/", no protocol-relative "//", no
 * backslashes (browsers treat "\" as "/" in URLs, so "/\evil.com" would
 * escape the origin), no whitespace or control characters, and not absurdly
 * long.
 */
export function internalLinkPath(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  const raw = String(value).trim();
  if (!raw || raw.length > MAX_LEN) return null;

  /* Must be an absolute PATH ("/x"), never a scheme ("https:", "mailto:",
     "javascript:") and never protocol-relative ("//evil.example"). */
  if (!raw.startsWith("/")) return null;
  if (raw.startsWith("//")) return null;

  /* "\" normalises to "/" in every browser: "/\evil.example" is "//evil". */
  if (raw.includes("\\")) return null;

  /* A "//" anywhere means either an embedded absolute URL
     ("/go?to=https://evil") or a doubled slash; neither is a page of ours. */
  if (raw.includes("//")) return null;

  /* Whitespace (including a newline used to split a header) and control
     characters never belong in a path. */
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) return null;

  return raw;
}
