import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";
import { BiText } from "@/components/i18n/bi-text";
import { decodeRouteParam, toBn } from "@/lib/format";
import { getCategories, getProducts, lookupCategoryBySlug, resolveCategoryAlias } from "@/lib/data";
import { ProductBrowser } from "@/components/shop/product-browser";
import { absoluteImageUrl, breadcrumbLd, dynamicAlternates, jsonLdScript } from "@/lib/seo";
import { BackLink } from "@/components/back-link";
import { site } from "@/lib/site";

/* Session-aware components on this page (wishlist, review form) read the
   session cookie per request. In Next 15 an ISR render that touches
   `cookies()` aborts with DYNAMIC_SERVER_USAGE, so any slug outside the
   prerendered set answered 500. Rendering per request is the correct mode. */
export const dynamic = "force-dynamic";

export const revalidate = 120;

export async function generateStaticParams() {
  const categories = await getCategories().catch(() => []);
  return categories.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = decodeRouteParam(rawSlug);
  const found = await lookupCategoryBySlug(slug);
  const category = found.state === "ok" ? found.value : null;
  if (!category) {
    // Alias redirect / real 404 before the loading shell streams.
    if (found.state === "ok") {
      const alias = await resolveCategoryAlias(slug);
      if (alias) permanentRedirect(`/categories/${alias}`);
      notFound();
    }
    return { title: "ক্যাটাগরি" };
  }

  // Empty categories are thin pages: keep them crawlable for users but out
  // of the index until they have products (auto-indexes once stocked).
  const categoryProducts = await getProducts({ categorySlug: category.slug }).catch(() => []);
  const heroBanner = category.banner || category.image;
  const ogImage = absoluteImageUrl(heroBanner);
  return {
    title: category.name_bn,
    description:
      category.description_bn ??
      `${category.name_bn}${category.name_en ? ` (${category.name_en})` : ""} — ${site.nameBn} (${site.nameEn}) থেকে সরাসরি তাজা পণ্য।`,
    keywords: [category.name_bn, category.name_en ?? "", site.nameBn, site.nameEn].filter(Boolean),
    alternates: dynamicAlternates(`/categories/${category.slug}`),
    ...(categoryProducts.length === 0 ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      title: `${category.name_bn} | ${site.nameBn} (${site.nameEn})`,
      description: category.description_bn ?? "",
      images: ogImage ? [{ url: ogImage, alt: category.name_bn }] : undefined,
      url: `/categories/${category.slug}`,
    },
  };
}

export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await params;
  const slug = decodeRouteParam(rawSlug);
  /* An outage must not masquerade as "this category is gone". */
  const found = await lookupCategoryBySlug(slug);
  if (found.state === "error") {
    throw new Error(`category lookup failed for "${slug}" — retry instead of 404`);
  }
  const category = found.value;
  if (!category) {
    /* The hero links use readable English slugs ("vegetables"); the catalogue
       uses its own slugs. A permanent redirect keeps those links working —
       and keeps the search engines pointed at the canonical URL. */
    const alias = await resolveCategoryAlias(slug);
    if (alias) permanentRedirect(`/categories/${alias}`);
    notFound();
  }

  const [products, categories] = await Promise.all([
    getProducts({ categorySlug: slug, excludePreorder: true }),
    getCategories(),
  ]);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${site.url}/categories/${category.slug}#collection`,
        name: category.name_bn,
        alternateName: category.name_en ?? undefined,
        description: category.description_bn ?? undefined,
        url: `${site.url}/categories/${category.slug}`,
        inLanguage: "bn-BD",
        isPartOf: { "@id": `${site.url}/#website` },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: products.length,
          itemListElement: products.slice(0, 20).map((prod, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: prod.name_bn,
            url: `${site.url}/products/${prod.slug}`,
            image: absoluteImageUrl(prod.image),
          })),
        },
      },
      breadcrumbLd([
        { name: "হোম", href: "/" },
        { name: "ক্যাটাগরি", href: "/categories" },
        { name: category.name_bn },
      ]),
    ].map((node) => {
      const { "@context": _c, ...rest } = node as Record<string, unknown> & { "@context"?: string };
      return rest;
    }),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }}
      />

      {/* category hero */}
      <section className="relative overflow-hidden border-b border-white/[0.06]">
        <div className="absolute inset-0 -z-10">
          {category.banner || category.image ? (
            <Image src={(category.banner || category.image)!} alt="" fill sizes="100vw" className="object-cover opacity-25" priority />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-b from-scrim/70 via-scrim/85 to-scrim" />
        </div>

        <div className="container-x py-10 sm:py-14">
          <BackLink fallback="/categories" label="সব ক্যাটাগরিতে ফিরে যান" className="mb-4 !text-white/70 hover:!text-[#7CE3B4]" />
          <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-1 text-[12px] text-white/65">
            <Link href="/" className="hover:text-[#7CE3B4]">
              <BiText bn="হোম" en="Home" />
            </Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/categories" className="hover:text-[#7CE3B4]">
              <BiText bn="ক্যাটাগরি" en="Categories" />
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-white/90">
              <BiText bn={category.name_bn} en={category.name_en} />
            </span>
          </nav>

          <span className="eyebrow mb-3 inline-flex items-center gap-1.5">
            <CategoryIcon icon={category.icon} slug={category.slug} className="h-5 w-5 shrink-0" />
            {category.name_en}
          </span>
          <h1 className="text-[28px] font-bold text-white sm:text-4xl">
            <BiText bn={category.name_bn} en={category.name_en} />
          </h1>
          {category.description_bn ? (
            <p className="mt-2.5 max-w-2xl text-[14px] leading-relaxed text-white/80">
              {category.description_bn}
            </p>
          ) : null}
          <p className="mt-3 text-[12.5px] font-medium text-[#7CE3B4]">
            <BiText
              bn={`${toBn(products.length)}টি পণ্য পাওয়া যাচ্ছে`}
              en={products.length === 1 ? "1 product available" : `${products.length} products available`}
            />
          </p>
        </div>
      </section>

      <div className="container-x py-8">
        <ProductBrowser
          products={products}
          categories={categories}
          initialCategory={slug}
          showCategoryFilter={false}
        />
      </div>
    </>
  );
}
