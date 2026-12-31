import { db } from "@/lib/db";
import { clientKey, created, handleError, rateLimitShared, sanitizeText, tooMany } from "@/lib/api";
import { contactSchema } from "@/lib/validation";
import { notifyAdmins } from "@/lib/notify";
import { adminHref } from "@/lib/paths";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    // Shared across instances, keyed on the platform-supplied client IP.
    const limited = await rateLimitShared(clientKey(req, "contact"), 4, 15 * 60_000);
    if (!limited.ok) return tooMany(limited.retryAfter);

    const data = contactSchema.parse(await req.json());

    // Each message notifies every admin: also cap per sender address and a
    // site-wide ceiling, so rotating IPs cannot flood the inbox.
    if (data.email) {
      const perEmail = await rateLimitShared(`contact-email:${data.email.trim().toLowerCase()}`, 4, 60 * 60_000);
      if (!perEmail.ok) return tooMany(perEmail.retryAfter);
    }
    const global = await rateLimitShared("contact-global", 60, 60 * 60_000);
    if (!global.ok) return tooMany(global.retryAfter);

    const { error } = await db().from("contact_messages").insert({
      name: sanitizeText(data.name, 80),
      email: data.email || null,
      phone: sanitizeText(data.phone ?? "", 20) || null,
      message: sanitizeText(data.message, 1200),
    });

    if (error) throw error;
    await notifyAdmins({
      kind: "system",
      title: `নতুন মেসেজ: ${sanitizeText(data.name, 60)}`,
      body: sanitizeText(data.message, 120),
      link: adminHref("messages"),
    }).catch(() => {});
    return created({ received: true });
  } catch (error) {
    return handleError(error);
  }
}
