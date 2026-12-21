"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  clearBuildCacheAndReload,
  isChunkLoadError,
  recoverFromStaleChunks,
} from "@/lib/chunk-recovery";

/* ==========================================================================
   Global error boundary (root layout / hydration / post-deploy crashes)
   --------------------------------------------------------------------------
   `app/error.tsx` and `app/(storefront)/error.tsx` cannot catch errors thrown
   above their segment boundary (RootLayout, Providers, root hydration or
   chunk-load mismatches during a deploy transition). Without this file Next.js
   shows its raw English "Application error: a client-side exception has
   occurred" dead-end screen.

   Intentionally self-contained: no Providers, no useLocale, no Next <Link> —
   only plain HTML/CSS and a hard `<a href="/">` fallback so recovery works
   even when the router or layout state itself is broken.
   ========================================================================== */

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [recovering, setRecovering] = useState(false);
  const attempted = useRef(false);

  useEffect(() => {
    console.error("[global-error]", error?.message, error?.digest ?? "");
    if (attempted.current) return;
    attempted.current = true;
    if (!isChunkLoadError(error)) return;

    void recoverFromStaleChunks().then((started) => {
      if (started) setRecovering(true);
    });
    const guard = window.setTimeout(() => setRecovering(false), 4000);
    return () => window.clearTimeout(guard);
  }, [error]);

  return (
    <html lang="bn">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          background:
            "radial-gradient(60% 45% at 50% -10%, rgba(255,253,246,0.95), #E3E8F0 70%)",
          color: "#1c1917",
          fontFamily:
            'system-ui, -apple-system, "Segoe UI", "Hind Siliguri", sans-serif',
        }}
      >
        <main
          style={{
            maxWidth: "420px",
            width: "100%",
            textAlign: "center",
            background: "rgba(255,255,255,0.86)",
            border: "1px solid rgba(15,61,34,0.12)",
            borderRadius: "24px",
            padding: "32px 24px",
            boxShadow: "0 18px 42px -24px rgba(15,61,34,0.28)",
          }}
        >
          <div aria-hidden style={{ display: "flex", justifyContent: "center", color: "#c2410c" }}>
            <AlertTriangle size={24} strokeWidth={1.75} />
          </div>
          {recovering ? (
            <>
              <h1 style={{ margin: "16px 0 8px", fontSize: "22px", fontWeight: 700 }}>
                এক মুহূর্ত…
              </h1>
              <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.6, color: "#3d5444" }}>
                নতুন সংস্করণ এসেছে — পৃষ্ঠাটি নিজে থেকেই রিফ্রেশ হচ্ছে।
              </p>
            </>
          ) : (
            <>
              <h1 style={{ margin: "16px 0 8px", fontSize: "22px", fontWeight: 700 }}>
                কিছু একটা ভুল হয়েছে
              </h1>
              <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.6, color: "#3d5444" }}>
                দুঃখিত, পৃষ্ঠাটি লোড করতে সমস্যা হয়েছে। আবার চেষ্টা করুন অথবা ক্যাশ মুছে
                পুনরায় লোড করুন।
              </p>
              <div
                style={{
                  marginTop: "20px",
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "center",
                  gap: "10px",
                }}
              >
                <button
                  type="button"
                  onClick={() => reset()}
                  style={{
                    minHeight: "44px",
                    padding: "0 20px",
                    borderRadius: "999px",
                    border: "none",
                    background: "#c2410c",
                    color: "#fff",
                    fontSize: "14px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  আবার চেষ্টা করুন
                </button>
                {/* Intentional hard navigation so recovery works even if the Next router crashed. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a
                  href="/"
                  style={{
                    minHeight: "44px",
                    padding: "0 20px",
                    borderRadius: "999px",
                    border: "1px solid rgba(15,61,34,0.22)",
                    background: "#fff",
                    color: "#1c1917",
                    fontSize: "14px",
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    textDecoration: "none",
                  }}
                >
                  হোমে ফিরুন
                </a>
              </div>
              <button
                type="button"
                onClick={() => void clearBuildCacheAndReload()}
                style={{
                  marginTop: "14px",
                  background: "none",
                  border: "none",
                  color: "#c2410c",
                  fontSize: "12.5px",
                  fontWeight: 600,
                  textDecoration: "underline",
                  cursor: "pointer",
                }}
              >
                তবু না হলে — পুরনো ক্যাশ মুছে আবার লোড করুন
              </button>
              {error?.digest ? (
                <p
                  style={{
                    margin: "18px 0 0",
                    fontSize: "11px",
                    fontFamily: "monospace",
                    color: "rgba(15,61,34,0.45)",
                  }}
                >
                  রেফারেন্স: {error.digest}
                </p>
              ) : null}
            </>
          )}
        </main>
      </body>
    </html>
  );
}
