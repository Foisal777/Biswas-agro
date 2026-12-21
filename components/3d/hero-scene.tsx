"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { CATEGORY_IMAGES, REMOTE_IMAGES } from "@/lib/remote-images";

/**
 * HeroScene — the new 3D hero visual. No Three.js, no new dependency:
 *
 *  • a CSS-3D ring of produce cards (`rotateY + translateZ`, one shared
 *    perspective, slow spin, pauses on hover/focus) — distinct from the
 *    old single flat photo and from the product ring further down the page,
 *    which is a draggable shop cylinder; this one is pure showcase
 *  • layered floating cards with depth (translateZ + parallax on mouse move,
 *    written straight to the DOM, no React render per frame)
 *  • a lightweight <canvas> of drifting leaves over the top
 *
 * On phones the ring is hidden and a single stacked image + floating chips
 * take its place, so there is no layout shift and no tiny unreadable 3D.
 * `prefers-reduced-motion` stops the spin, the parallax and the leaves.
 */

const RING = [
  { key: "vegetables", label: "তাজা শাকসবজি", href: "/categories/shakshobji", img: CATEGORY_IMAGES.vegetables },
  { key: "fruits", label: "ফলমূল", href: "/categories/folmul", img: CATEGORY_IMAGES.fruits },
  { key: "dairy", label: "দুধ ও দুগ্ধজাত", href: "/categories/dudh-dudhgiyo", img: CATEGORY_IMAGES.dairy },
  { key: "eggs", label: "দেশি ডিম", href: "/categories/deshi-dim", img: CATEGORY_IMAGES.eggs },
  { key: "fish", label: "মাছ", href: "/categories/mach", img: CATEGORY_IMAGES.fish },
  { key: "honey", label: "মধু ও অর্গানিক", href: "/categories/modhu-organic", img: CATEGORY_IMAGES.honey },
];

function LeafCanvas({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    const ctx: CanvasRenderingContext2D = g;
    const c = canvas;
    let raf = 0;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const leaves = Array.from({ length: 14 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      s: 5 + Math.random() * 9,
      speed: 0.00035 + Math.random() * 0.0006,
      sway: 0.4 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.01,
      color: i % 3 === 0 ? "196,99,63" : i % 3 === 1 ? "21,101,52" : "120,180,80",
      alpha: 0.25 + Math.random() * 0.35,
    }));
    function resize() {
      const rect = c.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      c.width = Math.max(1, w * dpr);
      c.height = Math.max(1, h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let t = 0;
    let inView = true;
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting;
            if (inView && !raf && document.visibilityState === "visible") raf = requestAnimationFrame(frame);
          })
        : null;
    io?.observe(c);
    const onVis = () => {
      if (document.visibilityState === "visible" && inView && !raf) raf = requestAnimationFrame(frame);
    };
    document.addEventListener("visibilitychange", onVis);
    function frame() {
      if (!inView || document.visibilityState !== "visible") {
        raf = 0;
        return;
      }
      t += 1;
      ctx.clearRect(0, 0, w, h);
      for (const leaf of leaves) {
        leaf.y += leaf.speed;
        leaf.rot += leaf.rotSpeed;
        if (leaf.y > 1.08) {
          leaf.y = -0.08;
          leaf.x = Math.random();
        }
        const x = leaf.x * w + Math.sin(t * 0.008 + leaf.phase) * leaf.sway * 18;
        const y = leaf.y * h;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(leaf.rot);
        ctx.fillStyle = `rgba(${leaf.color},${leaf.alpha})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, leaf.s, leaf.s * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
    };
  }, []);

  return <canvas ref={ref} className={`leaf-canvas ${className}`} aria-hidden />;
}

export function HeroScene({ compact = false }: { compact?: boolean }) {
  const stageRef = useRef<HTMLDivElement>(null);

  function onMove(e: React.MouseEvent<HTMLDivElement>) {
    const el = stageRef.current;
    if (!el) return;
    if (window.matchMedia("(hover: none)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--px", px.toFixed(3));
    el.style.setProperty("--py", py.toFixed(3));
  }

  if (compact) {
    return (
      <div
        className="hero-scene-compact hidden lg:block"
        onMouseMove={onMove}
        onMouseLeave={() => {
          stageRef.current?.style.setProperty("--px", "0");
          stageRef.current?.style.setProperty("--py", "0");
        }}
        aria-hidden
      >
        <div ref={stageRef} className="hero-ring hero-ring-compact">
          {RING.slice(0, 4).map((item, i) => (
            <Link
              key={item.key}
              href={item.href}
              tabIndex={-1}
              className="hero-ring-card"
              style={{ "--i": i, "--n": 4 } as React.CSSProperties}
            >
              <Image src={item.img} alt="" fill sizes="180px" className="object-cover" loading="lazy" />
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="hero-scene" onMouseMove={onMove} onMouseLeave={() => {
      stageRef.current?.style.setProperty("--px", "0");
      stageRef.current?.style.setProperty("--py", "0");
    }}>
      <LeafCanvas className="absolute inset-0 h-full w-full" />
      {/* mobile fallback: one stacked image, no 3D ring */}
      <div className="hero-scene-mobile relative overflow-hidden rounded-[1.75rem] border border-forest-900/10 shadow-soft lg:hidden">
        <Image
          src={REMOTE_IMAGES.market}
          alt="খামার থেকে তোলা তাজা সবজি ও ফল"
          width={900}
          height={700}
          priority
          className="aspect-[4/3] w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/75 via-transparent to-transparent" />
        <p className="absolute bottom-3 left-3 right-3 rounded-2xl bg-white/95 px-3.5 py-2.5 text-[12.5px] font-semibold text-forest-900">
          আজ ভোর ৫টায় তোলা — সাভার · মধুপুর · যশোর
        </p>
      </div>

      {/* desktop: CSS-3D rotating produce ring + floating depth cards */}
      <div ref={stageRef} className="hero-scene-stage hidden lg:block">
        <div className="hero-parallax" aria-hidden>
          <div className="hero-float-card hero-float-a">
            <Image src={REMOTE_IMAGES.vegetables} alt="" width={360} height={260} className="h-full w-full object-cover" />
            <span>আজকের বাজার · ৳২৫ থেকে</span>
          </div>
          <div className="hero-float-card hero-float-b">
            <Image src={REMOTE_IMAGES.farm} alt="" width={300} height={220} className="h-full w-full object-cover" />
            <span>আমাদের খামার</span>
          </div>
          <div className="hero-float-card hero-float-c">
            <span className="hero-float-c-num">৪.৯/৫</span>
            <span>২,৪০০+ পরিবারের বিশ্বাস</span>
          </div>
        </div>
        <div className="hero-ring">
          {RING.map((item, i) => (
            <Link
              key={item.key}
              href={item.href}
              className="hero-ring-card"
              style={{ "--i": i, "--n": RING.length } as React.CSSProperties}
            >
              <Image src={item.img} alt={item.label} fill sizes="220px" className="object-cover" loading="lazy" />
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
        <p className="hero-scene-hint">ঘোরানো কার্ডে ক্লিক করে ক্যাটাগরি দেখুন →</p>
      </div>
    </div>
  );
}
