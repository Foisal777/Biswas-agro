import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { BackLink } from "@/components/back-link";
import { decodeRouteParam } from "@/lib/format";
import { getApprovedReviews, getCategories, getProducts, getRelatedProducts, lookupProductBySlug, resolveProductAlias } from "@/lib/data";
import { ProductDetail } from "@/components/shop/product-detail";
import { SupplierCard } from "@/components/shop/supplier-card";
import { ProductLiveBlock } from "@/components/live/product-live-block";
import { RecentlyViewed } from "@/components/shop/recently-viewed";
import { TrackView } from "@/components/shop/track-view";
import { currentUser } from "@/lib/api";
import { getProductSupplier, getSupplierCameras } from "@/lib/supplier";
import { resolvePremiumState } from "@/lib/premium";
import { getWishlistProductIds } from "@/lib/wishlist";
import { ProductGrid } from "@/components/product-card";
import { ReviewFormLazy } from "@/components/shop/review-form-lazy";
import { ReviewList } from "@/components/shop/review-list";
import { getProductReviews, checkVerifiedPurchase } from "@/lib/reviews";
import { SectionHeader, StarRating } from "@/components/ui";
import { site } from "@/lib/site";
import { getDeliverySettings } from "@/lib/site-settings";
import { getPublicMethods } from "@/lib/payment-methods";
import {
  absoluteImageUrl,
  absoluteUrl,
  dynamicAlternates,
  jsonLdScript,
  merchantReturnPolicyLd,
  offerValidFrom,
  productCategoryLd,
  productDescriptionLd,
  productRatingLd,
  shippingDetailsLd,
} from "@/lib/seo";

/* The page reads the session cookie (wishlist + premium state) on every
   request, so it cannot be served from the static shell: in Next 15 a cached
   ISR render that touches `cookies()` aborts with DYNAMIC_SERVER_USAGE and
   answers 500 for every slug outside the prerendered set. */
export const dynamic = "force-dynamic";

export const revalidate = 120;

export async function generateStaticParams() {
  const products = await getProducts({}).catch(() => []);
  return products.slice(0, 40).map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = decodeRouteParam(rawSlug);
  // Metadata must not cache a 404 title because of a hiccup either.
  const found = await lookupProductBySlug(slug);
  const product = found.state === "ok" ? found.value : null;
  if (!product) {
    /* Resolve legacy aliases / 404 HERE, before the storefront loading
       shell streams: a notFound()/permanentRedirect() thrown from the page
       body after streaming starts answers 200 (soft-404 / soft-redirect in
       Search Console). Only on a genuine "no such row" — an outage keeps
       the generic title and the page body throws for retry. */
    if (found.state === "ok") {
      const alias = await resolveProductAlias(slug);
      if (alias) permanentRedirect(`/products/${alias}`);
      notFound();
    }
    return { title: "পণ্য" };
  }

  const title = `${product.name_bn} — ${product.unit}`;
  const rawDescription = product.description_bn?.replace(/\s+/g, " ").trim();
  const description =
    rawDescription && rawDescription.length >= 70
      ? rawDescription.slice(0, 160)
      : `${rawDescription ? `${rawDescription} ` : ""}${product.name_bn}${product.name_en ? ` (${product.name_en})` : ""} কিনুন ${site.nameBn} (${site.nameEn}) থেকে — খামার থেকে সরাসরি তাজা পণ্য, সারা বাংলাদেশে হোম ডেলিভারি ও ক্যাশ অন ডেলিভারি।`.slice(0, 160);

  const ogImage = absoluteImageUrl(product.image);

  return {
    title,
    description,
    keywords: [
      product.name_bn,
      ...(product.name_en ? [product.name_en] : []),
      site.nameBn,
      site.nameEn,
      "bishwasagro",
      ...(product.farm_source_bn ? [product.farm_source_bn] : []),
    ],
    alternates: dynamicAlternates(`/products/${product.slug}`),
    openGraph: {
      title: `${title} | ${site.nameBn}`,
      description,
      images: ogImage ? [{ url: ogImage, alt: product.name_bn }] : undefined,
      url: `/products/${product.slug}`,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ogImage ? [ogImage] : undefined,
    },
  };
}

const REVIEW_SORTS = ["newest", "highest", "lowest"] as const;
type ReviewSortParam = (typeof REVIEW_SORTS)[number];

function normaliseSort(value: string | string[] | undefined): ReviewSortParam {
  const first = Array.isArray(value) ? value[0] : value;
  return (REVIEW_SORTS as readonly string[]).includes(first ?? "")
    ? (first as ReviewSortParam)
    : "newest";
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ rsort?: string | string[] }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = decodeRouteParam(rawSlug);
  const sp = await searchParams;
  const sort = normaliseSort(sp.rsort);
  /* Pre-order deep links are `#preorder` fragments now — see
     ProductDetail. A `?preorder=1` query variant is a crawlable
     duplicate of this page, so middleware 308s it to the clean URL. */

  /* Only a genuine "no such row" may answer 404. A failed read used to look
     identical, so one bad minute at Supabase turned every product link into
     "পণ্য পাওয়া যায়নি" until the serverless instance was recycled. */
  const found = await lookupProductBySlug(slug);
  if (found.state === "error") {
    throw new Error(`product lookup failed for "${slug}" — retry instead of 404`);
  }
  const product = found.value;
  if (!product) {
    /* Legacy/English slugs (milk, sundarban-honey, deshi-ghi, …) permanently
       redirect to the catalogue slug that actually exists — checked against
       the live catalogue, never hard-coded, so the target cannot 404 the
       way the old next.config redirect to khanti-gorur-dudh did when the
       production milk product turned out to be `dudh`. Unknown slugs still
       answer a real 404. (Same pattern as categories/[slug].) */
    const alias = await resolveProductAlias(slug);
    if (alias) permanentRedirect(`/products/${alias}`);
    notFound();
  }

  const [categories, related, reviews, verified, delivery, paymentMethods] = await Promise.all([
    getCategories(),
    getRelatedProducts(product, 4),
    getApprovedReviews(product.id, 5),
    getProductReviews(product.id, { sort: "newest", limit: 5 }).catch(() => []),
    getDeliverySettings(),
    getPublicMethods().catch(() => []),
  ]);

  const category = categories.find((c) => c.id === product.category_id);

  // ── supplier + live footage (section D)
  const [supplier, session] = await Promise.all([
    getProductSupplier(product).catch(() => null),
    currentUser().catch(() => null),
  ]);

  const cameras = supplier?.farmId
    ? await getSupplierCameras(supplier.farmId).catch(() => [])
    : [];

  const premium = session
    ? await resolvePremiumState(session.id, session.role).catch(() => null)
    : null;

  const canWatch = Boolean(premium?.canWatch);

  // wishlist state + verified-buyer review eligibility (guests get empty/false)
  const savedProductIds: string[] = session
    ? await getWishlistProductIds(session.id).catch(() => [])
    : [];
  const reviewAccess = session
    ? await checkVerifiedPurchase(session.id, product.id).catch(() => ({
        eligible: false,
        source: null,
        orderId: null,
        subOrderId: null,
        sellerId: null,
        alreadyReviewed: false,
      }))
    : { eligible: false, source: null, orderId: null, subOrderId: null, sellerId: null, alreadyReviewed: false };

  const productImages = Array.from(
    new Set(
      [product.image, ...(product.images ?? [])]
        .map((src) => absoluteImageUrl(src))
        .filter((url): url is string => Boolean(url))
    )
  );
  const numericPrice = Number(product.price);
  const priceValidUntil = `${new Date().getFullYear() + 1}-12-31`;
  const validFrom = offerValidFrom(product.created_at);

  /* aggregateRating + review are emitted together, and only from real
     published reviews (see productRatingLd): the rollup alone is seeded
     demo data on some rows and 0/0 on others, so trusting it alone
     published phantom star ratings with no review behind them. */
  const ratingLd = productRatingLd({
    rating: Number(product.rating),
    reviewCount: product.review_count,
    reviews: verified.map((r) => ({
      rating: Number(r.rating),
      comment: r.comment,
      authorName: r.reviewer?.full_name,
      datePublished: r.created_at,
      isVerifiedPurchase: r.is_verified_purchase,
    })),
  });

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name_bn,
    alternateName: product.name_en,
    description: productDescriptionLd(product.description_bn, product.name_bn, product.name_en),
    image: productImages.length ? productImages : undefined,
    sku: product.slug,
    // English name only: a Bengali free-text category is flagged by Google
    // Merchant listings as "Invalid value in field 'category'".
    category: productCategoryLd(category),
    brand: { "@type": "Brand", name: site.nameBn },
    offers: {
      "@type": "Offer",
      url: absoluteUrl(`/products/${product.slug}`),
      priceCurrency: "BDT",
      price: numericPrice,
      validFrom,
      priceValidUntil,
      itemCondition: "https://schema.org/NewCondition",
      availability:
        product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      seller: { "@type": "Organization", name: site.nameBn, url: site.url },
      hasMerchantReturnPolicy: merchantReturnPolicyLd(),
      shippingDetails: shippingDetailsLd(numericPrice, delivery),
    },
    ...ratingLd,
  };

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "হোম", item: absoluteUrl("/") },
      { "@type": "ListItem", position: 2, name: "সব পণ্য", item: absoluteUrl("/products") },
      ...(category
        ? [{ "@type": "ListItem", position: 3, name: category.name_bn, item: absoluteUrl(`/categories/${category.slug}`) }]
        : []),
      { "@type": "ListItem", position: category ? 4 : 3, name: product.name_bn },
    ],
  };

  return (
    <>
      {/* jsonLdScript() escapes "<" as \u003c. A bare JSON.stringify made any
          seller-controlled name or description able to close this tag and open
          a <script> of its own — stored XSS on a public product page. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(jsonLd) }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(breadcrumbLd) }}
      />

      <div className="container-x py-6 sm:py-10">
        {/* Phone users have no visible back affordance once the browser's own
            bar scrolls away; the breadcrumb helps but its links are 11 px. */}
        <BackLink fallback="/products" label="সব পণ্যে ফিরে যান" className="mb-4" />
        <nav aria-label="ব্রেডক্রাম্ব" className="mb-5 flex flex-wrap items-center gap-1 text-[12px] text-sand-100/60">
          <Link href="/" className="hover:text-leaf-200">হোম</Link>
          <ChevronRight className="h-3 w-3" />
          <Link href="/products" className="hover:text-leaf-200">সব পণ্য</Link>
          {category ? (
            <>
              <ChevronRight className="h-3 w-3" />
              <Link href={`/categories/${category.slug}`} className="hover:text-leaf-200">{category.name_bn}</Link>
            </>
          ) : null}
          <ChevronRight className="h-3 w-3" />
          <span className="text-sand-100/80">{product.name_bn}</span>
        </nav>

        <ProductDetail
          product={product}
          categoryName={category?.name_bn ?? "পণ্য"}
          initialSaved={savedProductIds.includes(product.id)}
          freeDeliveryOver={delivery.free_over}
          paymentMethods={paymentMethods}
          initialCustomer={
            session
              ? {
                  name: session.name ?? undefined,
                  phone: session.phone ?? undefined,
                  email: session.email ?? undefined,
                }
              : undefined
          }
        />

        {/* ── supplier details + live farm footage */}
        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          {supplier ? <SupplierCard supplier={supplier} /> : null}
          <ProductLiveBlock
            cameras={cameras}
            farmSlug={supplier?.farmSlug ?? null}
            farmName={supplier?.farmNameBn ?? null}
            poster={supplier?.cover ?? supplier?.photo ?? null}
            loggedIn={Boolean(session)}
            canWatch={canWatch}
            reason={premium?.reason ?? "anonymous"}
          />
        </div>

        {/* ── recently viewed (section E) */}
        <RecentlyViewed excludeId={product.id} currentProduct={product} />
        <TrackView
          productId={product.id}
          item={{
            id: product.id,
            slug: product.slug,
            name_bn: product.name_bn,
            name_en: product.name_en,
            price: product.price,
            compare_price: product.compare_price,
            image: product.image,
            unit: product.unit,
            stock: product.stock,
            rating: product.rating,
            review_count: product.review_count,
          }}
        />

        {/* reviews — verified purchases first, legacy testimonials below */}
        <section className="mt-14" aria-labelledby="product-reviews">
          <SectionHeader
            eyebrow="গ্রাহক রিভিউ"
            title={<span id="product-reviews">এই পণ্য নিয়ে গ্রাহকেরা কী বলছেন</span>}
            subtitle={`${product.review_count} জনের ভেরিফাইড রেটিং · গড় ${Number(product.rating).toFixed(1)}/৫`}
          />

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div className="min-w-0">
              <ReviewList
                productId={product.id}
                sort={sort}
                limit={8}
                href={`/products/${product.slug}`}
              />
            </div>

            <div className="space-y-4">
              {!session ? (
                <div className="card p-5 text-center sm:p-6">
                  <h3 className="text-[15px] font-semibold">আপনার মতামত দিন</h3>
                  <p className="mt-1 text-[12.5px] text-sand-100/70">
                    শুধুমাত্র এই পণ্যটি ক্রয় ও গ্রহণ করা গ্রাহকরাই রেটিং ও মতামত দিতে পারবেন — লগইন করুন।
                  </p>
                  <Link
                    href={`/login?next=${encodeURIComponent(`/products/${product.slug}`)}`}
                    className="btn-primary btn-sm mx-auto mt-4"
                  >
                    লগইন করুন
                  </Link>
                </div>
              ) : !reviewAccess.eligible ? (
                <div className="card p-5 text-center sm:p-6">
                  <h3 className="text-[15px] font-semibold">শুধুমাত্র যাচাইকৃত ক্রেতাদের জন্য</h3>
                  <p className="mt-1 text-[12.5px] text-sand-100/70">
                    এই পণ্যটি কিনে ডেলিভারি পাওয়ার পর আপনি এখানে রেটিং ও মতামত দিতে পারবেন।
                  </p>
                  <Link href="/account/orders" className="btn-ghost btn-sm mx-auto mt-4">
                    আমার অর্ডার দেখুন
                  </Link>
                </div>
              ) : reviewAccess.alreadyReviewed ? (
                <div className="card p-5 text-center sm:p-6">
                  <h3 className="text-[15px] font-semibold">ধন্যবাদ! আপনার রিভিউ সংরক্ষিত</h3>
                  <p className="mt-1 text-[12.5px] text-sand-100/70">
                    আপনি ইতিমধ্যে এই পণ্যের রিভিউ দিয়েছেন — &apos;আমার অর্ডার&apos; থেকে সম্পাদনা করতে পারবেন।
                  </p>
                  <Link href="/account/orders" className="btn-ghost btn-sm mx-auto mt-4">
                    আমার অর্ডার
                  </Link>
                </div>
              ) : (
                <ReviewFormLazy productId={product.id} />
              )}

              {reviews.length ? (
                <div className="card p-4">
                  <p className="text-[11px] uppercase tracking-wide text-sand-100/60">
                    পুরোনো সাইটের মতামত
                  </p>
                  <ul className="mt-2 space-y-2.5">
                    {reviews.slice(0, 3).map((r) => (
                      <li key={r.id} className="border-t border-white/[0.07] pt-2.5 first:border-0 first:pt-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[12px] font-semibold text-sand-50">{r.name_bn}</p>
                          <StarRating value={r.rating} size={11} />
                        </div>
                        <p className="mt-1 line-clamp-3 text-[11.5px] leading-5 text-sand-100/70">
                          {r.comment}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {related.length ? (
          <section className="mt-14">
            <SectionHeader
              eyebrow="আরও দেখুন"
              title="একই ক্যাটাগরির পণ্য"
              action={
                category ? (
                  <Link href={`/categories/${category.slug}`} className="btn-ghost btn-sm">
                    সব দেখুন
                  </Link>
                ) : null
              }
            />
            <ProductGrid products={related} priorityCount={0} />
          </section>
        ) : null}
      </div>
    </>
  );
}
