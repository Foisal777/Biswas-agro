"use client";

import { useState } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import { useAuth } from "@/components/auth/auth-context";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { StarRating, Spinner } from "./ui";

export function ReviewForm({
  productId,
  canReview,
  alreadyReviewed = false,
  loginNext = "/products",
}: {
  productId: string | null;
  /** When explicitly passed from the server, hides the form for non-buyers. */
  canReview?: boolean;
  alreadyReviewed?: boolean;
  loginNext?: string;
}) {
  const { t } = useLocale();
  const toast = useToast();
  const [rating, setRating] = useState(5);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [comment, setComment] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const { user, loading: authLoading } = useAuth();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: productId ?? "00000000-0000-4000-8000-000000000000",
          name_bn: name,
          location_bn: location,
          rating,
          comment,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const firstError = json.errors ? Object.values(json.errors)[0] : json.message;
        throw new Error(String(firstError ?? "সমস্যা হয়েছে"));
      }
      setDone(true);
      setName("");
      setLocation("");
      setComment("");
      setRating(5);
      toast.success(
        t("ধন্যবাদ! আপনার মতামত পেয়েছি", "Thanks! Your review was received"),
        t("আপনার মতামত এখনই প্রকাশিত হয়েছে।", "Your review is live now.")
      );
    } catch (err) {
      toast.error(t("মতামত পাঠানো যায়নি", "Could not submit review"), (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const gate =
    !authLoading && !user
      ? {
          h: t("আপনার মতামত দিন", "Share your experience"),
          p: t(
            "শুধুমাত্র এই পণ্যটি ক্রয় ও গ্রহণ করা গ্রাহকরাই রেটিং ও মতামত দিতে পারবেন — লগইন করুন।",
            "Only customers who bought and received this product can review — please log in."
          ),
          href: `/login?next=${encodeURIComponent(loginNext)}`,
          cta: t("লগইন করুন", "Log in"),
          cls: "btn-primary btn-sm mx-auto mt-4",
        }
      : !authLoading && user && canReview === false
        ? {
            h: t("শুধুমাত্র যাচাইকৃত ক্রেতাদের জন্য", "Verified buyers only"),
            p: t(
              "এই পণ্যটি কিনে ডেলিভারি পাওয়ার পর আপনি এখানে রেটিং ও মতামত দিতে পারবেন।",
              "You can rate and review this product after purchasing and receiving it."
            ),
            href: "/account/orders",
            cta: t("আমার অর্ডার দেখুন", "View my orders"),
            cls: "btn-ghost btn-sm mx-auto mt-4",
          }
        : !authLoading && user && (alreadyReviewed || done) && productId
          ? {
              h: t("ধন্যবাদ! আপনার রিভিউ সংরক্ষিত", "Thanks! Your review is saved"),
              p: t(
                "আপনি ইতিমধ্যে এই পণ্যের রিভিউ দিয়েছেন — 'আমার অর্ডার' থেকে সম্পাদনা করতে পারবেন।",
                "You already reviewed this product — edit it anytime from My Orders."
              ),
              href: "/account/orders",
              cta: t("আমার অর্ডার", "My orders"),
              cls: "btn-ghost btn-sm mx-auto mt-4",
            }
          : null;

  if (gate) {
    return (
      <div className="card p-5 text-center sm:p-6">
        <h3 className="text-[15px] font-semibold">{gate.h}</h3>
        <p className="mt-1 text-[12.5px] text-sand-100/70">{gate.p}</p>
        <Link href={gate.href} className={gate.cls}>
          {gate.cta}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card p-5 sm:p-6">
      <h3 className="text-[15px] font-semibold">
        {t("আপনার মতামত দিন", "Share your experience")}
      </h3>
      <p className="mt-1 text-[12px] text-sand-100/70">
        {t("আপনার রিভিউ অন্যদের সিদ্ধান্ত নিতে সাহায্য করে।", "Your review helps other families decide.")}
      </p>

      <div className="mt-4 flex items-center gap-3">
        <span className="text-[12.5px] text-sand-100/60">{t("রেটিং", "Rating")}:</span>
        <StarRating value={rating} onChange={setRating} size={22} />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">{t("আপনার নাম", "Your name")} *</span>
          <input
            required
            minLength={2}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
            placeholder={t("যেমন: রফিকুল ইসলাম", "e.g. Rafiqul Islam")}
          />
        </label>
        <label>
          <span className="label">{t("এলাকা", "Area")}</span>
          <input
            maxLength={60}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="input"
            placeholder={t("যেমন: উত্তরা, ঢাকা", "e.g. Uttara, Dhaka")}
          />
        </label>
      </div>

      <label className="mt-3 block">
        <span className="label">{t("আপনার মতামত", "Your review")} *</span>
        <textarea
          required
          minLength={5}
          maxLength={600}
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className="input resize-none"
          placeholder={t("পণ্যের কোয়ালিটি ও ডেলিভারি নিয়ে লিখুন…", "Tell us about quality and delivery…")}
        />
      </label>

      <button type="submit" disabled={loading} className="btn-primary mt-4 w-full sm:w-auto">
        {loading ? <Spinner /> : <Send className="h-4 w-4" />}
        {done ? t("আরেকটি পাঠান", "Send another") : t("মতামত পাঠান", "Submit review")}
      </button>
    </form>
  );
}
