#!/usr/bin/env node
/**
 * scripts/check-sql-bundles.mjs — the pasted bundles must be complete and runnable
 * -------------------------------------------------------------------------------
 * Two failures this catches before an owner ever sees them:
 *
 *   1. DRIFT — someone edits 31_security_reliability_fixes.sql but forgets to
 *      rebuild the bundle, so the pasted file silently lacks the fix.
 *      (Exactly how ALL_IN_ONE.sql ended up 27 files behind.)
 *
 *   2. NOT RUNNABLE — the reset+setup bundle is executed in a real Postgres
 *      (PGlite) and then 13_verify_setup.sql must report zero FAIL. A bundle
 *      that is complete but has a wrong statement order fails here, not in the
 *      owner's SQL Editor.
 *
 * Run:  npm run db:bundles   (part of `npm run verify`)
 */
import fs from "node:fs";
import path from "node:path";
import { createHarness, SQL_DIR } from "./lib/sql-harness.mjs";
import { SETUP_FILES } from "./build-sql-bundles.mjs";

const RESET = "00_RESET_ALL_DANGEROUS.sql";
const ADMIN = "12_make_admin.sql";

const SETUP_BUNDLES = ["RESET_AND_FULL_SETUP.sql", "FULL_SETUP_ONE_FILE.sql", "ALL_IN_ONE.sql"];

let failed = 0;
const fail = (msg) => {
  console.log(`FAIL ${msg}`);
  failed++;
};
const ok = (msg) => console.log(`OK   ${msg}`);

const read = (name) => fs.readFileSync(path.join(SQL_DIR, name), "utf8");
const normalise = (text) => text.replace(/\r\n/g, "\n").replace(/\s+$/, "");

/* ── 1. drift: every source file must appear verbatim in every bundle ─────── */
for (const bundle of SETUP_BUNDLES) {
  const body = normalise(read(bundle));
  let missing = 0;
  for (const part of SETUP_FILES) {
    if (!body.includes(normalise(read(part)))) {
      fail(`${bundle} is stale — it does not contain ${part}. Run: npm run sql:bundles`);
      missing++;
      break; // one report per bundle is enough to act on
    }
  }
  if (!missing) ok(`${bundle}: contains all ${SETUP_FILES.length} source files verbatim`);
}

/* The reset bundle must ALSO carry 00 first; the safe bundles must not. */
{
  const resetBundle = normalise(read("RESET_AND_FULL_SETUP.sql"));
  const resetBody = normalise(read(RESET));
  const resetAt = resetBundle.indexOf(resetBody);
  const firstPartAt = resetBundle.indexOf(normalise(read(SETUP_FILES[0])));
  if (resetAt < 0) fail("RESET_AND_FULL_SETUP.sql does not contain the reset script (00)");
  else if (firstPartAt >= 0 && resetAt > firstPartAt) fail("RESET_AND_FULL_SETUP.sql runs the reset AFTER the schema");
  else ok("RESET_AND_FULL_SETUP.sql: reset (00) comes first, then the schema");

  for (const safe of ["FULL_SETUP_ONE_FILE.sql", "ALL_IN_ONE.sql"]) {
    if (normalise(read(safe)).includes(resetBody.slice(0, 4000))) {
      fail(`${safe} must NOT contain the destructive reset (00)`);
    } else ok(`${safe}: no destructive reset inside`);
  }
}

/* ── 2. the bundles must actually run, in order, from an empty database ───── */
{
  const db = await createHarness();
  /* A user must exist before 12_make_admin looks for one — that is what the
     owner does in the dashboard before running anything. */
  await db.exec("insert into auth.users (email, email_confirmed_at) values ('owner@example.com', now())");

  try {
    for (const bundle of ["RESET_AND_FULL_SETUP.sql", "FULL_SETUP_ONE_FILE.sql", "ALL_IN_ONE.sql"]) {
      await db.exec(read(bundle));
      ok(`${bundle}: executed without error`);
    }
  } catch (error) {
    fail(`a bundle failed to execute: ${error?.message ?? error}`);
  }

  /* Re-running the destructive bundle must be safe (it resets first). */
  try {
    await db.exec(read("RESET_AND_FULL_SETUP.sql"));
    ok("RESET_AND_FULL_SETUP.sql: a second run is safe");
  } catch (error) {
    fail(`RESET_AND_FULL_SETUP.sql failed on the second run: ${error?.message ?? error}`);
  }

  const verify = await db.exec(read("13_verify_setup.sql"));
  /* 13 returns { rows: [...] } for its final SELECT; count FAIL rows across
     every result set so a changed query shape cannot hide a failure. */
  let checks = 0;
  let fails = 0;
  for (const result of Array.isArray(verify) ? verify : [verify]) {
    for (const row of result?.rows ?? []) {
      checks++;
      if (String(row.status ?? "").toUpperCase() === "FAIL") {
        fails++;
        console.log(`FAIL 13_verify_setup: ${row.check ?? row.name ?? JSON.stringify(row)}`);
      }
    }
  }
  if (fails) failed += fails;
  else ok(`13_verify_setup after the full bundles: ${checks} checks, 0 FAIL`);

  /* The admin file is separate on purpose — but it must still work alone. */
  try {
    await db.exec(read(ADMIN));
    ok("12_make_admin.sql still runs on its own after the bundles");
  } catch (error) {
    fail(`12_make_admin.sql failed after the bundles: ${error?.message ?? error}`);
  }
}

if (failed) {
  console.log(`\n${failed} problem(s) — run \`npm run sql:bundles\` and commit the result.`);
  process.exit(1);
}
console.log("\nAll SQL bundles are complete and runnable.");
