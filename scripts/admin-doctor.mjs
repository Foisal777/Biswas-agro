#!/usr/bin/env node
/**
 * scripts/admin-doctor.mjs — "admin লগইন হচ্ছে না" — টার্মিনাল থেকেই কারণ জানুন
 * ---------------------------------------------------------------------------
 *   npm run doctor                 # env + project + reachability
 *   npm run doctor -- you@mail.com # + your profile row, role, is_active
 *
 * What it answers, in order:
 *   1. Are the Supabase variables in .env.local / .env the ones the app reads?
 *   2. Is the project reachable, and is the secret key accepted?
 *   3. Does an auth user exist for that e-mail, and is the e-mail confirmed?
 *      (an unconfirmed user gets "Email not confirmed", never "wrong password")
 *   4. Does a `profiles` row exist, and what are `role` / `is_active`?
 *   5. What is the exact next command/SQL to run?
 *
 * It NEVER prints a key or a token — only whether one is present. It only reads
 * from Supabase; nothing is written, so it is safe to run against production.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/* ── tiny .env reader (no dependency) ─────────────────────────────────────── */
function loadEnvFile(file) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    /* .env.local wins over .env — same order Next uses for these files. */
    if (!(key in process.env)) process.env[key] = value;
  }
}

const root = process.cwd();
for (const file of [".env.local", ".env"]) loadEnvFile(path.join(root, file));

const clean = (v) => (v ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
const url = clean(process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL).replace(
  /\/(rest|auth)\/v1$/i,
  ""
);
const publicKey = clean(
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY
);
const secretKey = clean(
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
);
const email = (process.argv[2] ?? "").trim().toLowerCase();

const results = [];
const note = (ok, title, detail = "") => results.push({ ok, title, detail });

const TIMEOUT_MS = 10_000;
async function get(pathname, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${url}${pathname}`, {
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON error page */
    }
    return { status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

function projectRef() {
  try {
    return new URL(url).hostname.split(".")[0];
  } catch {
    return "";
  }
}

/* ── 1. environment ───────────────────────────────────────────────────────── */
{
  note(
    Boolean(url),
    "NEXT_PUBLIC_SUPABASE_URL",
    url ? `project ref: ${projectRef()}` : "সেট নেই — .env.local-এ যোগ করুন, Vercel হলে redeploy"
  );
  note(
    Boolean(publicKey),
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    publicKey ? "আছে" : "সেট নেই — ব্রাউজার লগইনই করতে পারবে না"
  );
  note(
    Boolean(secretKey),
    "SUPABASE_SECRET_KEY",
    secretKey
      ? "আছে (server-only — NEXT_PUBLIC_ প্রিফিক্স দেবেন না)"
      : "সেট নেই — /foisal/system-check আর এই doctor কিছুই দেখতে পাবে না"
  );
  const adminPath = clean(process.env.NEXT_PUBLIC_ADMIN_PATH || process.env.ADMIN_PATH) || "foisal";
  note(true, "panel path", `/${adminPath}  (ADMIN_PATH আর NEXT_PUBLIC_ADMIN_PATH একই রাখুন)`);
}

/* ── 2. reachability + secret key ─────────────────────────────────────────── */
let reachable = false;
if (url) {
  try {
    const health = await get("/auth/v1/health", publicKey ? { apikey: publicKey } : {});
    reachable = health.status < 500;
    note(
      reachable,
      "Supabase auth endpoint",
      reachable
        ? `সাড়া দিচ্ছে (HTTP ${health.status})`
        : `HTTP ${health.status} — project pause হয়েছে কি না দেখুন`
    );
  } catch (error) {
    note(false, "Supabase auth endpoint", `পৌঁছানো যাচ্ছে না (${error.message}) — URL/নেটওয়ার্ক দেখুন`);
  }

  if (reachable && secretKey) {
    try {
      const res = await get("/rest/v1/profiles?select=id&limit=1", {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
      });
      if (res.status === 401 || res.status === 403) {
        note(false, "secret key", `গৃহীত হচ্ছে না (HTTP ${res.status}) — ভুল/rotate হওয়া key`);
      } else if (res.status === 404) {
        note(false, "profiles টেবিল", "নেই — পুরো সেটআপ SQL চালানো হয়নি (FULL_SETUP_ONE_FILE.sql)");
      } else if (res.status >= 400) {
        note(false, "profiles টেবিল", `HTTP ${res.status} — ${res.text.slice(0, 120)}`);
      } else {
        note(true, "profiles টেবিল", "পড়া যাচ্ছে");
      }
    } catch (error) {
      note(false, "REST API", `পৌঁছানো যাচ্ছে না (${error.message})`);
    }
  }
}

/* ── 3 + 4. the admin account itself ──────────────────────────────────────── */
/* Without a reachable project every later check would answer "not found", which
   reads exactly like a real missing user. Skip them and say why instead. */
if (email && url && secretKey && !reachable) {
  note(false, "অ্যাকাউন্ট চেক", "project-এ পৌঁছানো যাচ্ছে না — তাই ইউজার/রোল যাচাই করা যায়নি");
}

if (email && url && secretKey && reachable) {
  /* Auth user: /auth/v1/admin/users supports pagination only, so scan the first
     few pages — an owner's project is nowhere near 1000 users. */
  let authUser = null;
  try {
    for (let page = 1; page <= 5 && !authUser; page++) {
      const res = await get(`/auth/v1/admin/users?page=${page}&per_page=200`, {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
      });
      if (res.status >= 400) {
        note(false, "auth users", `পড়া যাচ্ছে না (HTTP ${res.status})`);
        break;
      }
      const users = res.json?.users ?? [];
      authUser = users.find((u) => (u.email ?? "").toLowerCase() === email) ?? null;
      if (users.length < 200) break;
    }
  } catch (error) {
    note(false, "auth users", `পড়া যাচ্ছে না (${error.message})`);
  }

  if (!authUser) {
    note(
      false,
      `auth user (${email})`,
      "নেই — Supabase → Authentication → Users → Add user, ☑ Auto Confirm"
    );
  } else {
    const confirmed = Boolean(authUser.email_confirmed_at || authUser.confirmed_at);
    note(
      confirmed,
      `auth user (${email})`,
      confirmed
        ? `আছে, ইমেইল কনফার্মড${authUser.banned_until ? " · ⚠️ ব্যান করা আছে" : ""}`
        : "আছে, কিন্তু ইমেইল কনফার্ম হয়নি — 'Email not confirmed' এরর আসবে (Auto Confirm টিক দিন)"
    );

    /* Profile row — read as the service role so RLS cannot hide it. */
    try {
      const res = await get(
        `/rest/v1/profiles?id=eq.${encodeURIComponent(authUser.id)}&select=id,email,role,is_active`,
        { apikey: secretKey, Authorization: `Bearer ${secretKey}` }
      );
      const row = Array.isArray(res.json) ? res.json[0] : null;
      if (!row) {
        note(
          false,
          "profiles row",
          "নেই — supabase/sql/MAKE_ADMINS.sql চালান (এই ইমেইল দিয়ে)"
        );
      } else if (row.is_active === false) {
        note(false, "profiles row", "role: " + row.role + " · is_active: FALSE — অ্যাকাউন্ট বন্ধ");
      } else if (!["admin", "staff", "manager"].includes(row.role)) {
        note(
          false,
          "profiles row",
          `role: ${row.role} — প্যানেল খুলবে না; MAKE_ADMINS.sql চালান`
        );
      } else {
        note(true, "profiles row", `role: ${row.role} · is_active: ${row.is_active}`);
      }
    } catch (error) {
      note(false, "profiles row", `পড়া যাচ্ছে না (${error.message})`);
    }
  }
}

/* ── report ───────────────────────────────────────────────────────────────── */
if (results.length === 0) {
  console.error("কোনো চেক চালানো যায়নি — .env.local নেই এবং argv-ও ফাঁকা।");
  process.exit(1);
}

const bad = results.filter((r) => !r.ok);
console.log("\nবিশ্বাস এগ্রো — admin login doctor\n" + "─".repeat(46));
for (const r of results) {
  console.log(`${r.ok ? "OK  " : "FAIL"}  ${r.title}${r.detail ? `\n      ${r.detail}` : ""}`);
}
console.log("─".repeat(46));

if (bad.length === 0) {
  console.log(
    email
      ? `সব ঠিক আছে। এখন /${clean(process.env.NEXT_PUBLIC_ADMIN_PATH || process.env.ADMIN_PATH) || "foisal"} এ লগইন করুন।`
      : "env ও project ঠিক আছে। নিজের অ্যাকাউন্ট যাচাই করতে: npm run doctor -- you@mail.com"
  );
  process.exit(0);
}

console.log(
  [
    "পরের ধাপ:",
    "  ১. উপরের FAIL লাইন ঠিক করুন (env হলে redeploy করতে ভুলবেন না)।",
    "  ২. ইউজার/রোল ঠিক করতে: Supabase → SQL Editor → supabase/sql/MAKE_ADMINS.sql",
    "     (EDIT HERE অংশে আপনার ইমেইল), Run — তারপর আবার লগইন।",
    "  ৩. বিস্তারিত: README §0 (অ্যাডমিন প্যানেলে লগইন হচ্ছে না — সমাধান)।",
  ].join("\n")
);
process.exit(1);
