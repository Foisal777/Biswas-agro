#!/usr/bin/env node
/**
 * Combo eligibility, referral clawback, and the admin panel's write guard.
 * ----------------------------------------------------------------------------
 * Four promises, each tested against the real SQL chain in PGlite (and, where
 * the logic is pure, against the real TypeScript modules):
 *
 *   1. The 5 %/8 % combo tier belongs to the combo builder. An ordinary cart
 *      that happens to hold four items earns NOTHING, and the only thing that
 *      can change that is a `combo_bundles` token the server itself issued —
 *      unused, unexpired, owned by the customer, covering the lines it names.
 *      A receipt a GUEST earned must survive that guest signing in at checkout:
 *      place_order() claims an owner-less row and adopts it for the buyer,
 *      under a row lock, so two checkouts can never spend the same receipt.
 *   2. `credit_referral()` never pays a commission on a cancelled order, even
 *      when staff later verify a payment that arrived while it was in flight.
 *   3. Cancelling a paid order takes back a commission that was ALREADY paid,
 *      exactly once, with a ledger row — and when the inviter has already spent
 *      it, the wallet never goes negative: what could not be taken becomes
 *      `profiles.referral_debt`, settled from the next commission.
 *   4. The admin panel cannot overwrite an order that was cancelled while the
 *      screen was open (conditional write + the pure guard decisions).
 *
 * Nothing here touches a real Supabase project.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { loadSchema } from "./lib/sql-harness.mjs";

const db = await loadSchema({ withSeed: false, chain: true });

let failed = 0;
function check(name, condition, detail = "") {
  if (condition) console.log(`OK   ${name}`);
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/** Transpile & import a pure TS module in-memory (same trick as test:pricing). */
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

const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];

const ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CAROL = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ALICE_ID = ALICE;
const INVITER = "11111111-1111-4111-8111-111111111111";

await db.exec(`
  insert into auth.users (id, email) values
    ('${ALICE}', 'alice@test.invalid'),
    ('${BOB}', 'bob@test.invalid'),
    ('${CAROL}', 'carol@test.invalid'),
    ('${INVITER}', 'inviter@test.invalid')
  on conflict (id) do nothing;

  insert into public.profiles (id, full_name, role) values
    ('${ALICE}', 'Alice', 'customer'),
    ('${BOB}', 'Bob', 'customer'),
    ('${CAROL}', 'Carol', 'customer'),
    ('${INVITER}', 'Inviter', 'customer')
  on conflict (id) do nothing;

  insert into public.payment_methods (code, name_bn, kind, is_active, min_amount)
    values ('bkash', 'বিকাশ', 'mfs', true, 0)
    on conflict (code) do update set is_active = true, min_amount = 0;

  insert into public.site_settings (key, value)
    values ('delivery', '{"inside_dhaka":60,"outside_dhaka":120,"free_over":2000,"combo_free_delivery":true}'::jsonb)
    on conflict (key) do nothing;

  /* referral programme: 10 % of the product value, credited as soon as the
     payment is marked paid (the strictest gate for these tests). */
  insert into public.site_settings (key, value)
    values ('referral', '{"enabled":true,"credit_on":"paid","commission_percent":10,
             "min_order":0,"commission_base":"subtotal","wallet_max_percent":100}'::jsonb)
    on conflict (key) do update set value = excluded.value;

  select set_config('request.jwt.claims', '{"role":"service_role"}', false);
`);

let seq = 0;
async function makeProduct({ price = 100, stock = 500 } = {}) {
  seq += 1;
  return one(
    `insert into public.products (name_bn, slug, price, stock, unit, is_active)
     values ($1, $2, $3, $4, 'কেজি', true) returning id`,
    [`টেস্ট পণ্য ${seq}`, `combo-test-${seq}-${Date.now()}`, price, stock]
  );
}

const CUSTOMER = {
  customer_name: "Alice",
  phone: "01700000000",
  division: "ঢাকা",
  district: "ঢাকা",
  upazila: "সাভার",
  address: "বাসা ১, রোড ২",
};

/** A real order through place_order(), with optional builder tokens. */
async function placeOrder({ items, bundles = null, user = ALICE_ID, wallet = 0 } = {}) {
  const params = [
    user,
    JSON.stringify(CUSTOMER),
    JSON.stringify(items),
    "bkash",
    null,
    wallet,
  ];
  const sql = bundles
    ? `select public.place_order($1::uuid, $2::jsonb, $3::jsonb, $4::text, $5::text, $6::numeric, $7::text[]) as r`
    : `select public.place_order($1::uuid, $2::jsonb, $3::jsonb, $4::text, $5::text, $6::numeric) as r`;
  const r = await one(sql, bundles ? [...params, bundles] : params);
  return r.r;
}

const orderRow = (id) => one(`select * from public.orders where id = $1`, [id]);
const wallet = async (id) =>
  Number((await one(`select wallet_balance from public.profiles where id = $1`, [id])).wallet_balance);
const earned = async (id) =>
  Number((await one(`select wallet_earned from public.profiles where id = $1`, [id])).wallet_earned);
const debt = async (id) =>
  Number((await one(`select referral_debt from public.profiles where id = $1`, [id])).referral_debt);

const issueBundle = async (lines, user = ALICE_ID) =>
  (await one(`select public.bundle_issue($1::uuid, $2::jsonb) as r`, [user, JSON.stringify(lines)])).r;

/* ==========================================================================
   1. the tier belongs to the builder, not to any four items
   ========================================================================== */
console.log("\n— 1. combo eligibility —");
{
  const bundle = await importTs("lib/bundle.ts");
  const rice = await makeProduct({ price: 200 });

  /* ---- no token: an ordinary cart of four, seven, twenty items ---------- */
  const plainFour = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
  });
  check(
    "an ordinary 4-item cart gets NO combo discount",
    Number(plainFour.bundle_discount) === 0,
    String(plainFour.bundle_discount)
  );
  const plainRow = await orderRow(plainFour.order_id);
  check(
    "…its total is exactly subtotal + delivery",
    Number(plainRow.total) === Number(plainRow.subtotal) + Number(plainRow.delivery_charge),
    `${plainRow.subtotal} + ${plainRow.delivery_charge} = ${plainRow.total}`
  );

  const plainSeven = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 7 }],
  });
  check(
    "an ordinary 7-item cart gets NO combo discount either",
    Number(plainSeven.bundle_discount) === 0,
    String(plainSeven.bundle_discount)
  );

  /* ---- a real builder receipt ------------------------------------------ */
  const issued = await issueBundle([{ product_id: rice.id, qty: 4 }]);
  check("bundle_issue() returns a token", typeof issued.token === "string" && issued.token.length >= 32);
  check("bundle_issue() counts the items", Number(issued.item_count) === 4, String(issued.item_count));

  const withToken = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [issued.token],
  });
  check(
    "the same 4 items WITH a builder token earn 5% (৳40 of ৳800)",
    Number(withToken.bundle_discount) === 40,
    String(withToken.bundle_discount)
  );
  check("the percent is stored on the order", Number((await orderRow(withToken.order_id)).bundle_percent) === 5);

  /* ---- single use ------------------------------------------------------ */
  const reuse = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [issued.token],
  });
  check(
    "the same token cannot discount a second order",
    Number(reuse.bundle_discount) === 0,
    String(reuse.bundle_discount)
  );
  const usedRow = await one(`select used_at, used_order_id from public.combo_bundles where token = $1`, [
    issued.token,
  ]);
  check("…and it is marked as spent on the first order", Boolean(usedRow.used_at));
  check("…pointing at that order", usedRow.used_order_id === withToken.order_id);

  /* ---- ownership ------------------------------------------------------- */
  const alicesToken = await issueBundle([{ product_id: rice.id, qty: 4 }], ALICE_ID);
  const stolen = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [alicesToken.token],
    user: BOB,
  });
  check(
    "another customer's token earns nothing",
    Number(stolen.bundle_discount) === 0,
    String(stolen.bundle_discount)
  );

  /* ---- a guest's receipt must survive login ---------------------------- */
  /* The builder is open to visitors, so the row is written with user_id NULL.
     The same person signing in at checkout used to lose the whole discount on
     the last screen (the token was "not theirs"). */
  const guestToken = await issueBundle([{ product_id: rice.id, qty: 4 }], null);
  check("a guest can build a combo (token issued with no owner)", typeof guestToken.token === "string");
  const guestRow = await one(`select user_id from public.combo_bundles where token = $1`, [guestToken.token]);
  check("…stored with user_id = null", guestRow.user_id === null);

  const adopted = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [guestToken.token],
    user: CAROL,
  });
  check(
    "the guest's token still earns 5% after they sign in at checkout",
    Number(adopted.bundle_discount) === 40,
    String(adopted.bundle_discount)
  );
  const adoptedRow = await one(
    `select user_id, used_at, used_order_id from public.combo_bundles where token = $1`,
    [guestToken.token]
  );
  check("…the receipt is now bound to that buyer", adoptedRow.user_id === CAROL);
  check("…and spent on that order", adoptedRow.used_order_id === adopted.order_id);

  /* A guest who stays a guest is just as entitled to the tier. */
  const guestOnly = await issueBundle([{ product_id: rice.id, qty: 4 }], null);
  const anonymous = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [guestOnly.token],
    user: null,
  });
  check(
    "a guest checking out as a guest keeps the tier",
    Number(anonymous.bundle_discount) === 40,
    String(anonymous.bundle_discount)
  );

  /* …and once adopted it is nobody else's. */
  const guestAgain = await issueBundle([{ product_id: rice.id, qty: 4 }], null);
  await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [guestAgain.token],
    user: CAROL,
  });
  const secondOwner = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [guestAgain.token],
    user: BOB,
  });
  check(
    "a spent guest token cannot be replayed by anyone else",
    Number(secondOwner.bundle_discount) === 0,
    String(secondOwner.bundle_discount)
  );

  /* ---- expiry ---------------------------------------------------------- */
  const fresh = await issueBundle([{ product_id: rice.id, qty: 4 }], ALICE_ID);
  await q(`update public.combo_bundles set expires_at = now() - interval '1 minute' where token = $1`, [
    fresh.token,
  ]);
  const expired = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [fresh.token],
  });
  check("an expired token earns nothing", Number(expired.bundle_discount) === 0, String(expired.bundle_discount));

  /* ---- invented tokens ------------------------------------------------- */
  const forged = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: ["deadbeefdeadbeefdeadbeefdeadbeef", "x"],
  });
  check("a hand-written token earns nothing", Number(forged.bundle_discount) === 0, String(forged.bundle_discount));

  /* ---- the token only covers what the cart actually holds --------------- */
  const big = await issueBundle([{ product_id: rice.id, qty: 7 }]);
  const partial = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 2 }],
    bundles: [big.token],
  });
  check(
    "a token for 7 items over a 2-item cart only counts 2 (no 8% on thin air)",
    Number(partial.bundle_discount) === 0,
    String(partial.bundle_discount)
  );

  /* ---- the cap still applies ------------------------------------------ */
  const cap = await issueBundle([{ product_id: rice.id, qty: 20 }]);
  const capped = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 20 }],
    bundles: [cap.token],
  });
  check("20 eligible items: 8% but never more than ৳300", Number(capped.bundle_discount) === 300, String(capped.bundle_discount));

  /* ---- one token per physical item ------------------------------------- */
  const t1 = await issueBundle([{ product_id: rice.id, qty: 4 }]);
  const t2 = await issueBundle([{ product_id: rice.id, qty: 4 }]);
  const twice = await placeOrder({
    items: [{ id: rice.id, kind: "product", quantity: 4 }],
    bundles: [t1.token, t2.token],
  });
  check(
    "two tokens cannot discount the same four items twice",
    Number(twice.bundle_item_count) === 4 && Number(twice.bundle_discount) === 40,
    `${twice.bundle_item_count} items / ${twice.bundle_discount} tk`
  );

  /* ---- SQL ⇄ TypeScript preview parity --------------------------------- */
  const lines = [
    { id: rice.id, kind: "product", price: 200, quantity: 4 },
    { id: "not-covered", kind: "product", price: 999, quantity: 6 },
  ];
  const token = await issueBundle([{ product_id: rice.id, qty: 4 }]);
  const preview = bundle.bundleEligibility(lines, [
    { token: token.token, lines: [{ product_id: rice.id, qty: 4 }], itemCount: 4, expiresAt: null },
  ]);
  const server = await placeOrder({
    items: [
      { id: rice.id, kind: "product", quantity: 4 },
      { id: "not-covered", kind: "product", quantity: 6 },
    ].filter((l) => l.id !== "not-covered"),
    bundles: [token.token],
  });
  check(
    "lib/bundle.ts previews exactly what place_order() charges",
    preview.discount === Number(server.bundle_discount) && preview.percent === 5,
    `preview ${preview.discount}/${preview.percent}% vs server ${server.bundle_discount}`
  );
  check(
    "the preview counts only covered items, not the whole cart",
    preview.itemCount === 4,
    String(preview.itemCount)
  );

  const empty = bundle.bundleEligibility([{ id: rice.id, kind: "product", price: 200, quantity: 9 }], []);
  check("no tokens → nothing eligible", empty.itemCount === 0 && empty.discount === 0);

  const expiredPreview = bundle.bundleEligibility(
    [{ id: rice.id, kind: "product", price: 200, quantity: 4 }],
    [{ token: "abcdefghijkl", lines: [{ product_id: rice.id, qty: 4 }], itemCount: 4, expiresAt: "2020-01-01T00:00:00Z" }]
  );
  check(
    "the preview drops an expired token and says so",
    expiredPreview.itemCount === 0 && expiredPreview.expired.length === 1
  );

  const comboRow = bundle.bundleEligibility(
    [
      { id: rice.id, kind: "product", price: 200, quantity: 4 },
      { id: "combo-x", kind: "combo", price: 999, quantity: 3 },
    ],
    [{ token: "abcdefghijkl", lines: [{ product_id: rice.id, qty: 4 }], itemCount: 4, expiresAt: null }]
  );
  check("a pre-priced combo row is never eligible", comboRow.itemCount === 4 && comboRow.base === 800);
}

/* ==========================================================================
   2. credit_referral() refuses a cancelled order
   ========================================================================== */
console.log("\n— 2. no commission on a cancelled order —");
{
  const product = await makeProduct({ price: 1000 });
  /* Carol invited Alice (a normal profile edge). */
  await q(`update public.profiles set referred_by = $1 where id = $2`, [INVITER, ALICE_ID]);
  await q(`update public.profiles set wallet_balance = 0, wallet_earned = 0, referral_debt = 0 where id = $1`, [
    INVITER,
  ]);

  /* A paid order credited normally — the control case. */
  const paid = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 2 }] });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [paid.order_id]);
  const credit = await one(
    `select amount from public.wallet_transactions where order_id = $1 and kind = 'referral'`,
    [paid.order_id]
  );
  check("a paid order credits 10% of the product value", Number(credit?.amount) === 200, String(credit?.amount));
  check("the inviter's wallet moved by the same amount", (await wallet(INVITER)) === 200, String(await wallet(INVITER)));

  /* A cancelled order whose payment is verified afterwards. */
  const cancelled = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 2 }] });
  await q(`select public.order_cancel_customer($1::uuid, 'মনে পরিবর্তন')`, [cancelled.order_id]);
  await q(`update public.orders set payment_status = 'paid', payment_ref = 'TRX123' where id = $1`, [
    cancelled.order_id,
  ]);
  const noCredit = await one(
    `select 1 as x from public.wallet_transactions where order_id = $1 and kind = 'referral'`,
    [cancelled.order_id]
  );
  check("verifying the payment of a cancelled order pays the inviter NOTHING", noCredit === undefined);
  check("…and the inviter's balance is untouched (still ৳200)", (await wallet(INVITER)) === 200, String(await wallet(INVITER)));

  /* Delivered gate still works for a live order. */
  const live = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 1 }] });
  await q(`update public.orders set status = 'delivered', payment_status = 'paid' where id = $1`, [live.order_id]);
  const liveCredit = await one(
    `select amount from public.wallet_transactions where order_id = $1 and kind = 'referral'`,
    [live.order_id]
  );
  check("a live order still earns its commission", Number(liveCredit?.amount) === 100, String(liveCredit?.amount));
}

/* ==========================================================================
   3. clawback when a paid order is cancelled
   ========================================================================== */
console.log("\n— 3. referral clawback —");
{
  const product = await makeProduct({ price: 1000 });
  const before = await wallet(INVITER);

  /* Paid → commission paid → then cancelled. */
  const order = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 2 }] });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [order.order_id]);
  const credited = await one(
    `select amount from public.wallet_transactions where order_id = $1 and kind = 'referral'`,
    [order.order_id]
  );
  const afterCredit = await wallet(INVITER);
  check("commission credited before the cancel", Number(credited?.amount) === 200 && afterCredit === before + 200);

  const cancel = await one(`select public.order_cancel_customer($1::uuid, 'গ্রাহক বাতিল করলেন') as r`, [
    order.order_id,
  ]);
  check("the cancel succeeds", cancel.r.result === "cancelled", JSON.stringify(cancel.r));

  const reversal = await one(
    `select amount, balance_after, note_bn from public.wallet_transactions where order_id = $1 and kind = 'referral_reversal'`,
    [order.order_id]
  );
  check("a referral_reversal ledger row was written", Boolean(reversal));
  check("it is a ৳200 debit", Number(reversal?.amount) === -200, String(reversal?.amount));
  check("the inviter's wallet went back down", (await wallet(INVITER)) === afterCredit - 200, String(await wallet(INVITER)));
  check(
    "balance_after on the row matches the profile",
    Number(reversal?.balance_after) === (await wallet(INVITER)),
    `${reversal?.balance_after} vs ${await wallet(INVITER)}`
  );
  /* The order credited ৳200 a moment ago and the clawback takes that same
     ৳200 back out of `wallet_earned`, so the lifetime total is where it was. */
  check(
    "wallet_earned no longer counts the cancelled commission",
    (await earned(INVITER)) === before,
    `${await earned(INVITER)} vs ${before}`
  );

  /* exactly once: a second cancel, and a direct call */
  const again = await one(`select public.order_cancel_customer($1::uuid, 'আবার') as r`, [order.order_id]);
  check("a second cancel is a no-op", again.r.result === "already", JSON.stringify(again.r));
  const direct = await one(`select public.reverse_referral($1::uuid) as r`, [order.order_id]);
  check("calling reverse_referral() again returns 'already'", direct.r.result === "already", JSON.stringify(direct.r));
  const rows = await q(
    `select 1 from public.wallet_transactions where order_id = $1 and kind = 'referral_reversal'`,
    [order.order_id]
  );
  check("exactly one reversal row exists", rows.length === 1, String(rows.length));
  check("…and the balance did not move twice", (await wallet(INVITER)) === afterCredit - 200);
}

/* ==========================================================================
   3a. a cancel that does NOT go through order_cancel()
   ========================================================================== */
console.log("\n— 3a. any cancellation path claws back —");
{
  const product = await makeProduct({ price: 500 });
  await q(`update public.profiles set referred_by = $1 where id = $2`, [INVITER, ALICE_ID]);
  await q(`update public.profiles set referral_debt = 0 where id = $1`, [INVITER]);
  const walletBefore = await wallet(INVITER);

  const order = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 2 }] });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [order.order_id]);
  check("a ৳1,000 order credited ৳100", (await wallet(INVITER)) === walletBefore + 100, String(await wallet(INVITER)));

  /* Straight status write — no order_cancel(), no wallet/stock reversal. */
  await q(`update public.orders set status = 'cancelled' where id = $1`, [order.order_id]);
  const reversal = await one(
    `select amount from public.wallet_transactions where order_id = $1 and kind = 'referral_reversal'`,
    [order.order_id]
  );
  check("the status trigger claws the commission back anyway", Number(reversal?.amount) === -100, String(reversal?.amount));
  check("the inviter's wallet is back where it started", (await wallet(INVITER)) === walletBefore, String(await wallet(INVITER)));
}

/* ==========================================================================
   3b. the inviter already spent it
   ========================================================================== */
console.log("\n— 3b. inviter already spent the commission —");
{
  const product = await makeProduct({ price: 1000 });

  /* Fresh inviter, so the arithmetic is easy to read. */
  const spender = "22222222-2222-4222-8222-222222222222";
  await db.exec(`
    insert into auth.users (id, email) values ('${spender}', 'spender@test.invalid') on conflict (id) do nothing;
    insert into public.profiles (id, full_name, role, wallet_balance, wallet_earned, referral_debt)
      values ('${spender}', 'Spender', 'customer', 0, 0, 0)
      on conflict (id) do update set wallet_balance = 0, wallet_earned = 0, referral_debt = 0;
    insert into auth.users (id, email) values ('${CAROL}', 'carol2@test.invalid') on conflict (id) do nothing;
    insert into public.profiles (id, full_name, role) values ('${CAROL}', 'Carol', 'customer')
      on conflict (id) do nothing;
    update public.profiles set referred_by = '${spender}' where id = '${CAROL}';
  `);

  const order = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 2 }], user: CAROL });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [order.order_id]);
  check("Carol's order credited the spender ৳200", (await wallet(spender)) === 200, String(await wallet(spender)));

  /* The inviter spends every taka on their own order. */
  await q(`update public.profiles set wallet_balance = 0 where id = $1`, [spender]);
  const cancel = await one(`select public.order_cancel_customer($1::uuid, 'বাতিল') as r`, [order.order_id]);
  check("the cancel still succeeds", cancel.r.result === "cancelled", JSON.stringify(cancel.r));

  check("the wallet is NOT allowed to go negative", (await wallet(spender)) === 0, String(await wallet(spender)));
  check("the un-recoverable part became a debt of ৳200", (await debt(spender)) === 200, String(await debt(spender)));
  const reversal = await one(
    `select amount, note_bn from public.wallet_transactions where order_id = $1 and kind = 'referral_reversal'`,
    [order.order_id]
  );
  check("the ledger row records what was actually taken (৳0)", Number(reversal?.amount) === 0, String(reversal?.amount));
  check("…and says the rest is pending", String(reversal?.note_bn ?? "").includes("কাটা হবে"));

  /* …then the next commission settles it. */
  const next = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 3 }], user: CAROL });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [next.order_id]);
  check(
    "the next commission (৳300) is credited and the ৳200 debt settled → wallet ৳100",
    (await wallet(spender)) === 100,
    String(await wallet(spender))
  );
  check("the debt is clear", (await debt(spender)) === 0, String(await debt(spender)));
  const repay = await one(
    `select amount from public.wallet_transactions where user_id = $1 and kind = 'referral_repay'`,
    [spender]
  );
  check("a referral_repay ledger row records the settlement", Number(repay?.amount) === -200, String(repay?.amount));
  /* Ledger: +200 (voided) − 0 (clawed) +300 (new) −200 (debt settled) = 300
     gross valid commission; ৳200 of it was already spent, which is why the
     balance is ৳100 and `wallet_spent` carries the other ৳200. */
  check(
    "the referral ledger nets to the valid commissions (৳300), not the voided one",
    Number(
      (await one(
        `select coalesce(sum(amount), 0) as s from public.wallet_transactions
          where user_id = $1 and kind in ('referral','referral_reversal','referral_repay')`,
        [spender]
      )).s
    ) === 300
  );
  check(
    "the wallet summary folds clawbacks into the referral bucket (৳300 net)",
    (await importTs("lib/wallet-summary.ts")).summariseWallet([
      { kind: "referral", amount: 200 },
      { kind: "referral_reversal", amount: 0 },
      { kind: "referral", amount: 300 },
      { kind: "referral_repay", amount: -200 },
    ]).referral === 300
  );
}

/* ==========================================================================
   4. the admin panel cannot resurrect a cancelled order
   ========================================================================== */
console.log("\n— 4. admin write guard —");
{
  const guard = await importTs("lib/order-status-guard.ts");

  check(
    "a cancelled order may not move forward",
    guard.guardAdminStatusPatch({ status: "cancelled" }, { status: "shipped" }).ok === false
  );
  check(
    "…and the panel is told so in Bangla",
    guard.guardAdminStatusPatch({ status: "cancelled" }, { status: "delivered" }).message ===
      guard.CANCELLED_IS_FINAL_MESSAGE
  );
  check(
    "settling the payment of a cancelled order is still allowed",
    guard.guardAdminStatusPatch({ status: "cancelled" }, { payment_status: "paid" }).ok === true
  );
  check(
    "re-cancelling is allowed (idempotent)",
    guard.guardAdminStatusPatch({ status: "cancelled" }, { status: "cancelled" }).ok === true
  );
  check(
    "a live order may move forward",
    guard.guardAdminStatusPatch({ status: "received" }, { status: "shipped" }).ok === true
  );
  check(
    "the write is conditioned on the status that was read",
    guard.conditionalStatus({ status: "received" }) === "received"
  );
  check("a matched write is not stale", guard.isStaleWrite(1, "received", "received") === false);
  check("a zero-row write is stale", guard.isStaleWrite(0, "received", "cancelled") === true);
  check(
    "the 409 explains a cancellation when that is what happened",
    guard.describeConcurrentChange("cancelled") === guard.CONCURRENT_CANCEL_MESSAGE
  );
  check(
    "…and a plain move otherwise",
    guard.describeConcurrentChange("shipped") === guard.CONCURRENT_CHANGE_MESSAGE
  );

  /* The write the route actually runs, simulated against real rows. */
  const product = await makeProduct({ price: 100 });
  const order = await placeOrder({ items: [{ id: product.id, kind: "product", quantity: 1 }] });
  const before = await orderRow(order.order_id);
  check("the order starts as 'received'", before.status === "received", before.status);

  /* …the customer cancels while the admin screen is open… */
  await q(`select public.order_cancel_customer($1::uuid, 'গ্রাহক বাতিল করলেন')`, [order.order_id]);

  /* …the admin panel saves "shipped" with the conditional write. */
  const updated = await q(
    `update public.orders set status = 'shipped', updated_at = now()
      where id = $1 and status = $2::public.order_status
      returning id`,
    [order.order_id, before.status]
  );
  check("the conditional UPDATE matches zero rows", updated.length === 0, String(updated.length));
  check("the order is still cancelled", (await orderRow(order.order_id)).status === "cancelled");
  check(
    "no sub_order was moved to shipped either",
    (await one(
      `select count(*)::int as c from public.sub_orders where order_id = $1 and status = 'shipped'`,
      [order.order_id]
    )).c === 0
  );
}

console.log("");
if (failed > 0) {
  console.error(`${failed} check(s) failed.`);
  process.exit(1);
}
console.log("All combo / referral / admin-guard checks passed.");
