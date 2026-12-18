import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthFrame } from "@/components/auth/auth-frame";
import { LoginForm } from "@/components/auth/login-form";
import { SUPABASE_PROJECT_REF } from "@/lib/env";
import { ADMIN_BASE } from "@/lib/paths";

export const metadata: Metadata = {
  title: "অ্যাডমিন লগইন",
  description: "বিশ্বাস এগ্রো অ্যাডমিন প্যানেল — শুধু অনুমোদিত অ্যাডমিন, ম্যানেজার ও স্টাফদের জন্য।",
  robots: { index: false, follow: false },
};

/**
 * /foisal/login — the operator door.
 *
 * Same LoginForm as /login, but in "panel" mode: no Google, no signup link,
 * and the session is thrown away unless profiles.role is admin/manager/staff.
 * The project ref is printed so that a login that lands on the wrong database
 * is obvious at a glance instead of being blamed on the password.
 */
export default function AdminLoginPage() {
  return (
    <AuthFrame
      variant="panel"
      eyebrow="নিরাপত্তা"
      title="অ্যাডমিন প্যানেল"
      subtitle="শুধু অনুমোদিত অ্যাকাউন্ট। ইমেইল ও পাসওয়ার্ড দিন — রোল যাচাই করে প্যানেল খুলবে।"
      footer={
        <>
          Build এনভায়রনমেন্ট: {process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "local"}
          {SUPABASE_PROJECT_REF ? <> · Supabase project: {SUPABASE_PROJECT_REF}</> : null}
        </>
      }
    >
      <Suspense
        fallback={<div className="h-[300px] animate-pulse rounded-xl bg-white/10" aria-label="লোড হচ্ছে" />}
      >
        <LoginForm admin adminBase={ADMIN_BASE} />
      </Suspense>
    </AuthFrame>
  );
}
