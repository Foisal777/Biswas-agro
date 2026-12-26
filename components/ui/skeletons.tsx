/**
 * components/ui/skeletons.tsx — the storefront's "content is coming" shapes
 * ----------------------------------------------------------------------------
 * Pure Server Components: no JavaScript, no client bundle, no animation. They
 * are what `app/(storefront)/loading.tsx` streams while a dynamic page renders,
 * so the visitor gets an answer to the tap immediately instead of a frozen
 * screen.
 *
 * The boxes are sized like the real grid (2 columns on phones, 4 from lg) so
 * the swap does not shift anything — no layout shift, no scroll jump.
 */

/** One product-card placeholder, matching `components/product-card.tsx`. */
export function ProductCardSkeleton({ withBadge = false }: { withBadge?: boolean }) {
  return (
    <div className="rounded-xl border border-neu-line/60 bg-neu-surface p-2.5">
      <div className="skeleton aspect-square w-full rounded-lg" />
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="skeleton h-3 w-14" />
        {withBadge ? <div className="skeleton h-3 w-10" /> : null}
      </div>
      <div className="skeleton mt-2.5 h-3.5 w-3/4" />
      <div className="skeleton mt-2 h-3 w-1/2" />
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="skeleton h-5 w-16" />
        <div className="skeleton h-8 w-8 rounded-full" />
      </div>
    </div>
  );
}

/**
 * The generic page skeleton: heading, an optional horizontal strip, and the
 * card grid every catalogue-style screen ends in.
 */
export function SiteShellSkeleton({
  cards = 8,
  strip = true,
  label = "পেজ লোড হচ্ছে",
}: {
  cards?: number;
  strip?: boolean;
  label?: string;
}) {
  return (
    <div className="container-x py-8 sm:py-12" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>

      {/* breadcrumb */}
      <div className="mb-4 flex items-center gap-1.5">
        <div className="skeleton h-2.5 w-10" />
        <div className="skeleton h-2.5 w-2" />
        <div className="skeleton h-2.5 w-16" />
      </div>

      {/* heading + intro */}
      <div className="mb-7">
        <div className="skeleton h-7 w-48 sm:h-9 sm:w-64" />
        <div className="skeleton mt-3 h-3.5 w-full max-w-xl" />
        <div className="skeleton mt-2 h-3.5 w-2/3 max-w-md" />
      </div>

      {/* category / filter strip */}
      {strip ? (
        <div className="mb-6 flex gap-2 overflow-hidden">
          {[64, 84, 72, 96, 60].map((w, i) => (
            <div key={i} className="skeleton h-9 shrink-0 rounded-full" style={{ width: w }} />
          ))}
        </div>
      ) : null}

      {/* the card grid */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: cards }).map((_, i) => (
          <ProductCardSkeleton key={i} withBadge={i % 3 === 0} />
        ))}
      </div>
    </div>
  );
}

/** A count line ("১২টি পণ্য") placeholder — used above long lists. */
export function CountLineSkeleton() {
  return <div className="skeleton mb-5 h-3 w-24" aria-hidden />;
}
