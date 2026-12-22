import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";

import { StaticProductCard } from "@/components/home/static-product-card";
import { getCategories, getProducts } from "@/lib/data";
import { toBn } from "@/lib/format";
import { toCardProduct } from "@/lib/types";

/**
 * components/home/category-rails.tsx
 *
 * The homepage, category by category: every active category with stock gets its
 * own short shelf (six products) and a "সবগুলো দেখুন" link underneath. The
 * owner's ask — a visitor should meet the catalogue by kind on the home page,
 * not one long undifferentiated grid, and should be one tap from the rest of a
 * category.
 *
 * Server component; it reads the same data layer as /categories/[slug], so the
 * cards, prices and stock badges can never disagree with the category page.
 * A category with no sellable product is skipped rather than shown empty.
 */

const PER_RAIL = 4;

export async function CategoryRails({
  interstitial,
  interstitialAfterSlug,
}: {
  interstitial?: React.ReactNode;
  interstitialAfterSlug?: string;
} = {}) {
  const [categories, products] = await Promise.all([
    getCategories().catch(() => []),
    getProducts({ excludePreorder: true }).catch(() => []),
  ]);

  if (!categories.length || !products.length) return interstitial ?? null;

  const byCategory = new Map<string, typeof products>();
  for (const product of products) {
    const key = product.category_id ?? "";
    if (!key) continue;
    const list = byCategory.get(key) ?? [];
    list.push(product);
    byCategory.set(key, list);
  }

  /* Shallow copy: getProducts() hands back a cached array and sorting it in
     place would reorder every other caller's result. */
  const rails = categories
    .map((category) => ({
      category,
      items: [...(byCategory.get(category.id) ?? [])].sort((a, b) => {
        if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
        return b.rating - a.rating;
      }),
    }))
    .filter((rail) => rail.items.length > 0)
    .slice(0, 8);

  if (!rails.length) return interstitial ?? null;

  const splitSlugIndex = interstitialAfterSlug
    ? rails.findIndex((rail) => rail.category.slug === interstitialAfterSlug)
    : -1;
  const splitAt = interstitial
    ? splitSlugIndex >= 0
      ? splitSlugIndex + 1
      : Math.min(3, rails.length)
    : rails.length;
  const before = rails.slice(0, splitAt);
  const after = rails.slice(splitAt);

  const renderRail = ({ category, items }: (typeof rails)[number]) => (
    <div key={category.id} className="cv-auto">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[15px] font-bold sm:text-[16.5px]">
          <CategoryIcon icon={category.icon} slug={category.slug} className="h-5 w-5 shrink-0 text-leaf-300" />
          {category.name_bn}
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-sand-100/70">
            {toBn(items.length)}টি পণ্য
          </span>
        </h3>
        <Link
          href={`/categories/${category.slug}`}
          className="inline-flex items-center gap-1 text-[12px] font-semibold text-leaf-700 hover:underline"
        >
          আরও পণ্য <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* 2 columns on a phone, 4 on a laptop — balanced rows with lower DOM weight. */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {items.slice(0, PER_RAIL).map((product) => (
          <StaticProductCard key={product.id} product={toCardProduct(product)} />
        ))}
      </div>
    </div>
  );

  return (
    <section className="py-2 sm:py-4" aria-labelledby="home-categories-heading">
      <div className="container-x">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="home-categories-heading" className="text-[20px] font-bold sm:text-[24px]">
              ক্যাটাগরি ধরে বাজার
            </h2>
            <p className="mt-1 text-[12.5px] text-sand-100/70">
              প্রতিটি ক্যাটাগরির সেরা পণ্য — পছন্দেরটা পেলে আরও দেখুন।
            </p>
          </div>
          <Link
            href="/categories"
            className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-leaf-300 hover:underline"
          >
            সব ক্যাটাগরি <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-5 space-y-8">{before.map(renderRail)}</div>
      </div>

      {interstitial ? <div className="my-8 sm:my-10">{interstitial}</div> : null}

      {after.length ? (
        <div className="container-x">
          <div className="space-y-8">{after.map(renderRail)}</div>
        </div>
      ) : null}
    </section>
  );
}
