"use client";

import { lazy, Suspense } from "react";

const ReviewForm = lazy(() =>
  import("@/components/review-form").then((m) => ({ default: m.ReviewForm }))
);

export function ReviewFormLazy({ productId }: { productId: string }) {
  return (
    <Suspense fallback={null}>
      <ReviewForm productId={productId} canReview loginNext="/products" />
    </Suspense>
  );
}
