"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { CalendarClock, CheckCircle2, Clock, CreditCard, Leaf, Minus, Plus, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { money, toBn } from "@/lib/format";
import {
  PREORDER_SLOTS,
  formatDateWithDay,
  formatShortDate,
  preorderMaxDate,
  preorderMinDate,
  quickPreorderDates,
  slotLabel,
  weekdayLabel,
} from "@/lib/preorder-helpers";
import type { PreOrderSlot, Product, PublicPaymentMethod } from "@/lib/types";

export type PreOrderCustomerDefaults = {
  name?: string;
  phone?: string;
  email?: string;
};

const METHOD_COLORS: Record<string, string> = {
  bkash: "#E2136E",
  nagad: "#ED1C24",
  rocket: "#8C3494",
  upay: "#0066B2",
  bank: "#57534E",
  cod: "#C2410C",
};

const FALLBACK_COD_METHOD: PublicPaymentMethod = {
  id: "fallback-cod",
  code: "cod",
  name_bn: "ক্যাশ অন ডেলিভারি",
  name_en: "Cash on Delivery",
  kind: "cod",
  logo_url: null,
  account_type: null,
  account_number: null,
  account_name: null,
  bank_name: null,
  branch_name: null,
  instruction_bn: null,
  min_amount: 0,
  max_amount: null,
  requires_trx: false,
  requires_sender: false,
  show_on_checkout: true,
};

export function PreOrderModal({
  product,
  initialQty = 1,
  initialCustomer,
  paymentMethods,
  onClose,
}: {
  product: Product;
  initialQty?: number;
  initialCustomer?: PreOrderCustomerDefaults;
  paymentMethods?: PublicPaymentMethod[];
  onClose: () => void;
}) {
  const { t, isBn } = useLocale();
  const toast = useToast();

  const methods = useMemo(
    () => (paymentMethods && paymentMethods.length > 0 ? paymentMethods : [FALLBACK_COD_METHOD]),
    [paymentMethods]
  );

  const minDate = useMemo(
    () => preorderMinDate(product.preorder_available_from),
    [product.preorder_available_from]
  );
  const maxDate = useMemo(() => preorderMaxDate(), []);
  const quickDates = useMemo(
    () => quickPreorderDates(product.preorder_available_from),
    [product.preorder_available_from]
  );

  const [qty, setQty] = useState(Math.max(1, initialQty));
  const [preferredDate, setPreferredDate] = useState(minDate);
  const [preferredSlot, setPreferredSlot] = useState<PreOrderSlot>("morning");
  const [paymentMethod, setPaymentMethod] = useState(methods[0]?.code ?? "cod");
  const [customerName, setCustomerName] = useState(initialCustomer?.name ?? "");
  const [phone, setPhone] = useState(initialCustomer?.phone ?? "");
  const [email, setEmail] = useState(initialCustomer?.email ?? "");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<{
    preorder_no: string;
    preferred_date: string;
    preferred_day: string;
    preferred_slot: string;
    quantity: number;
    total: number;
    payment_method?: string;
    payment_method_name_bn?: string;
  } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const total = Number((Number(product.price) * qty).toFixed(2));
  const selectedDayLabel = weekdayLabel(preferredDate, isBn);
  const selectedMethod = methods.find((m) => m.code === paymentMethod) ?? methods[0];
  const isOnlinePayment = selectedMethod?.kind !== "cod";

  function methodDisabledReason(m: PublicPaymentMethod): string | null {
    if (m.min_amount != null && total < Number(m.min_amount)) {
      return t(`সর্বনিম্ন ${money(Number(m.min_amount), true)}`, `Min ${money(Number(m.min_amount), false)}`);
    }
    if (m.max_amount != null && total > Number(m.max_amount)) {
      return t(`সর্বোচ্চ ${money(Number(m.max_amount), true)}`, `Max ${money(Number(m.max_amount), false)}`);
    }
    return null;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (selectedMethod) {
      const reason = methodDisabledReason(selectedMethod);
      if (reason) {
        setErrorMsg(reason);
        return;
      }
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/pre-orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          product_id: product.id,
          quantity: qty,
          preferred_date: preferredDate,
          preferred_slot: preferredSlot,
          payment_method: selectedMethod?.code ?? "cod",
          customer_name: customerName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          note: note.trim(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        const msg = json?.message || t("প্রি-অর্ডার করা যায়নি, আবার চেষ্টা করুন।", "Could not submit pre-order.");
        setErrorMsg(msg);
        toast.error(t("প্রি-অর্ডার ব্যর্থ", "Pre-order failed"), msg);
        return;
      }

      const row = json.data?.pre_order;
      const paymentUrl = json.data?.payment_url as string | null | undefined;
      if (paymentUrl) {
        toast.success(
          t("পেমেন্ট পেজে নিয়ে যাওয়া হচ্ছে…", "Redirecting to payment…"),
          `${row?.preorder_no ?? ""}`
        );
        window.location.assign(paymentUrl);
        return;
      }

      setCreatedOrder({
        ...row,
        payment_method_name_bn: json.data?.payment_method_name_bn ?? selectedMethod?.name_bn,
      });
      toast.success(
        t("প্রি-অর্ডার সম্পন্ন!", "Pre-order placed!"),
        `${row?.preorder_no ?? ""}`
      );
    } catch {
      setErrorMsg(t("নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন।", "Network error — please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-[#1c1917]/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preorder-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-neu-line bg-neu-surface p-5 text-neu-ink shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-neu-line/70 pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#fceee6] text-[#c2410c]">
              <CalendarClock className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 id="preorder-modal-title" className="text-[16px] font-bold">
                {t("প্রি-অর্ডার করুন", "Pre-Order Product")}
              </h2>
              <p className="text-[11.5px] text-neu-muted">
                {t("পছন্দের তারিখ ও দিন নির্বাচন করে বুক করুন", "Pick your preferred delivery date & day")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("বন্ধ করুন", "Close")}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-neu-line text-neu-muted transition hover:border-[#c2410c] hover:text-[#c2410c]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        {createdOrder ? (
          <div className="py-6 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#fceee6] text-[#c2410c]">
              <CheckCircle2 className="h-7 w-7" aria-hidden />
            </span>
            <h3 className="mt-3 text-[18px] font-bold text-neu-ink">
              {t("প্রি-অর্ডার গ্রহণ করা হয়েছে!", "Pre-order received!")}
            </h3>
            <p className="mt-1 text-[13px] text-neu-muted">
              {t("আপনার প্রি-অর্ডার নম্বর:", "Your pre-order number:")}{" "}
              <strong className="font-mono text-[#c2410c]">{createdOrder.preorder_no}</strong>
            </p>
            <div className="mt-4 space-y-1.5 rounded-2xl border border-neu-line bg-neu-sunken/70 p-4 text-left text-[12.5px]">
              <p className="flex justify-between gap-3">
                <span className="text-neu-muted">{t("পণ্য", "Product")}</span>
                <span className="font-semibold">{t(product.name_bn, product.name_en)} × {isBn ? toBn(createdOrder.quantity) : createdOrder.quantity}</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-neu-muted">{t("ডেলিভারি দিন", "Delivery day")}</span>
                <span className="font-semibold text-[#c2410c]">
                  {formatDateWithDay(createdOrder.preferred_date, isBn)}
                </span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-neu-muted">{t("সময়", "Time slot")}</span>
                <span className="font-medium">{slotLabel(createdOrder.preferred_slot, isBn)}</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-neu-muted">{t("পেমেন্ট মাধ্যম", "Payment method")}</span>
                <span className="font-medium">
                  {createdOrder.payment_method_name_bn ?? t("ক্যাশ অন ডেলিভারি", "Cash on Delivery")}
                </span>
              </p>
              <p className="flex justify-between gap-3 border-t border-neu-line/70 pt-2">
                <span className="text-neu-muted">{t("মোট মূল্য", "Estimated total")}</span>
                <span className="font-bold text-neu-ink">{money(createdOrder.total, isBn)}</span>
              </p>
            </div>
            <p className="mt-3 text-[11.5px] text-neu-muted">
              {t(
                "আমাদের টিম শীঘ্রই ফোনে নিশ্চিত করবে। ডেলিভারির সময় পেমেন্ট করতে পারবেন।",
                "Our team will confirm by phone shortly. You can pay upon delivery."
              )}
            </p>
            <button type="button" onClick={onClose} className="btn-primary mt-5 w-full">
              {t("ঠিক আছে, বন্ধ করুন", "Done")}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            {/* Product summary */}
            <div className="flex items-center gap-3 rounded-2xl border border-neu-line bg-neu-sunken/60 p-3">
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-neu-surface">
                {product.image ? (
                  <Image src={product.image} alt={product.name_bn} fill sizes="56px" className="object-cover" />
                ) : (
                  <span className="grid h-full place-items-center text-neu-accent/70">
                    <Leaf className="h-5 w-5" aria-hidden />
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-bold">{t(product.name_bn, product.name_en)}</p>
                <p className="text-[12px] text-[#c2410c] font-semibold">
                  {money(product.price, isBn)} / {product.unit}
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-full border border-neu-line bg-neu-surface p-0.5">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="grid h-7 w-7 place-items-center rounded-full text-neu-ink hover:bg-neu-sunken"
                  aria-label={t("কমান", "Decrease")}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden />
                </button>
                <span className="min-w-6 text-center text-[13px] font-bold">
                  {isBn ? toBn(qty) : qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(999, q + 1))}
                  className="grid h-7 w-7 place-items-center rounded-full text-neu-ink hover:bg-neu-sunken"
                  aria-label={t("বাড়ান", "Increase")}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </div>

            {/* Preferred date & weekday quick chips */}
            <div>
              <span className="label">{t("কত তারিখ বা কোন দিন নিবেন? *", "Which date / day do you want delivery? *")}</span>
              <div className="flex flex-wrap gap-1.5">
                {quickDates.map((item) => {
                  const active = preferredDate === item.date;
                  return (
                    <button
                      key={item.date}
                      type="button"
                      onClick={() => setPreferredDate(item.date)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                        active
                          ? "border-[#c2410c] bg-[#c2410c] text-white"
                          : "border-neu-line bg-neu-surface text-neu-ink hover:border-[#c2410c]/60"
                      }`}
                    >
                      {formatShortDate(item.date, isBn)} · {weekdayLabel(item.date, isBn)}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                <input
                  type="date"
                  required
                  min={minDate}
                  max={maxDate}
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="input"
                />
                <div className="flex items-center gap-2 rounded-xl border border-[#c2410c]/30 bg-[#fceee6]/60 px-3 py-2 text-[12px] font-semibold text-[#9a3412]">
                  <CalendarClock className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="truncate">
                    {selectedDayLabel ? formatDateWithDay(preferredDate, isBn) : preferredDate}
                  </span>
                </div>
              </div>
              {product.preorder_available_from ? (
                <p className="mt-1 text-[11px] text-neu-muted">
                  {t(
                    `এই পণ্যটি ${formatShortDate(product.preorder_available_from, true)} তারিখ থেকে পাওয়া যাবে।`,
                    `Available from ${formatShortDate(product.preorder_available_from, false)}.`
                  )}
                </p>
              ) : null}
            </div>

            {/* Preferred time slot */}
            <div>
              <span className="label flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-[#c2410c]" aria-hidden />
                {t("পছন্দের সময়", "Preferred time")}
              </span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {PREORDER_SLOTS.map((slot) => (
                  <button
                    key={slot.value}
                    type="button"
                    onClick={() => setPreferredSlot(slot.value)}
                    className={`rounded-xl border px-2 py-2 text-[11px] font-semibold transition ${
                      preferredSlot === slot.value
                        ? "border-[#c2410c] bg-[#fceee6] text-[#9a3412]"
                        : "border-neu-line bg-neu-surface text-neu-muted hover:border-[#c2410c]/40"
                    }`}
                  >
                    {isBn ? slot.bn : slot.en}
                  </button>
                ))}
              </div>
            </div>

            {/* Customer contact & address */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="label">{t("আপনার নাম *", "Your name *")}</span>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="input"
                  placeholder={t("যেমন: করিম আহমেদ", "e.g. Karim Ahmed")}
                />
              </label>
              <label>
                <span className="label">{t("মোবাইল নম্বর *", "Phone number *")}</span>
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="input"
                  placeholder="01XXXXXXXXX"
                />
              </label>
            </div>

            <label className="block">
              <span className="label">{t("ডেলিভারি ঠিকানা *", "Delivery address *")}</span>
              <textarea
                required
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="input resize-none"
                placeholder={t("বাসা, রোড, এলাকা ও জেলা", "House, road, area & district")}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="label">{t("ইমেইল (ঐচ্ছিক)", "Email (optional)")}</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input"
                  placeholder="you@example.com"
                />
              </label>
              <label>
                <span className="label">{t("নোট (ঐচ্ছিক)", "Note (optional)")}</span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="input"
                  placeholder={t("বিশেষ নির্দেশনা…", "Special instructions…")}
                />
              </label>
            </div>

            {/* Payment method selector */}
            <div>
              <span className="label flex items-center gap-1">
                <CreditCard className="h-3.5 w-3.5 text-[#c2410c]" aria-hidden />
                {t("পেমেন্ট মাধ্যম নির্বাচন করুন *", "Select payment method *")}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {methods.map((m) => {
                  const active = selectedMethod?.code === m.code;
                  const disabledReason = methodDisabledReason(m);
                  const isDisabled = Boolean(disabledReason);
                  return (
                    <button
                      key={m.code}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => setPaymentMethod(m.code)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? "border-[#c2410c] bg-[#fceee6]/70 ring-1 ring-[#c2410c]/30"
                          : "border-neu-line bg-neu-surface hover:border-[#c2410c]/40"
                      } ${isDisabled ? "cursor-not-allowed opacity-50" : ""}`}
                    >
                      <span
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[10px] font-extrabold text-white"
                        style={{ backgroundColor: METHOD_COLORS[m.code] || "#57534E" }}
                        aria-hidden
                      >
                        {(m.name_en || m.code).slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-bold text-neu-ink">
                          {isBn ? m.name_bn : m.name_en}
                        </span>
                        <span className="block truncate text-[10px] text-neu-muted">
                          {disabledReason
                            ? disabledReason
                            : m.kind === "cod"
                              ? t("পণ্য হাতে পেয়ে টাকা দিন", "Pay on delivery")
                              : m.kind === "bank"
                                ? t("ব্যাংক ট্রান্সফার", "Bank transfer")
                                : t("মোবাইল পেমেন্ট (TrxID)", "Mobile pay (TrxID)")}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {isOnlinePayment && selectedMethod ? (
                <p className="mt-1.5 text-[11px] text-[#9a3412]">
                  {t(
                    `পরবর্তী ধাপে ${selectedMethod.name_bn}-এ পেমেন্ট ও TrxID জমা দিতে পারবেন।`,
                    `Next step lets you pay via ${selectedMethod.name_en} and submit your TrxID.`
                  )}
                </p>
              ) : null}
            </div>

            {errorMsg ? (
              <p className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
                {errorMsg}
              </p>
            ) : null}

            <div className="flex items-center justify-between gap-3 border-t border-neu-line/70 pt-3">
              <div>
                <p className="text-[11px] text-neu-muted">{t("আনুমানিক মোট", "Estimated total")}</p>
                <p className="text-[18px] font-extrabold text-[#c2410c]">{money(total, isBn)}</p>
              </div>
              <button type="submit" disabled={submitting} className="btn-primary min-w-[165px]">
                {submitting
                  ? t("পাঠানো হচ্ছে…", "Submitting…")
                  : isOnlinePayment
                    ? t("প্রি-অর্ডার ও পেমেন্ট করুন", "Pre-Order & Pay")
                    : t("প্রি-অর্ডার নিশ্চিত করুন", "Confirm Pre-Order")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
