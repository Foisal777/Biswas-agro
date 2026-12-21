"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Eye, Globe, Monitor, RefreshCw, Smartphone } from "lucide-react";
import { adminHref } from "@/lib/paths";
import { money, toBn } from "@/lib/format";
import { BiText } from "@/components/i18n/bi-text";
import type { LivePresenceSnapshot } from "@/app/api/foisal/presence/route";

const POLL_MS = 3_000;

function friendlyPageLabel(path: string): { bn: string; en: string } {
  if (path === "/") return { bn: "হোমপেজ", en: "Homepage" };
  if (path === "/products") return { bn: "সব পণ্য", en: "All Products" };
  if (path.startsWith("/products/")) return { bn: `পণ্য: ${decodeURIComponent(path.slice(10))}`, en: `Product: ${decodeURIComponent(path.slice(10))}` };
  if (path === "/categories") return { bn: "ক্যাটাগরি", en: "Categories" };
  if (path.startsWith("/categories/")) return { bn: `ক্যাটাগরি: ${decodeURIComponent(path.slice(12))}`, en: `Category: ${decodeURIComponent(path.slice(12))}` };
  if (path === "/combos" || path.startsWith("/combos/")) return { bn: "কম্বো বক্স", en: "Combos" };
  if (path === "/cart") return { bn: "কার্ট", en: "Cart" };
  if (path === "/checkout") return { bn: "চেকআউট", en: "Checkout" };
  if (path === "/live" || path.startsWith("/live/")) return { bn: "লাইভ ফার্ম", en: "Live Farms" };
  if (path === "/login" || path === "/signup") return { bn: "লগইন / সাইনআপ", en: "Login / Signup" };
  if (path.startsWith("/account")) return { bn: "কাস্টমার অ্যাকাউন্ট", en: "Customer Account" };
  if (path === "/subscription") return { bn: "সাবস্ক্রিপশন", en: "Subscriptions" };
  if (path === "/blog" || path.startsWith("/blog/")) return { bn: "ব্লগ", en: "Blog" };
  if (path === "/offers") return { bn: "অফার", en: "Offers" };
  return { bn: path, en: path };
}

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("bn-BD", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

export function LiveVisitorsPanel({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<LivePresenceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await fetch("/api/foisal/presence", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; message?: string; data?: LivePresenceSnapshot }
        | null;
      if (!res.ok || !json?.ok || !json.data) {
        setError(json?.message ?? "লাইভ ডেটা লোড করা যায়নি");
        return;
      }
      setData(json.data);
      setError(null);
    } catch {
      setError("নেটওয়ার্ক সমস্যার কারণে লাইভ ডেটা আপডেট হয়নি");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);

    let alive = true;
    let subscribed = false;
    let stopRealtime: (() => void) | undefined;

    void import("@/lib/presence-realtime").then((rt) => {
      if (!alive) return;
      stopRealtime = rt.subscribeAdminPresence(
        () => {
          if (alive && document.visibilityState === "visible") void load(false);
        },
        (isSub) => {
          subscribed = isSub;
        }
      );
    });

    // Fallback poll while Realtime is disconnected; keeps live view reliable on strict networks.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !subscribed) {
        void load(false);
      }
    }, POLL_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") void load(false);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      alive = false;
      stopRealtime?.();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const products = compact ? (data?.products ?? []).slice(0, 6) : (data?.products ?? []);
  const pages = compact ? (data?.pages ?? []).slice(0, 6) : (data?.pages ?? []);
  const maxPageViewers = Math.max(1, ...pages.map((p) => p.viewers));

  return (
    <section className="card overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neu-line/60 bg-[#fceee6]/55 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#c2410c] opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#c2410c]" />
          </span>
          <div>
            <h2 className="text-[14px] font-bold text-[#1c1917]">
              <BiText bn="রিয়েল-টাইম ভিজিটর মনিটর" en="Real-Time Visitor Monitor" />
            </h2>
            <p className="text-[11px] text-[#57534e]">
              <BiText
                bn="ইনস্ট্যান্ট লাইভ আপডেট · গত ৯০ সেকেন্ডে সক্রিয়"
                en="Instant live updates · active in last 90s"
              />
              {data?.updatedAt ? ` · ${formatClock(data.updatedAt)}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2d8c9] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#1c1917] transition hover:border-[#c2410c]/40 hover:bg-[#faf7f2] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <BiText bn="রিফ্রেশ" en="Refresh" />
          </button>
          {compact ? (
            <Link
              href={adminHref("live-visitors")}
              className="inline-flex items-center gap-1 rounded-lg bg-[#c2410c] px-2.5 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-[#9a3412]"
            >
              <BiText bn="বিস্তারিত →" en="Full view →" />
            </Link>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-[11.5px] text-red-700 sm:px-5">
          {error}
        </div>
      ) : null}

      {/* Top live counters */}
      <div className="grid grid-cols-3 divide-x divide-neu-line/50 border-b border-neu-line/50 bg-white">
        <div className="p-3.5 sm:p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#57534e]">
            <Globe className="h-3.5 w-3.5 text-[#c2410c]" />
            <BiText bn="এখন সাইটে" en="On Site Now" />
          </div>
          <p className="mt-1 text-2xl font-extrabold leading-none text-[#1c1917] sm:text-3xl">
            {loading ? "…" : toBn(data?.siteViewers ?? 0)}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] text-[#6b645c]">
            <span className="inline-flex items-center gap-0.5">
              <Smartphone className="h-3 w-3" /> {toBn(data?.mobileViewers ?? 0)}
            </span>
            <span className="inline-flex items-center gap-0.5">
              <Monitor className="h-3 w-3" /> {toBn(data?.desktopViewers ?? 0)}
            </span>
          </p>
        </div>

        <div className="p-3.5 sm:p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#57534e]">
            <Eye className="h-3.5 w-3.5 text-[#c2410c]" />
            <BiText bn="পণ্য দেখছেন" en="Viewing Products" />
          </div>
          <p className="mt-1 text-2xl font-extrabold leading-none text-[#c2410c] sm:text-3xl">
            {loading ? "…" : toBn(data?.productPageViewers ?? 0)}
          </p>
          <p className="mt-1 text-[10.5px] text-[#6b645c]">
            <BiText
              bn={`${toBn(data?.products.length ?? 0)}টি ভিন্ন পণ্য`}
              en={`${data?.products.length ?? 0} distinct products`}
            />
          </p>
        </div>

        <div className="p-3.5 sm:p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#57534e]">
            <span className="inline-block h-2 w-2 rounded-full bg-[#f59e0b]" />
            <BiText bn="সক্রিয় পেজ" en="Active Pages" />
          </div>
          <p className="mt-1 text-2xl font-extrabold leading-none text-[#1c1917] sm:text-3xl">
            {loading ? "…" : toBn(data?.pages.length ?? 0)}
          </p>
          <p className="mt-1 text-[10.5px] text-[#6b645c]">
            <BiText bn="সব ট্যাব ও ডিভাইস" en="All live tabs" />
          </p>
        </div>
      </div>

      {/* Live breakdown */}
      <div className="grid gap-0 divide-y divide-neu-line/50 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Products being viewed right now */}
        <div className="p-4 sm:p-5">
          <h3 className="mb-3 flex items-center justify-between text-[12.5px] font-bold text-[#1c1917]">
            <BiText bn="কোন পণ্য এখন কতজন দেখছেন" en="Products Being Viewed Now" />
            <span className="text-[10.5px] font-medium text-[#6b645c]">
              <BiText bn="সর্বোচ্চ দর্শক আগে" en="Sorted by viewers" />
            </span>
          </h3>

          {loading ? (
            <p className="py-6 text-center text-[12px] text-[#6b645c]">
              <BiText bn="লোড হচ্ছে…" en="Loading…" />
            </p>
          ) : products.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#e2d8c9] bg-[#faf7f2] px-4 py-7 text-center text-[12px] text-[#6b645c]">
              <BiText
                bn="এখন কোনো পণ্যের পেজে ভিজিটর নেই"
                en="No visitors on product pages right now"
              />
            </div>
          ) : (
            <ul className="space-y-2">
              {products.map((p) => (
                <li
                  key={p.product_id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#e2d8c9]/80 bg-[#faf7f2]/70 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {p.image ? (
                      <Image
                        src={p.image}
                        alt={p.name_bn}
                        width={36}
                        height={36}
                        className="h-9 w-9 shrink-0 rounded-lg border border-[#e2d8c9] object-cover"
                      />
                    ) : (
                      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#e2d8c9] bg-[#f1ebe1] text-[12px] font-bold text-[#9a3412]">
                        {p.name_bn.slice(0, 1)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <Link
                        href={`/products/${p.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1 truncate text-[12.5px] font-semibold text-[#1c1917] hover:text-[#c2410c]"
                      >
                        <span className="truncate">{p.name_bn}</span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-50" />
                      </Link>
                      <p className="text-[10.5px] text-[#6b645c]">
                        {money(Number(p.price), true)} ·{" "}
                        <BiText
                          bn={`মোবাইল ${toBn(p.mobile_viewers)}`}
                          en={`${p.mobile_viewers} mobile`}
                        />
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#fceee6] px-2.5 py-1 text-[11.5px] font-bold text-[#9a3412]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#c2410c]" />
                    <BiText bn={`${toBn(p.viewers)} জন`} en={`${p.viewers}`} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Active pages breakdown */}
        <div className="p-4 sm:p-5">
          <h3 className="mb-3 flex items-center justify-between text-[12.5px] font-bold text-[#1c1917]">
            <BiText bn="কোন পেজে এখন কতজন আছেন" en="Active Pages Right Now" />
            <span className="text-[10.5px] font-medium text-[#6b645c]">
              <BiText bn="লাইভ সেশন" en="Live sessions" />
            </span>
          </h3>

          {loading ? (
            <p className="py-6 text-center text-[12px] text-[#6b645c]">
              <BiText bn="লোড হচ্ছে…" en="Loading…" />
            </p>
          ) : pages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#e2d8c9] bg-[#faf7f2] px-4 py-7 text-center text-[12px] text-[#6b645c]">
              <BiText bn="এখন সাইটে কোনো সক্রিয় ভিজিটর নেই" en="No active visitors on the site right now" />
            </div>
          ) : (
            <ul className="space-y-2.5">
              {pages.map((pg) => {
                const label = friendlyPageLabel(pg.path);
                const pct = Math.max(8, Math.round((pg.viewers / maxPageViewers) * 100));
                return (
                  <li key={pg.path} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="truncate font-medium text-[#1c1917]">
                        <BiText bn={label.bn} en={label.en} />
                      </span>
                      <span className="shrink-0 font-bold text-[#9a3412]">
                        <BiText bn={`${toBn(pg.viewers)} জন`} en={`${pg.viewers}`} />
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#f1ebe1]">
                      <div
                        className="h-full rounded-full bg-[#c2410c] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
