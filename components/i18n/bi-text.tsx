/**
 * Pure-CSS zero-fiber bilingual text helper.
 *
 * Works inside React Server Components without `"use client"` or `useLocale()`:
 * both spans render in the DOM and `app/globals.css` shows only the active
 * locale based on `<html data-locale="bn" | "en">`. Switching language flips
 * instantaneously in the same frame with zero React re-renders and zero
 * hydration cost.
 */
export function BiText({
  bn,
  en,
  className,
}: {
  bn: string;
  en?: string | null;
  className?: string;
}) {
  if (!en || en === bn) {
    return className ? <span className={className}>{bn}</span> : <>{bn}</>;
  }
  return (
    <>
      <span className={className ? `loc-bn ${className}` : "loc-bn"}>{bn}</span>
      <span className={className ? `loc-en ${className}` : "loc-en"}>{en}</span>
    </>
  );
}
