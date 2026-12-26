#!/usr/bin/env node
/**
 * Pricing, free-delivery parity, wallet math & invoice/label breakdown tests.
 * ----------------------------------------------------------------------------
 * Exercises BOTH:
 *   1. Real PostgreSQL `public.place_order()` in PGlite loaded from
 *      `supabase/sql/ALL_IN_ONE.sql` (including stale seeded district rows).
 *   2. Real TypeScript modules `lib/delivery.ts` and `lib/order-money.ts`
 *      (transpiled in-memory with the repo's own `typescript` package).
 *   3. Source-level invariants across checkout, payment, order-success,
 *      admin orders, invoice, shipping label, QR scan, and tracking privacy.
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

/** Transpile & import a pure TS module in-memory without extra dependencies. */
async function importTs(relPath) {
  const abs = path.resolve(process.cwd(), relPath);
  const src = fs.readFileSync(abs, "utf8");
  const out = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: abs,
  }).outputText;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(out, "utf8").toString("base64")}`;
  return import(dataUrl);
}

const { computeDeliveryQuote, DEFAULT_DELIVERY_CONFIG } = await importTs("lib/delivery.ts");
const { computeOrderMoney } = await importTs("lib/order-money.ts");
const { summariseWallet } = await importTs("lib/wallet-summary.ts");

/* ==========================================================================
   1. PGlite — real place_order() execution with full schema + seeds
   ========================================================================== */
const db = await loadSchema({ withSeed: true });

const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];

const BUYER = "11111111-1111-4111-8111-111111111111";
const SELLER_USER = "22222222-2222-4222-8222-222222222222";
const ADMIN = "33333333-3333-4333-8333-333333333333";

await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
await db.exec(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);

// Check default seeds
const deliverySetting = (await one(`select value from public.site_settings where key = 'delivery'`)).value;
check(
  "seed site_settings.delivery.free_over defaults to 2000",
  Number(deliverySetting.free_over) === 2000,
  JSON.stringify(deliverySetting)
);

const rajshahiSeed = await one(`select charge, free_over from public.delivery_charges where district = 'রাজশাহী'`);
check(
  "seed delivery_charges.রাজশাহী has free_over = 2000 (not stale 2500)",
  Number(rajshahiSeed.free_over) === 2000,
  JSON.stringify(rajshahiSeed)
);

// Create users & products (1050 each -> qty 2 = 2100 exact user scenario!)
await db.exec(`
  insert into auth.users (id, email) values
    ('${BUYER}', 'buyer@biswas.test'),
    ('${SELLER_USER}', 'seller@biswas.test'),
    ('${ADMIN}', 'admin@biswas.test')
  on conflict (id) do nothing;

  update public.profiles set role = 'admin', wallet_balance = 1000 where id = '${ADMIN}';
  update public.profiles set is_seller = true, wallet_balance = 2000 where id = '${BUYER}';
  update public.profiles set is_seller = true where id = '${SELLER_USER}';
`);

const farmId = (
  await one(`insert into public.farms (name_bn, slug, address_bn, division, district)
             values ('পরীক্ষা খামার', 'test-farm', 'চাঁপাইনবাবগঞ্জ', 'রাজশাহী', 'চাঁপাইনবাবগঞ্জ') returning id`)
).id;
const sellerId = (
  await one(`insert into public.sellers (user_id, farm_id, name_bn, slug, phone)
             values ($1, $2, 'পরীক্ষা সেলার', 'test-seller', '01711111111') returning id`, [SELLER_USER, farmId])
).id;
const prod2100Unit = (
  await one(`insert into public.products (seller_id, slug, name_bn, price, unit, stock, is_active, approval_status)
             values ($1, 'potato-1kg', 'আলু', 1050, 'কেজি', 100, true, 'approved') returning id`, [sellerId])
).id;
const prodSmall = (
  await one(`insert into public.products (seller_id, slug, name_bn, price, unit, stock, is_active, approval_status)
             values ($1, 'chili-100g', 'মরিচ', 600, 'কেজি', 100, true, 'approved') returning id`, [sellerId])
).id;
const comboId = (
  await one(`insert into public.combos (slug, name_bn, price, is_active)
             values ('mini-combo', 'মিনি কম্বো', 900, true) returning id`)
).id;
await q(
  `insert into public.coupons (code, description_bn, type, value, min_order, is_active)
   values ('SAVE100', '১০০ টাকা ছাড়', 'fixed', 100, 0, true)`
);

// Match live DB referral wallet_max_percent = 50 (so ৳900 is within 50% of ৳2,100)
await q(
  `update public.site_settings
      set value = value || '{"wallet_max_percent": 50}'::jsonb, updated_at = now()
    where key = 'referral'`
);

// Reproduce LIVE DB bug: inject stale district free_over = 2500 & charge = 165 for Chapainawabganj,
// and Dhaka district with free_over = 1200!
await q(
  `insert into public.delivery_charges (district, district_en, division, scope, charge, free_over, eta_days, is_active)
   values ('চাঁপাইনবাবগঞ্জ', 'Chapainawabganj', 'রাজশাহী', 'outside_dhaka', 165, 2500, '৩ দিন', true),
          ('ঢাকা', 'Dhaka', 'ঢাকা', 'inside_dhaka', 60, 1200, 'আজকের মধ্যে', true)
   on conflict (district) do update set charge = excluded.charge, free_over = excluded.free_over, is_active = true`
);

async function placeOrderRpc({ userId = BUYER, customer, items, method = "bkash", coupon = null, wallet = 0 }) {
  const row = await one(
    `select public.place_order($1, $2::jsonb, $3::jsonb, $4, $5, $6) as r`,
    [userId, JSON.stringify(customer), JSON.stringify(items), method, coupon, wallet]
  );
  return row.r;
}

// ── Case A: EXACT USER SCENARIO (৳2,100 + ৳2,000+ free delivery + ৳900 wallet -> ৳1,200 payable) ──
{
  const res = await placeOrderRpc({
    customer: {
      customer_name: "MD FOISAL IQBAL",
      phone: "01518951073",
      division: "রাজশাহী",
      district: "চাঁপাইনবাবগঞ্জ",
      upazila: "শিবগঞ্জ",
      address: "পরীক্ষা ঠিকানা",
    },
    items: [{ kind: "product", id: prod2100Unit, quantity: 2 }],
    method: "bkash",
    wallet: 900,
  });
  check("Case A (৳2,100 + Chapainawabganj 165/2500 stale + ৳900 wallet): delivery is FREE (0)", Number(res.delivery_charge) === 0, JSON.stringify(res));
  check("Case A: subtotal = 2100", Number(res.subtotal) === 2100);
  check("Case A: wallet_used = 900", Number(res.wallet_used) === 900);
  check("Case A: total (post-coupon pre-wallet) = 2100", Number(res.total) === 2100);
  check("Case A: payable = 1200 (NOT 1365, NOT 2265)", Number(res.payable) === 1200, String(res.payable));
  check("Case A: gross_total = 2100", Number(res.gross_total) === 2100);

  const adminNotif = await one(
    `select body_bn from public.notifications where audience = 'admin' and meta ->> 'order_no' = $1`,
    [res.order_no]
  );
  check(
    "Case A: admin notification shows net payable 1200, not gross 2265",
    Boolean(adminNotif && adminNotif.body_bn.includes("1200") && !adminNotif.body_bn.includes("2265")),
    adminNotif?.body_bn
  );
}

// ── Case B: ৳2,100 + ৳100 coupon + ৳900 wallet -> delivery 0, total 2000, wallet 900, payable 1100 ──
{
  const res = await placeOrderRpc({
    customer: {
      customer_name: "MD FOISAL IQBAL",
      phone: "01518951073",
      division: "ঢাকা",
      district: "ঢাকা",
      upazila: "মিরপুর",
      address: "মিরপুর ১০",
    },
    items: [{ kind: "product", id: prod2100Unit, quantity: 2 }],
    method: "bkash",
    coupon: "SAVE100",
    wallet: 900,
  });
  check("Case B (৳2,100 + SAVE100 + ৳900 wallet in Dhaka): delivery is FREE (0)", Number(res.delivery_charge) === 0, JSON.stringify(res));
  check("Case B: discount = 100, total = 2000, wallet = 900, payable = 1100", Number(res.discount) === 100 && Number(res.total) === 2000 && Number(res.wallet_used) === 900 && Number(res.payable) === 1100, JSON.stringify(res));
}

// ── Case C: Sub-threshold order (৳1,200 < ৳2,000) in Dhaka -> ৳60 delivery ──
{
  // Deactivate Dhaka zone row so store-wide inside_dhaka fallback (৳60 below ৳2,000) applies
  await q(`update public.delivery_charges set is_active = false where district = 'ঢাকা'`);
  const res = await placeOrderRpc({
    customer: {
      customer_name: "Dhaka Buyer",
      phone: "01700000001",
      division: "ঢাকা",
      district: "ঢাকা",
      upazila: "ধানমন্ডি",
      address: "রোড ৭",
    },
    items: [{ kind: "product", id: prodSmall, quantity: 2 }],
    method: "cod",
    wallet: 0,
  });
  check("Case C (৳1,200 < ৳2,000 in Dhaka): delivery = 60, total = 1260", Number(res.delivery_charge) === 60 && Number(res.total) === 1260, JSON.stringify(res));

  // Re-activate Dhaka zone row (free_over=1200, charge=60): ৳1,100 < 1200 -> ৳60, ৳1,200 >= 1200 -> FREE (0)
  await q(`update public.delivery_charges set is_active = true where district = 'ঢাকা'`);
  const resFree = await placeOrderRpc({
    customer: {
      customer_name: "Dhaka Buyer 2",
      phone: "01700000001",
      division: "ঢাকা",
      district: "ঢাকা",
      upazila: "ধানমন্ডি",
      address: "রোড ৭",
    },
    items: [{ kind: "product", id: prodSmall, quantity: 2 }], // 1200 >= Dhaka free_over 1200
    method: "cod",
    wallet: 0,
  });
  check("Case C2 (৳1,200 in Dhaka matching free_over=1200): delivery is FREE (0)", Number(resFree.delivery_charge) === 0, JSON.stringify(resFree));
}

// ── Case D: Sub-threshold order (৳1,200 < ৳2,000) in trimmed ' চাঁপাইনবাবগঞ্জ ' -> ৳165 delivery ──
{
  const res = await placeOrderRpc({
    customer: {
      customer_name: "Chapai Buyer",
      phone: "01700000002",
      division: "রাজশাহী",
      district: " চাঁপাইনবাবগঞ্জ ",
      upazila: "শিবগঞ্জ",
      address: "বাজার",
    },
    items: [{ kind: "product", id: prodSmall, quantity: 2 }],
    method: "cod",
    wallet: 0,
  });
  check("Case D (trimmed ' চাঁপাইনবাবগঞ্জ ' + ৳1,200): matches district charge 165", Number(res.delivery_charge) === 165 && Number(res.total) === 1365, JSON.stringify(res));
}

// ── Case E: Combo order under ৳2,000 -> free delivery ──
{
  const res = await placeOrderRpc({
    customer: {
      customer_name: "Combo Buyer",
      phone: "01700000003",
      division: "ঢাকা",
      district: "ঢাকা",
      upazila: "উত্তরা",
      address: "সেক্টর ৩",
    },
    items: [{ kind: "combo", id: comboId, quantity: 1 }],
    method: "cod",
    wallet: 0,
  });
  check("Case E (৳900 combo order): delivery is FREE (0)", Number(res.delivery_charge) === 0 && Number(res.total) === 900, JSON.stringify(res));
}

// ── Case F: Lower district free_over (1500) honoured when global is 2000 ──
{
  await q(
    `insert into public.delivery_charges (district, district_en, division, scope, charge, free_over, eta_days, is_active)
     values ('গাজীপুর', 'Gazipur', 'ঢাকা', 'inside_dhaka', 80, 1500, '১ দিন', true)
     on conflict (district) do update set charge = 80, free_over = 1500, is_active = true`
  );
  const res = await placeOrderRpc({
    customer: {
      customer_name: "Gazipur Buyer",
      phone: "01700000004",
      division: "ঢাকা",
      district: "গাজীপুর",
      upazila: "জয়দেবপুর",
      address: "রোড ১",
    },
    items: [{ kind: "product", id: prodSmall, quantity: 3 }], // 1800 >= 1500
    method: "cod",
    wallet: 0,
  });
  check("Case F (Gazipur lower free_over=1500, subtotal=1800): delivery is FREE (0)", Number(res.delivery_charge) === 0, JSON.stringify(res));
}

// ── Case G: Wallet cap & payment method floor ordering (with wallet_max_percent = 30) ──
{
  await q(
    `update public.site_settings
        set value = value || '{"wallet_max_percent": 30}'::jsonb, updated_at = now()
      where key = 'referral'`
  );
  await q(`update public.profiles set wallet_balance = 5000 where id = $1`, [BUYER]);
  const res = await placeOrderRpc({
    customer: {
      customer_name: "Floor Buyer",
      phone: "01700000005",
      division: "ঢাকা",
      district: "ঢাকা",
      upazila: "মিরপুর",
      address: "বাড়ি ১",
    },
    items: [{ kind: "product", id: prodSmall, quantity: 1 }], // 600 + 60 = 660
    method: "bkash",
    wallet: 999,
  });
  // 30% of 660 = 198; remaining 462 >= bkash min_amount (50)
  check(
    "Case G (wallet cap 30% enforced before method floor): wallet_used=198, payable=462",
    Number(res.wallet_used) === 198 && Number(res.payable) === 462,
    JSON.stringify(res)
  );
}

/* ==========================================================================
   2. TypeScript computeDeliveryQuote() — exact parity with SQL place_order()
   ========================================================================== */
{
  const cfg = {
    ...DEFAULT_DELIVERY_CONFIG,
    zones: [
      { district: "ঢাকা", division: "ঢাকা", scope: "inside_dhaka", charge: 60, free_over: 1200, eta_days: "আজকের মধ্যে", is_active: true },
      { district: "চাঁপাইনবাবগঞ্জ", division: "রাজশাহী", scope: "outside_dhaka", charge: 165, free_over: 2500, eta_days: "৩ দিন", is_active: true },
      { district: "গাজীপুর", division: "ঢাকা", scope: "inside_dhaka", charge: 80, free_over: 1500, eta_days: "১ দিন", is_active: true },
    ],
  };
  check(
    "TS computeDeliveryQuote: ৳2,100 Chapainawabganj (stale 2500) -> FREE (0)",
    computeDeliveryQuote({ subtotal: 2100, division: "রাজশাহী", district: "চাঁপাইনবাবগঞ্জ" }, cfg).charge === 0
  );
  check(
    "TS computeDeliveryQuote: ৳1,200 Chapainawabganj -> 165",
    computeDeliveryQuote({ subtotal: 1200, division: "রাজশাহী", district: "চাঁপাইনবাবগঞ্জ " }, cfg).charge === 165
  );
  check(
    "TS computeDeliveryQuote: ৳1,200 Dhaka (no zone row) -> 60",
    computeDeliveryQuote({ subtotal: 1200, division: "ঢাকা", district: "ঢাকা" }, DEFAULT_DELIVERY_CONFIG).charge === 60
  );
  check(
    "TS computeDeliveryQuote: ৳1,200 Dhaka (zone free_over=1200) -> FREE (0)",
    computeDeliveryQuote({ subtotal: 1200, division: "ঢাকা", district: "ঢাকা" }, cfg).charge === 0
  );
  check(
    "TS computeDeliveryQuote: ৳1,800 Gazipur (lower free_over=1500) -> FREE (0)",
    computeDeliveryQuote({ subtotal: 1800, division: "ঢাকা", district: "গাজীপুর" }, cfg).charge === 0
  );
  check(
    "TS computeDeliveryQuote: ৳900 combo -> FREE (0)",
    computeDeliveryQuote({ subtotal: 900, hasCombo: true, division: "ঢাকা", district: "ঢাকা" }, cfg).charge === 0
  );
}

/* ==========================================================================
   3. TypeScript computeOrderMoney() — gross vs net & invoice breakdown
   ========================================================================== */
{
  const m1 = computeOrderMoney({
    subtotal: 2100,
    delivery_charge: 0,
    discount: 0,
    wallet_used: 900,
    total: 2100,
    payment_status: "pending",
    payment_method: "bkash",
  });
  check(
    "computeOrderMoney user case: gross=2100, discount=0, hasDiscount=false, wallet=900, netPayable=1200, due=1200",
    m1.grossBeforeDiscount === 2100 &&
      m1.couponDiscount === 0 &&
      m1.hasDiscount === false &&
      m1.hasWallet === true &&
      m1.walletUsed === 900 &&
      m1.netPayable === 1200 &&
      m1.paidAmount === 0 &&
      m1.dueAmount === 1200,
    JSON.stringify(m1)
  );

  const m2 = computeOrderMoney({
    subtotal: 2000,
    delivery_charge: 100,
    discount: 150,
    coupon_code: "EID150",
    wallet_used: 900,
    total: 1950,
    payment_status: "paid",
    payment_method: "bkash",
  });
  check(
    "computeOrderMoney paid+coupon+wallet: gross=2100, discount=150, wallet=900, netPayable=1050, paid=1050, due=0",
    m2.grossBeforeDiscount === 2100 &&
      m2.couponDiscount === 150 &&
      m2.walletUsed === 900 &&
      m2.totalSavings === 1050 &&
      m2.netPayable === 1050 &&
      m2.paidAmount === 1050 &&
      m2.dueAmount === 0 &&
      m2.isPaid === true,
    JSON.stringify(m2)
  );
}

/* ==========================================================================
   3b. Wallet split — a refund is not referral income
   --------------------------------------------------------------------------
   The customer's own repro: two ৳900 wallet debits, one ৳900 refund of a
   cancelled order and one ৳900 admin bonus. `profiles.wallet_earned` calls that
   ৳1,800 of "income", which used to be printed as the headline on the referral
   page — reading as if the customer had earned it by referring people.
   ========================================================================== */
{
  const rows = [
    { kind: "order", amount: -900 },
    { kind: "refund", amount: 900 },
    { kind: "order", amount: -900 },
    { kind: "admin", amount: 900 },
  ];
  const split = summariseWallet(rows);

  check("wallet split: referral income stays ৳0 when nothing was referred", split.referral === 0, `got ${split.referral}`);
  check("wallet split: the ৳900 refund is reported as refund, not income", split.refund === 900, `got ${split.refund}`);
  check("wallet split: the ৳900 admin bonus is reported as bonus", split.adminCredit === 900, `got ${split.adminCredit}`);
  check("wallet split: refund + bonus = other credits (৳1,800)", split.otherCredits === 1800, `got ${split.otherCredits}`);
  check("wallet split: order spend totals both ৳900 debits", split.orderSpent === 1800, `got ${split.orderSpent}`);
  check("wallet split: credited/debited totals stay ৳1,800 each", split.credited === 1800 && split.debited === 1800, `got ${split.credited}/${split.debited}`);

  const withCommission = summariseWallet([
    { kind: "referral", amount: 45 },
    { kind: "referral", amount: 105 },
    { kind: "refund", amount: 300 },
  ]);
  check("wallet split: real commission is summed as referral income (৳150)", withCommission.referral === 150, `got ${withCommission.referral}`);
  check("wallet split: other credits exclude commission (৳300)", withCommission.otherCredits === 300, `got ${withCommission.otherCredits}`);

  const reversed = summariseWallet([
    { kind: "referral", amount: 100 },
    { kind: "referral", amount: -40 },
  ]);
  check("wallet split: a reversed commission nets down (৳60) and is reported", reversed.referral === 60 && reversed.referralReversed === 40, `got ${reversed.referral}/${reversed.referralReversed}`);

  check("wallet split: an empty ledger is all zeros", Object.values(summariseWallet([])).every((v) => v === 0));
  check("wallet split: junk amounts are ignored", summariseWallet([{ kind: "refund", amount: "abc" }]).refund === 0);
}

/* ==========================================================================
   4. Source invariants — invoice, label, checkout CTA, payment, privacy
   ========================================================================== */
function read(rel) {
  return fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

{
  const checkoutSrc = read("components/checkout/checkout-flow.tsx");
  check("checkout CTA displays payable (net after wallet), not raw total", checkoutSrc.includes("money(payable, isBn)"));

  const orderSuccessSrc = read("app/(storefront)/order-success/page.tsx");
  check("order-success header displays orderMoney.netPayable", orderSuccessSrc.includes("orderMoney.netPayable"));

  const payPageSrc = read("app/(storefront)/payment/[method]/page.tsx");
  check("payment page renders gross, discount, wallet, and net payable", payPageSrc.includes("grossBeforeDiscount") && payPageSrc.includes("ওয়ালেট ব্যালেন্স কর্তন"));

  const payGwSrc = read("components/payment/payment-gateway.tsx");
  check("payment gateway renders payable-after-deductions breakdown", payGwSrc.includes("পরিশোধযোগ্য (কর্তনের পর)"));

  const labelSrc = read("app/foisal/(protected)/orders/[orderNo]/label/page.tsx");
  check("admin invoice/label supports ?mode=invoice and ?mode=label", labelSrc.includes('sp.mode === "label"') && labelSrc.includes('mode === "label"'));
  check("admin invoice/label uses computeOrderMoney and never prints unconditional -৳০", labelSrc.includes("computeOrderMoney") && !labelSrc.includes('value: `− ${money(parcel.discount)}`'));
  check("admin invoice/label shows gross total before discount & wallet deduction", labelSrc.includes("ছাড়ের আগে মোট মূল্য") && labelSrc.includes("ওয়ালেট ব্যালেন্স কর্তন"));

  const parcelsSrc = read("lib/parcels.ts");
  check("lib/parcels.ts includes wallet_used in ParcelLabel, buildLabel & normalizeParcelLabel", parcelsSrc.includes("wallet_used: number") && parcelsSrc.includes("normalizeParcelLabel"));

  const parcelDetailsSrc = read("components/parcel/parcel-details.tsx");
  check("QR parcel scan page displays wallet_used and gross-vs-net breakdown", parcelDetailsSrc.includes("ওয়ালেট ব্যালেন্স কর্তন") && parcelDetailsSrc.includes("ছাড়ের আগে মোট মূল্য"));

  const walletPanelSrc = read("components/account/wallet-panel.tsx");
  check("customer wallet page labels referral income as রেফারেল আয়", walletPanelSrc.includes("রেফারেল আয়"));
  check("customer wallet page no longer prints lifetime credits as a bare মোট আয়", !walletPanelSrc.includes("মোট আয়"));
  check("customer wallet page discloses non-referral credits (refund/bonus) separately", walletPanelSrc.includes("রেফারেল ছাড়া অন্য জমা"));
  check("customer wallet page reads the split from lib/wallet-summary, not profiles.wallet_earned", !walletPanelSrc.includes("wallet_earned") && walletPanelSrc.includes("WalletBreakdown"));

  const walletPageSrc = read("app/(storefront)/account/wallet/page.tsx");
  check("wallet page feeds the breakdown from getWalletBreakdown()", walletPageSrc.includes("getWalletBreakdown"));

  const trackApiSrc = read("app/api/orders/track/route.ts");
  check("tracking privacy preserved: /api/orders/track still excludes wallet_used", !trackApiSrc.includes('"wallet_used"') && !trackApiSrc.includes("wallet_used:"));
}

console.log(
  failed === 0
    ? "\nAll pricing, delivery parity, wallet & invoice checks pass. ✅"
    : `\n${failed} pricing/invoice check(s) FAILED. ❌`
);
process.exitCode = failed === 0 ? 0 : 1;
