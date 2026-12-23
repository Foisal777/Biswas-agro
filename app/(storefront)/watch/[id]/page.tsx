import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Play } from "lucide-react";
import { BackLink } from "@/components/back-link";
import { decodeRouteParam } from "@/lib/format";
import { getHeroSlides } from "@/lib/content";
import { absoluteImageUrl, absoluteMediaUrl, absoluteUrl, breadcrumbLd, dynamicAlternates, jsonLdScript, videoObjectLd } from "@/lib/seo";

/* Watch pages for the hero banner videos. Google's video indexing only
   considers a video when it sits on a watch page — a page whose main
   purpose is showing that single video. The homepage hero is a marketing
   carousel, so its videos were reported as "Video isn't on a watch page";
   this route gives each banner video its own page instead. Only slides
   that actually have a video_url get a page: an image-only slide 404s
   here rather than rendering a thin duplicate of the homepage. */
export const revalidate = 3600;

async function findVideoSlide(id: string) {
  const slides = await getHeroSlides().catch(() => []);
  return slides.find((slide) => slide.id === id && slide.video_url) ?? null;
}

export async function generateStaticParams() {
  const slides = await getHeroSlides().catch(() => []);
  return slides.filter((slide) => slide.video_url).map((slide) => ({ id: slide.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id: rawId } = await params;
  const slide = await findVideoSlide(decodeRouteParam(rawId));
  if (!slide) return { title: "ভিডিও পাওয়া যায়নি" };

  const thumbnail = absoluteImageUrl(slide.image_url);
  return {
    title: slide.title_bn,
    description: slide.subtitle_bn ?? undefined,
    alternates: dynamicAlternates(`/watch/${slide.id}`),
    openGraph: {
      title: `${slide.title_bn} | বিশ্বাস এগ্রো`,
      description: slide.subtitle_bn ?? undefined,
      url: `/watch/${slide.id}`,
      type: "video.other",
      images: thumbnail ? [{ url: thumbnail, alt: slide.alt_bn ?? slide.title_bn }] : undefined,
    },
  };
}

export default async function WatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  const slide = await findVideoSlide(decodeRouteParam(rawId));
  if (!slide) notFound();

  const thumbnail = absoluteImageUrl(slide.image_url);
  const contentUrl = absoluteMediaUrl(slide.video_url);
  const videoLd = videoObjectLd({
    name: slide.title_bn,
    description: slide.subtitle_bn,
    thumbnailUrl: thumbnail,
    contentUrl,
    embedUrl: absoluteUrl(`/watch/${slide.id}`),
    uploadDate: slide.created_at,
  });

  return (
    <div className="container-x py-6 sm:py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(videoLd) }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(
            breadcrumbLd([
              { name: "হোম", href: "/" },
              { name: slide.title_bn },
            ])
          ),
        }}
      />

      <BackLink fallback="/" label="হোমে ফিরে যান" className="mb-4" />
      <nav aria-label="ব্রেডক্রাম্ব" className="mb-5 flex flex-wrap items-center gap-1 text-[12px] text-sand-100/60">
        <Link href="/" className="hover:text-leaf-200">হোম</Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-sand-100/80">{slide.title_bn}</span>
      </nav>

      <h1 className="mb-5 max-w-2xl text-[24px] font-bold leading-tight sm:text-[32px]">{slide.title_bn}</h1>

      {/* The video leads the page — one player, above the fold, no
          click-to-load cover, so Google's rendered-HTML check sees it. */}
      <div className="overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
        <video
          src={slide.video_url ?? undefined}
          poster={slide.image_url ?? undefined}
          controls
          playsInline
          preload="metadata"
          className="aspect-video h-full w-full object-contain"
        />
      </div>

      {slide.subtitle_bn ? (
        <p className="mt-5 max-w-2xl text-[14px] leading-relaxed text-sand-100/70">{slide.subtitle_bn}</p>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2">
        {slide.cta_label_bn && slide.cta_href ? (
          <Link href={slide.cta_href} className="btn-primary">
            <Play className="h-4 w-4" aria-hidden />
            {slide.cta_label_bn}
          </Link>
        ) : null}
        {slide.secondary_label_bn && slide.secondary_href ? (
          <Link href={slide.secondary_href} className="btn-ghost">
            {slide.secondary_label_bn}
          </Link>
        ) : null}
        <Link href="/products" className="btn-ghost">সব পণ্য দেখুন</Link>
      </div>
    </div>
  );
}
