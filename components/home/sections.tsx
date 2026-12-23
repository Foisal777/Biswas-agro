import { REMOTE_IMAGES } from "@/lib/remote-images";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Clock, MapPin, ShieldCheck, Snowflake } from "lucide-react";
import { CategoryIcon } from "@/components/icons/category-icon";
import { StaticProductCard } from "@/components/home/static-product-card";
import {
  ServerSectionHeader as SectionHeader,
  ServerViewAll as ViewAll,
} from "@/components/home/server-ui";
import dynamic from "next/dynamic";
import { BiText } from "@/components/i18n/bi-text";
import { LocalizedText } from "@/components/i18n/localized-text";
import { TrustStrip } from "@/components/home/trust-strip";
import { Reveal } from "@/components/3d/reveal";
import { LiveFarmsStrip } from "@/components/home/live-farms";

/* Blocks that sit below the fold are code-split: they still render on the
   server (identical HTML, nothing changes for SEO), but their JavaScript is
   fetched after the first paint instead of competing with the hero for the
   main thread — that is what moved LCP on a throttled phone. */
const CombosStrip = dynamic(() =>
  import("@/components/home/combos-strip").then((m) => m.CombosStrip)
);
const PackagesPreview = dynamic(() =>
  import("@/components/home/packages-preview").then((m) => m.PackagesPreview)
);
const RingShowcaseLazy = dynamic(() =>
  import("@/components/home/ring-showcase-lazy").then((m) => m.RingShowcaseLazy)
);
const Testimonials = dynamic(() =>
  import("@/components/home/testimonials").then((m) => m.Testimonials)
);
const WhyChooseUs = dynamic(() =>
  import("@/components/home/why-choose-us").then((m) => m.WhyChooseUs)
);
const FaqAccordion = dynamic(() =>
  import("@/components/faq-accordion").then((m) => m.FaqAccordion)
);
import { whyChooseUs } from "@/lib/site";
import { toCardProduct, type BlogPost, type Category, type Combo, type Farmer, type Package, type Product, type Review } from "@/lib/types";
import type { RingProduct } from "@/components/home/ring-showcase";

/* ==========================================================================
   components/home/sections.tsx — one exported block per homepage section
   --------------------------------------------------------------------------
   The homepage is a composition, not a hard-coded page: /foisal/homepage lets
   the owner drag these into any order, hide them, and tune the small config
   blob each one accepts (heading text, item count).

   Every block is a plain server component receiving already-fetched data, so
   reordering costs nothing at runtime — the page decides *whether* to render a
   block, this file only decides *how*.

   Stateless on purpose: no data fetching here, which keeps the fallback logic
   in lib/data.ts as the single source of "what if the DB is down".
   ========================================================================== */

export type HomeData = {
  categories: Category[];
  featured: Product[];
  freshPicks: Product[];
  combos: Combo[];
  packages: Package[];
  posts: BlogPost[];
  farmers: Farmer[];
  reviews: Review[];
};


export function CategoryGrid({ categories }: { categories: Category[] }) {
  return (
    <>
    <Reveal><section className="section cv-auto container-x" aria-labelledby="cat-heading">
      <SectionHeader
        eyebrow={<BiText bn="ক্যাটাগরি" en="Categories" />}
        title={
          <span id="cat-heading">
            <BiText
              bn="আপনার রান্নাঘরের সব কিছু, এক জায়গায়"
              en="Everything for your kitchen, in one place"
            />
          </span>
        }
        subtitle={
          <BiText
            bn="প্রতিটি ক্যাটাগরির পণ্য আসে সরাসরি নির্বাচিত খামার থেকে — আজ তোলা, আজই পাঠানো।"
            en="Every category ships straight from a chosen farm — picked today, sent today."
          />
        }
        action={<ViewAll href="/categories" label="সব ক্যাটাগরি" labelEn="All categories" />}
      />
      {!categories.length ? (
        /* Reachable when the catalogue read timed out or the table is empty.
           A bare heading with nothing under it reads as a broken page; this
           says what happened in one line and links somewhere useful. */
        <p className="rounded-xl border border-dashed border-neu-line/70 p-8 text-center text-[13.5px] text-sand-100/70">
          <BiText bn="ক্যাটাগরি এখন দেখানো যাচ্ছে না — " en="Categories could not be loaded right now — " />
          <Link className="text-leaf-300 underline" href="/products">
            <BiText bn="সব পণ্য দেখুন" en="browse all products" />
          </Link>
          <BiText bn="।" en="." />
        </p>
      ) : (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
        {categories.map((c, i) => (
          <Link key={c.id}
            href={`/categories/${c.slug}`}
            className="card card-hover group relative block h-full overflow-hidden"
            style={{ animationDelay: `${i * 40}ms` }}
          >
            <div className="relative aspect-[5/4] overflow-hidden">
              {c.image ? (
                <Image
                  src={c.image}
                  alt={c.name_bn}
                  fill
                  quality={70}
                  loading="lazy"
                  fetchPriority="low"
                  decoding="async"
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-110"
                />
              ) : (
                <div className="grid h-full place-items-center bg-ink-800 text-leaf-300">
                  <CategoryIcon icon={c.icon} slug={c.slug} className="h-6 w-6" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-ink-950/95 via-ink-950/25 to-ink-950/70" />
              {/* The name goes on TOP, on its own solid bar. On a photograph the
                  old bottom caption sat over the busiest part of the picture and
                  at 13px it was unreadable on a phone — the owner's complaint. */}
              <div className="absolute inset-x-0 top-0 flex items-start gap-2 bg-gradient-to-b from-ink-950/95 via-ink-950/70 to-transparent p-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-ink-950/90 text-[#fceee6] ring-1 ring-white/15">
                  <CategoryIcon icon={c.icon} slug={c.slug} className="h-5 w-5" />
                </span>
                <p className="min-w-0 flex-1 pt-1.5 text-[13.5px] font-bold leading-[1.15] text-white [text-shadow:0_1px_6px_rgba(0,0,0,0.9)]">
                  <BiText bn={c.name_bn} en={c.name_en} />
                </p>
              </div>
            </div>
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-end gap-1 p-2.5">
              <span className="flex items-center gap-1 rounded-full bg-ink-950/85 px-2 py-0.5 text-[10.5px] font-semibold text-[#fceee6] transition group-hover:bg-leaf-700 group-hover:text-white">
                <BiText bn="দেখুন" en="View" /> <ArrowRight className="h-3 w-3" aria-hidden />
              </span>
            </div>
          </Link>
        ))}
      </div>
      )}
    </section></Reveal>    </>
  );
}

export function FeaturedProducts({
  products,
  headingBn,
}: {
  products: Product[];
  headingBn: string;
}) {
  return (
    <>
    <Reveal><section className="section cv-auto container-x" aria-labelledby="featured-heading">
      <SectionHeader
        eyebrow={<BiText bn="আজকের সেরা" en="Today's Best" />}
        title={
          <span id="featured-heading">
            <BiText bn={headingBn} en="Today's picks" />
          </span>
        }
        subtitle={
          <BiText
            bn="আমাদের গ্রাহকদের সবচেয়ে পছন্দের পণ্যগুলো — সীমিত স্টক, তাই দ্রুত অর্ডার করুন।"
            en="The products our customers reach for most — limited stock, so order early."
          />
        }
        action={<ViewAll href="/products" label="সব পণ্য" labelEn="All products" />}
      />
      {products.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((p) => (
            <StaticProductCard key={p.id} product={toCardProduct(p)} />
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-neu-line/70 p-8 text-center text-[13.5px] text-sand-100/70">
          <LocalizedText
            bn="পণ্যের তালিকা এখন লোড হচ্ছে না — কয়েক সেকেন্ড পর আবার দেখা হবে।"
            en="The product list is loading — please check again in a moment."
          />
        </p>
      )}
    </section></Reveal>
    </>
  );
}

export function StoryBlock({
  headingBn,
  bodyBn,
}: {
  headingBn: string;
  bodyBn: string;
}) {
  return (
    <>
    <Reveal><section className="section cv-auto container-x">
      <div className="card relative overflow-hidden rounded-[2rem]">
        <div className="grid lg:grid-cols-2">
          <div className="relative min-h-[280px] lg:min-h-[420px]">
            <Image
              src={REMOTE_IMAGES.farm}
              alt="বিশ্বাস এগ্রোর খামার — ভোরে সবজি তোলা হচ্ছে"
              fill
              loading="lazy"
              fetchPriority="low"
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-transparent to-ink-950/70 lg:to-ink-850" />
          </div>
          <div className="flex flex-col justify-center p-6 sm:p-10">
            <span className="eyebrow mb-4">
              <BiText bn="খামার থেকে টেবিল" en="Farm to Table" />
            </span>
            <h2 className="h-section">{headingBn}</h2>
            <p className="mt-4 text-[15px] leading-relaxed text-sand-100/65">{bodyBn}</p>
            <ul className="mt-6 space-y-3">
              {[
                {
                  icon: Clock,
                  t: "৮ ঘণ্টার মধ্যে ঢাকায় ডেলিভারি",
                  te: "8-hour delivery inside Dhaka",
                  d: "সকালে তোলা, সন্ধ্যায় আপনার দরজায়",
                  de: "Harvested at dawn, delivered by evening",
                },
                {
                  icon: Snowflake,
                  t: "কোল্ড-চেইন প্যাকিং",
                  te: "Cold-chain packing",
                  d: "তাপমাত্রা নিয়ন্ত্রিত বক্সে সংরক্ষণ",
                  de: "Packed in temperature-controlled boxes",
                },
                {
                  icon: ShieldCheck,
                  t: "প্রতি ব্যাচে রেসিডিউ টেস্ট",
                  te: "Residue tested every batch",
                  d: "কোনো ক্ষতিকর পেস্টিসাইড নয়",
                  de: "No harmful pesticides",
                },
              ].map(({ icon: Icon, t, te, d, de }) => (
                <li key={t} className="flex gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-leaf-600/15 text-leaf-300">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-[13.5px] font-semibold">
                      <BiText bn={t} en={te} />
                    </p>
                    <p className="text-[12px] text-sand-100/70">
                      <BiText bn={d} en={de} />
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/farm" className="btn-primary">
                <BiText bn="আমাদের খামার দেখুন" en="Explore our farms" /> <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/about" className="btn-ghost">
                <BiText bn="আমাদের গল্প" en="Our story" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section></Reveal>
    <WhyChooseUs items={whyChooseUs} />    </>
  );
}

export function FreshPicks({ products }: { products: Product[] }) {
  return (
    <>
    <Reveal><section className="section cv-auto container-x">
      <SectionHeader
        eyebrow={<BiText bn="নতুন এসেছে" en="New Arrivals" />}
        title={<BiText bn="এই সপ্তাহে নতুন এসেছে" en="Fresh arrivals this week" />}
        subtitle={
          <BiText
            bn="মৌসুমের সেরা সংগ্রহ — সীমিত সময়ের জন্য।"
            en="Best picks of the season — available for a limited time."
          />
        }
        action={<ViewAll href="/products?sort=newest" label="সব নতুন" labelEn="All new" />}
      />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {products.map((p) => (
          <StaticProductCard key={p.id} product={toCardProduct(p)} />
        ))}
      </div>
    </section></Reveal>
    </>
  );
}

export function FarmerGrid({ farmers }: { farmers: Farmer[] }) {
  return (
    <>
    <Reveal><section className="section cv-auto container-x">
      <SectionHeader
        eyebrow={<BiText bn="আমাদের কৃষক" en="Our Farmers" />}
        title={<BiText bn="যাঁদের হাতের ছোঁয়ায় আপনার খাবার" en="The hands behind your food" />}
        subtitle={
          <BiText
            bn="প্রতিটি পণ্যের পেছনে একজন কৃষক আছেন — এবং তাঁর একটা নাম আছে।"
            en="Behind every product is a real farmer — and a name worth knowing."
          />
        }
        action={<ViewAll href="/farm" label="কৃষক পরিচিতি" labelEn="Meet farmers" />}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {farmers.slice(0, 4).map((f) => (
          <article key={f.id} className="card card-hover overflow-hidden">
            <div className="relative aspect-[4/3]">
              {f.image ? (
                <Image src={f.image} alt={f.name_bn} fill loading="lazy" fetchPriority="low" sizes="(max-width: 640px) 100vw, 25vw" className="object-cover" />
              ) : null}
              <div className="absolute inset-0 bg-gradient-to-t from-ink-950/95 via-ink-950/30 to-transparent" />
              <span className="absolute right-2.5 top-2.5 badge bg-ink-950/90 text-[#fceee6]">
                <BiText bn={`${f.years}+ বছর`} en={`${f.years}+ yrs`} />
              </span>
              <div className="absolute inset-x-0 bottom-0 p-3.5">
                <p className="text-[14px] font-semibold text-white">{f.name_bn}</p>
                <p className="flex items-center gap-1 text-[11.5px] text-[#fde68a]">
                  <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
                  <span>{f.location_bn}</span>
                </p>
              </div>
            </div>
            <div className="p-3.5">
              <p className="line-clamp-3 text-[12.5px] leading-relaxed text-sand-100/70">{f.story_bn}</p>
              <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-wider text-leaf-700">
                {f.specialty_bn}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section></Reveal>
    </>
  );
}

export function BlogGrid({ posts }: { posts: BlogPost[] }) {
  return (
    <>
    <Reveal><section className="section cv-auto container-x">
      <SectionHeader
        eyebrow={<BiText bn="ব্লগ ও স্বাস্থ্য টিপস" en="Blog & Health Tips" />}
        title={<BiText bn="স্বাস্থ্যকর খাওয়ার ছোট ছোট পাঠ" en="Short reads on healthy eating" />}
        subtitle={
          <BiText
            bn="মৌসুমি সবজি, অর্গানিক খাবার ও রেসিপি নিয়ে আমাদের লেখা।"
            en="Stories on seasonal produce, organic food and everyday recipes."
          />
        }
        action={<ViewAll href="/blog" label="সব লেখা" labelEn="All articles" />}
      />
      <div className="grid gap-4 md:grid-cols-3">
        {posts.map((p) => (
          <Link key={p.id} href={`/blog/${p.slug}`} className="card card-hover group overflow-hidden">
            <div className="relative aspect-[16/10] overflow-hidden">
              {p.cover ? (
                <Image src={p.cover} alt={p.title_bn} fill loading="lazy" fetchPriority="low" sizes="(max-width: 768px) 100vw, 33vw" className="object-cover transition-transform duration-500 group-hover:scale-105" />
              ) : null}
              <span className="absolute left-3 top-3 badge bg-leaf-700 text-white">
                {p.tag_bn}
              </span>
            </div>
            <div className="p-4">
              <p className="text-[11.5px] text-sand-100/60">
                <BiText
                  bn={`${p.read_minutes} মিনিট পড়া · ${new Date(p.published_at).toLocaleDateString("bn-BD", { day: "numeric", month: "long" })}`}
                  en={`${p.read_minutes} min read · ${new Date(p.published_at).toLocaleDateString("en-US", { day: "numeric", month: "long" })}`}
                />
              </p>
              <h3 className="mt-2 line-clamp-2 text-[15px] font-semibold leading-snug group-hover:text-leaf-200">
                {p.title_bn}
              </h3>
              <p className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-sand-100/70">{p.excerpt_bn}</p>
              <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-leaf-300">
                <BiText bn="পড়ুন" en="Read" /> <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section></Reveal>    </>
  );
}

export function Combos({ combos }: { combos: Combo[] }) {
  return (
    <>
    <CombosStrip combos={combos} />    </>
  );
}

export function LiveFarms() {
  return (
    <>
    <LiveFarmsStrip />    </>
  );
}

/* The spinning product ring below the subscription packages. Split out of the
   homepage module because its animation loop is the only client-side work in
   the middle of the page; code-splitting keeps it off the hero's critical path. */
export function ProductRing({
  products,
  categories,
  headingBn,
  spin,
  secondsPerTurn,
}: {
  products: RingProduct[];
  categories: Category[];
  headingBn: string;
  spin?: boolean;
  secondsPerTurn?: number;
}) {
  // Project down to the minimal fields RingShowcase actually reads so the
  // homepage RSC payload never serializes full product descriptions/metadata.
  const ringProducts: RingProduct[] = products.map((p) => ({
    id: p.id,
    slug: p.slug,
    name_bn: p.name_bn,
    name_en: p.name_en,
    price: p.price,
    compare_price: p.compare_price,
    unit: p.unit,
    unit_en: p.unit_en,
    image: p.image,
    stock: p.stock,
    category_id: p.category_id,
    badge_bn: p.badge_bn,
    rating: p.rating,
  }));
  const ringCategories = categories.map((c) => ({
    id: c.id,
    slug: c.slug,
    name_bn: c.name_bn,
    name_en: c.name_en,
    icon: c.icon,
  }));

  return (
    <RingShowcaseLazy
      products={ringProducts}
      categories={ringCategories}
      headingBn={headingBn}
      spin={spin}
      secondsPerTurn={secondsPerTurn}
    />
  );
}

export function Packages({ packages }: { packages: Package[] }) {
  return (
    <>
    <PackagesPreview packages={packages} />    </>
  );
}

export function Reviews({ reviews }: { reviews: Review[] }) {
  return (
    <>
    <Testimonials reviews={reviews} />    </>
  );
}

export function WhyChoose() {
  return (
    <>
    <WhyChooseUs items={whyChooseUs} />    </>
  );
}

export function Trust() {
  return (
    <>
    <TrustStrip />    </>
  );
}

/* FAQ block — the seeded `faq` row (sort 120) and /foisal/homepage's "কতটি প্রশ্ন"
   field both point here. Questions come from `faq_items`, flattened across
   groups and cut to `limit`; an empty list renders nothing rather than an
   empty accordion. */
export function FaqBlock({ items }: { items: { q: string; a: string }[] }) {
  if (!items.length) return null;
  return (
    <section className="section cv-auto container-x">
      <SectionHeader
        eyebrow={<BiText bn="সাহায্য কেন্দ্র" en="Help Center" />}
        title={<BiText bn="সাধারণ প্রশ্ন ও উত্তর" en="Frequently Asked Questions" />}
        subtitle={
          <BiText
            bn="ডেলিভারি, পেমেন্ট, রিটার্ন ও সাবস্ক্রিপশন নিয়ে যা জানতে চান।"
            en="Everything you want to know about delivery, payments, returns and subscriptions."
          />
        }
        action={<ViewAll href="/faq" label="সব প্রশ্ন" labelEn="All FAQs" />}
      />
      <div className="mx-auto max-w-3xl">
        <FaqAccordion items={items} />
      </div>
    </section>
  );
}
