#!/usr/bin/env node
/**
 * Cancellation, manual refunds, delivery guard, duplicate TrxID and the
 * combo-builder discount — behaviour tests.
 * ----------------------------------------------------------------------------
 * The five defects this covers all had the same shape: the database and the
 * screen disagreed about money.
 *
 *   1. a customer's cancel only flipped `orders.status` — stock, coupon use,
 *      seller sub-orders and the wallet debit all stayed behind
 *   2. a paid order was marked 'refunded' the moment it was cancelled, although
 *      nobody had ever sent the money back (this shop has no gateway reversal)
 *   3. a cancelled order could still be scanned delivered
 *   4. a monthly package TrxID bypassed payment_refs, so one bKash reference
 *      could be reported twice
 *   5. the combo builder's 5%/8% was never applied at checkout
 *
 * Everything below runs against the real SQL from supabase/sql/ALL_IN_ONE.sql
 * in PGlite, plus the pure TypeScript rules (lib/bundle.ts, lib/parcels.ts,
 * lib/premium.ts) transpiled in-memory.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { loadSchema } from "./lib/sql-harness.mjs";

let failed = 0;
function check(name, condition, detail = "") {
  if (condition) console.log(`OK   ${name}`);
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function importTs(relPath) {
  const abs = path.resolve(process.cwd(), relPath);
  const src = fs.readFileSync(abs, "utf8");
  const out = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: abs,
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(out, "utf8").toString("base64")}`);
}

const ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const db = await loadSchema({ withSeed: false });
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];

await db.exec(`
  insert into auth.users (id, email) values
    ('${ALICE}', 'alice@cancel.invalid'),
    ('${ADMIN}', 'admin@cancel.invalid')
  on conflict (id) do nothing;
  update public.profiles set role = 'admin' where id = '${ADMIN}';
  /* order_release_order() credits profiles.wallet_balance, so both test
     accounts need a profile row (normally handle_new_user makes them). */
  insert into public.profiles (id, full_name, role)
    values ('${ALICE}', 'Alice', 'customer')
    on conflict (id) do nothing;
  insert into public.profiles (id, full_name, role)
    values ('${ADMIN}', 'Admin', 'admin')
    on conflict (id) do update set role = 'admin';
  /* min_amount 0 so a test can pay a bill entirely from the wallet (the
     production floor, e.g. ৳10 on bKash, is not what these checks are about). */
  insert into public.payment_methods (code, name_bn, kind, is_active)
    values ('bkash', 'বিকাশ', 'mfs', true)
    on conflict (code) do update set is_active = true, min_amount = 0;
  insert into public.site_settings (key, value)
    values ('delivery', '{"inside_dhaka":60,"outside_dhaka":120,"free_over":2000,"combo_free_delivery":true}'::jsonb)
    on conflict (key) do nothing;
  /* 100% so a test can pay a whole bill from the wallet; the production
     default is 30% and is not what these assertions are about. */
  insert into public.site_settings (key, value)
    values ('referral', '{"wallet_max_percent":100}'::jsonb)
    on conflict (key) do update set value = excluded.value;
  select set_config('request.jwt.claims', '{"role":"service_role"}', false);
`);

let seq = 0;
async function makeProduct({ price = 100, stock = 100 } = {}) {
  seq += 1;
  return one(
    `insert into public.products (name_bn, slug, price, stock, unit, is_active)
     values ($1, $2, $3, $4, 'কেজি', true)
     returning id`,
    [`টেস্ট পণ্য ${seq}`, `test-product-${seq}-${Date.now()}`, price, stock]
  );
}

/** A placed order, through the real place_order(). */
async function placeOrder({ items, wallet = 0, method = "bkash", user = ALICE, status = "received" } = {}) {
  const r = await one(
    `select public.place_order(
       $1::uuid,
       $2::jsonb,
       $3::jsonb,
       $4::text,
       null,
       $5::numeric
     ) as r`,
    [
      user,
      JSON.stringify({
        customer_name: "Alice",
        phone: "01700000000",
        division: "ঢাকা",
        district: "ঢাকা",
        upazila: "সাভার",
        address: "বাসা ১",
      }),
      JSON.stringify(items),
      method,
      wallet,
    ]
  );
  if (status !== "received") {
    await q(`update public.orders set status = $2::public.order_status where id = $1`, [
      r.r.order_id,
      status,
    ]);
  }
  return r.r;
}

const orderRow = (id) => one(`select * from public.orders where id = $1`, [id]);
const profileWallet = async (id) =>
  Number((await one(`select wallet_balance from public.profiles where id = $1`, [id])).wallet_balance);

/* ==========================================================================
   1. the combo-builder discount is finally a real discount
   ========================================================================== */
console.log("\n— combo/bundle discount —");
{
  const bundle = await importTs("lib/bundle.ts");

  check("3 items → no bundle tier", bundle.bundlePercent(3) === 0);
  check("4 items → 5%", bundle.bundlePercent(4) === 5);
  check("7 items → 8%", bundle.bundlePercent(7) === 8);
  check("the cap is ৳300", bundle.computeBundleDiscount(10, 10000) === 300);

  const p = await makeProduct({ price: 200, stock: 50 });

  /* The tier belongs to the combo builder: four ordinary lines earn nothing.
     (The eligible path — a server-issued combo_bundles token — is covered by
     scripts/test-combo-referral-guard.mjs.) */
  const plain = await placeOrder({
    items: [{ id: p.id, kind: "product", quantity: 4 }],
  });
  check(
    "4 ordinary items (no builder token): no bundle discount",
    Number(plain.bundle_discount) === 0,
    String(plain.bundle_discount)
  );

  const token = (
    await one(`select public.bundle_issue($1::uuid, $2::jsonb) as r`, [
      ALICE,
      JSON.stringify([{ product_id: p.id, qty: 4 }]),
    ])
  ).r;
  const four = await one(
    `select public.place_order($1::uuid, $2::jsonb, $3::jsonb, $4::text, null, 0::numeric, $5::text[]) as r`,
    [
      ALICE,
      JSON.stringify({
        customer_name: "Alice",
        phone: "01700000000",
        division: "ঢাকা",
        district: "ঢাকা",
        upazila: "সাভার",
        address: "বাসা ১",
      }),
      JSON.stringify([{ id: p.id, kind: "product", quantity: 4 }]),
      "bkash",
      [token.token],
    ]
  ).then((row) => row.r);
  check("4 builder items at ৳200: the order carries a 5% bundle discount", Number(four.bundle_discount) === 40, String(four.bundle_discount));
  const fourRow = await orderRow(four.order_id);
  check(
    "the discount is subtracted from the total (800 + delivery − 40)",
    Number(fourRow.total) ===
      Number(fourRow.subtotal) + Number(fourRow.delivery_charge) - Number(fourRow.bundle_discount),
    `${fourRow.subtotal} + ${fourRow.delivery_charge} − ${fourRow.bundle_discount} = ${fourRow.total}`
  );
  check("the subtotal itself is untouched by the bundle tier", Number(fourRow.subtotal) === 800, String(fourRow.subtotal));
  check("bundle_percent is stored on the order", Number(fourRow.bundle_percent) === 5);
  check("bundle_discount is stored on the order", Number(fourRow.bundle_discount) === 40);

  /* the SQL and the TS mirror must agree exactly, or the cart preview lies */
  const sqlDiscount = await one(
    `select public.bundle_discount($1::int, $2::numeric) as d`,
    [4, 800]
  );
  check(
    "SQL and lib/bundle.ts produce the identical amount",
    Number(sqlDiscount.d) === bundle.computeBundleDiscount(4, 800),
    `${sqlDiscount.d} vs ${bundle.computeBundleDiscount(4, 800)}`
  );

  const manyToken = (
    await one(`select public.bundle_issue($1::uuid, $2::jsonb) as r`, [
      ALICE,
      JSON.stringify([{ product_id: p.id, qty: 20 }]),
    ])
  ).r;
  const many = await one(
    `select public.place_order($1::uuid, $2::jsonb, $3::jsonb, $4::text, null, 0::numeric, $5::text[]) as r`,
    [
      ALICE,
      JSON.stringify({
        customer_name: "Alice",
        phone: "01700000000",
        division: "ঢাকা",
        district: "ঢাকা",
        upazila: "সাভার",
        address: "বাসা ১",
      }),
      JSON.stringify([{ id: p.id, kind: "product", quantity: 20 }]),
      "bkash",
      [manyToken.token],
    ]
  ).then((row) => row.r);
  check(
    "20 eligible items: 8% but never more than ৳300",
    Number(many.bundle_discount) === 300,
    String(many.bundle_discount)
  );

  const two = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 2 }] });
  check("2 items → no bundle discount at all", Number(two.bundle_discount) === 0);
}

/* ==========================================================================
   2. customer cancel — unpaid
   ========================================================================== */
console.log("\n— customer cancel (unpaid) —");
{
  const p = await makeProduct({ price: 250, stock: 10 });
  const placed = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 2 }] });
  const orderId = placed.order_id;

  check("stock was reserved", (await one(`select stock from public.products where id = $1`, [p.id])).stock === 8);

  const r = await one(`select public.order_cancel_customer($1::uuid, 'ভুল করে অর্ডার') as r`, [orderId]);
  const res = r.r;

  check("the cancel goes through order_cancel_customer", res.result === "cancelled", JSON.stringify(res));
  check("the order is cancelled", (await orderRow(orderId)).status === "cancelled");
  check("stock came back in the same transaction", (await one(`select stock from public.products where id = $1`, [p.id])).stock === 10);
  check("no refund is owed on an unpaid order", res.refund_status === null, JSON.stringify(res));
  check("and no refund amount was invented", Number(res.refund_amount) === 0);
  check(
    "an unpaid order keeps payment_status = pending",
    (await orderRow(orderId)).payment_status === "pending"
  );
  check(
    "an audit row records the customer as the actor",
    (
      await one(
        `select count(*)::int as n from public.audit_log
          where entity_id = $1 and actor_role = 'customer'`,
        [orderId]
      )
    ).n === 1
  );
}

/* ==========================================================================
   3. customer cancel — paid, wallet part used
   ========================================================================== */
console.log("\n— customer cancel (paid, wallet used) —");
{
  const p = await makeProduct({ price: 500, stock: 20 });
  await q(`update public.profiles set wallet_balance = 400 where id = $1`, [ALICE]);

  const placed = await placeOrder({
    items: [{ id: p.id, kind: "product", quantity: 2 }],
    wallet: 400,
  });
  const orderId = placed.order_id;
  const before = await orderRow(orderId);

  check(
    "the wallet was debited at checkout",
    Number(before.wallet_used) === 400 && (await profileWallet(ALICE)) === 0,
    `used ${before.wallet_used}, balance ${await profileWallet(ALICE)}`
  );

  /* the customer says they sent the rest by bKash; the admin verified it */
  await q(`update public.orders set payment_status = 'paid', payment_ref = 'PAIDTRX1' where id = $1`, [orderId]);

  const res = (await one(`select public.order_cancel_customer($1::uuid, 'পণ্য দরকার নেই') as r`, [orderId])).r;

  const row = await orderRow(orderId);
  check("the order is cancelled", row.status === "cancelled");
  check("the wallet part came back automatically", (await profileWallet(ALICE)) === 400);
  check(
    "the money paid outside the wallet is flagged for a MANUAL refund",
    row.refund_status === "pending",
    String(row.refund_status)
  );
  check(
    "refund_amount = total − wallet_used",
    Number(row.refund_amount) === Number(row.total) - Number(row.wallet_used) &&
      Number(row.refund_amount) === 660,
    `${row.refund_amount} of total ${row.total} / wallet ${row.wallet_used}`
  );
  check(
    "payment_status deliberately stays 'paid' — nothing was reversed",
    row.payment_status === "paid",
    String(row.payment_status)
  );
  check("the result tells the app a refund is pending", res.refund_status === "pending");
  check("no gateway field was invented (refund_trx_id empty)", row.refund_trx_id === null);
}

/* ==========================================================================
   4. a fully wallet-paid order needs no manual refund
   ========================================================================== */
console.log("\n— customer cancel (100% wallet) —");
{
  const p = await makeProduct({ price: 300, stock: 20 });
  await q(`update public.profiles set wallet_balance = 360 where id = $1`, [ALICE]);
  /* 300 product + 60 delivery, and the wallet is allowed to cover all of it */
  const placed = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }], wallet: 360 });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [placed.order_id]);

  await one(`select public.order_cancel_customer($1::uuid, 'বাতিল') as r`, [placed.order_id]);
  const row = await orderRow(placed.order_id);

  check("nothing is owed when the bill was all wallet", Number(row.refund_amount) === 0);
  check("so no manual refund task is created", row.refund_status === null);
  check(
    "and the payment reads 'refunded' truthfully (the wallet was returned)",
    row.payment_status === "refunded",
    String(row.payment_status)
  );
  check(
    "the whole bill came from the wallet",
    Number(row.wallet_used) === Number(row.total),
    `wallet ${row.wallet_used} of total ${row.total}`
  );
  check("the wallet money really is back", (await profileWallet(ALICE)) === 360);
}

/* ==========================================================================
   5. double cancel, and cancel after shipping
   ========================================================================== */
console.log("\n— refusals —");
{
  const p = await makeProduct({ price: 100, stock: 10 });
  const placed = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }] });

  const first = (await one(`select public.order_cancel_customer($1::uuid, 'বাতিল') as r`, [placed.order_id])).r;
  const second = (await one(`select public.order_cancel_customer($1::uuid, 'আবার বাতিল') as r`, [placed.order_id])).r;

  check("the first cancel succeeds", first.result === "cancelled");
  check("a second cancel is idempotent, not a second refund", second.result === "already", JSON.stringify(second));
  check(
    "stock was restored exactly once",
    (await one(`select stock from public.products where id = $1`, [p.id])).stock === 10
  );

  const shipped = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }] });
  await q(`update public.orders set status = 'shipped' where id = $1`, [shipped.order_id]);

  let shippedError = "";
  try {
    await one(`select public.order_cancel_customer($1::uuid, 'দেরি হয়েছে') as r`, [shipped.order_id]);
  } catch (e) {
    shippedError = e.message ?? "";
  }
  check(
    "a customer cannot cancel a shipped order",
    /ORDER_ALREADY_SHIPPED/.test(shippedError),
    shippedError
  );
  check(
    "and the order is untouched (still shipped, no refund)",
    (await orderRow(shipped.order_id)).status === "shipped" &&
      (await orderRow(shipped.order_id)).refund_status === null
  );

  /* the staff path keeps working — the rule only bounds the customer */
  const staffCancel = (
    await one(`select public.order_cancel($1::uuid, 'স্টাফ বাতিল', $2::uuid) as r`, [
      shipped.order_id,
      ADMIN,
    ])
  ).r;
  check("staff can still cancel a shipped order", staffCancel.result === "cancelled");

  let actorError = "";
  try {
    await one(`select public.order_cancel($1::uuid, 'নিজে', $2::uuid) as r`, [
      shipped.order_id,
      ALICE,
    ]);
  } catch (e) {
    actorError = e.message ?? "";
  }
  check("a customer id is still refused as p_actor", /ORDER_ACTOR_FORBIDDEN/.test(actorError), actorError);
}

/* ==========================================================================
   6. delivering a cancelled order
   ========================================================================== */
console.log("\n— delivery of a cancelled order —");
{
  const parcels = await importTs("lib/delivery-guard.ts");

  check(
    "the guard refuses a cancelled order",
    Boolean(parcels.deliveryRefusal("cancelled", "BA-1")),
    JSON.stringify(parcels.deliveryRefusal("cancelled", "BA-1"))
  );
  check(
    "the refusal names the order and says the stock/money already went back",
    /BA-1/.test(parcels.deliveryRefusal("cancelled", "BA-1") ?? "") &&
      /স্টক ও টাকা/.test(parcels.deliveryRefusal("cancelled", "BA-1") ?? "")
  );
  for (const ok of ["received", "packing", "shipped", "delivered", null, undefined]) {
    check(`delivering a '${String(ok)}' order is not blocked`, parcels.deliveryRefusal(ok, "BA-1") === null);
  }

  const src = fs.readFileSync(path.resolve("lib/parcels.ts"), "utf8");
  check(
    "markDelivered() checks the order BEFORE writing the parcel",
    src.indexOf("deliveryRefusal(orderStatus") >= 0 &&
      src.indexOf("deliveryRefusal(orderStatus") < src.indexOf("update({ delivered_at: now")
  );
  check(
    "the QR route turns that refusal into a 409 with the Bangla sentence",
    /DeliverRefusal/.test(
      fs.readFileSync(path.resolve("app/api/foisal/parcels/deliver/route.ts"), "utf8")
    )
  );
}

/* ==========================================================================
   7. manual refunds — once, with a TrxID, audited
   ========================================================================== */
console.log("\n— manual refund —");
{
  const p = await makeProduct({ price: 400, stock: 10 });
  const placed = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }] });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [placed.order_id]);
  await one(`select public.order_cancel_customer($1::uuid, 'বাতিল') as r`, [placed.order_id]);

  let noTrx = "";
  try {
    await one(`select public.order_mark_refund($1::uuid, $2::uuid, 'bkash', null) as r`, [
      placed.order_id,
      ADMIN,
    ]);
  } catch (e) {
    noTrx = e.message ?? "";
  }
  check("a refund without a TrxID is refused", /REFUND_TRX_REQUIRED/.test(noTrx), noTrx);

  const done = (
    await one(`select public.order_mark_refund($1::uuid, $2::uuid, 'bkash', 'ref9x8y7') as r`, [
      placed.order_id,
      ADMIN,
    ])
  ).r;
  check("the refund is recorded", done.result === "refunded", JSON.stringify(done));
  check("the TrxID is stored, upper-cased", done.refund_trx_id === "REF9X8Y7", String(done.refund_trx_id));

  const row = await orderRow(placed.order_id);
  check("refund_status is 'done'", row.refund_status === "done");
  check("payment_status follows to 'refunded'", row.payment_status === "refunded");
  check("who sent the money is recorded", row.refunded_by === ADMIN);
  check("when it was sent is recorded", Boolean(row.refunded_at));

  let twice = "";
  try {
    await one(`select public.order_mark_refund($1::uuid, $2::uuid, 'bkash', 'other123') as r`, [
      placed.order_id,
      ADMIN,
    ]);
  } catch (e) {
    twice = e.message ?? "";
  }
  check("marking the same refund twice is refused", /ORDER_REFUND_DONE/.test(twice), twice);
  check(
    "the second attempt did not overwrite the first TrxID",
    (await orderRow(placed.order_id)).refund_trx_id === "REF9X8Y7"
  );
  check(
    "the refund wrote exactly one audit row",
    (
      await one(
        `select count(*)::int as n from public.audit_log
          where entity_id = $1 and action = 'refund'`,
        [placed.order_id]
      )
    ).n === 1
  );

  /* a non-cancelled order has no refund to record */
  const live = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }] });
  let notCancelled = "";
  try {
    await one(`select public.order_mark_refund($1::uuid, $2::uuid, 'bkash', 'abcdef') as r`, [
      live.order_id,
      ADMIN,
    ]);
  } catch (e) {
    notCancelled = e.message ?? "";
  }
  check("an active order cannot be marked refunded", /ORDER_NOT_CANCELLED/.test(notCancelled), notCancelled);
}

/* ==========================================================================
   8. deleting an order that still owes a refund
   ========================================================================== */
console.log("\n— delete guard —");
{
  const p = await makeProduct({ price: 700, stock: 10 });
  const placed = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }] });
  await q(`update public.orders set payment_status = 'paid' where id = $1`, [placed.order_id]);
  await one(`select public.order_cancel_customer($1::uuid, 'বাতিল') as r`, [placed.order_id]);

  let blocked = "";
  try {
    await one(`select public.order_delete($1::uuid, $2::uuid, true) as r`, [placed.order_id, ADMIN]);
  } catch (e) {
    blocked = e.message ?? "";
  }
  check("even a FORCE delete is refused while a refund is pending", /ORDER_REFUND_PENDING/.test(blocked), blocked);
  check("the order still exists", Boolean(await orderRow(placed.order_id)));

  await one(`select public.order_mark_refund($1::uuid, $2::uuid, 'bkash', 'ok1234') as r`, [
    placed.order_id,
    ADMIN,
  ]);
  const deleted = (await one(`select public.order_delete($1::uuid, $2::uuid, true) as r`, [placed.order_id, ADMIN])).r;
  check("once the refund is recorded the order can be deleted", deleted.result === "deleted", JSON.stringify(deleted));
  check("and it is really gone", (await orderRow(placed.order_id)) === undefined);
}

/* ==========================================================================
   9. monthly packages and the TrxID claim
   ========================================================================== */
console.log("\n— monthly package TrxID —");
{
  const sub = await one(
    `insert into public.subscriptions
       (sub_no, user_id, customer_name, package_name, price_monthly, phone, status,
        division, district, upazila, address)
     values ('SUB-' || floor(random() * 1e9)::text, $1, 'Alice', 'প্যাকেজ', 2400, '01700000000', 'pending',
             'ঢাকা', 'ঢাকা', 'সাভার', 'বাসা ১')
     returning id, sub_no`,
    [ALICE]
  );

  const claimed = (
    await one(`select public.payment_submit('package', $1::uuid, $2::text, $3::uuid) as r`, [
      sub.id,
      "PKGTRX01",
      ALICE,
    ])
  ).r;
  check("a package TrxID is claimed", claimed.result === "claimed", JSON.stringify(claimed));
  check(
    "the reference lands on the subscription",
    (await one(`select payment_ref from public.subscriptions where id = $1`, [sub.id])).payment_ref === "PKGTRX01"
  );
  check(
    "the claim is recorded as kind 'package'",
    (await one(`select kind from public.payment_refs where ref = public.payment_ref_key('PKGTRX01')`)).kind === "package"
  );

  /* the same TrxID must not be reusable on an order — this was the hole */
  const p = await makeProduct({ price: 100, stock: 5 });
  const order = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }] });
  const hijack = (
    await one(`select public.payment_submit('order', $1::uuid, $2::text, $3::uuid) as r`, [
      order.order_id,
      "PKGTRX01",
      ALICE,
    ])
  ).r;
  check("a package TrxID cannot be reported again on an order", hijack.result === "duplicate", JSON.stringify(hijack));
  check(
    "and the order's payment_ref stayed empty",
    (await orderRow(order.order_id)).payment_ref === null
  );

  /* an order TrxID cannot be reused on a package either */
  const order2 = await placeOrder({ items: [{ id: p.id, kind: "product", quantity: 1 }] });
  await one(`select public.payment_submit('order', $1::uuid, $2::text, $3::uuid) as r`, [
    order2.order_id,
    "ORDTRX01",
    ALICE,
  ]);
  const sub2 = await one(
    `insert into public.subscriptions
       (sub_no, user_id, customer_name, package_name, price_monthly, phone, status,
        division, district, upazila, address)
     values ('SUB-' || floor(random() * 1e9)::text, $1, 'Alice', 'প্যাকেজ', 2400, '01700000000', 'pending',
             'ঢাকা', 'ঢাকা', 'সাভার', 'বাসা ১')
     returning id`,
    [ALICE]
  );
  const reuse = (
    await one(`select public.payment_submit('package', $1::uuid, $2::text, $3::uuid) as r`, [
      sub2.id,
      "ORDTRX01",
      ALICE,
    ])
  ).r;
  check("an order TrxID cannot be reused on a package", reuse.result === "duplicate", JSON.stringify(reuse));

  /* the same TrxID on the same package is a double-tap, not a duplicate */
  const again = (
    await one(`select public.payment_submit('package', $1::uuid, $2::text, $3::uuid) as r`, [
      sub.id,
      "PKGTRX01",
      ALICE,
    ])
  ).r;
  check("re-submitting the same TrxID on the same package is idempotent", again.result === "already", JSON.stringify(again));

  const routeSrc = fs.readFileSync(path.resolve("app/api/payments/submit/route.ts"), "utf8");
  check(
    "the monthly package path goes through payment_submit (no bare UPDATE)",
    /p_kind:\s*"package"/.test(routeSrc) && !/payment_ref:\s*trx\.toUpperCase\(\)/.test(routeSrc)
  );
}

/* ==========================================================================
   10. premium cancel stops renewal, keeps the paid period
   ========================================================================== */
console.log("\n— premium cancel —");
{
  const premium = await importTs("lib/premium-cancel.ts");

  const active = premium.premiumCancelPatch("active");
  check("cancelling an active plan keeps it active", active.status === undefined, JSON.stringify(active));
  check("…and stops renewal", active.auto_renew === false);
  check("…and records when/why", Boolean(active.cancelled_at) && active.cancel_reason === "customer");

  const grace = premium.premiumCancelPatch("grace");
  check("cancelling inside the grace window keeps grace", grace.status === undefined);

  const pending = premium.premiumCancelPatch("pending");
  check("an unpaid request really is cancelled", pending.status === "cancelled");
  check("…with its own reason", pending.cancel_reason === "customer_before_payment");

  const routeSrc = fs.readFileSync(path.resolve("app/api/premium/activate/route.ts"), "utf8");
  check(
    "the cancel route no longer hard-codes status='cancelled'",
    !/update\(\{\s*status:\s*"cancelled",\s*auto_renew/.test(routeSrc) && /premiumCancelPatch\(/.test(routeSrc)
  );
  const premiumLib = fs.readFileSync(path.resolve("lib/premium.ts"), "utf8");
  check(
    "getActiveSubscription still reads active/grace/pending — a not-renewing row stays visible",
    premiumLib.includes('"active"') &&
      premiumLib.includes('"grace"') &&
      premiumLib.includes('"pending"')
  );
  check("lib/premium.ts re-exports the cancel rule it uses", /premiumCancelPatch/.test(premiumLib));
}

/* ==========================================================================
   11. the customer cancel route keeps its guards
   ========================================================================== */
console.log("\n— cancel route contract —");
{
  const src = fs.readFileSync(path.resolve("app/api/orders/[orderNo]/cancel/route.ts"), "utf8");
  check("the route uses the SQL transaction, not a status write", /cancelCustomerOrder\(/.test(src));
  check("it never writes status directly", !/from\("orders"\)\s*\.update/.test(src));
  check("it still proves ownership", /order\.user_id !== user\.id/.test(src));
  check("it tells the customer the refund is manual", /হাতে পাঠিয়ে দেবে/.test(src));
  check("it notifies the admins", /notifyAdmins\(/.test(src));
  check("it still announces to the sellers", /announceCancellation\(/.test(src));
}

console.log(failed === 0 ? "\nAll cancellation/refund checks passed. ✅" : `\n${failed} check(s) failed ❌`);
process.exit(failed === 0 ? 0 : 1);
