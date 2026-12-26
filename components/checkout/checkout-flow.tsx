"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  Banknote,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageCircle,
  Search,
  Phone,
  Landmark,
  Lock,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Ticket,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { useCart } from "@/lib/cart";
import {
  computeDeliveryQuote,
  defaultDeliveryConfig,
  useDeliveryConfig,
  type DeliveryConfig,
} from "@/lib/delivery-settings";
import { computeOrderMoney } from "@/lib/order-money";
import { bundleEligibility } from "@/lib/bundle";
import { clearComboTokens, useComboTokens } from "@/lib/combo-tokens";
import { useLocale } from "@/lib/locale";
import { useStoreInfo } from "@/lib/store-info";
import { useToast } from "@/lib/toast";
import { money } from "@/lib/format";
import { upazilaGroups, upazilaKey } from "@/lib/bd-locations";
import type { Address, PublicPaymentMethod } from "@/lib/types";
import { Logo } from "@/components/icon-logo";
import { EmptyState, Spinner } from "@/components/ui";

/* ==========================================================================
   CheckoutFlow — the storefront checkout, on the same soft-UI system as the
   admin panel and on the same Supabase rows as /api/orders.
   --------------------------------------------------------------------------
   Step 1  delivery address (real BD division → district → upazila cascade)
           and payment method — the owner's active list from
           /foisal/payment-methods, with the receiving number + instructions
   Step 2  review the order and place it

   Everything the page shows is real data: the cart, the delivery rules from
   `settings.delivery`, the admin-managed methods and the coupon API. The
   order payload matches `checkoutSchema` exactly, so a bKash order lands on
   /payment/bkash with the number the admin configured, and a COD order goes
   straight to /order-success.
   ========================================================================== */

type Step = 1 | 2;

/** Local icons only — the CSP blocks external assets and a device without an
 *  emoji font would otherwise show tofu where the method's mark should be. */
function MethodIcon({
  code,
  className = "h-5 w-5",
  style,
}: {
  code: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  if (code === "cod") return <Banknote className={className} style={style} />;
  if (code === "bank" || code === "sslcommerz") return <Landmark className={className} style={style} />;
  return <Wallet className={className} style={style} />;
}

/** Only same-origin or Supabase-hosted logos can go through the image
 *  optimiser; anything else would be refused by `remotePatterns` (and by the
 *  strict CSP if loaded raw), so it falls back to the method's emoji. */
function canOptimize(src: string) {
  return src.startsWith("/") || /supabase\./i.test(src);
}

/** Searchable upazila picker. 462 upazilas across 64 districts — a plain
 *  <select> meant scrolling blind, so typing filters by upazila, district
 *  or division name and the list stays grouped by `division › district`.
 *  The value still carries all three parts, so delivery pricing and the
 *  order payload are untouched. */
function UpazilaPicker({
  division,
  district,
  upazila,
  onChange,
  onClear,
}: {
  division: string;
  district: string;
  upazila: string;
  onChange: (parsed: { division: string; district: string; upazila: string }) => void;
  onClear: () => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedRef = useRef<HTMLButtonElement | null>(null);

  const selected = Boolean(division && district && upazila);
  const q = query.trim();

  const groups = (q ? upazilaGroups : [])
    .map((g) => ({
      ...g,
      upazilas: q && (g.district.includes(q) || g.division.includes(q))
        ? g.upazilas
        : g.upazilas.filter((u) => u.includes(q)),
    }))
    .filter((g) => g.upazilas.length > 0);
  const shown = q ? groups : upazilaGroups;
  const firstItem = q && shown.length ? shown[0].upazilas[0] : undefined;

  useEffect(() => {
    if (open) selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const pick = (g: { division: string; district: string }, u: string) => {
    onChange({ division: g.division, district: g.district, upazila: u });
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => !o);
          setQuery("");
        }}
        className="input flex items-center gap-2 !py-3 text-left"
      >
        <span className={`min-w-0 flex-1 truncate ${selected ? "text-neu-ink" : "text-neu-faint"}`}>
          {selected ? upazila : t("নির্বাচন করুন", "Select")}
        </span>
        {selected ? (
          <span
            role="button"
            aria-label={t("সাফ করুন", "Clear")}
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-neu-sunken text-neu-muted transition hover:text-neu-ink"
          >
            <X className="h-3.5 w-3.5" />
          </span>
        ) : null}
        <ChevronDown className={`h-4 w-4 shrink-0 text-neu-faint transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-2xl border border-neu-line/60 bg-neu-surface shadow-neu-lg">
            <div className="relative border-b border-neu-line/60">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neu-faint" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setOpen(false);
                  if (e.key === "Enter" && firstItem) {
                    e.preventDefault();
                    const g = shown[0];
                    pick(g, firstItem);
                  }
                }}
                placeholder={t("উপজেলা খুঁজুন…", "Search upazila…")}
                aria-label={t("উপজেলা খুঁজুন", "Search upazila")}
                className="w-full bg-transparent py-3 pl-10 pr-4 text-sm text-neu-ink outline-none placeholder:text-neu-faint"
              />
            </div>
            <div className="max-h-[280px] overflow-y-auto" role="listbox">
              {shown.length === 0 ? (
                <p className="px-4 py-4 text-center text-[13px] text-neu-muted">
                  {t("কোনো উপজেলা পাওয়া যায়নি", "No upazila found")}
                </p>
              ) : (
                shown.map((g) => (
                  <div key={`${g.division}-${g.district}`}>
                    <p className="sticky top-0 z-10 bg-neu-sunken/90 px-4 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-neu-faint backdrop-blur">
                      {g.division} › {g.district}
                    </p>
                    {g.upazilas.map((u) => {
                      const isSel = selected && g.division === division && g.district === district && u === upazila;
                      return (
                        <button
                          key={upazilaKey(g.division, g.district, u)}
                          ref={isSel ? selectedRef : undefined}
                          type="button"
                          role="option"
                          aria-selected={isSel}
                          onClick={() => pick(g, u)}
                          className={`flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-[13.5px] transition hover:bg-neu-accent/[0.06] ${
                            isSel ? "bg-neu-accent/10 font-semibold text-neu-accent-strong" : "text-neu-ink"
                          }`}
                        >
                          <span className="min-w-0 truncate">{u}</span>
                          {isSel ? <Check className="h-4 w-4 shrink-0" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Brand identity per payment method — each card gets its own tint and
 *  accent so bKash, Nagad, Rocket and COD never look interchangeable. */
const PAYMENT_BRANDS: Record<string, { tint: string; strong: string }> = {
  bkash: { tint: "#FCE7F1", strong: "#C40E5A" },
  nagad: { tint: "#FDE8E3", strong: "#D93A1F" },
  rocket: { tint: "#F1E6F5", strong: "#7C2D86" },
  upay: { tint: "#E3EEF9", strong: "#0058A8" },
  cod: { tint: "#E4F2E8", strong: "#1E7A3C" },
  bank: { tint: "#EDEFF3", strong: "#374151" },
  sslcommerz: { tint: "#FFF3DC", strong: "#B07D10" },
};
const NEUTRAL_BRAND = { tint: "#F3F4F1", strong: "#6B7866" };

export function CheckoutFlow({
  methods: initialMethods,
  customer,
  addresses = [],
  deliveryPolicy,
}: {
  methods: PublicPaymentMethod[];
  customer?: { full_name: string | null; phone: string | null; email: string | null } | null;
  addresses?: Address[];
  deliveryPolicy?: DeliveryConfig | null;
}) {
  /* If the database returned nothing (outage, or a brand-new project), fall
     back to cash-on-delivery only. Never invent a wallet flow without a
     receiving number — the customer would have nowhere to send the money. */
  const methods: PublicPaymentMethod[] = initialMethods.length
    ? initialMethods
    : [
        {
          id: "fallback-cod",
          code: "cod",
          name_bn: "ক্যাশ অন ডেলিভারি",
          name_en: "Cash on delivery",
          kind: "cod",
          logo_url: null,
          account_type: null,
          account_number: null,
          account_name: null,
          bank_name: null,
          branch_name: null,
          instruction_bn: "পণ্য হাতে পেয়ে টাকা দিন।",
          min_amount: 0,
          max_amount: null,
          requires_trx: false,
          requires_sender: false,
          show_on_checkout: true,
        },
      ];

  const cart = useCart();
  const contextRules = useDeliveryConfig();
  const rules: DeliveryConfig = useMemo(
    () => ({
      ...defaultDeliveryConfig,
      ...contextRules,
      ...(deliveryPolicy ?? {}),
      zones:
        deliveryPolicy?.zones && deliveryPolicy.zones.length > 0
          ? deliveryPolicy.zones
          : contextRules.zones ?? defaultDeliveryConfig.zones,
    }),
    [contextRules, deliveryPolicy]
  );
  const { t, isBn } = useLocale();
  const toast = useToast();
  const store = useStoreInfo();

  /* Prefill from the signed-in customer's profile and their default address —
     the same rows the admin sees on the customer record. */
  const defaultAddress = addresses.find((a) => a.is_default) ?? addresses[0];

  const [step, setStep] = useState<Step>(1);
  /* ── "save this address for next time" ────────────────────────────────────
     A customer who types a full address at checkout and then has to type it
     again next week is being asked the same question twice. The tick box
     default-ticks ONLY when the profile has no address yet — saving an extra
     copy of an address they already have would just clutter their list. */
  const [saveAddress, setSaveAddress] = useState(addresses.length === 0);
  /** The row we created during this checkout, so a second visit to step 1
      updates it instead of piling up duplicates. */
  const [savedAddressId, setSavedAddressId] = useState<string | null>(defaultAddress?.id ?? null);
  const [savingAddress, setSavingAddress] = useState(false);
  /** true once the row exists this session — the save option then hides. */
  const [addressSaved, setAddressSaved] = useState(false);
  /* Only offer the save tick when there is nothing saved yet: a customer
     with a saved address (or one saved during this checkout) must not be
     asked to save it again. */
  const showSaveOption = addresses.length === 0 && !addressSaved;
  /* Step 2's checkbox: without it the last tap is a button that looks like the
     one before it, and the customer never had a moment where they explicitly
     said "yes, this one". */
  const [agreed, setAgreed] = useState(false);
  const [form, setForm] = useState(() => ({
    customer_name: customer?.full_name ?? defaultAddress?.full_name ?? "",
    phone: customer?.phone ?? defaultAddress?.phone ?? "",
    email: customer?.email ?? "",
    division: defaultAddress?.division ?? "",
    district: defaultAddress?.district ?? "",
    upazila: defaultAddress?.upazila ?? "",
    address: defaultAddress?.address ?? "",
    delivery_note: "",
  }));
  const [payment, setPayment] = useState<string>(
    methods.find((m) => m.code === "cod")?.code ?? methods[0]?.code ?? ""
  );
  const [coupon, setCoupon] = useState("");
  const [discount, setDiscount] = useState(0);
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);

  /* ── wallet (referral credit) ─────────────────────────────────────────
     `wallet_balance` and `wallet_max_percent` come from the server on mount.
     The input is clamped to min(balance, total × percent) — the same ceiling
     place_order() applies, so what the customer sees here always goes through. */
  const [walletBalance, setWalletBalance] = useState(0);
  const [walletPercent, setWalletPercent] = useState(30);
  /* null = "nothing typed yet" → the ceiling is used once the box is ticked.
     A number (including 0) is the customer's own choice and is never
     overridden. */
  const [walletInput, setWalletInput] = useState<number | null>(null);
  /** The customer chooses to spend wallet credit — it is never automatic. */
  const [useWallet, setUseWallet] = useState(false);
  const [walletKnown, setWalletKnown] = useState(false);
  /** The coupon that came with the share link — applied once, if usable. */
  const [suggestedCoupon, setSuggestedCoupon] = useState<string | null>(null);
  /** coupons this account may still use — already filtered by per-user cap */
  const [myCoupons, setMyCoupons] = useState<
    Array<{
      code: string;
      type: string;
      value: number;
      min_order: number;
      description_bn: string | null;
      audience?: string;
      expires_at?: string | null;
    }>
  >([]);
  /** The "সব কুপন" picker. A customer should not have to remember a code, and
   *  neither an influencer's promo code nor an admin-only personal code belongs
   *  in a public-looking list — see pickableCoupons below. */
  const [couponPickerOpen, setCouponPickerOpen] = useState(false);
  /** true until /api/coupons/mine answers — the list used to be "empty" and
   *  "still loading" at the same time, so nothing could tell them apart. */
  const [couponListLoading, setCouponListLoading] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [unavailable, setUnavailable] = useState<
    Array<{ id: string; name: string; reason: string; slug?: string }>
  >([]);

  /* One upazila selector (UpazilaPicker), grouped by division › district.
     The chosen group carries division + district too, so delivery pricing
     (keyed on both) keeps working exactly as before. */

  /* ── money: identical rules to `public.place_order()` in SQL ─────────── */
  const hasCombo = cart.items.some((l) => l.kind === "combo");
  const deliveryQuote = computeDeliveryQuote(
    {
      subtotal: cart.subtotal,
      hasCombo,
      division: form.division,
      district: form.district,
      upazila: form.upazila,
    },
    rules
  );
  const isInsideDhaka = deliveryQuote.scope === "inside_dhaka";
  const freeDelivery = deliveryQuote.isFree;
  const delivery = deliveryQuote.charge;
  /* The combo-builder's promise, applied here exactly as the server will.
     `bundleEligibility()` is a literal replay of the walk `place_order()` does
     over the cart's builder tokens (SECTION 63): only items a live, unused,
     owned token covers are counted, at their server-issued price. So four
     packets of rice picked up from the shop page earn nothing, and the number
     on this screen is the number the database will charge. */
  const comboTokens = useComboTokens();
  const bundle = bundleEligibility(cart.items, comboTokens);
  const bundleQty = bundle.itemCount;
  const bundleDiscount = bundle.discount;
  const bundlePct = bundle.percent;
  const total = Math.max(
    0,
    Math.round((cart.subtotal + delivery - discount - bundleDiscount) * 100) / 100
  );

  /* Wallet + a "your coupons" strip are only meaningful for a signed-in
     account, and a failure here must never block checkout. */
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/wallet", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (!alive) return;
        setWalletBalance(Number(json.data?.balance ?? 0));
        setWalletPercent(Number(json.data?.max_percent ?? 30));
        setWalletKnown(true);
      } catch {
        /* offline — checkout still works, the wallet just shows 0 */
      }
    })();
    void (async () => {
      try {
        const res = await fetch("/api/coupons/mine", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (!alive) return;
        setMyCoupons(json.data?.coupons ?? []);

        /* The visitor arrived from a share link. If that link carries an
           influencer coupon, pre-fill it — the discount is the whole reason
           the code was shared. Never overwrite something they typed. */
        const suggested = json.data?.suggested as string | null;
        if (suggested) {
          setCoupon((current) => (current ? current : suggested));
          setSuggestedCoupon(suggested);
        }
      } catch {
        /* the manual code box still works */
      } finally {
        if (alive) setCouponListLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ── which coupons a customer may PICK from ───────────────────────────
     `all` codes are the shop's public offers — they belong in a list. An
     `influencer` code is revenue that belongs to one person: it must only ever
     arrive through that influencer's link (or be typed by hand), never be
     browsable, or the first customer to open checkout takes the commission off
     every other influencer's share. `assigned` codes are personal — the admin
     hands them out deliberately, so they stay out of the public list too. A
     code the customer typed, or one their share link carried, still applies
     normally. */
  const pickableCoupons = useMemo(
    () =>
      myCoupons.filter(
        (c) => (c.audience ?? "all") === "all" && cart.subtotal >= Number(c.min_order ?? 0)
      ),
    [myCoupons, cart.subtotal]
  );

  /* The wallet may cover a slice of the order, never the whole thing: the
     ceiling is the admin's `wallet_max_percent` (default 30%) and never more
     than the actual balance. */
  const walletMax = Math.max(
    0,
    Math.min(walletBalance, Math.round(((total * walletPercent) / 100) * 100) / 100)
  );
  /* An untouched field means "use the ceiling"; an explicit 0 means "use
     none". `walletInput || walletMax` treated a typed 0 as empty, so the
     customer could not switch the wallet off by clearing the amount. */
  const walletUsedRaw = useWallet
    ? Math.max(0, Math.min(walletInput === null ? walletMax : walletInput, walletMax))
    : 0;
  /** After the payment method's floor is honoured (see methodFloor below). */
  let walletUsed = walletUsedRaw;

  /* If the total drops (coupon, cart edit) below the amount already typed in,
     the wallet part has to shrink with it. */
  useEffect(() => {
    if (walletInput !== null && walletInput > walletMax) setWalletInput(walletMax);
  }, [walletMax, walletInput]);

  /* At most `wallet_max_percent` of an order — the admin's number, shown to the
     customer before they decide. */
  const walletSlots = useMemo(() => {
    const chips = [25, 50, 100]
      .map((share) => ({ share, amount: Math.round(((walletMax * share) / 100) * 100) / 100 }))
      .filter((c) => c.amount > 0);
    return chips;
  }, [walletMax]);

  const selectedMethod = methods.find((m) => m.code === payment) ?? methods[0];

  /* An owner can floor/cap a method (bKash min ৳50, COD max ৳5,000). The floor
     is about what actually goes through the method, so when the wallet would
     leave less than the floor we shrink the wallet part — exactly what
     place_order() does. */
  const methodFloor = Number(selectedMethod?.min_amount ?? 0);
  if (methodFloor > 0 && total - walletUsedRaw < methodFloor) {
    walletUsed = Math.max(0, Math.min(walletUsedRaw, total - methodFloor));
  }
  const orderMoney = computeOrderMoney({
    subtotal: cart.subtotal,
    delivery_charge: delivery,
    discount,
    bundle_discount: bundleDiscount,
    bundle_percent: bundlePct,
    wallet_used: walletUsed,
    coupon_code: appliedCoupon,
    payment_status: "pending",
    payment_method: selectedMethod?.code,
  });
  const payable = orderMoney.netPayable;

  const belowMinimum = Boolean(selectedMethod && methodFloor > 0 && total < methodFloor);
  const aboveMaximum = Boolean(
    selectedMethod?.max_amount != null && payable > selectedMethod.max_amount
  );

  /* Apply the share-link coupon by itself once — a customer who arrived from
     an influencer's link expects the discount to already be there. Failure is
     silent: the manual field below still works. */
  useEffect(() => {
    if (!suggestedCoupon || appliedCoupon || discount > 0) return;
    if (!cart.subtotal || cart.subtotal <= 0) return;
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/coupons/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: suggestedCoupon, subtotal: cart.subtotal }),
        });
        if (!res.ok) return;
        const json = await res.json();
        if (!alive) return;
        setDiscount(Number(json.data?.discount ?? 0));
        setAppliedCoupon(json.data?.code ?? suggestedCoupon);
        toast.success(t("কুপন প্রয়োগ হয়েছে", "Coupon applied"), json.data?.code ?? suggestedCoupon);
      } catch {
        /* ignore — the customer can type the code */
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestedCoupon, cart.subtotal]);


  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: "" }));
  }

  function applyAddress(a: Address) {
    /* The box at the top picked an EXISTING row: future edits belong to that
       row, not to whatever checkout last created. */
    setSavedAddressId(a.id);
    setAddressSaved(true);
    setSaveAddress(false);
    setForm((f) => ({
      ...f,
      customer_name: f.customer_name || a.full_name,
      phone: f.phone || a.phone,
      division: a.division,
      district: a.district,
      upazila: a.upazila,
      address: a.address,
    }));
    setErrors({});
  }

  function validateStep1() {
    const e: Record<string, string> = {};
    if (form.customer_name.trim().length < 2) e.customer_name = "পুরো নাম দিন";
    if (!/^(\+?88)?01[3-9]\d{8}$/.test(form.phone.replace(/[\s-]/g, ""))) e.phone = "সঠিক মোবাইল নম্বর দিন";
    if (!form.upazila) e.upazila = "উপজেলা নির্বাচন করুন";
    if (form.address.trim().length < 8) e.address = "সম্পূর্ণ ঠিকানা লিখুন";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  /**
   * Save the address currently in the form as the customer's default.
   *
   * Called when step 1 is completed (validateStep1 passed) and the tick is on.
   * It is deliberately best-effort: a failure here must never block an order —
   * the order itself carries its own copy of the address.
   *
   * `savedAddressId` makes it idempotent: editing the address and coming back
   * updates the row instead of creating a second one, and choosing a DIFFERENT
   * saved address at the top of the form clears it (applyAddress) so the edit
   * is written to the right row.
   */
  async function persistAddress(): Promise<void> {
    if (!saveAddress) return;
    if (!form.customer_name.trim() || !form.phone.trim() || !form.address.trim()) return;

    const body = {
      label: t("বাসা", "Home"),
      full_name: form.customer_name.trim(),
      phone: form.phone.trim(),
      division: form.division,
      district: form.district,
      upazila: form.upazila,
      address: form.address.trim(),
      is_default: true,
    };

    setSavingAddress(true);
    try {
      const res = await fetch(
        savedAddressId ? `/api/addresses?id=${encodeURIComponent(savedAddressId)}` : "/api/addresses",
        {
          method: savedAddressId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message ?? "ঠিকানা সংরক্ষণ হয়নি");
      if (json.data?.id) setSavedAddressId(json.data.id as string);
      setAddressSaved(true);
      toast.success(t("ঠিকানা সেভ হয়েছে", "Address saved"), t("পরের অর্ডারে নিজে থেকেই বসে যাবে।", "It will be filled in next time."));
    } catch (err) {
      /* Not a blocker: the order goes through with the address it already has. */
      toast.error(t("ঠিকানা সেভ হয়নি", "Could not save the address"), (err as Error).message);
    } finally {
      setSavingAddress(false);
    }
  }

  async function applyCoupon(codeArg?: string) {
    const code = (codeArg ?? coupon).trim();
    if (!code) return;
    setCouponLoading(true);
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, subtotal: cart.subtotal }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "কুপন সঠিক নয়");
      setDiscount(json.data.discount);
      setAppliedCoupon(json.data.code);
      setSuggestedCoupon(null);
      toast.success(t("কুপন প্রয়োগ হয়েছে", "Coupon applied"), `${json.data.code} — ${money(json.data.discount, isBn)}`);
    } catch (err) {
      setDiscount(0);
      setAppliedCoupon(null);
      toast.error(t("কুপন কাজ করেনি", "Coupon failed"), (err as Error).message);
    } finally {
      setCouponLoading(false);
    }
  }

  function clearCoupon() {
    setCoupon("");
    setAppliedCoupon(null);
    setSuggestedCoupon(null);
    setDiscount(0);
  }

  /** The single CTA in the sticky summary walks the two steps. */
  function advance() {
      // Scroll to top of the active step so mobile users immediately see it.
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (step === 1) {
        if (!validateStep1()) {
          toast.error(t("ঠিকানা পূরণ করুন", "Complete your address"), t("প্রয়োজনীয় ঘরগুলো দিন", "Fill in the required fields"));
          return;
        }
        if (!payment) {
          toast.error(t("পেমেন্ট মাধ্যম বেছে নিন", "Pick a payment method"));
          return;
        }
        if (belowMinimum || aboveMaximum) {
          toast.error(
            t("এই পেমেন্ট মাধ্যমে এই অর্ডারটি নেওয়া যাবে না", "This method can't take this order"),
            belowMinimum
              ? t(`ন্যূনতম ${money(selectedMethod.min_amount, isBn)}`, `Minimum ${money(selectedMethod.min_amount, isBn)}`)
              : t(`সর্বোচ্চ ${money(selectedMethod.max_amount ?? 0, isBn)}`, `Maximum ${money(selectedMethod.max_amount ?? 0, isBn)}`)
          );
          return;
        }
        /* Fire and forget: the address is saved while the customer is already
           reviewing the order. A failed save must not stop the order. */
        void persistAddress();
        setStep(2);
        return;
      }
    if (!agreed) {
      toast.error(t("শর্তে টিক দিন", "Tick the confirmation"), t("তারপর অর্ডার দিন", "Then place the order"));
      return;
    }
    void placeOrder();
  }

  async function placeOrder() {
    if (!validateStep1()) {
      setStep(1);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          payment_method: payment,
          coupon_code: appliedCoupon ?? "",
          wallet_amount: walletUsed,
          items: cart.items.map((l) => ({
            id: l.id,
            kind: l.kind,
            quantity: l.quantity,
            slug: l.slug,
            name: isBn ? l.nameBn : l.nameEn,
          })),
          /* Combo-builder receipts. Only tokens the cart actually holds for a
             covered line are sent — the server re-verifies every one. */
          bundles: bundle.tokens,
        }),
      });
      const json = await res.json();

      if (!res.ok) {
        if (json.errors) setErrors(json.errors);
        if (Array.isArray(json.unavailable) && json.unavailable.length) {
          setUnavailable(json.unavailable);
        }
        throw new Error(json.message ?? "অর্ডার সম্পন্ন হয়নি");
      }
      setUnavailable([]);

      const { order_no } = json.data;
      cart.clear();
      /* The receipts were spent by this order; nothing left to carry. */
      clearComboTokens();

      // COD needs no payment step; every other method redirects straight to
      // our SSLCommerz / bKash-style payment gateway page.
      if (payment === "cod" || selectedMethod?.kind === "cod") {
        window.location.href = `/order-success?order=${order_no}`;
      } else {
        window.location.href = `/payment/${encodeURIComponent(payment)}?order=${order_no}`;
      }
    } catch (err) {
      toast.error(t("অর্ডার ব্যর্থ হয়েছে", "Order failed"), (err as Error).message);
      setSubmitting(false);
    }
  }

  /* ── loading / empty ─────────────────────────────────────────────────── */
  if (!cart.ready) return <CheckoutShell><CheckoutSkeleton /></CheckoutShell>;

  if (cart.items.length === 0) {
    return (
      <CheckoutShell>
        <div className="container-x py-16">
          <EmptyState
            icon={<ShoppingCart className="h-6 w-6" strokeWidth={1.75} aria-hidden />}
            title={t("চেকআউট করার জন্য কার্ট খালি", "Nothing to check out")}
            body={t("প্রথমে কিছু পণ্য কার্টে যোগ করুন।", "Add some products to your cart first.")}
            action={<Link href="/products" className="btn-primary">পণ্য দেখুন</Link>}
          />
        </div>
      </CheckoutShell>
    );
  }

  const steps = [
    { n: 1 as const, label: t("ঠিকানা ও পেমেন্ট", "Address & payment") },
    { n: 2 as const, label: t("নিশ্চিত করুন", "Confirm") },
  ];

  const cta =
    step === 1
      ? t("রিভিউ করুন", "Review order")
      : t(`অর্ডার দিন — ${money(payable, isBn)}`, `Place order — ${money(payable, isBn)}`);

  return (
    <CheckoutShell>
      {/* ── page intro ─────────────────────────────────────────────────── */}
      <section className="px-3 pt-5 sm:px-6">
        <div className="mx-auto max-w-[1180px]">
          <span className="eyebrow mb-3">
            <Lock className="h-3.5 w-3.5" />
            {t("নিরাপদ চেকআউট", "Secure checkout")}
          </span>
          <h1 className="text-[26px] font-extrabold leading-[1.1] tracking-tight text-neu-ink sm:text-[34px]">
            {t("অর্ডারটি সম্পন্ন করুন", "Complete your order")}
          </h1>
          <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-neu-muted">
            {t(
              "২টি সহজ ধাপে শেষ — প্রথমে ঠিকানা ও পেমেন্ট মাধ্যম, তারপর রিভিউ করে নিশ্চিতকরণ। পেমেন্টের তথ্য আমরা কখনো সংরক্ষণ করি না।",
              "Two simple steps — address and payment method first, then review and confirm. We never store your payment details."
            )}
          </p>
        </div>
      </section>

      {/* ── step indicator ─────────────────────────────────────────────── */}
      <ol className="mx-auto mt-5 flex max-w-[1180px] items-center gap-1.5 px-3 sm:px-6">
        {steps.map((s, i) => (
          <li key={s.n} className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5">
            {/* Two labels fit a 390 px phone easily, but keep the tight
                padding so the chips never wrap onto their own row. */}
            <button
              type="button"
              onClick={() => s.n < step && setStep(s.n)}
              aria-current={step === s.n ? "step" : undefined}
              className={`chip shrink-0 !px-1.5 !py-1.5 !text-[10.5px] sm:!px-2.5 sm:!text-[11.5px] ${step >= s.n ? "chip-active" : ""} ${s.n < step ? "cursor-pointer" : "cursor-default"}`}
            >
              <span
                className={`grid h-4.5 w-4.5 place-items-center rounded-full text-[10px] font-bold ${
                  step >= s.n ? "bg-neu-accent text-white" : "bg-neu-sunken text-neu-faint"
                }`}
              >
                {step > s.n ? <Check className="h-3 w-3" /> : s.n}
              </span>
              {s.label}
            </button>
            {i < steps.length - 1 ? (
              <span className={`h-px min-w-1 flex-1 ${step > s.n ? "bg-neu-accent/40" : "bg-neu-line"}`} />
            ) : null}
          </li>
        ))}
      </ol>

      {/* ── unavailable items (server said 409) ────────────────────────── */}
      {unavailable.length ? (
        <div className="mx-auto mt-5 max-w-[1180px] px-3 sm:px-6">
          <div className="rounded-2xl border border-red-500/25 bg-red-500/[0.07] p-4">
            <p className="text-[13px] font-semibold text-[#c0392b]">
              {t(
                "এই পণ্যগুলো এখন পাওয়া যাচ্ছে না — সরিয়ে দিলেই অর্ডার সম্পন্ন হবে",
                "These items are no longer available — remove them to continue"
              )}
            </p>
            <ul className="mt-2 space-y-1 text-[12px] text-[#a8322a]">
              {unavailable.map((u) => (
                <li key={u.id}>• {u.name} — {u.reason}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                unavailable.forEach((u) => cart.remove(u.id));
                setUnavailable([]);
                toast.success(t("অপ্রাপ্য পণ্য সরানো হয়েছে", "Unavailable items removed"));
              }}
              className="btn-ghost btn-sm mt-3 !border-red-500/25 !text-[#c0392b]"
            >
              {t("সরিয়ে ফেলুন", "Remove them")}
            </button>
          </div>
        </div>
      ) : null}

      {/* ── main grid ────────────────────────────────────────────────────
          Step 2 is a single short card, so it stays centred and narrow;
          only step 1 uses the two-column layout (help card on the right). */}
      <div className={`mx-auto grid grid-cols-1 gap-6 px-3 py-6 sm:px-6 ${step === 2 ? "max-w-[720px]" : "max-w-[1180px] lg:grid-cols-[1fr_390px]"}`}>
        {/* LEFT: true single-step focused wizard (only active step renders) */}
        <div className="flex flex-col gap-5">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => {
                setStep((s) => (s > 1 ? ((s - 1) as Step) : 1));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="inline-flex w-fit items-center gap-1 text-[12.5px] font-semibold text-neu-accent-strong hover:underline"
            >
              ← {t("আগের ধাপে ফিরে যান", "Back to previous step")}
            </button>
          ) : null}

          {/* ── 1. delivery address (ONLY shown on Step 1) ─────────────── */}
          {step === 1 ? (
          <section className="card overflow-hidden">
            <CardHeader
              n="1"
              title={t("ডেলিভারি ঠিকানা", "Delivery address")}
              sub={t("পণ্য কোথায় পাঠাবো?", "Where should we deliver?")}
            />

            <div className="space-y-3.5 p-5 sm:p-6">
                {/* saved addresses from the customer's Supabase record */}
                {addresses.length ? (
                  <div className="flex flex-wrap gap-2">
                    <span className="mt-1.5 text-[11.5px] font-medium text-neu-faint">
                      {t("সংরক্ষিত ঠিকানা:", "Saved:")}
                    </span>
                    {addresses.map((a) => (
                      <button key={a.id} type="button" onClick={() => applyAddress(a)} className="chip">
                        <MapPin className="h-3.5 w-3.5 text-neu-accent" />
                        {a.label} · {a.upazila}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <label>
                    <span className="label">{t("পুরো নাম", "Full name")} *</span>
                    <input
                      value={form.customer_name}
                      onChange={(e) => update("customer_name", e.target.value)}
                      className="input"
                      placeholder={t("যেমন: রফিকুল ইসলাম", "e.g. Rafiqul Islam")}
                      autoComplete="name"
                    />
                    <FieldError msg={errors.customer_name} />
                  </label>

                  <label>
                    <span className="label">{t("মোবাইল নম্বর", "Mobile number")} *</span>
                    <input
                      value={form.phone}
                      onChange={(e) => update("phone", e.target.value)}
                      className="input"
                      inputMode="tel"
                      placeholder="01712345678"
                      autoComplete="tel"
                    />
                    <FieldError msg={errors.phone} />
                  </label>

                  <label className="sm:col-span-2">
                    <span className="label">{t("ইমেইল (ঐচ্ছিক)", "Email (optional)")}</span>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => update("email", e.target.value)}
                      className="input"
                      placeholder="you@example.com"
                      autoComplete="email"
                    />
                    <FieldError msg={errors.email} />
                  </label>

                  <div className="sm:col-span-2">
                    <span className="label">{t("উপজেলা", "Upazila")} *</span>
                    <UpazilaPicker
                      division={form.division}
                      district={form.district}
                      upazila={form.upazila}
                      onChange={(parsed) => {
                        setForm((f) => ({ ...f, ...parsed }));
                        setErrors((err) => ({ ...err, division: "", district: "", upazila: "" }));
                      }}
                      onClear={() => {
                        setForm((f) => ({ ...f, division: "", district: "", upazila: "" }));
                        setErrors((err) => ({ ...err, division: "", district: "", upazila: "" }));
                      }}
                    />
                    <FieldError msg={errors.upazila} />
                  </div>

                  <p className="flex items-center gap-1.5 self-end pb-2 text-[11.5px] text-neu-muted sm:col-span-2">
                    <Truck className="h-3.5 w-3.5 shrink-0 text-neu-accent" />
                    {t("ডেলিভারি চার্জ", "Delivery fee")}:{" "}
                    <span className={`font-semibold ${delivery === 0 ? "text-neu-accent-strong" : "text-neu-ink"}`}>
                      {delivery === 0 ? t("ফ্রি", "Free") : money(delivery, isBn)}
                    </span>
                    {form.upazila ? (
                      <span className="text-neu-faint">
                        · {isInsideDhaka ? t("ঢাকার ভেতরে", "inside Dhaka") : t("ঢাকার বাইরে", "outside Dhaka")}
                        {deliveryQuote.etaDays ? ` · ${deliveryQuote.etaDays}` : ""}
                      </span>
                    ) : null}
                  </p>
                </div>

                <label>
                  <span className="label">{t("সম্পূর্ণ ঠিকানা", "Full address")} *</span>
                  <textarea
                    value={form.address}
                    onChange={(e) => update("address", e.target.value)}
                    className="input min-h-[84px] resize-y"
                    placeholder={t("ঘর/ফ্লাট, রাস্তা, এলাকা — ডেলিভারির জন্য প্রস্তুত", "House/flat, street, area — delivery-ready")}
                  />
                  <FieldError msg={errors.address} />
                </label>

                <label>
                  <span className="label">{t("ডেলিভারি নোট (ঐচ্ছিক)", "Delivery note (optional)")}</span>
                  <textarea
                    value={form.delivery_note}
                    onChange={(e) => update("delivery_note", e.target.value)}
                    className="input min-h-[64px] resize-y"
                    placeholder={t("যেমন: দুপুর ২–৪ টার মধ্যে পাঠান", "e.g. deliver between 2–4 pm")}
                  />
                </label>

                {/* Save for next time — only when the account has no saved
                    address yet and this one has not been saved during this
                    checkout. The save happens the moment this step is
                    completed, not at the end of the checkout. */}
                {showSaveOption ? (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-neu-accent/25 bg-neu-accent/[0.06] p-3">
                  <input
                    type="checkbox"
                    checked={saveAddress}
                    onChange={(e) => {
                      setSaveAddress(e.target.checked);
                      if (!e.target.checked) setAddressSaved(false);
                    }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--neu-accent)]"
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-semibold text-neu-ink">
                      <BookmarkPlus className="h-3.5 w-3.5 text-neu-accent" />
                      {t("এই ঠিকানাটি পরের অর্ডারের জন্য সেভ করুন", "Save this address for next time")}
                      {savingAddress ? <Spinner className="h-3 w-3 text-neu-accent" /> : null}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-neu-muted">
                      {t(
                        "টিক থাকলে পরেরবার চেকআউটে এই ঠিকানাটি নিজে থেকেই বসে যাবে, আর উপরের সংরক্ষিত ঠিকানার তালিকাতেও থাকবে।",
                        "Tick it and this address is filled in automatically next time, and appears in the saved list above."
                      )}
                    </span>
                  </span>
                </label>
                ) : null}
              </div>
          </section>
          ) : null}

          {/* ── payment method (part of Step 1, with the address) ──────── */}
          {step === 1 ? (
          <section className="card overflow-hidden">
            <CardHeader
              n="1"
              title={t("পেমেন্ট মাধ্যম", "Payment method")}
              sub={t("অ্যাডমিন প্যানেল থেকে চালু করা মাধ্যমগুলো", "The methods enabled in the admin panel")}
            />

            {/* Virtual balance — deliberately ABOVE the payment methods: the
                customer must see it (and the admin's % cap) before choosing how
                to pay the rest. */}
            {walletKnown ? (
              <div className="border-b border-neu-line/60 bg-neu-sunken/40 px-5 py-4 sm:px-6">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[12px] font-semibold text-neu-ink">
                    <Wallet className="h-3.5 w-3.5 text-neu-accent-strong" />
                    {t("ভার্চুয়াল ব্যালেন্স", "Virtual balance")}
                  </span>
                  <span className="text-[12.5px] font-bold text-neu-accent-strong">
                    {money(walletBalance, isBn)}
                  </span>
                </div>

                {walletBalance > 0 ? (
                  <>
                    <p className="mt-1 text-[11px] leading-relaxed text-neu-muted">
                      {t(
                        `এই অর্ডারে সর্বোচ্চ ${money(walletMax, isBn)} ব্যবহার করা যাবে — মোটের ${walletPercent}%`,
                        `You may use up to ${money(walletMax, isBn)} on this order — ${walletPercent}% of the total`
                      )}
                    </p>

                    <label className="mt-2.5 flex cursor-pointer items-center gap-2.5 rounded-xl border border-neu-line/60 bg-neu-surface px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={useWallet}
                        onChange={(e) => {
                          setUseWallet(e.target.checked);
                          if (e.target.checked && walletInput === null) setWalletInput(walletMax);
                        }}
                        className="h-4 w-4 rounded border-neu-line accent-[var(--neu-accent,#2f855a)]"
                      />
                      <span className="text-[12.5px] font-medium text-neu-ink">
                        {t("ব্যালেন্স ব্যবহার করব", "Use my balance")}
                      </span>
                    </label>

                    {useWallet ? (
                      <>
                        <div className="mt-2 flex gap-2">
                          <input
                            type="number"
                            min={0}
                            max={walletMax}
                            step="any"
                            value={walletUsed || ""}
                            onChange={(e) => setWalletInput(Math.max(0, Number(e.target.value) || 0))}
                            className="input !py-2.5 text-[13px]"
                            placeholder={t("কত টাকা ব্যবহার করবেন", "Amount to use")}
                          />
                          <button
                            type="button"
                            onClick={() => setWalletInput(walletMax)}
                            disabled={walletMax <= 0}
                            className="btn-ghost shrink-0 !py-2.5 text-[12.5px] disabled:opacity-50"
                          >
                            {t("সর্বোচ্চ", "Max")}
                          </button>
                        </div>
                        {walletSlots.length ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {walletSlots.map((c) => (
                              <button
                                key={c.share}
                                type="button"
                                onClick={() => setWalletInput(c.amount)}
                                className="rounded-full border border-neu-accent/25 bg-neu-accent/[0.06] px-2.5 py-1 text-[11px] font-semibold text-neu-accent-strong hover:bg-neu-accent/15"
                              >
                                {c.share === 100 ? t("সর্বোচ্চ", "Max") : `${c.share}%`} · {money(c.amount, isBn)}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </>
                ) : (
                  <p className="mt-1 text-[11px] leading-relaxed text-neu-muted">
                    {t(
                      "পরিবার বা বন্ধুকে রেফার করলে, অথবা অর্ডারে কমিশন পেলে এখানে জমা হবে। /account/wallet দেখুন।",
                      "Earn credit by referring friends — it collects here. See /account/wallet."
                    )}
                  </p>
                )}
              </div>
            ) : null}

              {/* Compact two-up grid: logo + name + select only. Account
                  number, instructions and TrxID entry live on
                  /payment/[method] after the order is placed. */}
              <div className="grid grid-cols-2 gap-2 p-4 sm:p-5">
                {methods.map((m) => {
                  const selected = m.code === payment;
                  const brand = PAYMENT_BRANDS[m.code.toLowerCase()] ?? NEUTRAL_BRAND;
                  return (
                    <div
                      key={m.code}
                      role="radio"
                      aria-checked={selected}
                      tabIndex={0}
                      onClick={() => setPayment(m.code)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setPayment(m.code);
                        }
                      }}
                      className="relative flex w-full min-w-0 cursor-pointer items-center gap-2 overflow-hidden rounded-xl border border-neu-line/60 bg-neu-surface px-2.5 py-2.5 text-left transition-all hover:brightness-[1.02]"
                      style={
                        selected
                          ? { borderColor: brand.strong, backgroundColor: brand.tint, boxShadow: `0 6px 20px -8px ${brand.strong}66` }
                          : undefined
                      }
                    >
                      {/* brand accent edge */}
                      <span
                        aria-hidden
                        className="absolute inset-y-0 left-0 w-1"
                        style={{ backgroundColor: brand.strong }}
                      />
                      <span
                        className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-md border border-black/5"
                        style={{ backgroundColor: "#FFFFFF" }}
                      >
                        {m.logo_url && canOptimize(m.logo_url) ? (
                          <Image src={m.logo_url} alt="" fill className="object-contain p-1" sizes="32px" />
                        ) : (
                          <MethodIcon code={m.code} className="h-4 w-4" style={{ color: brand.strong }} />
                        )}
                      </span>

                      <span className="min-w-0 flex-1 line-clamp-2 text-[13px] font-bold leading-snug text-neu-ink">
                        {isBn ? m.name_bn : m.name_en || m.name_bn}
                      </span>

                      <span
                        className="grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition"
                        style={
                          selected
                            ? { borderColor: brand.strong, backgroundColor: brand.strong, color: "#fff" }
                            : { borderColor: "var(--neu-line, #d8ddd3)", color: "transparent" }
                        }
                      >
                        <Check className="h-3 w-3" />
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Notes + coupon: full width, below the method grid. */}
              <div className="space-y-3 px-4 pb-4 sm:px-5 sm:pb-5">
                {walletUsedRaw > walletUsed && walletUsedRaw > 0 ? (
                  <p className="rounded-xl bg-neu-accent/[0.07] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-neu-accent-strong">
                    {t(
                      `${selectedMethod?.name_bn ?? "এই মাধ্যম"} দিয়ে কমপক্ষে ${money(methodFloor, isBn)} পাঠাতে হয় — তাই ওয়ালেট থেকে ${money(walletUsed, isBn)} কাটা হবে, বাকিটা এই মাধ্যমে দেবেন।`,
                      `${selectedMethod?.name_en ?? "This method"} needs at least ${money(methodFloor, isBn)}, so ${money(walletUsed, isBn)} will come from the wallet and the rest through the method.`
                    )}
                  </p>
                ) : null}

                {(belowMinimum || aboveMaximum) && selectedMethod ? (
                  <p className="rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-[12px] font-medium text-[#8a6a12]">
                    {belowMinimum
                      ? t(
                          `এই মাধ্যমে সর্বনিম্ন অর্ডার ${money(selectedMethod.min_amount, isBn)} — অন্য মাধ্যম বেছে নিন`,
                          `This method needs at least ${money(selectedMethod.min_amount, isBn)} — pick another method`
                        )
                      : t(
                          `এই মাধ্যমে সর্বোচ্চ অর্ডার ${money(selectedMethod.max_amount ?? 0, isBn)} — অন্য মাধ্যম বেছে নিন`,
                          `This method is capped at ${money(selectedMethod.max_amount ?? 0, isBn)} — pick another method`
                        )}
                  </p>
                ) : null}

                <p className="flex items-center gap-1.5 pt-1 text-[11.5px] text-neu-muted">
                  <ShieldCheck className="h-3.5 w-3.5 text-neu-accent" />
                  {t(
                    "টাকা পাঠানোর পর অ্যাডমিন যাচাই করে অর্ডার নিশ্চিত করবেন",
                    "The admin verifies your payment before the order is confirmed"
                  )}
                </p>

                <div className="rounded-2xl border border-neu-line/60 bg-neu-surface/60 p-3.5">
                      <p className="mb-2 flex items-center gap-1.5 text-[12px] font-bold text-neu-ink">
                        <Tag className="h-3.5 w-3.5 text-neu-accent" />
                        {t("কুপন কোড", "Coupon code")}
                        <span className="font-normal text-neu-faint">{t("(এই ধাপে প্রয়োগ করুন)", "(apply here)")}</span>
                      </p>
                    {appliedCoupon ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-neu-accent/25 bg-neu-accent/[0.08] px-3 py-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-neu-accent-strong">
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{appliedCoupon}</span>
                        <span className="text-neu-muted">− {money(discount, isBn)}</span>
                      </span>
                      <button type="button" onClick={clearCoupon} aria-label={t("কুপন সরান", "Remove coupon")} className="text-neu-muted hover:text-[#c0392b]">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        value={coupon}
                        onChange={(e) => setCoupon(e.target.value)}
                        /* `min-w-0` + `!w-auto`: `.input` is `w-full`, and inside
                           this flex row its min-content width pushed the Apply
                           button out of the card. The box now shrinks instead. */
                        className="input !w-auto min-w-0 flex-1 !py-2.5 text-[13px]"
                        placeholder={t("কুপন কোড (ঐচ্ছিক)", "Coupon code (optional)")}
                        autoComplete="off"
                        aria-label={t("কুপন কোড", "Coupon code")}
                      />
                      <button
                        type="button"
                        onClick={() => void applyCoupon()}
                        disabled={couponLoading || !coupon.trim()}
                        className="btn-ghost shrink-0 !py-2.5 text-[13px] disabled:opacity-50"
                      >
                        {couponLoading ? <Spinner className="h-4 w-4" /> : <Tag className="h-4 w-4" />}
                        {t("প্রয়োগ", "Apply")}
                      </button>
                    </div>
                  )}

                  {/* The account's own usable codes. Four tiny chips used to be
                      the whole story — a customer could not see what the shop
                      actually offers, could not see how much they would save, and
                      had no way to browse.

                      This used to render ONLY when `pickableCoupons.length > 0`,
                      which is why it vanished on a real checkout: any hiccup in
                      /api/coupons/mine (or a shop with no public code yet) hid the
                      one way to browse coupons. It is now always here; the count
                      line is what changes. */}
                  {!appliedCoupon ? (
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCouponPickerOpen(true)}
                        aria-haspopup="dialog"
                        aria-expanded={couponPickerOpen}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-neu-accent/25 bg-neu-accent/[0.06] px-3 py-2 text-left transition hover:bg-neu-accent/[0.12]"
                      >
                        <Ticket className="h-4 w-4 shrink-0 text-neu-accent-strong" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12px] font-semibold text-neu-ink">
                            {t("সব কুপন দেখুন", "See all coupons")}
                          </span>
                          <span className="block text-[10.5px] text-neu-muted">
                            {couponListLoading
                              ? t("কুপন খোঁজা হচ্ছে…", "Looking up coupons…")
                              : pickableCoupons.length
                                ? t(
                                    `${pickableCoupons.length}টি কুপন আপনার অর্ডারে প্রযোজ্য`,
                                    `${pickableCoupons.length} coupons apply to this order`
                                  )
                                : t(
                                    "এখন কোনো পাবলিক কুপন নেই — কোড থাকলে উপরে লিখুন",
                                    "No public coupon right now — type a code above"
                                  )}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-neu-accent px-2 py-0.5 text-[10.5px] font-bold text-white">
                          {t("দেখুন", "View")}
                        </span>
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
          </section>
          ) : null}

          {/* ── 2. confirm — ONE short card: items, totals, delivery and
              payment, agreement, CTA. Review and Confirm used to be two
              cards (plus a third summary in the aside) all repeating the
              same items and totals; the last step shows each thing once. */}
          {step === 2 ? (
            <section className="card overflow-hidden">
              <CardHeader
                n="2"
                title={t("নিশ্চিত করুন", "Confirm")}
                sub={t("পণ্য, ঠিকানা ও পেমেন্ট দেখে নিশ্চিত করুন", "Check the items, address and payment, then confirm")}
                action={
                  <span className="chip !py-1 !text-[11px] text-neu-muted">
                    {t("পড়ে নিন", "Read-only")}
                  </span>
                }
              />
              <div className="p-4 sm:p-5">
                {/* items — compact, all of them */}
                <ul className="space-y-2">
                  {cart.items.map((l) => (
                    <li key={l.id} className="flex items-center gap-2.5">
                      <span className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg neu-raised-xs text-[12px] font-bold text-neu-accent-strong">
                        {l.image && canOptimize(l.image) ? (
                          <Image src={l.image} alt="" fill className="object-cover" sizes="36px" />
                        ) : (
                          (isBn ? l.nameBn : l.nameEn).charAt(0)
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-neu-ink/85">
                        {isBn ? l.nameBn : l.nameEn}
                        <span className="text-neu-faint"> × {l.quantity}</span>
                      </span>
                      <span className="shrink-0 text-[13px] font-semibold text-neu-ink">
                        {money(l.price * l.quantity, isBn)}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* totals */}
                <dl className="mt-3 space-y-1.5 border-t border-neu-line/60 pt-3 text-[12.5px]">
                  <Row label={t("সাবটোটাল (পণ্যের মূল্য)", "Subtotal")} value={money(cart.subtotal, isBn)} />
                  <Row
                    label={t("ডেলিভারি চার্জ", "Delivery")}
                    value={delivery === 0 ? t("ফ্রি", "Free") : money(delivery, isBn)}
                    accent={delivery === 0}
                  />
                  {orderMoney.hasAnyReduction ? (
                    <Row
                      label={t("ছাড়ের আগে মোট মূল্য", "Total before discounts")}
                      value={money(orderMoney.grossBeforeDiscount, isBn)}
                    />
                  ) : null}
                  {discount > 0 ? (
                    <Row
                      label={
                        appliedCoupon
                          ? t(`কুপন ছাড় (${appliedCoupon})`, `Coupon (${appliedCoupon})`)
                          : t("কুপন ছাড়", "Discount")
                      }
                      value={`− ${money(discount, isBn)}`}
                      accent
                    />
                  ) : null}
                  {bundleDiscount > 0 ? (
                    <Row
                      label={t(
                        `কম্বো ছাড় (${bundlePct}% · ${bundleQty} আইটেম)`,
                        `Combo discount (${bundlePct}% · ${bundleQty} items)`
                      )}
                      value={`− ${money(bundleDiscount, isBn)}`}
                      accent
                    />
                  ) : bundle.expired.length ? (
                    <p className="rounded-lg border border-amber-300/40 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                      {t(
                        "কম্বো ছাড়ের মেয়াদ শেষ — কম্বো বিল্ডার থেকে আবার যোগ করুন",
                        "The combo discount expired — re-add it from the combo builder"
                      )}
                    </p>
                  ) : null}
                  {walletUsed > 0 ? (
                    <Row
                      label={t("ওয়ালেট ব্যালেন্স কর্তন", "Wallet balance applied")}
                      value={`− ${money(walletUsed, isBn)}`}
                      accent
                    />
                  ) : null}
                  {freeDelivery ? (
                    <p className="rounded-lg bg-neu-accent/10 px-2.5 py-1.5 text-[11px] font-semibold text-neu-accent-strong">
                      {t("ফ্রি ডেলিভারি পেয়েছেন", "You got free delivery")}
                    </p>
                  ) : null}
                  <div className="mt-1 flex items-center justify-between border-t border-neu-line/60 pt-2">
                    <dt className="text-[13.5px] font-bold text-neu-ink">
                      {(orderMoney.hasDiscount || orderMoney.hasBundle) && orderMoney.hasWallet
                        ? t("পরিশোধ করতে হবে (ছাড় ও ওয়ালেট কর্তনের পর)", "To pay (after discount & wallet)")
                        : orderMoney.hasDiscount || orderMoney.hasBundle
                          ? t("পরিশোধ করতে হবে (ছাড়ের পর)", "To pay (after discount)")
                          : orderMoney.hasWallet
                            ? t("পরিশোধ করতে হবে (ওয়ালেট কর্তনের পর)", "To pay (after wallet)")
                            : t("সর্বমোট", "Total")}
                    </dt>
                    <dd className="text-[19px] font-extrabold text-neu-accent-strong">{money(payable, isBn)}</dd>
                  </div>
                </dl>

                {/* delivery + payment — one compact line each, with Change */}
                <div className="mt-4 space-y-3 border-t border-neu-line/60 pt-4">
                  {[
                    {
                      label: t("ডেলিভারি হবে", "Delivering to"),
                      value: `${form.customer_name} · ${form.phone}`,
                      sub: `${form.division} · ${form.district} · ${form.upazila} — ${form.address}${form.delivery_note ? ` (${form.delivery_note})` : ""}`,
                    },
                    {
                      label: t("পেমেন্ট", "Paying with"),
                      value: selectedMethod
                        ? isBn
                          ? selectedMethod.name_bn
                          : selectedMethod.name_en || selectedMethod.name_bn
                        : "—",
                      sub:
                        selectedMethod?.kind !== "cod" && selectedMethod?.account_number
                          ? selectedMethod.account_number
                          : t("ডেলিভারির সময় পরিশোধ", "Pay when it arrives"),
                    },
                  ].map((row) => (
                    <div key={row.label} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-neu-faint">{row.label}</p>
                        <p className="mt-0.5 truncate text-[13px] font-semibold text-neu-ink">{row.value}</p>
                        <p className="mt-0.5 text-[11.5px] leading-relaxed text-neu-muted">{row.sub}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="shrink-0 text-[11.5px] font-semibold text-neu-accent-strong hover:underline"
                      >
                        {t("বদলান", "Change")}
                      </button>
                    </div>
                  ))}
                </div>

                {/* agreement — under the details, directly above the CTA */}
                <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl bg-neu-sunken/50 p-3">
                  <input
                    type="checkbox"
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--neu-accent)]"
                  />
                  <span className="text-[12px] leading-relaxed text-neu-muted">
                    {t(
                      "আমি অর্ডারের তথ্য যাচাই করেছি এবং শর্তাবলী মেনে নিচ্ছি।",
                      "I have checked the details and accept the terms."
                    )}
                  </span>
                </label>

                <button
                  type="button"
                  onClick={advance}
                  disabled={submitting || !agreed}
                  className="btn-primary mt-4 w-full !py-3.5 !text-[15px]"
                >
                  {submitting ? (
                    <>
                      <Spinner className="h-4 w-4" />
                      {t("অর্ডার দেওয়া হচ্ছে…", "Placing order…")}
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4" />
                      {cta}
                    </>
                  )}
                </button>
                <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-neu-muted">
                  <Wallet className="h-3.5 w-3.5 text-neu-accent" />
                  {t("ক্যাশ অন ডেলিভারি ও মোবাইল ব্যাংকিং দুটোই আছে", "Cash on delivery and mobile banking both available")}
                </p>
              </div>
            </section>
          ) : null}

          {/* Step 1's own CTA — the summary card (and its button) only
              exists on the review step now. */}
          {step === 1 ? (
            <div>
              <button
                type="button"
                onClick={advance}
                disabled={submitting}
                className="btn-primary w-full !py-3.5 !text-[15px]"
              >
                <Lock className="h-4 w-4" />
                {cta}
                <ChevronRight className="h-4 w-4" />
              </button>
              <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-neu-muted">
                <Wallet className="h-3.5 w-3.5 text-neu-accent" />
                {t("ক্যাশ অন ডেলিভারি ও মোবাইল ব্যাংকিং দুটোই আছে", "Cash on delivery and mobile banking both available")}
              </p>
            </div>
          ) : null}
        </div>

        {/* RIGHT: help card — step 1 only; step 2 is a single card. */}
        {step === 1 ? (
        <aside className="lg:sticky lg:top-24 lg:self-start">
          {/* The number here is the one the owner sets in /foisal/settings.
              It used to be typed into this file as ০১৭০০-০০০০০০, so editing
              the panel changed the header and footer but not checkout — and
              the checkout page is where a customer panics. */}
          <div className="card p-4">
            <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-neu-muted">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neu-accent" />
              {t(
                "সমস্যা হলে কল করুন বা হোয়াটসঅ্যাপে লিখুন — অর্ডার দেওয়ার আগেই উত্তর পাবেন।",
                "Stuck? Call or message us on WhatsApp — an answer before you pay."
              )}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <a
                href={`tel:${store.phone}`}
                className="chip !py-1.5 !text-[11.5px] font-semibold"
              >
                <Phone className="h-3.5 w-3.5 text-neu-accent" />
                <span className="tabular-nums">{store.phone_display}</span>
              </a>
              <a
                href={`https://wa.me/${store.whatsapp}?text=${encodeURIComponent(
                  t("আমার অর্ডার নিয়ে সাহায্য দরকার।", "I need help with my order.")
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="chip !py-1.5 !text-[11.5px] font-semibold"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[#c2410c]" />
                {t("হোয়াটসঅ্যাপ", "WhatsApp")}
              </a>
              <span className="chip !py-1.5 !text-[11.5px] text-neu-muted">
                <Clock className="h-3.5 w-3.5" />
                {t(store.hours_bn, store.hours_en)}
              </span>
            </div>
          </div>
        </aside>
        ) : null}
      </div>

      {/* ── সব কুপন ─────────────────────────────────────────────────────
          A proper list instead of four mystery chips: what the code gives,
          what it needs, when it expires, and one tap to apply. Only `all`
          codes are in here (pickableCoupons) — an influencer's promo code is
          never browsable. */}
      {/* The picker only exists while the payment step (step 1) is on
          screen. Moving it out of the summary card was the whole point:
          "সব কুপন দেখুন" must not sit next to a Review screen that cannot
          apply anything. (It used to require step === 2, so the dialog
          never rendered — the button lived on step 1.) */}
      {couponPickerOpen && step === 1 ? (
        <div
          className="fixed inset-0 z-[90] grid place-items-end bg-neu-ink/45 p-0 backdrop-blur-[2px] sm:place-items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t("সব কুপন", "All coupons")}
          onClick={(e) => {
            if (e.target === e.currentTarget) setCouponPickerOpen(false);
          }}
        >
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-[22px] bg-neu-surface p-4 shadow-neu-lg sm:rounded-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[14px] font-bold text-neu-ink">
                  {t(`আপনার জন্য ${pickableCoupons.length}টি কুপন`, `${pickableCoupons.length} coupons for you`)}
                </p>
                <p className="text-[11px] text-neu-muted">
                  {t("ট্যাপ করলেই অর্ডারে যোগ হবে", "Tap one to apply it")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCouponPickerOpen(false)}
                aria-label={t("বন্ধ করুন", "Close")}
                className="neu-icon-btn h-8 w-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ul className="space-y-2">
              {pickableCoupons.map((c) => {
                const saving =
                  c.type === "percent"
                    ? (cart.subtotal * Number(c.value)) / 100
                    : Math.min(Number(c.value), cart.subtotal);
                return (
                  <li key={c.code}>
                    <button
                      type="button"
                      onClick={() => {
                        setCouponPickerOpen(false);
                        void applyCoupon(c.code);
                      }}
                      className="flex w-full items-center gap-3 rounded-xl border border-neu-accent/25 bg-white/70 p-3 text-left transition hover:border-neu-accent/50 hover:bg-neu-accent/[0.08]"
                    >
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-neu-accent/[0.12] text-neu-accent-strong">
                        <Ticket className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-mono text-[13px] font-bold text-neu-ink">{c.code}</span>
                          <span className="shrink-0 rounded-full bg-neu-accent px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                            {c.type === "percent" ? `${c.value}%` : money(c.value, isBn)}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-neu-muted">
                          {c.description_bn ??
                            t(
                              `${money(c.min_order, isBn)} এর বেশি অর্ডারে`,
                              `On orders over ${money(c.min_order, isBn)}`
                            )}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] font-semibold text-neu-accent-strong">
                          {t(`সাশ্রয় ≈ ${money(saving, isBn)}`, `Saves ≈ ${money(saving, isBn)}`)}
                          {c.expires_at
                            ? ` · ${t("মেয়াদ", "Valid till")} ${formatShortDate(c.expires_at)}`
                            : ""}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-neu-accent-strong" />
                    </button>
                  </li>
                );
              })}
            </ul>

            {!pickableCoupons.length ? (
              <div className="rounded-xl border border-dashed border-neu-line/70 px-3 py-6 text-center">
                <p className="text-[12px] font-semibold text-neu-ink">
                  {couponListLoading
                    ? t("কুপন খোঁজা হচ্ছে…", "Looking up coupons…")
                    : myCoupons.length
                      ? t("এই অর্ডারের জন্য কোনো কুপন এখন প্রযোজ্য নয়", "No coupon applies to this order yet")
                      : t("এখন কোনো পাবলিক কুপন নেই", "No public coupon right now")}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-neu-muted">
                  {t(
                    "ইনফ্লুয়েন্সার বা ব্যক্তিগত কোড পেলে উপরের ঘরে লিখে প্রয়োগ করুন।",
                    "If you have an influencer or personal code, type it in the box and apply."
                  )}
                </p>
              </div>
            ) : null}

            <p className="mt-3 rounded-xl bg-neu-sunken/60 p-2.5 text-[10.5px] leading-relaxed text-neu-muted">
              {t(
                "ইনফ্লুয়েন্সার বা ব্যক্তিগত কোড থাকলে সেটি উপরের ঘরে লিখে প্রয়োগ করুন।",
                "Have an influencer or personal code? Type it in the box above to apply it."
              )}
            </p>
          </div>
        </div>
      ) : null}
    </CheckoutShell>
  );
}

/* ── shared chrome ──────────────────────────────────────────────────────── */

function CheckoutShell({ children }: { children: React.ReactNode }) {
  const { t } = useLocale();
  return (
    <div className="min-h-dvh bg-neu-bg font-sans text-neu-ink">
      <header
        className="sticky top-0 z-40 border-b border-forest-900/10 bg-[#faf7f2]/95 px-3 pb-2.5 backdrop-blur-md sm:px-6"
        style={{ paddingTop: "max(0.65rem, env(safe-area-inset-top))" }}
      >
        <div className="mx-auto flex max-w-[1180px] items-center justify-between rounded-xl border border-neu-line/70 bg-white px-4 py-2.5 shadow-sm sm:px-5">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo size={34} href={null} />
          </Link>
          <nav className="hidden items-center gap-6 md:flex">
            {[
              { href: "/products", label: "পণ্য" },
              { href: "/combos", label: "কম্বো" },
              { href: "/subscription", label: "সাবস্ক্রিপশন" },
              { href: "/farm", label: "খামার" },
            ].map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="text-[13px] font-medium text-neu-muted transition-colors hover:text-neu-accent-strong"
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2.5">
            <span className="neu-pill hidden items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold !text-neu-accent-strong sm:flex">
              <Lock className="h-3.5 w-3.5" />
              {t("নিরাপদ", "Secure")}
            </span>
            <Link
              href="/cart"
              className="neu-pill flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold !text-neu-ink"
            >
              <ShoppingBag className="h-4 w-4 text-neu-accent" />
              {t("কার্ট", "Cart")}
            </Link>
          </div>
        </div>
      </header>

      {children}

      <footer className="mt-6 border-t border-neu-line/50 bg-neu-surface/70">
        <div className="mx-auto flex max-w-[1180px] flex-col items-center justify-between gap-2 px-6 py-5 text-[12px] text-neu-muted sm:flex-row">
          <span className="flex items-center gap-2 font-semibold text-neu-ink">
            <Logo size={22} showText={false} href={null} />
            বিশ্বাস এগ্রো · Farm to Family
          </span>
          <span>© {new Date().getFullYear()} {t("বিশ্বাস এগ্রো", "Bishwas Agro")}</span>
        </div>
      </footer>
    </div>
  );
}

/* ── small presentational pieces ───────────────────────────────────────── */

function CardHeader({
  n,
  title,
  sub,
  action,
}: {
  n: string;
  title: string;
  sub: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-neu-line/60 px-5 py-4 sm:px-6">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-neu-accent/12 text-[12px] font-extrabold text-neu-accent-strong">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] font-bold leading-tight text-neu-ink">{title}</h2>
        <p className="text-[12px] text-neu-muted">{sub}</p>
      </div>
      {action}
    </div>
  );
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="mt-1 text-[11.5px] font-medium text-[#c0392b]">{msg}</p>;
}

/** "১৫ ডিসেম্বর" — the year only when it is not this one. */
function formatShortDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat("bn-BD", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(d);
}

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-neu-muted">{label}</dt>
      <dd className={`font-semibold ${accent ? "text-neu-accent-strong" : "text-neu-ink"}`}>{value}</dd>
    </div>
  );
}


function CheckoutSkeleton() {
  return (
    <div className="container-x py-16">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="skeleton h-8 w-48" />
        <div className="skeleton h-64 rounded-3xl" />
        <div className="skeleton h-64 rounded-3xl" />
      </div>
    </div>
  );
}
