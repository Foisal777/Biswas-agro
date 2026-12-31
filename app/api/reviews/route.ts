import { db } from "@/lib/db";
import { clientKey, created, currentUser, fail, handleError, ok, rateLimitShared, sanitizeText, tooMany } from "@/lib/api";
import { reviewSchema } from "@/lib/validation";
import { getApprovedReviews } from "@/lib/data";
import { checkVerifiedPurchase } from "@/lib/reviews";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const productId = new URL(req.url).searchParams.get("product_id") ?? undefined;
    const reviews = await getApprovedReviews(productId, 20);
    return ok(reviews);
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: Request) {
  try {
    const limited = await rateLimitShared(clientKey(req, "review"), 5, 30 * 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const data = reviewSchema.parse(await req.json());

    const user = await currentUser();
    if (!user) return fail("রিভিউ দিতে লগইন করুন", 401);

    const perUser = await rateLimitShared(`review-user:${user.id}`, 5, 30 * 60_000);
    if (!perUser.ok) return tooMany(perUser.retryAfter);

    // A null product_id means "site-wide" testimonial.
    const productId =
      data.product_id === "00000000-0000-4000-8000-000000000000" ? null : data.product_id;

    // Strictly allow only customers who actually bought and received (`delivered`)
    // the product (via regular order or pre-order) to post a rating/review.
    const purchase = await checkVerifiedPurchase(user.id, productId);
    if (!purchase.eligible) {
      return fail(
        productId
          ? "শুধুমাত্র এই পণ্যটি ক্রয় ও গ্রহণ করা (ডেলিভার্ড) গ্রাহকরাই রেটিং ও মতামত দিতে পারবেন।"
          : "শুধুমাত্র আমাদের কাছ থেকে পণ্য ক্রয় ও গ্রহণ করা গ্রাহকরাই মতামত দিতে পারবেন।",
        403
      );
    }

    if (productId && purchase.alreadyReviewed) {
      return fail(
        "আপনি ইতিমধ্যে এই পণ্যের রিভিউ দিয়েছেন — 'আমার অর্ডার' পেজ থেকে সম্পাদনা করতে পারবেন।",
        409
      );
    }
    /* Site-wide testimonial: one per customer (see checkVerifiedPurchase). */
    if (!productId && purchase.alreadyReviewed) {
      return fail("আপনি ইতিমধ্যে একটি মতামত দিয়েছেন — প্রতিটি অ্যাকাউন্ট থেকে একবারই মতামত দেওয়া যায়।", 409);
    }

    const { data: review, error } = await db()
      .from("reviews")
      .insert({
        product_id: productId,
        order_id: purchase.orderId,
        sub_order_id: purchase.subOrderId,
        seller_id: purchase.sellerId,
        user_id: user.id,
        author_name: sanitizeText(data.name_bn, 60),
        author_location: sanitizeText(data.location_bn ?? "", 60) || null,
        rating: data.rating,
        comment: sanitizeText(data.comment, 600),
        is_verified_purchase: true,
        status: "published",
      })
      .select("id")
      .single();

    if (error) {
      if ((error as { code?: string }).code === "23505") {
        return fail(
          productId
            ? "এই পণ্যের রিভিউ আগেই দেওয়া হয়েছে — সম্পাদনা করুন।"
            : "আপনি ইতিমধ্যে একটি মতামত দিয়েছেন — প্রতিটি অ্যাকাউন্ট থেকে একবারই মতামত দেওয়া যায়।",
          409
        );
      }
      throw error;
    }
    return created({ id: review.id, published: true, verified: true });
  } catch (error) {
    return handleError(error);
  }
}
