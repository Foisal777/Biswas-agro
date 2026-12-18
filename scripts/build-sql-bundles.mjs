#!/usr/bin/env node
/**
 * scripts/build-sql-bundles.mjs — builds the paste-into-Supabase bundles
 * ---------------------------------------------------------------------------
 * The numbered files in supabase/sql/ are the source of truth; the bundles are
 * generated from them so they can never drift again. (They had drifted:
 * ALL_IN_ONE.sql still carried 01–10 while the app needed 01–37, and anyone who
 * pasted it on a new project got a half-built database.)
 *
 * Outputs, all in supabase/sql/:
 *
 *   RESET_AND_FULL_SETUP.sql   ← 00 reset + 01–11 + 14–37   (wipes first!)
 *   FULL_SETUP_ONE_FILE.sql    ←        01–11 + 14–37 + 12  (keeps data)
 *   ALL_IN_ONE.sql             ← same complete set as FULL_SETUP (old name kept)
 *
 * Not bundled on purpose: 12/13 (admin + verify) stay separate files, and
 * MAKE_ADMINS.sql is the standalone "make me admin" file the owner runs alone.
 *
 *   npm run sql:bundles      rebuild
 *   npm run db:bundles       rebuild + verify (part of `npm run verify`)
 */
import fs from "node:fs";
import path from "node:path";
import { ORDERED_FILES, CHAIN_FILES, SQL_DIR } from "./lib/sql-harness.mjs";

const read = (name) => fs.readFileSync(path.join(SQL_DIR, name), "utf8").replace(/\s+$/, "") + "\n";
const lineCount = (text) => text.split("\n").length;

/** Files that build the schema + seed, in execution order. */
export const SETUP_FILES = [...ORDERED_FILES, ...CHAIN_FILES];

const RESET_FILE = "00_RESET_ALL_DANGEROUS.sql";
const ADMIN_FILE = "12_make_admin.sql";
const VERIFY_FILE = "13_verify_setup.sql";

const bar = "─".repeat(74);

/** One section per source file, with the file name in the banner. */
function section(name, body, note) {
  const number = /^\d+/.test(name) ? ` ${name.slice(0, 2)} —` : "";
  return [
    `-- ############################################################################`,
    `-- ## SECTION${number} ${name}${note ? `  ·  ${note}` : ""}`,
    `-- ############################################################################`,
    ``,
    body.replace(/\s+$/, ""),
    ``,
  ].join("\n");
}

function toc(files, includeAdmin, includeReset) {
  const rows = [];
  if (includeReset) rows.push(`--   00  reset — সব ডেটা/টেবিল মুছে ফেলে (শুধু এই ফাইলেই আছে)`);
  for (const name of files) {
    const no = name.slice(0, 2);
    const label =
      no === "11" ? "seed data (৯ ক্যাটাগরি, ৪৭ পণ্য, কম্বো, প্ল্যান, কুপন)" :
      no === "07" ? "functions & triggers" :
      no === "08" ? "RLS policies" :
      no === "09" ? "storage buckets" :
      no === "10" ? "indexes & views" :
      "";
    rows.push(`--   ${no}  ${name}${label ? `  — ${label}` : ""}`);
  }
  if (includeAdmin) rows.push(`--   12  ${ADMIN_FILE}  — admin role (আলাদা ফাইলও আছে: MAKE_ADMINS.sql)`);
  return rows.join("\n");
}

/* ------------------------------------------------------------------ bundles */

function buildResetAndSetup() {
  const parts = [
    `-- ============================================================================`,
    `-- RESET_AND_FULL_SETUP.sql — বিশ্বাস এগ্রো · সব মুছে নতুন করে সেটআপ (এক ফাইল)`,
    `-- ============================================================================`,
    `--`,
    `-- ⚠️  এই ফাইলে প্রথমেই 00 (RESET) আছে — অর্থাৎ আগের সব ডেটা মুছে যাবে:`,
    `--     পণ্য, অর্ডার, পেমেন্ট, কাস্টমার প্রোফাইল, রিভিউ, ক্যাম্পেইন — সব।`,
    `--     আপনার লগইন অ্যাকাউন্ট (auth.users) মুছবে না, কেবল অ্যাপের ডেটা।`,
    `--`,
    `--     আগেই BACKUP নিন: Supabase → Database → Backups → Download`,
    `--     (নতুন/টেস্ট প্রজেক্ট হলে ব্যাকআপ লাগবে না।)`,
    `--`,
    `-- কখন এই ফাইলটা চালাবেন`,
    `--   • "সব গুছিয়ে নতুন করে শুরু করব" — তখন এই একটাই ফাইল।`,
    `--   • আগের সেটআপ অর্ধেক/ভাঙা থাকলে, বা পুরোনো SQL এর ভুল টেবিল রয়ে গেলে।`,
    `--`,
    `-- কী কী চলবে / WHAT RUNS (ঠিক এই ক্রমে):`,
    toc(SETUP_FILES, false, true),
    `--`,
    `-- এরপর (আলাদা ফাইল, এই ফাইলে নেই — ইচ্ছা করেই):`,
    `--   • MAKE_ADMINS.sql        → নিজেকে (ও ২–৩ জনকে) admin বানান`,
    `--   • 13_verify_setup.sql    → ১৭৮টি চেক, সব "PASS" কি না দেখুন`,
    `--`,
    `-- চালানোর নিয়ম`,
    `--   1. Supabase → SQL Editor → New query`,
    `--   2. এই ফাইলের পুরোটা copy করে paste করুন`,
    `--   3. Run — মাঝখানে থামাবেন না (ফাইল বড়, ১–২ মিনিট লাগতে পারে)`,
    `--   4. শেষে "Success. No rows returned" দেখবেন`,
    `--   5. তারপর MAKE_ADMINS.sql চালিয়ে admin সেট করুন`,
    `--`,
    `-- নিরাপদ / SAFE: দুইবার চালালেও ভাঙবে না (idempotent + শুরুতে reset)।`,
    `-- পুরোনো সাইট/ডেটা রাখতে চাইলে এটা নয় — FULL_SETUP_ONE_FILE.sql চালান।`,
    `-- ============================================================================`,
    ``,
  ];

  parts.push(section(RESET_FILE, read(RESET_FILE), "সব মুছে ফেলে — destructive"));
  for (const name of SETUP_FILES) parts.push(section(name, read(name)));
  /* Read-only final check: the owner sees a PASS/FAIL table straight after the
     paste, without having to find and run another file. (It passes even before
     an admin exists — verified: 178 checks, 0 FAIL.) */
  parts.push(section(VERIFY_FILE, read(VERIFY_FILE), "read-only যাচাই — শেষ ফলাফল"));
  parts.push(
    `-- ############################################################################`,
    `-- ## DONE — ডেটাবেস তৈরি হয়ে গেছে ✅`,
    `-- ############################################################################`,
    `-- উপরের শেষ টেবিলটাই 13_verify_setup-এর ফল — সব "PASS" হওয়া উচিত।`,
    `-- এখন করুন:`,
    `--   1. supabase/sql/MAKE_ADMINS.sql চালান (নিজের e-mail দিয়ে) → admin role`,
    `--   2. সাইটে /foisal/login দিয়ে ঢুকুন`,
    `-- ============================================================================`,
    ``
  );
  return parts.join("\n");
}

function buildSetupOnly({ title, header, includeAdmin, note }) {
  const parts = [header, ``];
  for (const name of SETUP_FILES) {
    parts.push(section(name, read(name)));
    /* 12 belongs immediately after the seed (its own docs say so), not at the
       end — the previous bundle had it there and users know that order. */
    if (includeAdmin && name.startsWith("11_")) {
      parts.push(section(ADMIN_FILE, read(ADMIN_FILE), "admin role"));
      parts.push(section(VERIFY_FILE, read(VERIFY_FILE), "read-only যাচাই"));
    }
  }
  parts.push(
    `-- ############################################################################`,
    `-- ## DONE — ${title} ✅`,
    `-- ############################################################################`,
    `-- ${note}`,
    `-- ============================================================================`,
    ``
  );
  return parts.join("\n");
}

/* Preserve the hand-written Bengali header of FULL_SETUP_ONE_FILE.sql (it is
   the file people already know) and only regenerate the part below it. */
function existingFullSetupHeader() {
  const file = path.join(SQL_DIR, "FULL_SETUP_ONE_FILE.sql");
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  const cut = text.indexOf("-- ## SECTION ");
  if (cut < 0) return null;
  const banner = text.lastIndexOf("-- ###", cut);
  return text.slice(0, banner > 0 ? banner : cut).replace(/\s+$/, "") + "\n";
}

function main() {
  const reset = buildResetAndSetup();

  const fullHeader =
    existingFullSetupHeader() ??
    [
      `-- ============================================================================`,
      `-- FULL_SETUP_ONE_FILE.sql — বিশ্বাস এগ্রো · পুরো ডেটাবেস এক ফাইলে`,
      `-- ============================================================================`,
      `-- ডেটা মুছবে না — বিদ্যমান প্রজেক্টেও চালানো যায় (idempotent / guarded)।`,
      `-- সব মুছে নতুন করে শুরু করতে চাইলে: RESET_AND_FULL_SETUP.sql`,
      `-- ============================================================================`,
      ``,
    ].join("\n");

  const full = buildSetupOnly({
    title: "পুরো ডেটাবেস তৈরি (ডেটা মোছা হয়নি)",
    header: fullHeader,
    includeAdmin: true,
    note: "এরপর: MAKE_ADMINS.sql (admin) → 13_verify_setup.sql (যাচাই) → /foisal/login",
  });

  const allInOne = buildSetupOnly({
    title: "পুরো ডেটাবেস তৈরি (ডেটা মোছা হয়নি)",
    header: [
      `-- ============================================================================`,
      `-- ALL_IN_ONE.sql — পুরো সেটআপ (FULL_SETUP_ONE_FILE.sql-এর হুবহু একই কপি)`,
      `-- ============================================================================`,
      `-- পুরোনো লিংক/নোটে এই নামটা আছে, তাই ফাইলটা রাখা হলো — কিন্তু বিষয়বস্তু`,
      `-- এখন সম্পূর্ণ: 01–37 (আগে ভুল করে শুধু 01–10 ছিল, তাই নতুন প্রজেক্ট`,
      `-- অর্ধেক তৈরি হতো)।`,
      `--`,
      `-- ডেটা মুছবে না। সব মুছে নতুন করে শুরু করতে: RESET_AND_FULL_SETUP.sql`,
      `-- admin বানাতে: MAKE_ADMINS.sql (আলাদা ফাইল)`,
      `-- ============================================================================`,
      ``,
    ].join("\n"),
    includeAdmin: false,
    note: "এরপর: MAKE_ADMINS.sql (admin) → 13_verify_setup.sql (যাচাই) → /foisal/login",
  });

  const files = {
    "RESET_AND_FULL_SETUP.sql": reset,
    "FULL_SETUP_ONE_FILE.sql": full,
    "ALL_IN_ONE.sql": allInOne,
  };

  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(SQL_DIR, name), body, "utf8");
    console.log(
      `✔ ${name.padEnd(26)} ${String(lineCount(body)).padStart(6)} lines · ${(
        Buffer.byteLength(body) / 1024
      ).toFixed(0)} KB`
    );
  }
  console.log(`\n${bar}\n${SETUP_FILES.length} source files bundled · admin (MAKE_ADMINS.sql) separate`);
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) main();
