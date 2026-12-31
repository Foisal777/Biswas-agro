import { db, isUniqueViolation } from "@/lib/db";
import { clientKey, created, handleError, rateLimitShared, tooMany } from "@/lib/api";
import { newsletterSchema } from "@/lib/validation";
import { notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    // Shared across instances, keyed on the platform-supplied client IP.
    const limited = await rateLimitShared(clientKey(req, "newsletter"), 5, 10 * 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const { email } = newsletterSchema.parse(await req.json());

    // Per-address cap too, so rotating IPs cannot hammer one inbox's row.
    const perEmail = await rateLimitShared(`newsletter-email:${email.trim().toLowerCase()}`, 3, 60 * 60_000);
    if (!perEmail.ok) return tooMany(perEmail.retryAfter);

    const { error } = await db().from("newsletter_subscribers").insert({ email });

    if (error) {
      /* Same answer as a fresh signup: telling the caller "already
         subscribed" would reveal who is on the list. */
      if (isUniqueViolation(error)) return created({ email });
      throw error;
    }

    await notifyAdmins({
      kind: "system",
      title: "নতুন নিউজলেটার সাবস্ক্রাইবার",
      body: email,
      link: adminHref("newsletter"),
    }).catch(() => {});

    return created({ email });
  } catch (error) {
    return handleError(error);
  }
}
