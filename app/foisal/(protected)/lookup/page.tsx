import { OrderLookup } from "@/components/admin/order-lookup";

export const dynamic = "force-dynamic";

export const metadata = { title: "অর্ডার ও গ্রাহক সার্চ" };

export default async function AdminOrderLookupPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  return <OrderLookup initialQuery={typeof q === "string" ? q : ""} />;
}
