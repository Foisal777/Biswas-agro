import { REMOTE_IMAGES } from "@/lib/remote-images";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Radio, Video } from "lucide-react";
import { listFarms } from "@/lib/farms";
import { liveBadgeParts } from "@/lib/live-counts";

/* ==========================================================================
   LiveFarmsStrip — homepage teaser for the premium CCTV feature
   ========================================================================== */

const TYPE_BN: Record<string, string> = {
  vegetables: "শাকসবজি",
  dairy: "দুগ্ধ",
  poultry: "মুরগি ও ডিম",
  fish: "মাছ",
  fruits: "ফল",
};

export async function LiveFarmsStrip() {
  const farms = await listFarms({ limit: 4 });
  if (!farms.length) return null;

  const onlineCams = farms.reduce((n, f) => n + (f.online_cameras ?? 0), 0);
  const onlineTv = farms.reduce((n, f) => n + (f.tv_online ?? 0), 0);

  return (
    <section className="cv-auto border-y border-white/[0.06] bg-gradient-to-b from-ink-850/60 to-ink-900">
      <div className="container-x py-12 sm:py-16">
        <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="eyebrow mb-3">
              <Radio className="h-3.5 w-3.5" /> লাইভ ফার্ম
            </span>
            <h2 className="h-section">
              নিজের চোখে দেখুন — <span className="text-leaf-700">খামারে কী হচ্ছে</span>
            </h2>
            <p className="mt-2.5 max-w-xl text-[13.5px] leading-relaxed text-sand-100/60">
              {/* Channels count here too: a farm playing one free channel is
                  just as worth clicking as a farm with a camera. */}
              {[
                onlineCams ? `${bn(onlineCams)}টি ক্যামেরা` : "",
                onlineTv ? `${bn(onlineTv)}টি টিভি চ্যানেল` : "",
              ]
                .filter(Boolean)
                .join(" ও ") || "ভিডিও"}
              এখন লাইভ। সবজি তোলা, গাভীর দোহন, ডিম বাছাই — সবকিছু সম্পাদনাহীন।
            </p>
          </div>
          <Link href="/live" className="btn-ghost btn-sm shrink-0 self-start sm:self-auto">
            সব খামার দেখুন <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {farms.map((farm) => (
            <Link
              key={farm.id}
              href={`/live/farms/${farm.slug}`}
              className="group relative aspect-[4/3] overflow-hidden rounded-xl ring-1 ring-white/10 transition hover:ring-mint/40"
            >
              <Image
                src={farm.cover || REMOTE_IMAGES.farm}
                alt={farm.name_bn}
                fill
                sizes="(max-width:640px) 50vw, 25vw"
                className="object-cover opacity-65 transition duration-500 group-hover:scale-105 group-hover:opacity-80"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-scrim via-scrim/30 to-transparent" />

              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-red-700 px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide text-white">
                <span className="relative flex h-1 w-1" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-80" />
                  <span className="relative inline-flex h-1 w-1 rounded-full bg-white" />
                </span>
                লাইভ
              </span>

              <div className="absolute inset-x-2 bottom-2">
                <div className="flex items-center gap-2">
                  {farm.logo ? (
                    <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-lg bg-white ring-1 ring-white/80">
                      <Image src={farm.logo} alt="" fill sizes="28px" className="object-contain p-px" />
                    </span>
                  ) : null}
                  <p className="text-[11.5px] font-bold leading-tight text-white drop-shadow">{farm.name_bn}</p>
                </div>
                <p className={`${farm.logo ? "ml-9" : "mt-0.5"} flex items-center gap-1 text-[10px] text-white/90`}>
                  <Video className="h-2.5 w-2.5" aria-hidden />
                  {/* Was "০ ক্যামেরা" over a farm whose only video is a channel. */}
                  {liveBadgeParts(farm, bn).join(" · ") || "অফলাইন"} · {TYPE_BN[farm.type]}
                </p>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-mint/20 bg-leaf-900/20 px-4 py-3">
          <p className="flex-1 text-[12px] leading-relaxed text-sand-100/65">
            <span className="font-semibold text-leaf-700">১০ মিনিট ফ্রি</span> — কার্ড ছাড়াই সব ক্যামেরা দেখুন।
          </p>
          <Link href="/live/trial" className="btn-mint btn-sm shrink-0">
            ফ্রি ট্রায়াল
          </Link>
        </div>
      </div>
    </section>
  );
}

function bn(n: number): string {
  return String(n ?? 0).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
}
