import type { Metadata } from "next";

import { AuthFrame } from "@/components/auth/auth-frame";
import { ForgotForm } from "@/components/auth/forgot-form";

export const metadata: Metadata = {
  title: "পাসওয়ার্ড রিসেট",
  description: "পাসওয়ার্ড ভুলে গেছেন? ইমেইলে রিসেট লিংক নিন।",
  robots: { index: false, follow: false },
};

/** /forgot-password — recovery link request. */
export default function ForgotPasswordPage() {
  return (
    <AuthFrame
      eyebrow="অ্যাকাউন্ট উদ্ধার"
      title="পাসওয়ার্ড ভুলে গেছেন?"
      subtitle="অ্যাকাউন্টের ইমেইল দিন — একটি রিসেট লিংক পাঠিয়ে দিচ্ছি।"
      footer="নতুন পাসওয়ার্ড সেট করার পর সব ডিভাইসে আবার লগইন করতে হবে।"
    >
      <ForgotForm />
    </AuthFrame>
  );
}
