import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Package, ShoppingCart, TrendingUp, Users } from "lucide-react";
import { db } from "@/lib/db";
import { getProducts } from "@/lib/data";
import { formatDateTimeBn, money, toBn } from "@/lib/format";
import { computeOrderMoney } from "@/lib/order-money";
import type { Order } from "@/lib/types";
import { adminHref } from "@/lib/paths";
import { BiText } from "@/components/i18n/bi-text";
import { LiveVisitorsPanel } from "@/components/admin/live-visitors-panel";

export const dynamic = "force-dynamic";

const statusTone: Record<string, string> = {
  received: "bg-white/[0.07] text-sand-100/70",
  packing: "bg-amber-500/15 text-amber-300",
  shipped: "bg-sky-500/15 text-sky-300",
  delivered: "bg-leaf-600/20 text-leaf-700",
  cancelled: "bg-red-500/15 text-red-300",
};

async function loadStats() {
  const client = db();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 7);

  type MoneyRow = {
    subtotal?: number | null;
    delivery_charge?: number | null;
    discount?: number | null;
    wallet_used?: number | null;
    total: number;
    status: string;
    payment_status?: string | null;
    payment_method?: string | null;
  };

  const [todayOrders, weekOrders, allOrders, customers, lowStock] = await Promise.all([
    client.from("orders").select("id, subtotal, delivery_charge, discount, wallet_used, total, status, payment_status, payment_method").gte("created_at", todayStart.toISOString()),
    client.from("orders").select("id, subtotal, delivery_charge, discount, wallet_used, total, status, created_at, payment_status, payment_method").gte("created_at", weekStart.toISOString()),
    client.from("orders").select("id, subtotal, delivery_charge, discount, wallet_used, total, status, payment_status, payment_method").limit(1000),
    client.from("profiles").select("id", { count: "exact", head: true }).eq("role", "customer"),
    client
      .from("products")
      .select("id, name_bn, stock, unit, slug")
      .eq("is_active", true)
      .lte("stock", 10)
      .order("stock", { ascending: true })
      .limit(8),
  ]);

  const todayList = (todayOrders.data ?? []) as MoneyRow[];
  const weekList = (weekOrders.data ?? []) as MoneyRow[];
  const allList = (allOrders.data ?? []) as MoneyRow[];

  const sum = (rows: MoneyRow[]) =>
    rows
      .filter((r) => r.status !== "cancelled")
      .reduce((s, r) => s + computeOrderMoney(r).netPayable, 0);

  return {
    todayCount: todayList.length,
    todaySales: sum(todayList),
    weekSales: sum(weekList),
    totalSales: sum(allList),
    totalOrders: allList.length,
    pending: allList.filter((o) => o.status === "received" || o.status === "packing").length,
    customers: customers.count ?? 0,
    lowStock: (lowStock.data ?? []) as { id: string; name_bn: string; stock: number; unit: string; slug: string }[],
  };
}

export default async function AdminDashboard() {
  let stats: Awaited<ReturnType<typeof loadStats>> | null = null;
  let recent: Order[] = [];
  let dbError: string | null = null;

  try {
    stats = await loadStats();
    const { data } = await db()
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(8);
    recent = (data ?? []) as unknown as Order[];
  } catch (error) {
    dbError = (error as Error).message;
  }

  // Fall back to the static catalogue so the dashboard is never blank offline
  const fallbackProducts = await getProducts({}).catch(() => []);
  const lowStock = stats?.lowStock?.length
    ? stats.lowStock
    : fallbackProducts.filter((p) => p.stock <= 10).slice(0, 8).map((p) => ({
        id: p.id,
        name_bn: p.name_bn,
        stock: p.stock,
        unit: p.unit,
        slug: p.slug,
      }));

  const cards = [
    {
      labelBn: "আজকের বিক্রয়",
      labelEn: "Today's Sales",
      value: money(stats?.todaySales ?? 0, true),
      subBn: `${toBn(stats?.todayCount ?? 0)}টি অর্ডার`,
      subEn: `${stats?.todayCount ?? 0} orders`,
      Icon: TrendingUp,
      href: adminHref("orders"),
    },
    {
      labelBn: "এই সপ্তাহে",
      labelEn: "This Week",
      value: money(stats?.weekSales ?? 0, true),
      subBn: "গত ৭ দিন",
      subEn: "Last 7 days",
      Icon: ShoppingCart,
      href: adminHref("reports"),
    },
    {
      labelBn: "মোট অর্ডার",
      labelEn: "Total Orders",
      value: toBn(stats?.totalOrders ?? 0),
      subBn: `${toBn(stats?.pending ?? 0)}টি প্রসেসিং-এ`,
      subEn: `${stats?.pending ?? 0} in processing`,
      Icon: Package,
      href: adminHref("orders"),
    },
    {
      labelBn: "কাস্টমার",
      labelEn: "Customers",
      value: toBn(stats?.customers ?? 0),
      subBn: "নিবন্ধিত গ্রাহক",
      subEn: "Registered customers",
      Icon: Users,
      href: adminHref("customers"),
    },
  ];

  return (
    <div className="space-y-5">
      {dbError ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-[12px] leading-relaxed text-amber-800">
          <AlertTriangle className="mr-1.5 inline h-5 w-5 shrink-0 align-text-bottom" strokeWidth={1.75} aria-hidden /><BiText bn="ডেটাবেস সংযোগ পাওয়া যায়নি — ক্যাটালগ ডেটা দিয়ে ড্যাশবোর্ড দেখানো হচ্ছে।" en="Database unreachable — showing fallback catalog data." />
          <br />
          <span className="font-mono text-[10.5px] opacity-70">{dbError}</span>
        </div>
      ) : null}

      <div>
        <h1 className="text-xl font-bold sm:text-2xl"><BiText bn="ড্যাশবোর্ড" en="Dashboard" /></h1>
        <p className="mt-0.5 text-[12px] text-sand-100/60">
          <BiText bn="আজকের ব্যবসার সারসংক্ষেপ" en="Today's business snapshot" />
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ labelBn, labelEn, value, subBn, subEn, Icon, href }) => (
          <Link key={labelEn} href={href} className="card card-hover p-4">
            <div className="flex items-start justify-between">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-leaf-600/15 text-leaf-700">
                <Icon className="h-4 w-4" />
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-sand-100/40" />
            </div>
            <p className="mt-2.5 text-lg font-bold leading-tight">{value}</p>
            <p className="text-[11px] text-sand-100/70"><BiText bn={labelBn} en={labelEn} /></p>
            <p className="mt-0.5 text-[10px] text-sand-100/50"><BiText bn={subBn} en={subEn} /></p>
          </Link>
        ))}
      </div>

      <LiveVisitorsPanel compact />

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        {/* recent orders */}
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-neu-line/50 px-4 py-3">
            <h2 className="text-[13.5px] font-bold"><BiText bn="সাম্প্রতিক অর্ডার" en="Recent Orders" /></h2>
            <Link href={adminHref("orders")} className="text-[11.5px] font-semibold text-leaf-700">
              <BiText bn="সব দেখুন →" en="View all →" />
            </Link>
          </div>

          {recent.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-black/[0.02] text-[10.5px] uppercase tracking-wider text-sand-100/60">
                  <tr>
                    <th className="px-4 py-2 font-medium"><BiText bn="অর্ডার" en="Order" /></th>
                    <th className="px-2 py-2 font-medium"><BiText bn="কাস্টমার" en="Customer" /></th>
                    <th className="px-2 py-2 font-medium"><BiText bn="স্টেটাস" en="Status" /></th>
                    <th className="px-4 py-2 text-right font-medium"><BiText bn="মোট" en="Total" /></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neu-line/40">
                  {recent.map((o) => {
                    const om = computeOrderMoney(o);
                    return (
                      <tr key={o.id} className="hover:bg-black/[0.02]">
                        <td className="px-4 py-2.5">
                          <Link href={adminHref(`orders?q=${o.order_no}`)} className="font-mono text-[11px] font-semibold text-leaf-700">
                            {o.order_no}
                          </Link>
                          <p className="text-[9.5px] text-sand-100/50">{formatDateTimeBn(o.created_at)}</p>
                        </td>
                        <td className="px-2 py-2.5">
                          <p className="truncate">{o.customer_name}</p>
                          <p className="text-[9.5px] text-sand-100/50">{o.phone}</p>
                        </td>
                        <td className="px-2 py-2.5">
                          <span className={`badge ${statusTone[o.status] ?? statusTone.received} !text-[9px]`}>
                            <BiText
                              bn={o.status === "received" ? "গৃহীত" : o.status === "packing" ? "প্যাকিং" : o.status === "shipped" ? "পথে" : o.status === "delivered" ? "সম্পন্ন" : "বাতিল"}
                              en={o.status === "received" ? "Received" : o.status === "packing" ? "Packing" : o.status === "shipped" ? "Shipped" : o.status === "delivered" ? "Delivered" : "Cancelled"}
                            />
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          <p>{money(om.netPayable, true)}</p>
                          {om.hasAnyReduction ? (
                            <p className="text-[9.5px] font-normal text-sand-100/45">
                              মোট {money(om.grossBeforeDiscount, true)}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-4 py-10 text-center text-[12px] text-sand-100/60">
              <BiText bn="এখনো কোনো অর্ডার নেই" en="No orders yet" />
            </p>
          )}
        </section>

        {/* low stock */}
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-neu-line/50 px-4 py-3">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-bold">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              <BiText bn="কম স্টক" en="Low Stock" />
            </h2>
            <Link href={adminHref("products")} className="text-[11.5px] font-semibold text-leaf-700">
              <BiText bn="ম্যানেজ →" en="Manage →" />
            </Link>
          </div>

          {lowStock.length ? (
            <ul className="divide-y divide-neu-line/40">
              {lowStock.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[12px]">{p.name_bn}</p>
                    <p className="text-[9.5px] text-sand-100/50">{p.unit}</p>
                  </div>
                  <span
                    className={`badge shrink-0 !text-[9.5px] ${
                      p.stock <= 0 ? "bg-red-500/15 text-red-700" : "bg-amber-500/15 text-amber-800"
                    }`}
                  >
                    <BiText
                      bn={p.stock <= 0 ? "শেষ" : `${toBn(p.stock)} বাকি`}
                      en={p.stock <= 0 ? "Out" : `${p.stock} left`}
                    />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-10 text-center text-[12px] text-sand-100/60">
              <BiText bn="সব পণ্যের স্টক ঠিক আছে ✓" en="All products are in stock ✓" />
            </p>
          )}
        </section>
      </div>

      <div className="grid gap-2 sm:grid-cols-4">
        {[
          { href: adminHref("products"), bn: "নতুন পণ্য যোগ করুন", en: "Add New Product" },
          { href: adminHref("orders"), bn: "অর্ডার প্রসেস করুন", en: "Process Orders" },
          { href: adminHref("coupons"), bn: "কুপন তৈরি করুন", en: "Create Coupon" },
          { href: adminHref("reports"), bn: "CSV রিপোর্ট", en: "CSV Reports" },
        ].map((a) => (
          <Link key={a.href} href={a.href} className="btn-ghost btn-sm justify-center">
            <BiText bn={a.bn} en={a.en} />
          </Link>
        ))}
      </div>
    </div>
  );
}
