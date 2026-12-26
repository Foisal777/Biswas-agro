import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FileText, Printer, QrCode } from "lucide-react";
import { currentUser } from "@/lib/api";
import { db } from "@/lib/db";
import { buildLabel } from "@/lib/parcels";
import { qrSvg, scanUrlFor } from "@/lib/qr";
import { site } from "@/lib/site";
import { defaultStoreSettings, getStoreSettings } from "@/lib/site-settings";
import { formatDateBn, money, paymentLabelBn, toBn } from "@/lib/format";
import { computeOrderMoney, netPayableHeadingBn } from "@/lib/order-money";
import { orderStatusLabelBn } from "@/lib/sellers";
import { ReceiptSheet, type ReceiptMoney, type ReceiptSheetData } from "@/components/receipt/receipt-sheet";
import { PrintButton } from "@/components/admin/print-button";
import { ADMIN_BASE, ADMIN_LOGIN_PATH } from "@/lib/paths";

export const dynamic = "force-dynamic";

export const metadata = { title: "অর্ডার ইনভয়েস ও লেবেল", robots: { index: false } };

/** BA-261218-0001 → INV-261218-0001: a document number the customer can quote
    that is never confused with the order number printed right beside it. */
function invoiceNo(orderNo: string): string {
  return orderNo.replace(/^BA-/i, "INV-");
}

/**
 * The admin's print center for one order — supports two explicit modes via
 * `?mode=invoice` (default: full invoice / cash memo) and `?mode=label`
 * (dedicated shipping label + QR for rider & parcel box).
 *
 * Always reads live order money columns and runs `computeOrderMoney()` so
 * gross total, coupon discount, wallet deduction, net payable, and paid/due
 * status never drift from checkout or payment.
 */
export default async function LabelPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderNo: string }>;
  searchParams?: Promise<{ mode?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect(ADMIN_LOGIN_PATH);
  if (user.role !== "admin") redirect("/");

  const { orderNo } = await params;
  const sp = searchParams ? await searchParams : {};
  const mode: "invoice" | "label" = sp.mode === "label" ? "label" : "invoice";

  const result = await buildLabel(orderNo).catch(() => null);
  if (!result) notFound();

  const { parcel, token } = result;

  // Always read live order row so invoices/labels reflect current order figures
  const { data: liveOrder } = await db()
    .from("orders")
    .select("subtotal, delivery_charge, discount, wallet_used, total, coupon_code, payment_method, payment_status, status")
    .eq("order_no", parcel.order_no)
    .maybeSingle();

  const store = await getStoreSettings().catch(() => defaultStoreSettings);
  const scanUrl = scanUrlFor(`/p/${token}`);
  const svg = await qrSvg(scanUrl);

  const m = computeOrderMoney({
    subtotal: liveOrder?.subtotal ?? parcel.subtotal,
    delivery_charge: liveOrder?.delivery_charge ?? parcel.delivery_charge,
    discount: liveOrder?.discount ?? parcel.discount,
    wallet_used: liveOrder?.wallet_used ?? parcel.wallet_used,
    total: liveOrder?.total ?? parcel.total,
    coupon_code: liveOrder?.coupon_code ?? parcel.coupon_code,
    payment_status: liveOrder?.payment_status ?? parcel.payment_status,
    payment_method: liveOrder?.payment_method ?? parcel.payment_method,
  });

  const vendorNames = parcel.sources;
  const vendor =
    vendorNames.length === 0
      ? null
      : vendorNames.length === 1
        ? { name: vendorNames[0], detail: `${toBn(1)} ভেন্ডর · পণ্য ${toBn(parcel.item_count)}টি আইটেম` }
        : {
            name: `${toBn(vendorNames.length)} জন ভেন্ডরের অর্ডার`,
            detail: vendorNames.join(", "),
          };

  const moneyRows: ReceiptMoney[] = [
    { label: "পণ্যের মূল্য (সাবটোটাল)", value: money(m.subtotal) },
    {
      label: "ডেলিভারি চার্জ",
      value: m.delivery === 0 ? "ফ্রি" : money(m.delivery),
      tone: m.delivery === 0 ? "positive" : "default",
    },
    {
      label: "ছাড়ের আগে মোট মূল্য",
      value: money(m.grossBeforeDiscount),
      tone: "gross",
      divider: true,
    },
  ];

  if (m.hasDiscount) {
    moneyRows.push({
      label: `কুপন ছাড়${m.couponCode ? ` (${m.couponCode})` : ""}`,
      value: `− ${money(m.couponDiscount)}`,
      tone: "positive",
    });
  }

  /* The combo-builder tier (5%/8%, capped ৳300) is a real discount the store
     funds — it must be visible on the invoice, not silently folded into the
     total, or the customer cannot check what the builder promised. */
  if (m.hasBundle) {
    moneyRows.push({
      label: `কম্বো ছাড়${m.bundlePercent ? ` (${m.bundlePercent}%)` : ""}`,
      value: `− ${money(m.bundleDiscount)}`,
      tone: "positive",
    });
  }

  if (m.hasWallet) {
    moneyRows.push({
      label: "ওয়ালেট ব্যালেন্স কর্তন",
      value: `− ${money(m.walletUsed)}`,
      tone: "wallet",
    });
  }

  const statusBreakdown = {
    paidLabel: m.isPaid ? "পরিশোধিত" : m.hasWallet ? "পরিশোধিত (ওয়ালেট)" : "পরিশোধিত",
    paidValue: money(m.paidAmount),
    dueLabel: m.isPaid ? "বাকি" : m.isCod ? "ডেলিভারিতে সংগ্রহযোগ্য" : "পরিশোধ বাকি",
    dueValue: m.dueAmount === 0 ? "৳০ (পরিশোধিত)" : money(m.dueAmount),
    isPaid: m.isPaid,
  };

  const paymentSummary = [
    paymentLabelBn[m.paymentMethod] ?? m.paymentMethod,
    m.isPaid ? "পরিশোধিত" : "পেমেন্ট বাকি",
    m.hasDiscount && m.couponCode ? `কুপন ${m.couponCode}` : "",
    m.hasWallet ? `ওয়ালেট কর্তন −${money(m.walletUsed)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const isLabelMode = mode === "label";

  const data: ReceiptSheetData = {
    brand: { nameBn: store.name, nameEn: store.name_en, tagline: site.taglineBn, domain: site.domain },
    vendor,
    headerBadge: isLabelMode ? "শিপিং লেবেল + QR" : "অর্ডার ইনভয়েস / রসিদ",
    meta: isLabelMode
      ? [
          { label: "অর্ডার নম্বর", value: parcel.order_no, mono: true },
          { label: "পার্সেল আইডি", value: invoiceNo(parcel.order_no), mono: true },
          { label: "তারিখ", value: formatDateBn(parcel.created_at) },
          { label: "স্টেটাস", value: orderStatusLabelBn[parcel.status] ?? parcel.status },
          { label: "পেমেন্ট", value: m.isPaid ? "পরিশোধিত" : m.isCod ? "ক্যাশ অন ডেলিভারি" : "বাকি" },
        ]
      : [
          { label: "ইনভয়েস নম্বর", value: invoiceNo(parcel.order_no), mono: true },
          { label: "অর্ডার নম্বর", value: parcel.order_no, mono: true },
          { label: "তারিখ", value: formatDateBn(parcel.created_at) },
          { label: "স্টেটাস", value: orderStatusLabelBn[parcel.status] ?? parcel.status },
          { label: "পেমেন্ট", value: m.isPaid ? "পরিশোধিত" : "বাকি" },
        ],
    customer: {
      name: parcel.customer_name,
      phone: parcel.phone,
      address: `${parcel.address}\n${parcel.upazila}, ${parcel.district}${parcel.division ? `, ${parcel.division}` : ""}`,
      note: parcel.delivery_note,
    },
    lines: parcel.items.map((i) => ({ name: i.name_bn, qty: i.quantity, unit: i.unit, price: i.price })),
    money: moneyRows,
    total: {
      label: isLabelMode
        ? m.isPaid
          ? "কুরিয়ার সংগ্রহ (সম্পূর্ণ পরিশোধিত)"
          : "কুরিয়ার / গ্রাহক থেকে সংগ্রহযোগ্য"
        : netPayableHeadingBn(m),
      value: isLabelMode && m.isPaid ? "৳০ (পরিশোধিত)" : money(m.netPayable),
      sublabel: m.hasAnyReduction
        ? `ছাড়ের আগে মোট ${money(m.grossBeforeDiscount)}${
            m.hasDiscount || m.hasBundle
              ? ` · ছাড় −${money(m.couponDiscount + m.bundleDiscount)}`
              : ""
          }${m.hasWallet ? ` · ওয়ালেট −${money(m.walletUsed)}` : ""}`
        : undefined,
      paid: m.isPaid,
    },
    statusBreakdown,
    riderCollectNote: isLabelMode
      ? m.isPaid
        ? `গ্রাহকের কাছ থেকে কোনো টাকা নেবেন না — সম্পূর্ণ পরিশোধিত (ওয়ালেটসহ)`
        : `কুরিয়ার সংগ্রহ: ${money(m.netPayable)} (ছাড়ের আগে মোট ${money(m.grossBeforeDiscount)}${
            m.hasDiscount || m.hasBundle
              ? `, ছাড় −${money(m.couponDiscount + m.bundleDiscount)}`
              : ""
          }${m.hasWallet ? `, ওয়ালেট −${money(m.walletUsed)}` : ""})`
      : null,
    payment: paymentSummary,
    qr: {
      svg,
      url: scanUrl,
      caption: isLabelMode
        ? "ডেলিভারি স্টাফ বা গ্রাহক QR স্ক্যান করে সম্পূর্ণ অর্ডারের বিবরণ, পণ্য, ছাড়, ওয়ালেট ও পরিশোধের হিসাব দেখতে পারবেন।"
        : "অর্ডারের তথ্য, ভেন্ডর, পণ্যের তালিকা ও পরিশোধের বিবরণ — স্ক্যান করলে যেকোনো ফোনে দেখা যাবে।",
      hint: scanUrl,
    },
    footer: isLabelMode
      ? `শিপিং লেবেলটি পার্সেলের গায়ে লাগিয়ে দিন · ${store.name} · ${store.phone_display}`
      : `এই ইনভয়েসটি পণ্যের বাক্সের ভেতরে/গায়ে লাগিয়ে দিন · ${store.name} · ${store.phone_display}`,
    kind: isLabelMode ? "label" : "order",
  };

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-8 print:max-w-none print:p-0">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={`${ADMIN_BASE}/orders`}
          className="inline-flex items-center gap-1.5 text-[13px] text-sand-100/60 hover:text-mint"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> অর্ডারে ফিরে যান
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`${ADMIN_BASE}/orders/${encodeURIComponent(parcel.order_no)}/label?mode=invoice`}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition ${
              !isLabelMode
                ? "bg-leaf-600 text-white"
                : "border border-white/15 text-sand-100/75 hover:bg-white/[0.06]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" /> ইনভয়েস / রসিদ
          </Link>
          <Link
            href={`${ADMIN_BASE}/orders/${encodeURIComponent(parcel.order_no)}/label?mode=label`}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition ${
              isLabelMode
                ? "bg-leaf-600 text-white"
                : "border border-white/15 text-sand-100/75 hover:bg-white/[0.06]"
            }`}
          >
            <QrCode className="h-3.5 w-3.5" /> শিপিং লেবেল + QR
          </Link>
          <PrintButton />
        </div>
      </div>

      <ReceiptSheet data={data} />

      <p className="mt-4 text-center text-[11.5px] text-sand-100/60 print:hidden">
        <Printer className="mr-1 inline h-4 w-4 shrink-0 align-text-bottom" strokeWidth={1.75} aria-hidden />
        প্রিন্ট করতে Ctrl/Cmd + P · থার্মাল প্রিন্টারে ১০০×১৫০মিমি সিলেক্ট করুন · QR-এর চারপাশের সাদা ফাঁক কেটে ফেলবেন না
      </p>
      <p className="mt-1 break-all text-center text-[10px] text-sand-100/25 print:hidden">{scanUrl}</p>
    </div>
  );
}
