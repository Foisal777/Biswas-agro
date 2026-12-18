import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFrame } from "@/components/auth/auth-frame";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "লগইন",
  description: "বিশ্বাস এগ্রো অ্যাকাউন্টে লগইন করুন — অর্ডার হিস্ট্রি, ঠিকানা ও প্রিমিয়াম স্ট্যাটাস এক জায়গায়।",
  robots: { index: false, follow: true },
};

/** /login — customer door. */
export default function LoginPage() {
  return (
    <AuthFrame
      eyebrow="লগইন"
      title="আবার স্বাগতম"
      subtitle="লগইন করে আপনার অর্ডার, ঠিকানা ও ক্যাশব্যাক এক জায়গায় দেখুন।"
      footer="লগইন করলে আপনার গেস্ট কার্টটা অ্যাকাউন্টে যোগ হয়ে যায়।"
    >
      <Suspense
        fallback={
          <div className="h-[320px] animate-pulse rounded-xl bg-[#f4f1e7]" aria-label="লোড হচ্ছে" />
        }
      >
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
