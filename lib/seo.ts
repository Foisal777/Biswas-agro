import { REMOTE_IMAGES, normalizeImage } from "@/lib/remote-images";
import type { Metadata } from "next";
import { site } from "./site";
import type { StoreSettings } from "./store-info-model";

/* ==========================================================================
   lib/seo.ts — one place for everything Google reads
   --------------------------------------------------------------------------
   Every page currently hand-writes `title` + `alternates.canonical`. This
   helper centralises the parts that are easy to get subtly wrong:

     • canonical URL always absolute and trailing-slash free
     • hreflang alternates for bn-BD and en-US on every page
     • OpenGraph + Twitter cards kept in sync with the page title
     • robots directives for private routes

   Everything is overridable from the admin CMS later (section E) — the
   `overrides` argument is already shaped for that.
   ========================================================================== */

export const SEO_LOCALES = ["bn-BD", "en-US"] as const;

/** Absolute URL for a path. `"/"` stays `https://bishwasagro.com/`. */
export function absoluteUrl(path = "/"): string {
  const base = site.url.replace(/\/+$/, "");
  if (!path || path === "/") return `${base}/`;
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${base}${clean}`;
}

/**
 * Valid absolute http(s) image URL for JSON-LD, OpenGraph, and Twitter cards.
 * - Normalises legacy /images/* seed paths to live remote URLs.
 * - Leaves existing http(s) URLs intact instead of double-prefixing site.url.
 * - Drops malformed URLs and non-http(s) schemes (data:, javascript:, etc.).
 */
export function absoluteImageUrl(src: string | null | undefined): string | undefined {
  const normalised = normalizeImage(src);
  if (!normalised) return undefined;

  let candidate: string;
  if (/^https?:\/\//i.test(normalised)) {
    candidate = normalised;
  } else if (normalised.startsWith("//")) {
    candidate = `https:${normalised}`;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(normalised)) {
    return undefined;
  } else {
    candidate = absoluteUrl(normalised);
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export type DeliveryRates = {
  inside_dhaka: number;
  outside_dhaka: number;
  free_over: number;
};

/**
 * Return policy aligned with /policies/refund (24-hour reporting window for
 * damaged, wrong or short-weight goods, refunded with no return fee).
 */
export function merchantReturnPolicyLd() {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "BD",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: 1,
    returnMethod: "https://schema.org/ReturnByMail",
    returnFees: "https://schema.org/FreeReturn",
    merchantReturnLink: absoluteUrl("/policies/refund"),
  };
}

/**
 * Nationwide shipping details derived from the admin-managed delivery settings.
 * Omits addressRegion because Google Search only supports subdivisions for
 * US, AU and JP; uses maxValue when inside/outside Dhaka rates differ.
 */
export function shippingDetailsLd(price: number, delivery: DeliveryRates) {
  const isFree =
    Number.isFinite(delivery.free_over) && delivery.free_over > 0 && price >= delivery.free_over;
  const inside = Number.isFinite(delivery.inside_dhaka) && delivery.inside_dhaka >= 0 ? delivery.inside_dhaka : 0;
  const outside = Number.isFinite(delivery.outside_dhaka) && delivery.outside_dhaka >= 0 ? delivery.outside_dhaka : 0;
  const minRate = Math.min(inside, outside);
  const maxRate = Math.max(inside, outside);

  const shippingRate = isFree
    ? { "@type": "MonetaryAmount", value: 0, currency: "BDT" }
    : minRate === maxRate
      ? { "@type": "MonetaryAmount", value: maxRate, currency: "BDT" }
      : { "@type": "MonetaryAmount", maxValue: maxRate, currency: "BDT" };

  return {
    "@type": "OfferShippingDetails",
    shippingRate,
    shippingDestination: {
      "@type": "DefinedRegion",
      addressCountry: "BD",
    },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: {
        "@type": "QuantitativeValue",
        minValue: 0,
        maxValue: 1,
        unitCode: "DAY",
      },
      transitTime: {
        "@type": "QuantitativeValue",
        minValue: 0,
        maxValue: 3,
        unitCode: "DAY",
      },
    },
  };
}

/** Trim a description to the ~155-160 characters Google renders. */
export function clampDescription(input: string | null | undefined, fallback = site.descriptionBn): string {
  const text = (input ?? "").replace(/\s+/g, " ").trim() || fallback;
  if (text.length <= 158) return text;
  const cut = text.slice(0, 155);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/**
 * Bangla-friendly slug: keeps Bengali letters and digits, folds everything
 * else to a hyphen. Bengali text has no case, so no lower-casing games.
 */
export function banglaSlug(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['"“”‘’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export type PageSeo = {
  /** page-specific part of <title> */
  title: string;
  description?: string | null;
  /** path beginning with "/" */
  path: string;
  /** absolute or root-relative image */
  image?: string | null;
  imageAlt?: string | null;
  type?: "website" | "article" | "product" | "profile";
  publishedTime?: string | null;
  modifiedTime?: string | null;
  /** set true for /account, the panel, /cart, /checkout… */
  noindex?: boolean;
  keywords?: string[];
  /** English twin for hreflang; defaults to `?lang=en` on the same path */
  englishAlternate?: string | null;
};

/**
 * Builds the full Metadata object for a page.
 *
 *   export const metadata = pageMetadata({ title: "সব পণ্য", path: "/products" });
 */
/**
 * Valid-from ISO date (YYYY-MM-DD) for schema.org Offer structured data.
 * Uses the item's creation timestamp clamped to <= today so active listings
 * always satisfy Google Merchant Listings' `validFrom` recommendation.
 */
export function offerValidFrom(createdAt?: string | null): string {
  const today = new Date().toISOString().slice(0, 10);
  if (createdAt) {
    const parsed = new Date(createdAt);
    if (!Number.isNaN(parsed.getTime())) {
      const iso = parsed.toISOString().slice(0, 10);
      return iso <= today ? iso : today;
    }
  }
  return `${new Date().getFullYear()}-01-01`;
}

/**
 * The `alternates` block a *static* page needs: canonical + bn-BD/x-default.
 * Only emit `en-US` when a separate server-rendered English URL exists;
 * appending `?lang=en` to the same Bengali HTML makes Google report every
 * URL under "Alternate page with proper canonical tag".
 */
export function alternatesFor(path: string, englishAlternate?: string | null) {
  return {
    canonical: path,
    languages: {
      "bn-BD": path,
      ...(englishAlternate ? { "en-US": englishAlternate } : {}),
      "x-default": path,
    },
  };
}

/**
 * The same for a dynamic route, where the path is only known at request time.
 */
export function dynamicAlternates(path: string, englishAlternate?: string | null) {
  const abs = absoluteUrl(path);
  return {
    canonical: path,
    languages: {
      "bn-BD": abs,
      ...(englishAlternate ? { "en-US": absoluteUrl(englishAlternate) } : {}),
      "x-default": abs,
    },
  };
}

export function pageMetadata(seo: PageSeo): Metadata {
  const canonical = absoluteUrl(seo.path);
  const description = clampDescription(seo.description);
  const image = absoluteImageUrl(seo.image) ?? REMOTE_IMAGES.vegetables;
  const languages = seo.noindex
    ? undefined
    : {
        "bn-BD": canonical,
        ...(seo.englishAlternate ? { "en-US": absoluteUrl(seo.englishAlternate) } : {}),
        "x-default": canonical,
      };

  return {
    title: seo.title,
    description,
    keywords: seo.keywords,
    alternates: { canonical, languages },
    robots: seo.noindex
      ? { index: false, follow: false, googleBot: { index: false, follow: false } }
      : {
          index: true,
          follow: true,
          googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
        },
    openGraph: {
      // OpenGraph has no "product" type — products are pages.
      type: seo.type === "article" ? "article" : seo.type === "profile" ? "profile" : "website",
      locale: "bn_BD",
      alternateLocale: ["en_US"],
      url: canonical,
      siteName: site.nameEn,
      title: seo.title,
      description,
      images: [{ url: image, width: 1200, height: 630, alt: seo.imageAlt ?? seo.title }],
      ...(seo.type === "article"
        ? {
            publishedTime: seo.publishedTime ?? undefined,
            modifiedTime: seo.modifiedTime ?? undefined,
            authors: [site.nameEn],
          }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description,
      images: [image],
    },
  };
}

/* ------------------------------------------------------------- JSON-LD ---- */

/**
 * Valid absolute http(s) URL for a media file (video `contentUrl`, etc.).
 * Unlike `absoluteImageUrl` it never rewrites `/images/*` paths through the
 * image map — a local video path must stay a video path. Drops malformed
 * URLs and non-http(s) schemes (data:, javascript:, …).
 */
export function absoluteMediaUrl(src: string | null | undefined): string | undefined {
  const trimmed = src?.trim();
  if (!trimmed) return undefined;

  let candidate: string;
  if (/^https?:\/\//i.test(trimmed)) {
    candidate = trimmed;
  } else if (trimmed.startsWith("//")) {
    candidate = `https:${trimmed}`;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return undefined;
  } else {
    candidate = absoluteUrl(trimmed);
  }

  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * VideoObject for a dedicated watch page. Google only indexes videos on
 * watch pages (a page whose main purpose is showing one video), and the
 * VideoObject needs a name, thumbnailUrl and uploadDate at minimum — so
 * only emit the fields that are actually known. Never invent a duration
 * or a publish date for a video that does not have one.
 */
export function videoObjectLd(input: {
  name: string;
  description?: string | null;
  thumbnailUrl?: string;
  contentUrl?: string;
  embedUrl: string;
  uploadDate?: string | null;
}) {
  const date = input.uploadDate ? new Date(input.uploadDate) : null;
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: input.name,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...(input.thumbnailUrl ? { thumbnailUrl: input.thumbnailUrl } : {}),
    ...(input.contentUrl ? { contentUrl: input.contentUrl } : {}),
    embedUrl: input.embedUrl,
    ...(date && !Number.isNaN(date.getTime()) ? { uploadDate: date.toISOString() } : {}),
    inLanguage: "bn-BD",
    publisher: { "@type": "Organization", name: site.nameBn, url: site.url },
  };
}

/** Wrap a schema.org object as a <script> payload string. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function isPallabiMirpur(address: string): boolean {
  return /pallabi|পল্লবী|mirpur|মিরপুর/i.test(address);
}

function postalAddressFrom(store: StoreSettings) {
  const streetAddress = store.address_en || store.address_bn;
  return {
    "@type": "PostalAddress",
    streetAddress,
    addressLocality: "Dhaka",
    addressRegion: "Dhaka",
    ...(isPallabiMirpur(streetAddress) ? { postalCode: "1221" } : {}),
    addressCountry: "BD",
  };
}

function openingHoursFrom(store: StoreSettings) {
  const is24h = /24|২৪/.test(`${store.hours_en} ${store.hours_bn}`);
  return [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      opens: is24h ? "00:00" : "07:00",
      closes: is24h ? "23:59" : "22:00",
    },
  ];
}

function cleanSameAs(urls?: string[]): string[] {
  const raw = urls?.length
    ? urls
    : [site.social.facebook, site.social.youtube, site.social.instagram];
  return Array.from(
    new Set(
      raw
        .map((value) => value.trim())
        .filter((value) => /^https?:\/\//i.test(value))
    )
  );
}

export const organizationLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": `${site.url}/#organization`,
  name: site.nameBn,
  alternateName: [site.nameEn, "bishwasagro.com"],
  url: site.url,
  logo: {
    /* The real brand seal as a raster PNG. Google's Knowledge Panel logo
       extraction is unreliable for SVG, and the previous hand-written
       /brand/logo.svg was a placeholder, not the seal. */
    "@type": "ImageObject",
    url: `${site.url}/icons/icon-512.png`,
    width: 512,
    height: 512,
  },
  image: REMOTE_IMAGES.vegetables,
  description: site.descriptionBn,
  telephone: site.phone,
  email: site.email,
  address: {
    "@type": "PostalAddress",
    streetAddress: "Mirpur (Pallabi), Dhaka",
    addressLocality: "Dhaka",
    postalCode: "1221",
    addressRegion: "Dhaka",
    addressCountry: "BD",
  },
  sameAs: cleanSameAs(),
  hasMerchantReturnPolicy: merchantReturnPolicyLd(),
  contactPoint: [
    {
      "@type": "ContactPoint",
      telephone: site.phone,
      contactType: "customer support",
      areaServed: "BD",
      availableLanguage: ["bn", "en"],
    },
  ],
};

/** Organization structured data built from live admin contact & social settings. */
export function organizationLdFrom(store: StoreSettings, sameAsUrls?: string[]) {
  const validSameAs = cleanSameAs(sameAsUrls);
  return {
    ...organizationLd,
    name: store.name,
    alternateName: Array.from(
      new Set([store.name_en || site.nameEn, site.nameEn, "bishwasagro.com"].filter(Boolean))
    ),
    telephone: store.phone,
    email: store.email,
    address: postalAddressFrom(store),
    ...(validSameAs.length ? { sameAs: validSameAs } : {}),
    hasMerchantReturnPolicy: merchantReturnPolicyLd(),
    contactPoint: [
      {
        "@type": "ContactPoint",
        telephone: store.phone,
        contactType: "customer support",
        areaServed: "BD",
        availableLanguage: ["bn", "en"],
      },
    ],
  };
}

/**
 * The store's structured data, built from the admin-managed contact block so
 * Google is told the same phone number and address the customer reads on the
 * page. Kept as a function because the values now arrive at request time.
 */
export function localBusinessLdFrom(store: StoreSettings) {
  const addressText = `${store.address_en} ${store.address_bn}`;
  const geo = isPallabiMirpur(addressText)
    ? { "@type": "GeoCoordinates", latitude: 23.825, longitude: 90.3694 }
    : undefined;
  const { geo: _defaultGeo, ...base } = localBusinessLd;
  return {
    ...base,
    name: store.name,
    alternateName: store.name_en || site.nameEn,
    telephone: store.phone,
    email: store.email,
    openingHoursSpecification: openingHoursFrom(store),
    address: postalAddressFrom(store),
    ...(geo ? { geo } : {}),
  };
}

export const localBusinessLd = {
  "@context": "https://schema.org",
  "@type": "GroceryStore",
  "@id": `${site.url}/#store`,
  name: site.nameBn,
  alternateName: site.nameEn,
  image: REMOTE_IMAGES.farm,
  url: site.url,
  telephone: site.phone,
  priceRange: "৳৳",
  currenciesAccepted: "BDT",
  paymentAccepted: "Cash on Delivery, bKash, Nagad, Card",
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      opens: "00:00",
      closes: "23:59",
    },
  ],
  address: {
    "@type": "PostalAddress",
    streetAddress: "Mirpur (Pallabi), Dhaka",
    addressLocality: "Dhaka",
    postalCode: "1221",
    addressRegion: "Dhaka",
    addressCountry: "BD",
  },
  geo: { "@type": "GeoCoordinates", latitude: 23.825, longitude: 90.3694 },
  areaServed: { "@type": "Country", name: "Bangladesh" },
  parentOrganization: { "@id": `${site.url}/#organization` },
};

export const websiteLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${site.url}/#website`,
  url: site.url,
  name: site.nameBn,
  alternateName: [site.nameEn, "bishwasagro.com"],
  description: site.descriptionBn,
  inLanguage: ["bn-BD", "en-US"],
  publisher: { "@id": `${site.url}/#organization` },
  potentialAction: {
    "@type": "SearchAction",
    target: {
      "@type": "EntryPoint",
      urlTemplate: `${site.url}/products?q={search_term_string}`,
    },
    "query-input": "required name=search_term_string",
  },
};

/** BreadcrumbList from an ordered trail. The last item may omit `href`. */
export function breadcrumbLd(trail: { name: string; href?: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: crumb.name,
      ...(crumb.href ? { item: absoluteUrl(crumb.href) } : {}),
    })),
  };
}

export function faqLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

/* ------------------------------------------------- Product rating/review ---- */

/**
 * Category value for Product JSON-LD (Merchant listings).
 *
 * Google reads `category` against its own product taxonomy and flags
 * non-English free text — e.g. a Bengali category name such as
 * "তাজা শাকসবজি" — as `Invalid value in field "category"`, even after a
 * "validate fix" request. The English `name_en` is plain-text (custom
 * product type) and is what Google accepts. Omit the field entirely when
 * there is no English name; never fall back to the Bengali name and never
 * invent a Google taxonomy code for a category we do not map.
 */
export function productCategoryLd(category: { name_en?: string | null } | null | undefined): string | undefined {
  const en = category?.name_en?.trim();
  return en ? en : undefined;
}

/**
 * Description for Product JSON-LD. Google's Merchant listings requires a
 * description; an admin product without one used to emit none at all.
 * The fallback only names the product and the store (facts already shown
 * in the page metadata) — it invents no claims about the product.
 */
export function productDescriptionLd(
  description: string | null | undefined,
  nameBn: string,
  nameEn?: string | null
): string {
  const trimmed = description?.trim();
  if (trimmed) return trimmed;
  return `${nameBn}${nameEn ? ` (${nameEn})` : ""} — ${site.nameBn} (${site.nameEn}) থেকে সরাসরি তাজা পণ্য। সারা বাংলাদেশে ডেলিভারি।`;
}

export type ProductReviewLdInput = {
  rating: number;
  comment?: string | null;
  authorName?: string | null;
  datePublished?: string | null;
  isVerifiedPurchase?: boolean;
};

function validRating(value: number): boolean {
  return Number.isFinite(value) && value >= 1 && value <= 5;
}

function reviewLd(review: ProductReviewLdInput) {
  const date = review.datePublished ? new Date(review.datePublished) : null;
  return {
    "@type": "Review",
    reviewRating: {
      "@type": "Rating",
      ratingValue: review.rating,
      bestRating: 5,
      worstRating: 1,
    },
    author: {
      "@type": "Person",
      name: review.authorName?.trim() || "Verified customer",
    },
    ...(date && !Number.isNaN(date.getTime()) ? { datePublished: date.toISOString().slice(0, 10) } : {}),
    ...(review.comment?.trim() ? { reviewBody: review.comment.trim() } : {}),
    ...(review.isVerifiedPurchase
      ? { publisher: { "@type": "Organization", name: site.nameBn } }
      : {}),
  };
}

/**
 * `aggregateRating` + `review` for a Product, built ONLY from real
 * published reviews.
 *
 * Search Console's Product snippets report flags both fields as missing
 * (non-critical) on pages that emit neither. They must NOT be fabricated:
 * Google's structured-data policy forbids invented ratings/review counts,
 * and this catalogue still carries seeded demo rollups (rating 4.x,
 * review_count 20–49) on products that have zero review rows behind them,
 * while admin-added products start at 0/0. Emitting `aggregateRating` from
 * the denormalised rollup alone therefore produced phantom star ratings
 * with no `review` behind them.
 *
 * Rules:
 *  • No valid published reviews → return {} — emit neither field. The
 *    non-critical warning then remains until a real customer reviews the
 *    product, which is the only honest way it clears.
 *  • Reviews exist → emit BOTH, together. The rollup is used only when it
 *    covers at least the fetched sample (a stale/low rollup falls back to
 *    the average of the fetched reviews, so the two fields never disagree).
 */
export function productRatingLd(input: {
  rating: number;
  reviewCount: number;
  reviews: ProductReviewLdInput[];
}): { aggregateRating?: Record<string, unknown>; review?: ReturnType<typeof reviewLd>[] } {
  const valid = input.reviews.filter((r) => validRating(Number(r.rating)));
  if (!valid.length) return {};

  const useRollup =
    validRating(Number(input.rating)) &&
    Number.isInteger(input.reviewCount) &&
    input.reviewCount >= valid.length;

  const aggregateRating = useRollup
    ? {
        "@type": "AggregateRating",
        ratingValue: Number(input.rating),
        reviewCount: input.reviewCount,
        bestRating: 5,
        worstRating: 1,
      }
    : {
        "@type": "AggregateRating",
        ratingValue: Math.round((valid.reduce((sum, r) => sum + Number(r.rating), 0) / valid.length) * 10) / 10,
        reviewCount: valid.length,
        bestRating: 5,
        worstRating: 1,
      };

  return { aggregateRating, review: valid.slice(0, 5).map(reviewLd) };
}
