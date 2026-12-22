import Link from "next/link";
import { redirect } from "next/navigation";
import { Layers, Plus } from "lucide-react";
import { currentUser } from "@/lib/api";
import { DbUnavailable } from "@/components/account/db-unavailable";
import { db, isDbConfigured } from "@/lib/db";
import { SavedCombos } from "@/components/saved-combos";

export const dynamic = "force-dynamic";

export const metadata = { title: "আমার কম্বো", robots: { index: false } };

type ComboLine = {
  productId: string;
  slug?: string;
  name_bn: string;
  unit: string;
  price: number;
  qty: number;
  image?: string | null;
  unavailable?: boolean;
};

export default async function SavedCombosPage() {
  /* No database → do not crash; the panel explains why. */
  if (!isDbConfigured()) return <DbUnavailable />;

  const user = await currentUser().catch(() => null);
  if (!user) redirect("/login?next=/account/combos");

  const { data } = await db()
    .from("custom_combos")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const combos = data ?? [];
  const allProductIds = Array.from(
    new Set(
      combos.flatMap((c) => ((c.items ?? []) as ComboLine[]).map((i) => i.productId).filter(Boolean))
    )
  );

  const liveById = new Map<
    string,
    { id: string; slug: string; name_bn: string; unit: string; price: number; image: string | null; stock: number }
  >();
  if (allProductIds.length) {
    const { data: liveProducts } = await db()
      .from("products")
      .select("id, slug, name_bn, unit, price, image, stock, is_active, approval_status")
      .in("id", allProductIds);
    for (const p of liveProducts ?? []) {
      if (p.is_active !== false && (!p.approval_status || p.approval_status === "approved")) {
        liveById.set(p.id, {
          id: p.id,
          slug: p.slug,
          name_bn: p.name_bn,
          unit: p.unit,
          price: Number(p.price),
          image: p.image,
          stock: Number(p.stock),
        });
      }
    }
  }

  return (
    <div className="container-x max-w-3xl py-8 sm:py-12">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-bold">
            <Layers className="h-5 w-5 text-mint" /> আমার কম্বো
          </h1>
          <p className="mt-1 text-[12.5px] text-sand-100/70">
            সেভ করা কম্বো এক ক্লিকে আবার কার্টে যোগ করুন।
          </p>
        </div>
        <Link href="/combos/build" className="btn-primary btn-sm">
          <Plus className="h-3.5 w-3.5" /> নতুন কম্বো
        </Link>
      </div>

      <SavedCombos
        initial={combos.map((c) => {
          const items = ((c.items ?? []) as ComboLine[]).map((item) => {
            const live = liveById.get(item.productId);
            if (!live) return { ...item, unavailable: true };
            return {
              ...item,
              slug: live.slug,
              name_bn: live.name_bn,
              unit: live.unit,
              price: live.price,
              image: live.image,
              unavailable: false,
            };
          });
          return {
            id: c.id,
            name_bn: c.name_bn,
            item_count: c.item_count,
            price_cached: Number(c.price_cached),
            repeat_interval: c.repeat_interval,
            created_at: c.created_at,
            items,
          };
        })}
      />
    </div>
  );
}
