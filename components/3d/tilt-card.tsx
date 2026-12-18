"use client";

import { useRef, type ReactNode } from "react";

/**
 * TiltCard — mouse-move 3D tilt with a moving glare.
 *
 * No library, no React render per frame: the pointer handler writes
 * `transform` / glare position straight onto the DOM nodes, so a tilt is
 * 60 fps even on a mid-range phone. On touch devices and with
 * `prefers-reduced-motion` the card stays flat — the content is identical,
 * only the depth is skipped.
 */
export function TiltCard({
  children,
  className = "",
  maxTilt = 7,
  glare = true,
}: {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
  glare?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);

  function onMove(e: React.MouseEvent<HTMLDivElement>) {
    const el = wrapRef.current;
    if (!el) return;
    if (window.matchMedia("(hover: none)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(900px) rotateX(${(-py * maxTilt).toFixed(2)}deg) rotateY(${(px * maxTilt).toFixed(2)}deg) translateZ(0)`;
    if (glareRef.current) {
      glareRef.current.style.opacity = "1";
      glareRef.current.style.background = `radial-gradient(420px circle at ${(px + 0.5) * 100}% ${(py + 0.5) * 100}%, rgba(255,255,255,0.28), transparent 65%)`;
    }
  }

  function onLeave() {
    const el = wrapRef.current;
    if (!el) return;
    el.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)";
    if (glareRef.current) glareRef.current.style.opacity = "0";
  }

  return (
    <div
      className={`tilt-scene ${className}`}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
    >
      <div ref={wrapRef} className="tilt-card">
        {children}
        {glare ? <div ref={glareRef} className="tilt-glare" aria-hidden /> : null}
      </div>
    </div>
  );
}
