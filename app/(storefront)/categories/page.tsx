import type { Metadata } from "next";
import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";
import { BiText } from "@/components/i18n/bi-text";
import { getCategories, getProducts } from "@/lib/data";
import { toBn } from "@/lib/format";
import { alternatesFor } from "@/lib/seo";
import { withSeo } from "@/lib/seo-db";

/* Public page: the HTML is the same for every visitor, so build it once and
   let the CDN serve it. Without this, the catalogue reads below (which
   carry their own fetch) made the route dynamic and every visit paid for
   a full server render. */

export const revalidate = 300;

/* Built-in copy is the fallback; the panel's SEO screen can override it per route
   without a deploy (migration 0006). */
export async function generateMetadata(): Promise<Metadata> {
  return withSeo("/categories", {
    title: "ক্যাটাগরি",
    description:
      "তাজা শাকসবজি, ফলমূল, দেশি ডিম, মাংস, মাছ, দুধ, চাল-ডাল-তেল-মসলা, মধু ও কৃষি উপকরণ — সব ক্যাটাগরিতে খামার থেকে সরাসরি পণ্য।",
    alternates: alternatesFor("/categories"),
  });
}

export default function CategoriesPage() {
  /* Same split as /products and /market: the title needs no database read, so
     it is sent now and the category grid streams behind it. */
  return (
    <div className="container-x py-8 sm:py-12">
      <nav aria-label="Breadcrumb" className="mb-4 text-[12px] text-neu-muted">
        <Link href="/" className="hover:text-leaf-700">
          <BiText bn="হোম" en="Home" />
        </Link>
        <span className="mx-1.5">/</span>
        <span className="font-medium text-neu-ink">
          <BiText bn="ক্যাটাগরি" en="Categories" />
        </span>
      </nav>

      <header className="mb-8">
        <h1 className="text-[26px] font-bold text-forest-900 sm:text-4xl">
          <BiText bn="সব ক্যাটাগরি" en="All Categories" />
        </h1>
        <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-neu-muted">
          <BiText
            bn="আমাদের সম্পূর্ণ সংগ্রহ ক্যাটাগরি অনুযায়ী সাজানো। যেটা দরকার, সেটা বেছে নিন।"
            en="Browse our full farm-fresh collection organized by category. Pick what you need."
          />
        </p>
      </header>

      <Suspense fallback={<CategoryGridFallback />}>
        <CategoryGrid />
      </Suspense>
    </div>
  );
}

async function CategoryGrid() {
  const [categories, products] = await Promise.all([getCategories(), getProducts({})]);

  const counts = products.reduce<Record<string, number>>((acc, p) => {
    if (p.category_id) acc[p.category_id] = (acc[p.category_id] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
      {categories.map((c) => {
        const count = counts[c.id] ?? 0;
        const countBn = `${toBn(count)}টি পণ্য`;
        const countEn = count === 1 ? "1 product" : `${count} products`;
        return (
          <Link
            key={c.id}
            href={`/categories/${c.slug}`}
            className="card card-hover group flex flex-col overflow-hidden"
          >
            {/* Keep the photo completely unobstructed — no text sits on top of
                bright vegetable/fruit imagery where contrast breaks down. */}
            <div className="relative aspect-[16/10] w-full overflow-hidden bg-neu-sunken">
              {c.image || c.banner ? (
                <Image
                  src={(c.image || c.banner)!}
                  alt={c.name_bn}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                />
              ) : (
                <div className="grid h-full place-items-center bg-ink-800 text-leaf-300" aria-hidden>
                  <CategoryIcon icon={c.icon} slug={c.slug} className="h-6 w-6" />
                </div>
              )}
              <span
                aria-hidden
                className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-xl bg-white/95 text-leaf-700 shadow-sm ring-1 ring-black/5"
              >
                <CategoryIcon icon={c.icon} slug={c.slug} className="h-5 w-5" />
              </span>
            </div>

            {/* Solid light card body with crisp, high-contrast typography. */}
            <div className="flex flex-1 items-center justify-between gap-3 p-4 sm:p-5">
              <div className="min-w-0 flex-1">
                <p className="loc-bn text-[10.5px] font-semibold uppercase tracking-wider text-leaf-700">
                  {c.name_en}
                </p>
                <h2 className="mt-0.5 text-[17px] font-bold leading-snug text-forest-900 transition-colors group-hover:text-leaf-700">
                  <BiText bn={c.name_bn} en={c.name_en} />
                </h2>
                {c.description_bn ? (
                  <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-neu-muted">
                    {c.description_bn}
                  </p>
                ) : null}
                <p className="mt-1.5 text-[12px] font-medium text-neu-muted">
                  <BiText bn={countBn} en={countEn} />
                </p>
              </div>
              <span
                aria-hidden
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-leaf-700 text-white shadow-sm transition group-hover:bg-leaf-600"
              >
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

/** Six tiles of the same proportions — the swap does not move the footer. */
function CategoryGridFallback() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-3xl">
          <div className="skeleton aspect-[16/10] w-full" />
          <div className="h-24 w-full bg-neu-surface/60" />
        </div>
      ))}
    </div>
  );
}
