#!/usr/bin/env node
/**
 * scripts/test-fast-load.mjs — the storefront's speed guarantees, guarded
 * ----------------------------------------------------------------------------
 * Four things made first load and navigation slow, and each one is a one-line
 * regression away. This suite pins them down:
 *
 *  1. ANONYMOUS REQUESTS NEVER TOUCH SUPABASE FROM MIDDLEWARE.
 *     `updateSession()` used to call `auth.getUser()` on every document
 *     request — an edge→Supabase round-trip (or the whole middleware timeout)
 *     before a single byte of HTML, for visitors who have no session to
 *     refresh in the first place. The early return must stay ABOVE
 *     `createServerClient()`; the pure cookie rule lives in lib/session-cookie.ts
 *     and is tested directly here.
 *
 *  2. THE CLIENT ROUTER CACHE IS NOT ZERO.
 *     `experimental.staleTimes.dynamic` defaults to 0, which makes every
 *     back/forward and every repeat tap on the same URL re-render on the
 *     server. It must stay non-zero.
 *
 *  3. THE NEXT PAGE IS PREFETCHED.
 *     Product cards and the permanent nav warm the full route (data included),
 *     because every storefront page is dynamic.
 *
 *  4. IMAGE SRCSETS STAY NARROW.
 *     Every candidate width repeats the whole escaped image URL. A home page
 *     sends ~99 images; 15 candidates each was 211 kB of srcSet attributes.
 *     deviceSizes + imageSizes must stay ≤ 10 widths in total.
 *
 * Nothing here needs a database, a browser or a network.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

let failed = 0;
function check(name, condition, detail = "") {
  if (condition) console.log(`OK   ${name}`);
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const read = (relPath) => fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");

/** Transpile & import a dependency-free TS module in memory. */
async function importTs(relPath) {
  const abs = path.resolve(process.cwd(), relPath);
  const src = fs.readFileSync(abs, "utf8");
  const out = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: abs,
  }).outputText;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(out, "utf8").toString("base64")}`;
  return import(dataUrl);
}

/* ==========================================================================
   1. the cookie rule + the anonymous fast path
   ========================================================================== */
console.log("\n— 1. anonymous requests skip the auth round-trip —");
{
  const { hasSupabaseSessionCookie, hasSupabaseSessionCookieInHeader } = await importTs("lib/session-cookie.ts");

  const real = [
    "sb-qeutvdkivvjiffprmgiw-auth-token=eyJhbGciOiJIUzI1NiJ9.payload.sig",
    "sb-qeutvdkivvjiffprmgiw-auth-token.0=eyJhbGciOiJIUzI1NiJ9",
    "sb-abcdefghijklmnopqrst-auth-token=base64-abc",
    "ba_cart=%7B%7D; sb-demo-auth-token.0=abc; sb-demo-auth-token.1=def",
  ];
  for (const header of real) {
    check(`"${header.slice(0, 46)}…" is a session`, hasSupabaseSessionCookieInHeader(header));
  }
  const parsed = [
    { name: "sb-qeutvdkivvjiffprmgiw-auth-token", value: "abc" },
    { name: "sb-qeutvdkivvjiffprmgiw-auth-token.1", value: "abc" },
  ];
  check("parsed cookies: a session cookie is seen", hasSupabaseSessionCookie(parsed));

  const anonymousHeaders = [
    "",
    null,
    undefined,
    "ba_cart=%7B%7D; ba_locale=bn",
    /* An EMPTY auth cookie is a half-cleared jar, not a session: treating it
       as one would put the round-trip straight back. */
    "sb-qeutvdkivvjiffprmgiw-auth-token=",
    "sb-qeutvdkivvjiffprmgiw-auth-token=; ba_cart=%7B%7D",
    "not-sb-x-auth-token=abc",
  ];
  for (const header of anonymousHeaders) {
    check(
      `${header === "" ? "(empty header)" : header === null ? "(null)" : header === undefined ? "(undefined)" : `"${header}"`} is NOT a session`,
      hasSupabaseSessionCookieInHeader(header) === false
    );
  }
  check(
    "parsed cookies: an empty auth cookie is not a session",
    hasSupabaseSessionCookie([{ name: "sb-x-auth-token", value: "" }]) === false
  );
  check("parsed cookies: checkout cookies alone are not a session", hasSupabaseSessionCookie([]) === false);

  /* The guard has to run BEFORE the client is built, or the network call
     happens anyway. */
  const mw = read("lib/supabase/middleware.ts");
  const guardAt = mw.indexOf("if (!hasSupabaseSessionCookie(req.cookies.getAll()))");
  const clientAt = mw.indexOf("createServerClient(");
  check("middleware imports the shared cookie rule", mw.includes('from "@/lib/session-cookie"'));
  check("the anonymous guard exists", guardAt > 0);
  check(
    "the guard returns BEFORE createServerClient()",
    guardAt > 0 && clientAt > 0 && guardAt < clientAt,
    `guard@${guardAt} client@${clientAt}`
  );
  check(
    "the guard returns the pass-through response (which carries the CSP nonce)",
    /if \(!hasSupabaseSessionCookie\(req\.cookies\.getAll\(\)\)\) \{\s*\n\s*return \{ response, user: null/.test(mw)
  );

  const provider = read("components/auth/auth-provider.tsx");
  check("the browser uses the same rule (no second regex)", provider.includes("hasSupabaseSessionCookieInHeader(document.cookie)"));
  check("…and does not carry its own copy", !/sb-\[\^=;\]\*-auth-token/.test(provider));
}

/* ==========================================================================
   2. the client router cache
   ========================================================================== */
console.log("\n— 2. the client router cache —");
{
  const cfg = read("next.config.ts");
  const match = cfg.match(/staleTimes:\s*\{\s*dynamic:\s*(\d+)/);
  check("staleTimes.dynamic is configured", Boolean(match), "not found");
  check("…and is not zero (which re-renders on every tap)", match ? Number(match[1]) > 0 : false, match?.[1]);
  check("…and is short enough to stay honest", match ? Number(match[1]) <= 60 : false, match?.[1]);
}

/* ==========================================================================
   3. prefetch of the next page
   ========================================================================== */
console.log("\n— 3. full-route prefetch —");
{
  const card = read("components/product-card.tsx");
  const staticCard = read("components/home/static-product-card.tsx");
  const header = read("components/site-header.tsx");
  check("the catalogue card prefetches its product page", /href=\{`\/products\/\$\{product\.slug\}`\}[\s\S]{0,300}?prefetch=\{true\}/.test(card));
  check("the homepage card prefetches its product page", /href=\{`\/products\/\$\{product\.slug\}`\}[\s\S]{0,300}?prefetch=\{true\}/.test(staticCard));
  check("the permanent nav links prefetch", /href=\{item\.href\}[\s\S]{0,200}?prefetch=\{true\}/.test(header));
  check(
    "…while the wishlist link stays prefetch={false} (it redirects a guest to /login)",
    /href="\/account\/wishlist"\s*\n\s*prefetch=\{false\}/.test(header)
  );
}

/* ==========================================================================
   4. narrow srcSets
   ========================================================================== */
console.log("\n— 4. image srcSets —");
{
  const cfg = read("next.config.ts");
  const list = (name) => {
    const m = cfg.match(new RegExp(`${name}:\\s*\\[([^\\]]*)\\]`));
    return m ? m[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
  };
  const device = list("deviceSizes");
  const image = list("imageSizes");
  check("deviceSizes is declared", device.length > 0);
  check("imageSizes is declared", image.length > 0);
  const total = device.length + image.length;
  check(
    `at most 10 candidate widths in a srcSet (found ${total})`,
    total <= 10,
    `deviceSizes=${device.length} imageSizes=${image.length}`
  );
  check("the phone width band is still covered", device.some((w) => Number(w) <= 420) && device.some((w) => Number(w) >= 1024));
  check("quality 70 is still allowed (the cards ask for it)", /qualities:\s*\[[^\]]*70/.test(cfg));
}

/* ------------------------------------------------------------------ result -- */
if (failed) {
  console.error(`\n${failed} check(s) FAILED`);
  process.exit(1);
}
console.log("\nAnonymous visits cost no auth round-trip, taps are prefetched, images stay small. ✅");
