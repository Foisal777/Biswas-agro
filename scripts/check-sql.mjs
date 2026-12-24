#!/usr/bin/env node
/**
 * Validates the SQL in supabase/sql/ inside an in-process Postgres (PGlite):
 *
 *   1. ALL_IN_ONE.sql runs twice (idempotent) with zero errors.
 *   2. The read-only verification section embedded at the end of ALL_IN_ONE
 *      reports zero FAIL rows.
 *   3. WIPE_DATA_ONLY.sql truncates the data but leaves the schema in place.
 *   4. MAKE_ADMINS.sql runs standalone and promotes the user to admin.
 *
 *   npm run db:check
 *
 * CI-friendly: exits non-zero on the first problem. This is how the SQL is kept
 * safe without ever touching a real project.
 */
import { createHarness, readSql, runFile, SETUP_FILE } from "./lib/sql-harness.mjs";

const db = await createHarness();
await db.exec("insert into auth.users (email) values ('foysaliqbal09@gmail.com')");

async function run(file, round) {
  try {
    await runFile(db, file);
    console.log(`OK   [${round}] ${file}`);
  } catch (error) {
    console.error(`FAIL [${round}] ${file}\n${error.message}`);
    process.exit(1);
  }
}

/* 1. The single setup file, twice — a second paste must not break anything. */
await run(SETUP_FILE, 1);
await run(SETUP_FILE, 2);

/* 2. Embedded verification: extract the SECTION 13 block and assert 0 FAIL. */
{
  const sql = readSql(SETUP_FILE);
  const start = sql.indexOf("-- ## SECTION 13 ");
  const end = sql.indexOf("-- ## DONE", start);
  if (start < 0 || end < 0) {
    console.error("FAIL ALL_IN_ONE.sql has no embedded verification section");
    process.exit(1);
  }
  const verify = await db.query(sql.slice(start, end));
  const failures = verify.rows.filter((row) => row.status === "FAIL");
  console.log(`\nverify (embedded in ${SETUP_FILE}): ${verify.rows.length} checks, ${failures.length} FAIL`);
  if (failures.length) {
    console.error(failures);
    process.exit(1);
  }
  console.log("OK   verify section: 0 FAIL");
}

/* 3. Wipe: data goes, schema stays. */
await run("WIPE_DATA_ONLY.sql", 1);
{
  const tables = await db.query(
    `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'`
  );
  const products = await db.query(`select count(*)::int as n from public.products`);
  if (tables.rows[0].n === 0) {
    console.error("FAIL WIPE_DATA_ONLY.sql dropped the schema instead of truncating it");
    process.exit(1);
  }
  if (products.rows[0].n !== 0) {
    console.error(`FAIL WIPE_DATA_ONLY.sql left ${products.rows[0].n} product rows behind`);
    process.exit(1);
  }
  console.log(`OK   WIPE_DATA_ONLY.sql: ${tables.rows[0].n} tables intact, products emptied`);
}

/* 4. Admin: standalone, promotes the inserted user. */
await run("MAKE_ADMINS.sql", 1);
{
  const profile = await db.query(
    `select role from public.profiles p join auth.users u on u.id = p.id
      where lower(u.email) = 'foysaliqbal09@gmail.com'`
  );
  if (profile.rows[0]?.role !== "admin") {
    console.error(`FAIL MAKE_ADMINS.sql did not promote foysaliqbal09@gmail.com (role: ${profile.rows[0]?.role ?? "no profile"})`);
    process.exit(1);
  }
  console.log("OK   MAKE_ADMINS.sql: foysaliqbal09@gmail.com is admin");
}

console.log("\nAll SQL files are valid and idempotent. ✅");
