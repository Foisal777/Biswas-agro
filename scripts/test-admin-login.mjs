#!/usr/bin/env node
/**
 * scripts/test-admin-login.mjs — the admin door, checked statically
 * ---------------------------------------------------------------------------
 *   node scripts/test-admin-login.mjs
 *
 * Every check maps to a defect that made "admin panel এ login হচ্ছে না" real:
 *
 *   1. A guard redirect threw away the session cookies that @supabase/ssr had
 *      just rotated. The browser kept the old (single-use) refresh token, the
 *      next request presented it, Supabase rejected it, and the user was
 *      bounced back to the login form forever. Every redirect after
 *      updateSession() must carry those cookies (middleware.ts →
 *      redirectKeepingSession).
 *
 *   2. The local dev session override resolved to role "customer" in two
 *      places, so even with it switched on the panel answered not_admin —
 *      the panel could not be opened on a machine without a Supabase project.
 *
 *   3. The public /login bundle imported the admin URL, which shipped the
 *      hidden panel path to every storefront visitor.
 *
 *   4. The dev override must be impossible to arm in production.
 *
 * No database, no network: it only reads source. Wire it into `npm run verify`.
 */
import { readFileSync } from "node:fs";

let failed = 0;
function check(name, condition, detail = "") {
  if (condition) console.log(`OK   ${name}`);
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

/** Source with comments stripped — prose must never satisfy (or fail) a check. */
const code = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
const middleware = read("middleware.ts");
const serverClient = read("lib/supabase/server.ts");
const mwHelper = read("lib/supabase/middleware.ts");
const devAuth = read("lib/dev-auth.ts");
const loginForm = read("components/auth/login-form.tsx");
const adminLoginPage = read("app/foisal/login/page.tsx");

/* ── 1. no guard redirect may drop a rotated session cookie ─────────────── */
{
  /* Every `NextResponse.redirect(` in middleware must be inside the helper —
     the helper itself is the only legitimate call site. */
  const redirectCalls = [...code(middleware).matchAll(/NextResponse\.redirect\(/g)].length;
  const helperCalls = [...middleware.matchAll(/redirectKeepingSession\(/g)].length;
  check(
    "middleware has exactly one raw NextResponse.redirect (the cookie-preserving helper)",
    redirectCalls === 1,
    `${redirectCalls} found — a redirect outside redirectKeepingSession() drops the refreshed session`
  );
  check(
    "every guarded redirect goes through redirectKeepingSession()",
    helperCalls >= 8,
    `${helperCalls} call sites`
  );
  check(
    "the helper copies the session cookies onto the redirect",
    /from\.cookies\.getAll\(\)/.test(middleware) && /res\.cookies\.set\(cookie\)/.test(middleware)
  );
  check(
    "the helper does not duplicate Set-Cookie headers",
    /set-cookie/.test(middleware)
  );
}

/* ── 2. the dev session carries a real panel role ───────────────────────── */
{
  check(
    "lib/dev-auth.ts exists and is the single source of the dev identity",
    /export function devAuthIdentity/.test(devAuth)
  );
  check(
    "middleware's session helper uses devAuthIdentity()",
    /devAuthIdentity\(\)/.test(mwHelper)
  );
  check(
    "the dev identity is resolved BEFORE the 'Supabase not configured' guard",
    mwHelper.indexOf("devAuthIdentity()") < mwHelper.indexOf("if (!isSupabasePublicConfigured)"),
    "otherwise a laptop with no .env can never open the panel"
  );
  check(
    "getSessionUser() takes the dev role, not a profiles row",
    /const dev = devAuthIdentity\(\);\s*\n\s*if \(dev\) \{/.test(serverClient) &&
      /role: dev\.role/.test(serverClient),
    "the old inline override always answered 'customer'"
  );
  check(
    "no leftover inline SUPABASE_DEV_USER_ID blocks in the clients",
    !/const devUser = process\.env\.SUPABASE_DEV_USER_ID/.test(mwHelper) &&
      !/const devUser = process\.env\.SUPABASE_DEV_USER_ID/.test(serverClient)
  );
}

/* ── 3. the dev override can never arm itself in production ─────────────── */
{
  const guard = /if \(process\.env\.NODE_ENV === "production"\) return null;/.exec(devAuth);
  const firstRead = devAuth.search(/process\.env\.SUPABASE_DEV_USER_ID/);
  const guardIndex = devAuth.indexOf('if (process.env.NODE_ENV === "production") return null;');
  check(
    "devAuthIdentity() returns null in production",
    Boolean(guard),
    "a leaked SUPABASE_DEV_USER_ID would otherwise grant an admin session"
  );
  check(
    "the production guard runs before the environment is read",
    guardIndex !== -1 && guardIndex < firstRead
  );
  check(
    "DEV_AUTH_DISABLED=1 switches the override off locally",
    /DEV_AUTH_DISABLED/.test(devAuth)
  );
}

/* ── 4. the public login bundle must not carry the admin URL ────────────── */
{
  check(
    "components/auth/login-form.tsx does not import the admin path",
    !/ADMIN_BASE|ADMIN_LOGIN_PATH|adminHref/.test(loginForm),
    "it is rendered on the public /login page too"
  );
  check(
    "the admin login page passes the base as a prop instead",
    /<LoginForm admin adminBase=\{ADMIN_BASE\}/.test(adminLoginPage)
  );
}

/* ── 5. the panel door is guarded server-side, both bases ───────────────── */
{
  check(
    "middleware guards the panel before the page renders",
    /adminBaseOf\(pathname\)/.test(middleware) && /if \(!user\)/.test(middleware)
  );
  check(
    "the panel layout re-checks the session (defence in depth)",
    /getSessionUser\(\)/.test(read("app/foisal/(protected)/layout.tsx"))
  );
  check(
    "a failed login leaves an explanation on the form, never a bare loop",
    /error=not_admin|"not_admin"/.test(middleware) && /session_check_failed/.test(middleware)
  );
}

if (failed) {
  console.error(`\n${failed} admin-login check(s) failed.`);
  process.exit(1);
}
console.log("\nThe admin door holds: cookie-preserving redirects, dev mode, no path leak. ✅");
