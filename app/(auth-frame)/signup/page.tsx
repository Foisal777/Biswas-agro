import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFrame } from "@/components/auth/auth-frame";
import { SignUpForm } from "@/components/auth/signup-form";

export const metadata: Metadata = {
  title: "সাইন আপ",
  description: "বিশ্বাস এগ্রোতে নতুন অ্যাকাউন্ট খুলুন — ৬৪ জেলায় ডেলিভারি, অর্ডার ট্র্যাকিং ও প্রিমিয়াম সুবিধা।",
  robots: { index: false, follow: true },
};

/** /signup — customer registration. */
export default function SignUpPage() {
  return (
    <AuthFrame
      eyebrow="নতুন অ্যাকাউন্ট"
      title="অ্যাকাউন্ট খুলুন"
      subtitle="এক মিনিটে অ্যাকাউন্ট — অর্ডার ট্র্যাক, ঠিকানা সেভ আর ক্যাশব্যাক পয়েন্ট।"
      footer="আপনার তথ্য শুধু অর্ডার ও ডেলিভারির জন্য ব্যবহার হয়।"
    >
      <Suspense
        fallback={
          <div className="h-[430px] animate-pulse rounded-xl bg-[#f4f1e7]" aria-label="লোড হচ্ছে" />
        }
      >
        <SignUpForm />
      </Suspense>
    </AuthFrame>
  );
}
