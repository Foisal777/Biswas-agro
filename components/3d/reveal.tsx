import type { ReactNode } from "react";

/**
 * Reveal — lightweight structural wrapper.
 *
 * Previously hid SSR sections at `opacity: 0` and subscribed every block to an
 * IntersectionObserver on mount, delaying visual completeness (Speed Index)
 * on both desktop and mobile and adding hydration work. Keeping the wrapper
 * preserves layout classes without blocking first paint or main-thread time.
 */
export function Reveal({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return <div className={className ? `reveal ${className}` : "reveal"}>{children}</div>;
}
