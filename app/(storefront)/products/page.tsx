import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { catalogFallbackActive, getCategories, getProducts } from "@/lib/data";
import { isFallbackId } from "@/lib/fallback-catalog";
import { DemoCatalogNotice } from "@/components/demo-catalog-notice";
import { ProductBrowser } from "@/components/shop/product-browser";
import { alternatesFor } from "@/lib/seo";
import { withSeo } from "@/lib/seo-db";

export const revalidate = 60;

/* Built-in copy is the fallback; the panel’s SEO screen can override it per route
   without a deploy (migration 0006). */
export async function generateMetadata(): Promise<Metadata> {
  return withSeo("/products", {
    title: "সব পণ্য",
    description:
      "বিশ্বাস এগ্রোর (Bishwas Agro) সব তাজা ও অর্গানিক পণ্য — শাকসবজি, ফল, ডিম, মাংস, মাছ, দুধ, চাল-ডাল-তেল-মসলা ও মধু। সারা বাংলাদেশে হোম ডেলিভারি।",
    keywords: ["সব পণ্য", "বিশ্বাস এগ্রো", "Bishwas Agro", "অর্গানিক পণ্য", "fresh produce dhaka"],
    alternates: alternatesFor("/products"),
    openGraph: {
      title: "সব পণ্য | বিশ্বাস এগ্রো (Bishwas Agro)",
      description: "খামার থেকে সরাসরি তাজা পণ্য — সারা বাংলাদেশে ডেলিভারি।",
      url: "/products",
    },
  });
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; preorder?: string }>;
}) {
  const params = await searchParams;
  const preorderOnly = params.preorder === "1";

  /* THE HEADING MUST NOT WAIT FOR THE CATALOGUE
     This page used to await both queries before returning anything, so the
     whole route sat behind `(storefront)/loading.tsx` — title, breadcrumb and
     all. Split the same way as the home page: everything that needs no data is
     rendered now, the product grid streams in behind it. `products.length`
     moves into the grid, which is the only place that knows the count. */
  return (
    <div className="container-x py-8 sm:py-12">
      <nav aria-label="ব্রেডক্রাম্ব" className="mb-4 text-[12px] text-sand-100/60">
        <Link href="/" className="hover:text-leaf-200">হোম</Link>
        <span className="mx-1.5">/</span>
        {preorderOnly ? (
          <>
            <Link href="/products" className="hover:text-leaf-200">সব পণ্য</Link>
            <span className="mx-1.5">/</span>
            <span className="text-sand-100/80">প্রি-অর্ডার পণ্য</span>
          </>
        ) : (
          <span className="text-sand-100/80">সব পণ্য</span>
        )}
      </nav>

      <header className="mb-7 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold sm:text-4xl">
            {preorderOnly ? "প্রি-অর্ডার পণ্য" : "সব পণ্য"}
          </h1>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-sand-100/70">
            {preorderOnly
              ? "আগে থেকে বুকিং করে পছন্দের তারিখে সংগ্রহ করুন — শুধু প্রি-অর্ডার পণ্যগুলো এখানে দেখাচ্ছে।"
              : "খামার থেকে সরাসরি সংগ্রহ করা তাজা পণ্য। প্রতিটি পণ্যের সাথে আছে খামারের নাম ও তোলার তারিখ।"}
          </p>
        </div>
        <Link
          href={preorderOnly ? "/products" : "/products?preorder=1"}
          className="btn-ghost btn-sm shrink-0"
        >
          {preorderOnly ? "সাধারণ পণ্য দেখুন →" : "প্রি-অর্ডার পণ্য দেখুন →"}
        </Link>
      </header>

      <Suspense fallback={<ProductGridFallback />}>
        <ProductsBody
          q={params.q ?? ""}
          category={params.category ?? ""}
          preorderOnly={preorderOnly}
        />
      </Suspense>
    </div>
  );
}

/** The grid, streamed. This is the only part that reads the catalogue. */
async function ProductsBody({
  q,
  category,
  preorderOnly,
}: {
  q: string;
  category: string;
  preorderOnly: boolean;
}) {
  const [products, categories] = await Promise.all([
    getProducts(preorderOnly ? { preorderOnly: true } : { excludePreorder: true }),
    getCategories(),
  ]);

  if (!products.length) {
    return (
      <div className="rounded-xl border border-dashed border-neu-line p-10 text-center">
        <p className="text-[14px] text-neu-muted">
          {preorderOnly ? "এই মুহূর্তে কোনো প্রি-অর্ডার পণ্য নেই।" : "এখনো কোনো পণ্য যোগ করা হয়নি।"}
        </p>
        <Link href="/products" className="btn-primary btn-sm mt-4 inline-flex">
          {preorderOnly ? "সব পণ্য দেখুন" : "আবার চেষ্টা করুন"}
        </Link>
      </div>
    );
  }

  return (
    <>
      {catalogFallbackActive() || products.some((p) => isFallbackId(p.id)) ? (
        <div className="-mx-4 mb-5 sm:-mx-6 lg:-mx-8">
          <DemoCatalogNotice />
        </div>
      ) : null}
      <p className="mb-5 text-[13px] text-sand-100/70">{products.length}টি পণ্য</p>
      <ProductBrowser
        products={products}
        categories={categories}
        initialQuery={q}
        initialCategory={category}
        initialPreorderOnly={preorderOnly}
      />
    </>
  );
}

/** Matches the real grid's shape so the swap does not reflow the page. */
function ProductGridFallback() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="rounded-xl border border-neu-line/60 bg-neu-surface p-2.5">
          <div className="skeleton aspect-square w-full rounded-lg" />
          <div className="skeleton mt-3 h-3.5 w-3/4" />
          <div className="skeleton mt-2 h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}
