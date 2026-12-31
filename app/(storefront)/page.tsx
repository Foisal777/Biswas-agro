import type { Metadata } from "next";
import { Suspense } from "react";
import {
  catalogFallbackActive,
  getApprovedReviews,
  getBlogPosts,
  getCategories,
  getCombos,
  getFarmers,
  getPackages,
  getProducts,
} from "@/lib/data";
import { getFaqGroups } from "@/lib/cms";

import {
  BlogGrid,
  CategoryGrid,
  Combos,
  FaqBlock,
  FarmerGrid,
  FeaturedProducts,
  FreshPicks,
  LiveFarms,
  Packages,
  ProductRing,
  Reviews,
  StoryBlock,
  Trust,
  WhyChoose,
} from "@/components/home/sections";
import { DEFAULT_SECTIONS, FALLBACK_SLIDES, getHeroSlides, getVisibleSections, sectionConfig } from "@/lib/content";
import { withDeadlineFallback, withShellDeadline } from "@/lib/fetch-deadline";
import { logHomepage, redact } from "@/lib/log";
import { heroImageSrcSets } from "@/lib/remote-images";
import { SectionBoundary } from "@/components/home/section-boundary";
import { CategoryRails } from "@/components/home/category-rails";
import { CategoryStrip } from "@/components/home/category-strip";
import { HomeCartDelegator } from "@/components/home/home-cart-delegator";
import dynamicImport from "next/dynamic";
import { toCardProduct } from "@/lib/types";

const PreOrderCarousel = dynamicImport(() =>
  import("@/components/home/preorder-carousel").then((m) => m.PreOrderCarousel)
);
import { absoluteUrl, jsonLdScript } from "@/lib/seo";
import { HeroSlider } from "@/components/home/hero-slider";
import { NewsletterSignup } from "@/components/newsletter-signup";
import { isFallbackId } from "@/lib/fallback-catalog";
import { DemoCatalogNotice } from "@/components/demo-catalog-notice";
import { alternatesFor } from "@/lib/seo";
import { withSeo } from "@/lib/seo-db";

/* ⚠️ THIS PAGE MUST NOT BE ISR-CACHED, AND WHY THAT WAS THE REAL BUG
   `revalidate = 120` put the whole rendered route in Next's Full Route Cache
   for two minutes. That is a fine default for a page whose data is stable and
   a disaster for a page whose data can fail:

     • a render that hit the database timeout was cached exactly like a good
       one — the shop then served eleven empty sections, and the built-in hero,
       for 120 s no matter how healthy Supabase was;
     • the cache is keyed by URL, so every visitor got that same broken copy;
     • and because the cached render never re-issued a query, the circuit
       breaker had nothing to measure, so the process never recovered by itself.

   Measured consequence in this environment: alternating 78 s and 3 s responses
   with both `unstable_cache` and the breaker in place — the failure was above
   them, in the route cache.

   The page is dynamic now, like the rest of the storefront (it reads the
   session for the header and the cart). The shared work is still cheap: the
   section queries run once per render, in parallel, each with a 4 s ceiling,
   and the in-flight de-duplication in lib/data.ts means the two `categories`
   reads are one query. That is the trade this page wants — a fast, correct
   render on every request rather than a stale one that might be empty.
*/
/* Was force-dynamic: every single visit ran 11 Supabase queries and re-rendered
   the whole home page on the server. The catalogue does not change second to
   second, so the page is now statically cached and rebuilt every two minutes —
   the single biggest win in perceived load speed. */
export const dynamic = "force-dynamic";
export const revalidate = 120;

/* The home page carries the money keywords, so its title/description live in
   seo_meta and can be tuned from the panel’s SEO screen without shipping a release. */
export async function generateMetadata(): Promise<Metadata> {
  return withSeo("/", {
    // absolute: the root title already carries the brand, so the layout
    // template must not append it again.
    title: { absolute: "বিশ্বাস এগ্রো (Bishwas Agro) | খামার থেকে আপনার ঘরে — তাজা ও অর্গানিক বাজার" },
    description:
      "বিশ্বাস এগ্রো (Bishwas Agro) — খামার থেকে সরাসরি তাজা শাকসবজি, ফলমূল, দেশি ডিম, মাছ, মাংস, দুধ ও অর্গানিক পণ্য। ঢাকায় একই দিনে ডেলিভারি, সারা বাংলাদেশে হোম ডেলিভারি, ক্যাশ অন ডেলিভারি।",
    alternates: alternatesFor("/"),
    openGraph: {
      title: "বিশ্বাস এগ্রো (Bishwas Agro) — খামার থেকে আপনার ঘরে",
      description: "তাজা শাকসবজি, দেশি ডিম, খাঁটি মধু ও দুধ — সরাসরি খামার থেকে।",
      url: "/",
    },
  });
}


/**
 * The homepage is a COMPOSITION, not a fixed page.
 *
 * `/foisal/homepage` stores an ordered list of `homepage_sections` rows; each
 * key below maps to a block component. The admin can drag them, hide them, and
 * edit a small `config` blob per section (heading text, item count) without a
 * deploy — see migration 0009.
 *
 * Two deliberate choices:
 *
 *   • Data for every block is fetched in ONE Promise.all up front. Fetching
 *     lazily per block would mean a hidden section still paid for its query,
 *     and — worse — a slow section would push the hero out of the LCP window.
 *   • An unknown key is skipped silently. A row added to the table by hand can
 *     never blank the homepage.
 */
/* ==========================================================================
   WHY THE PAGE IS SPLIT IN TWO
   --------------------------------------------------------------------------
   This used to be one async component that awaited twelve queries before it
   returned a single element. Next.js cannot stream a component that has not
   returned, so the visitor got `app/(storefront)/loading.tsx` — the grey
   skeleton — and nothing else until the slowest of twelve round-trips finished.
   If Supabase was slow, that was never.

   Now the hero has no await at all: its slides come from a module-level
   fallback and are replaced by the live ones when they arrive. The rest of the
   page streams in behind it. On a fast connection nothing visibly changes; on
   a slow one the visitor sees the headline and the navigation immediately
   instead of empty boxes.

   `Suspense` boundaries are not decoration — each `<Name>` below is a real
   boundary, so a stalled query inside one section cannot hold the others.
   ========================================================================== */

export default async function HomePage() {
  /* Resolve the hero slides once before streaming the rest of the page.
     Using a Suspense fallback around a second <HeroSlider> emitted two <h1>s,
     two fetchPriority="high" hero images, and caused an LCP swap repaint when
     the live slides resolved. `withShellDeadline` caps this read at the shell
     budget and degrades straight to FALLBACK_SLIDES on slow/offline DBs. */
  const slides = await withShellDeadline(
    getHeroSlides().catch(() => FALLBACK_SLIDES),
    FALLBACK_SLIDES
  );
  const activeSlides = slides.length ? slides : FALLBACK_SLIDES;
  const firstSlide = activeSlides[0];
  const heroPreload = firstSlide && !firstSlide.video_url
    ? heroImageSrcSets(firstSlide.image_mobile_url, firstSlide.image_url)
    : null;

  return (
    <>
      {/* Mutually exclusive media-scoped preloads let the HTML preload scanner
          fetch the exact LCP hero WebP at byte 1 before CSS/JS finish parsing. */}
      {heroPreload ? (
        <>
          <link
            rel="preload"
            as="image"
            type="image/webp"
            media="(max-width: 480px)"
            imageSrcSet={heroPreload.mobile}
            fetchPriority="high"
          />
          <link
            rel="preload"
            as="image"
            type="image/webp"
            media="(min-width: 481px) and (max-width: 768px)"
            imageSrcSet={heroPreload.tablet}
            fetchPriority="high"
          />
          <link
            rel="preload"
            as="image"
            type="image/webp"
            media="(min-width: 769px)"
            imageSrcSet={heroPreload.desktop}
            fetchPriority="high"
          />
        </>
      ) : null}
      {/* The page's single, fixed H1. The hero banner rotates, so its
          headings are H2s — the primary heading must not change with the
          slide. Visually hidden: the banner artwork carries the visible
          headline, crawlers and screen readers get this one. */}
      <h1 className="sr-only">খামার থেকে সরাসরি তাজা ও অর্গানিক বাজার — বিশ্বাস এগ্রো</h1>
      <HeroSlider
        slides={activeSlides}
        autoplayMs={6000}
        showArrows
        showDots
      />
      <Suspense fallback={<HomeSectionsSkeleton />}>
        <HomeSections />
      </Suspense>
    </>
  );
}

function HomeSectionsSkeleton() {
  return (
    <div className="container-x py-10" aria-hidden>
      <div className="skeleton h-8 w-56" />
      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-neu-line/60 bg-neu-surface p-2.5">
            <div className="skeleton aspect-square w-full rounded-lg" />
            <div className="skeleton mt-3 h-3.5 w-3/4" />
            <div className="skeleton mt-2 h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Run every homepage read independently.
 *
 * `Promise.all` rejects on the first failure and discards the rest — which is
 * fine when nothing throws, and exactly wrong when something unexpected does,
 * because then eleven successful sections are thrown away with the one bad
 * read. `Promise.allSettled` keeps every result and reports which reads
 * produced nothing, so the page renders with whatever it has and the log names
 * the ones that did not.
 */
async function loadHomeSections() {
  const started = Date.now();
  type Settled<T> = { value: T; ok: boolean };

  const results = await Promise.allSettled([
    getCategories(),
    getProducts({ featuredOnly: true, excludePreorder: true, limit: 8 }),
    getProducts({ sort: "newest", excludePreorder: true, limit: 4 }),
    getCombos(),
    getPackages(),
    getBlogPosts(3),
    getFarmers(),
    getApprovedReviews(undefined, 6),
    getVisibleSections(),
    getFaqGroups(),
    getProducts({ preorderOnly: true, limit: 20 }),
  ] as const);

  const keys = [
    "categories",
    "featured",
    "fresh_picks",
    "combos",
    "packages",
    "blog",
    "farmers",
    "reviews",
    "layout",
    "faq",
    "preorder_flagged",
  ] as const;

  const failed: string[] = [];
  const value = <T,>(index: number, fallback: T): Settled<T> => {
    const result = results[index];
    if (result.status === "fulfilled") return { value: result.value as T, ok: true };
    failed.push(keys[index]);
    console.error(`[home] read failed key=${keys[index]} err=${redact(result.reason)}`);
    return { value: fallback, ok: false };
  };

  const categories = value(0, [] as Awaited<ReturnType<typeof getCategories>>);
  const featured = value(1, [] as Awaited<ReturnType<typeof getProducts>>);
  const freshPicks = value(2, [] as Awaited<ReturnType<typeof getProducts>>);
  const combos = value(3, [] as Awaited<ReturnType<typeof getCombos>>);
  const packages = value(4, [] as Awaited<ReturnType<typeof getPackages>>);
  const posts = value(5, [] as Awaited<ReturnType<typeof getBlogPosts>>);
  const farmers = value(6, [] as Awaited<ReturnType<typeof getFarmers>>);
  const reviews = value(7, [] as Awaited<ReturnType<typeof getApprovedReviews>>);
  const layout = value(8, DEFAULT_SECTIONS);
  const faqGroups = value(9, [] as Awaited<ReturnType<typeof getFaqGroups>>);
  const preorderFlagged = value(10, [] as Awaited<ReturnType<typeof getProducts>>);

  /* A layout read that failed is not "the owner hid every section" — it means
     we do not know the order, so the built-in order is the honest answer.
     `getVisibleSections` already falls back internally; this covers the case
     where the rejection happened before it could, and keeps the page whole
     instead of turning a slow read into a blank homepage. */
  const sections = layout.value.length ? layout.value : DEFAULT_SECTIONS;

  // Only query the 60-product ring pool when `product_ring` is actually enabled
  // in `homepage_sections` (it is currently disabled in production).
  let ringPool: Awaited<ReturnType<typeof getProducts>> = [];
  if (sections.some((section) => section.key === "product_ring")) {
    try {
      ringPool = await getProducts({ sort: "newest", excludePreorder: true, inStockOnly: true, limit: 60 });
    } catch (err) {
      failed.push("ring");
      console.error(`[home] read failed key=ring err=${redact(err)}`);
    }
  }

  logHomepage(Date.now() - started, sections.length, failed);

  // Only show products explicitly flagged as pre-order by admin/seller.
  // Regular products remain pre-orderable individually from their own card/page.
  const hasFlaggedPreorders = preorderFlagged.value.length > 0;
  const preorderItems = preorderFlagged.value.map(toCardProduct);

  return {
    categories: categories.value,
    featured: featured.value,
    freshPicks: freshPicks.value,
    combos: combos.value,
    packages: packages.value,
    ringPool,
    posts: posts.value,
    farmers: farmers.value,
    reviews: reviews.value,
    faqGroups: faqGroups.value,
    preorderItems,
    hasFlaggedPreorders,
    sections,
    failed,
  };
}

/** The shape `loadHomeSections` returns, emptied — used only if the overall
 *  deadline below fires, so the page renders its built-in section order with
 *  no catalogue rows instead of never rendering at all. */
function emptyHomeSections(): Awaited<ReturnType<typeof loadHomeSections>> {
  return {
    categories: [],
    featured: [],
    freshPicks: [],
    combos: [],
    packages: [],
    ringPool: [],
    posts: [],
    farmers: [],
    reviews: [],
    faqGroups: [],
    preorderItems: [],
    hasFlaggedPreorders: false,
    sections: DEFAULT_SECTIONS,
    failed: ["deadline"],
  };
}

async function HomeSections() {
  /* Overall deadline as the last line of defence: every read inside is
     individually capped (4 s), but `Promise.allSettled` still waits for the
     slowest — and for any read whose SDK call ignores its abort signal. If
     one wedges, the sections stream never completes and the visitor is left
     on the skeleton forever (the reported stuck-page screenshot). Nine
     seconds is beyond the slowest legitimate all-reads completion, so this
     only ever fires on a genuine wedge, degrading to the empty shape above. */
  const data = await withDeadlineFallback(loadHomeSections(), emptyHomeSections(), 9000);
  const {
    categories,
    featured,
    freshPicks,
    combos,
    packages,
    ringPool,
    posts,
    farmers,
    reviews,
    faqGroups,
    preorderItems,
    hasFlaggedPreorders,
    sections,
  } = data;

  /* Flat list of Q&A for the homepage block; it shares the table with /faq so
     the owner only maintains one place. */
  const faqItems = (faqGroups ?? []).flatMap((group) => group.items ?? []);

  const byKey = new Map(sections.map((section) => [section.key, section]));
  const inlineLiveFarms =
    byKey.has("live_farms") && byKey.has("featured_products");

  const blocks: Record<string, () => React.ReactNode> = {
    /* Rendered above this boundary by HomeHero — see HomePage. */
    hero_slider: () => null,

    trust_strip: () => <Trust />,

    featured_products: () => {
      const config = sectionConfig(byKey.get("featured_products"), {
        heading_bn: "সবচেয়ে জনপ্রিয় তাজা পণ্য",
        limit: 8,
      });
      const limit = Number(config.limit) || 8;
      return <FeaturedProducts products={featured.slice(0, limit)} headingBn={String(config.heading_bn)} />;
    },

    text_block: () => {
      const config = sectionConfig(byKey.get("text_block"), {
        heading_bn: "আমরা কেন আলাদা",
        body_bn: "",
      });
      // An empty body would render a blank card — skip it entirely.
      if (!config.body_bn) return null;
      return <StoryBlock headingBn={String(config.heading_bn)} bodyBn={String(config.body_bn)} />;
    },

    categories: () => <CategoryGrid categories={categories} />,
    combos: () => <Combos combos={combos} />,
    live_farms: () => (inlineLiveFarms ? null : <LiveFarms />),
    premium_plans: () => <Packages packages={packages} />,

    product_ring: () => {
      const config = sectionConfig<{
        heading_bn: string;
        limit: number;
        spin_speed: number;
        free_spin: boolean;
      }>(byKey.get("product_ring"), {
        heading_bn: "চাকা ঘুরিয়ে আজকের বাজার দেখুন",
        limit: 12,
        /* seconds for one full lap — see /foisal/homepage */
        spin_speed: 14,
        free_spin: true,
      });
      const limit = Math.max(6, Math.min(40, Number(config.limit) || 12));
      /* The wheel used to take the newest N, and the newest N were often two
         categories in a row — so the shop looked like it sold only ghee and
         honey. Round-robin across categories means every kind of goods shows
         up in the first lap, and a newly added product still enters at once
         (it leads its own category's queue). */
      const buckets = new Map<string, typeof ringPool>();
      for (const product of ringPool) {
        const key = product.category_id ?? "other";
        const bucket = buckets.get(key);
        if (bucket) bucket.push(product);
        else buckets.set(key, [product]);
      }
      const mixed: typeof ringPool = [];
      for (let row = 0; mixed.length < ringPool.length; row += 1) {
        let placed = false;
        for (const bucket of buckets.values()) {
          if (row < bucket.length) {
            mixed.push(bucket[row]);
            placed = true;
          }
        }
        if (!placed) break;
      }
      const shown = mixed.slice(0, limit);
      /* Speed and free-spin come from the homepage manager, so the owner tunes
         the wheel without a deploy. Seconds-per-turn is the number he thinks
         in; the component converts it to degrees. */
      const seconds = Math.max(6, Math.min(120, Number(config.spin_speed) || 18));
      const free = config.free_spin !== false;
      /* Fewer than two products is not a wheel — the block renders nothing
         rather than a single card spinning on its own. */
      return shown.length >= 2 ? (
        <ProductRing
          products={shown}
          /* Only chips that actually have a card behind them: a chip that
             spins the wheel to an empty cylinder is a dead end. */
          categories={categories.filter((c) => shown.some((p) => p.category_id === c.id))}
          headingBn={String(config.heading_bn)}
          spin={free}
          secondsPerTurn={seconds}
        />
      ) : null;
    },
    why_choose_us: () => <WhyChoose />,

    reviews: () => {
      const config = sectionConfig(byKey.get("reviews"), { limit: 6 });
      const limit = Number(config.limit) || 6;
      const shown = reviews.slice(0, limit);
      return shown.length ? <Reviews reviews={shown} /> : null;
    },

    fresh_picks: () => <FreshPicks products={freshPicks} />,
    farmers: () => <FarmerGrid farmers={farmers} />,

    blog: () => {
      const config = sectionConfig(byKey.get("blog"), { limit: 3 });
      const limit = Number(config.limit) || 3;
      const shown = posts.slice(0, limit);
      return shown.length ? <BlogGrid posts={shown} /> : null;
    },

    faq: () => {
      const config = sectionConfig(byKey.get("faq"), { limit: 5 });
      const limit = Number(config.limit) || 5;
      return <FaqBlock items={faqItems.slice(0, limit)} />;
    },
  };

  /* Site links: Google reads this list to decide which category shortcuts to
     print under the result. One ItemList, built from the same rows the shelves
     above render, so it can never advertise a category the page does not show. */
  const categoriesLd = jsonLdScript({
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "বিশ্বাস এগ্রো (Bishwas Agro) — ক্যাটাগরি",
    itemListElement: categories.slice(0, 10).map((category, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: category.name_bn,
      url: absoluteUrl(`/categories/${category.slug}`),
    })),
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: categoriesLd }} />
      <svg width={0} height={0} className="pointer-events-none absolute" aria-hidden>
        <symbol id="ba-bag" viewBox="0 0 24 24">
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
          <path d="M3 6h18" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </symbol>
        <symbol id="ba-bolt" viewBox="0 0 24 24">
          <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
        </symbol>
      </svg>
      <HomeCartDelegator />
      {catalogFallbackActive() ||
      categories.some((c) => isFallbackId(c.id)) ||
      featured.some((p) => isFallbackId(p.id)) ||
      freshPicks.some((p) => isFallbackId(p.id)) ? (
        <DemoCatalogNotice />
      ) : null}
      {sections.map((section) => {
        const block = blocks[section.key];
        if (!block) return null;
        return (
          <SectionBoundary key={section.id} name={section.key}>
            {block()}
            {/* Pre-Order Products carousel sits directly between Featured Products
                and Shop by Category, followed by the category shelves. */}
            {section.key === "featured_products" ? (
              <>
                {preorderItems.length ? (
                  <PreOrderCarousel products={preorderItems} isFlaggedSet={hasFlaggedPreorders} />
                ) : null}
                <CategoryRails
                  interstitial={
                    inlineLiveFarms ? (
                      <SectionBoundary name="live_farms">
                        <LiveFarms />
                      </SectionBoundary>
                    ) : undefined
                  }
                  interstitialAfterSlug="deshi-dim"
                />
              </>
            ) : null}
            {/* Every category, right under the banner, swipeable both ways. */}
            {section.key === "hero_slider" ? <CategoryStrip categories={categories} /> : null}
          </SectionBoundary>
        );
      })}

      {/* The closing CTA used to be a full-screen panel repeating products and
          packages the page had already shown six times. In its place: one slim
          band of email capture — the owner's "সাপ্তাহিক তাজা খবর" — which is
          the only thing at the bottom of a shop that still earns its height. */}
      <NewsletterSignup />
    </>
  );
}
