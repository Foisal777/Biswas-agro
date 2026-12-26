#!/usr/bin/env node
/**
 * scripts/test-partial-updates.mjs — a PATCH changes only what it was sent
 * ----------------------------------------------------------------------------
 * Zod 4 keeps a `ZodDefault` when a schema is `.partial()`-ed:
 *
 *   const create = z.object({ unit: z.string().default("কেজি"), price: z.number() });
 *   create.partial().parse({ price: 90 })     // → { unit: "কেজি", price: 90 }
 *
 * So three PATCH routes were quietly re-sending every defaulted column:
 *
 *   • PATCH /api/foisal/payment-methods  — renaming a method also reset its
 *     code, kind, min/max amount, requires-trx/sender, is_active,
 *     show_on_checkout and sort_order.
 *   • PATCH /api/sellers/products        — changing a price also set
 *     unit="কেজি" / unit_en="kg" on a product sold by the litre or the dozen.
 *   • PATCH /api/addresses               — fixing a house number renamed the
 *     address to "বাসা" and cleared its default flag.
 *
 * This suite imports the real `lib/validation.ts` (transpiled in memory, the
 * same trick as test:pricing) and asserts the invariant that matters: the
 * parsed PATCH body has exactly the keys the caller sent — no less (a typo'd
 * field must still fail) and no more.
 *
 * It also guards the two companions of that fix:
 *   • only in-app links may be stored on a notification (lib/internal-link.ts),
 *   • the generic admin resource API has no pass-through schema left, and
 *     writing a notification needs more than the read that used to allow it.
 *
 * Nothing here touches a real database or a real Supabase project.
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
const keys = (value) => Object.keys(value).sort().join(",");

/**
 * Transpile & import a TS module in memory.
 *
 * Bare package imports ("zod") cannot be resolved from a `data:` URL, so they
 * are rewritten to the absolute file URL Node itself resolved — everything
 * else about the module is the file on disk.
 */
const zodUrl = import.meta.resolve("zod");
async function importTs(relPath) {
  const abs = path.resolve(process.cwd(), relPath);
  const src = fs.readFileSync(abs, "utf8");
  let out = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: abs,
  }).outputText;
  out = out.replace(/from\s+["']zod["']/g, `from ${JSON.stringify(zodUrl)}`);
  const dataUrl = `data:text/javascript;base64,${Buffer.from(out, "utf8").toString("base64")}`;
  return import(dataUrl);
}

const v = await importTs("lib/validation.ts");
const { internalLinkPath } = await importTs("lib/internal-link.ts");
const { canForRole, PERMISSIONS } = await importTs("lib/permissions.ts");

const read = (relPath) => fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");

/** Source with comments removed — a comment that *names* the old bug is not
 *  the bug (the routes explain `schema.partial()` in prose right next to the
 *  fix). */
function code(relPath) {
  return read(relPath)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

/* ==========================================================================
   0. the trap this whole file exists for
   ========================================================================== */
console.log("\n— 0. the Zod 4 behaviour —");
{
  const naive = v.paymentMethodSchema.partial().parse({ name_bn: "বিকাশ" });
  /* Informational: this is what the old code did. If a future Zod stops
     filling defaults inside `.partial()` this note becomes stale, and the
     assertions below stay valid either way. */
  console.log(
    `     note: paymentMethodSchema.partial().parse({name_bn}) => ${keys(naive) || "(empty)"}`
  );
  check(
    "the PATCH schema is a separate object, not the create schema .partial()-ed",
    typeof v.paymentMethodPatchSchema === "object" && v.paymentMethodPatchSchema !== v.paymentMethodSchema
  );
}

/* ==========================================================================
   1. addresses
   ========================================================================== */
console.log("\n— 1. addresses —");
{
  const full = v.addressSchema.parse({
    full_name: "করিম মিয়া",
    phone: "01712345678",
    division: "ঢাকা",
    district: "ঢাকা",
    upazila: "সাভার",
    address: "বাসা ১২, রোড ৩, সাভার",
  });
  check("CREATE still fills label + is_default", full.label === "বাসা" && full.is_default === false, keys(full));
  check("CREATE normalises the phone", full.phone === "01712345678", full.phone);

  const houseOnly = v.addressPatchSchema.parse({ address: "বাসা ১৪, রোড ৩, সাভার" });
  check(
    "PATCH {address} sends ONLY address",
    keys(houseOnly) === "address",
    keys(houseOnly)
  );

  const labelOnly = v.addressPatchSchema.parse({ label: "অফিস" });
  check("PATCH {label} does not un-default the address", keys(labelOnly) === "label", keys(labelOnly));

  const empty = v.addressPatchSchema.parse({});
  check("PATCH {} changes nothing at all", keys(empty) === "", keys(empty));

  const makeDefault = v.addressPatchSchema.parse({ is_default: true });
  check("PATCH {is_default:true} carries just that flag", keys(makeDefault) === "is_default" && makeDefault.is_default === true);

  let rejected = false;
  try {
    v.addressPatchSchema.parse({ phone: "000" });
  } catch {
    rejected = true;
  }
  check("PATCH still validates a field it was given", rejected);

  const unknown = v.addressPatchSchema.parse({ address: "বাসা ১৫, রোড ৩, সাভার", id: "x", nonsense: 1 });
  check("PATCH drops keys that are not fields", keys(unknown) === "address", keys(unknown));
}

/* ==========================================================================
   2. payment methods
   ========================================================================== */
console.log("\n— 2. payment methods —");
{
  const created = v.paymentMethodSchema.parse({ code: "bkash", name_bn: "বিকাশ" });
  check("CREATE fills the method defaults", created.kind === "mfs" && created.min_amount === 1, keys(created));
  check(
    "CREATE turns every flag on by default",
    created.requires_trx === true &&
      created.requires_sender === true &&
      created.is_active === true &&
      created.show_on_checkout === true &&
      created.sort_order === 0
  );

  const rename = v.paymentMethodPatchSchema.parse({
    id: "11111111-1111-4111-8111-111111111111",
    name_bn: "বিকাশ (পার্সোনাল)",
  });
  check(
    "PATCH {id,name_bn} sends ONLY those two keys",
    keys(rename) === "id,name_bn",
    keys(rename)
  );
  check(
    "…so kind/min_amount/flags/sort_order are NOT part of the update",
    !("kind" in rename) && !("min_amount" in rename) && !("is_active" in rename) && !("sort_order" in rename)
  );

  const toggle = v.paymentMethodPatchSchema.parse({
    id: "11111111-1111-4111-8111-111111111111",
    is_active: false,
  });
  check("PATCH {is_active:false} keeps the false", toggle.is_active === false && keys(toggle) === "id,is_active", keys(toggle));

  const numbers = v.paymentMethodPatchSchema.parse({
    id: "11111111-1111-4111-8111-111111111111",
    min_amount: "50",
    max_amount: "20000",
  });
  check(
    "PATCH coerces only the numeric fields it was sent",
    numbers.min_amount === 50 && numbers.max_amount === 20000 && keys(numbers) === "id,max_amount,min_amount",
    JSON.stringify(numbers)
  );

  let badCode = false;
  try {
    v.paymentMethodPatchSchema.parse({ code: "Bkash!" });
  } catch {
    badCode = true;
  }
  check("PATCH still rejects an invalid code", badCode);

  let badKind = false;
  try {
    v.paymentMethodPatchSchema.parse({ kind: "crypto" });
  } catch {
    badKind = true;
  }
  check("PATCH still rejects an unknown kind", badKind);
}

/* ==========================================================================
   3. seller products
   ========================================================================== */
console.log("\n— 3. seller products —");
{
  const created = v.sellerProductSchema.parse({
    category_id: "22222222-2222-4222-8222-222222222222",
    name_bn: "মিনিকেট চাল",
    name_en: "Miniket Rice",
    price: 90,
    stock: 10,
  });
  check("CREATE defaults the unit to কেজি / kg", created.unit === "কেজি" && created.unit_en === "kg", keys(created));

  const litre = v.sellerProductSchema.parse({
    category_id: "22222222-2222-4222-8222-222222222222",
    name_bn: "খাঁটি সরিষার তেল",
    name_en: "Mustard Oil",
    unit: "লিটার",
    unit_en: "litre",
    price: 320,
    stock: 5,
  });
  check("CREATE keeps a unit the seller chose", litre.unit === "লিটার" && litre.unit_en === "litre");

  const priceOnly = v.sellerProductPatchSchema.parse({
    id: "33333333-3333-4333-8333-333333333333",
    price: 330,
  });
  check(
    "PATCH {id,price} sends ONLY those two keys",
    keys(priceOnly) === "id,price",
    keys(priceOnly)
  );
  check(
    "…so a litre-priced product is not rewritten to কেজি",
    !("unit" in priceOnly) && !("unit_en" in priceOnly)
  );

  const unitSent = v.sellerProductPatchSchema.parse({ unit: "ডজন", unit_en: "dozen" });
  check("PATCH still accepts a unit when the seller sends one", unitSent.unit === "ডজন" && unitSent.unit_en === "dozen");

  const stockOnly = v.sellerProductPatchSchema.parse({ stock: "0" });
  check("PATCH coerces the number it was given", stockOnly.stock === 0 && keys(stockOnly) === "stock", JSON.stringify(stockOnly));

  let badPrice = false;
  try {
    v.sellerProductPatchSchema.parse({ price: 0 });
  } catch {
    badPrice = true;
  }
  check("PATCH still rejects a zero price", badPrice);
}

/* ==========================================================================
   4. the routes use the patch schemas
   ========================================================================== */
console.log("\n— 4. routes —");
{
  const routes = [
    ["app/api/addresses/route.ts", "addressPatchSchema", "addressSchema"],
    ["app/api/foisal/payment-methods/route.ts", "paymentMethodPatchSchema", "paymentMethodSchema"],
    ["app/api/sellers/products/route.ts", "sellerProductPatchSchema", "sellerProductSchema"],
  ];
  for (const [file, patchSchema, createSchema] of routes) {
    const src = code(file);
    check(`${file} imports ${patchSchema}`, src.includes(patchSchema));
    check(`${file} parses the PATCH body with it`, new RegExp(`const \\w+ = ${patchSchema}\\.parse`).test(src));
    check(
      `${file} never calls ${createSchema}.partial()`,
      !src.includes(`${createSchema}.partial()`)
    );
  }

  /* No file may `partial()` a CREATE schema again. (`z.object(<fields>)
     .partial()` on a defaults-free object is the shape we want, so the check
     looks for `<something>Schema.partial()`, not for `.partial()` itself.) */
  const offenders = [];
  for (const dir of ["app", "lib"]) {
    const walk = (rel) => {
      const abs = path.resolve(process.cwd(), rel);
      if (!fs.existsSync(abs)) return;
      for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
        const child = path.join(rel, entry.name);
        if (entry.isDirectory()) walk(child);
        else if (/\.(ts|tsx)$/.test(entry.name) && /Schema\.partial\(\)/.test(code(child))) {
          offenders.push(child);
        }
      }
    };
    walk(dir);
  }
  check(
    "no create schema is .partial()-ed anywhere in app/ or lib/",
    offenders.length === 0,
    offenders.join(", ")
  );

  /* …and the three patch schemas are built from the defaults-free objects. */
  const validationSrc = code("lib/validation.ts");
  for (const fields of ["addressFields", "paymentMethodFields", "sellerProductFields"]) {
    check(
      `z.object(${fields}).partial() builds the patch schema`,
      new RegExp(`z\\.object\\(${fields}\\)\\.partial\\(\\)`).test(validationSrc)
    );
  }
}

/* ==========================================================================
   5. notification links are in-app only
   ========================================================================== */
console.log("\n— 5. internal links —");
{
  const ok = [
    "/account/orders",
    "/track?order=BA-261224-0001",
    "/payment/bkash?order=BA-1",
    "/",
    "/foisal/products",
  ];
  for (const value of ok) check(`"${value}" is kept`, internalLinkPath(value) === value);

  const rejected = [
    ["https://evil.example/login", "an absolute external URL"],
    ["http://evil.example", "http"],
    ["//evil.example/login", "a protocol-relative URL"],
    ["/\\evil.example", "a backslash escape (browsers read it as //)"],
    ["/x//evil.example", "an embedded doubled slash"],
    ["javascript:alert(document.cookie)", "a javascript: URL"],
    ["data:text/html,<script>alert(1)</script>", "a data: URL"],
    ["/account/orders\nSet-Cookie: x=1", "a header-splitting newline"],
    ["account/orders", "a bare relative path"],
    ["", "an empty string"],
    [`/${"a".repeat(400)}`, "an over-long path"],
  ];
  for (const [value, why] of rejected) {
    check(`${why} is refused`, internalLinkPath(value) === null, String(internalLinkPath(value)));
  }
  check("null stays null", internalLinkPath(null) === null && internalLinkPath(undefined) === null);

  const notify = read("lib/notify.ts");
  check("lib/notify.ts sanitises the stored link", /internalLinkPath\(link\)/.test(notify));
  check("lib/notify.ts stores the sanitised value", /link: safeLink/.test(notify));
}

/* ==========================================================================
   6. the generic admin resource API
   ========================================================================== */
console.log("\n— 6. generic resource API —");
{
  const src = read("app/api/foisal/[resource]/route.ts");

  check("the pass-through lightSchema is gone", !src.includes("lightSchema"));
  check("every resource declares its columns", !/columnSchema\(\{\s*\}\)/.test(src));

  /* Every `columnSchema({ … })` call must carry a `columns:` list. */
  const calls = src.match(/columnSchema\(\{[^}]*\}\)/gs) ?? [];
  const withoutColumns = calls.filter((call) => !call.includes("columns:"));
  check(
    `all ${calls.length} column schemas name their columns`,
    calls.length >= 17 && withoutColumns.length === 0,
    `${calls.length} calls, ${withoutColumns.length} without columns`
  );

  /* The tables that used to accept anything at all are named explicitly now. */
  for (const resource of ["notifications", "seo", "cms-pages", "menus", "faq", "premium-plans", "access-codes", "payouts", "static-pages"]) {
    check(`${resource} has an explicit schema`, new RegExp(`"?${resource}"?: columnSchema`).test(src));
  }

  check(
    "notifications sanitise their link",
    /notifications: columnSchema\(\{[^}]*links: \["link"\]/s.test(src)
  );

  const access = src.slice(src.indexOf("const ACCESS: Record"), src.indexOf("function accessFor"));
  check(
    "writing a notification no longer rides on customers.read",
    !/notifications: \{ read: "customers.read", write: "customers.read" \}/.test(access)
  );
  check("writing a notification needs settings.write", /notifications: \{ read: "customers.read", write: "settings.write" \}/.test(access));

  const client = read("components/admin/simple-manager.tsx");
  check("the panel's copy of that permission agrees", /notifications: "settings.write"/.test(client));

  /* Translating the permission into who may actually do it. */
  check("settings.write is still a real permission", PERMISSIONS.includes("settings.write"));
  check("a staff account may NOT write notifications", canForRole("staff", "settings.write") === false);
  check("a manager may NOT write notifications", canForRole("manager", "settings.write") === false);
  check("the admin may write notifications", canForRole("admin", "settings.write") === true);
  check("a staff account may still READ the bell", canForRole("staff", "customers.read") === true);
}

/* ------------------------------------------------------------------ result -- */
if (failed) {
  console.error(`\n${failed} check(s) FAILED`);
  process.exit(1);
}
console.log("\nPartial updates touch only what they were sent. ✅");
