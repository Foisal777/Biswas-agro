import { SiteShellSkeleton } from "@/components/ui/skeletons";

/**
 * app/(storefront)/loading.tsx — instant feedback on every navigation
 * ----------------------------------------------------------------------------
 * Every storefront route is dynamic (per-request CSP nonce, live catalogue), so
 * a tap can only be answered after the server has rendered the page. Without a
 * loading boundary the browser keeps showing the OLD page until then: the tap
 * looks ignored, the customer taps again, and the site feels slow even when the
 * render took 200 ms.
 *
 * This boundary is streamed the moment the navigation starts, so the shell
 * (header, announcement, footer — rendered by the storefront layout, which is
 * above this file) stays put and only the content area shows a skeleton. It
 * also matches the final layout box-for-box, so nothing shifts when the real
 * page swaps in.
 *
 * A page that can render immediately (client router cache hit — see
 * `experimental.staleTimes` in next.config.ts) never shows this at all.
 */
export default function StorefrontLoading() {
  /* Four cards is deliberate: on a phone the grid is two columns, so four
     placeholders already fill the visible area. Every extra placeholder is
     bytes the visitor receives and never sees — this stream is discarded the
     moment the real page arrives. */
  return <SiteShellSkeleton cards={4} strip={false} />;
}
