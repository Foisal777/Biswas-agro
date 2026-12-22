import { db } from "@/lib/db";
import { clientIp, fail, handleError, ok, requirePermission } from "@/lib/api";
import { recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB
const BUCKET = "product-images";

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

/** Magic-byte sniff — a renamed executable or HTML file cannot pass as an image. */
function sniff(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const riff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  if (riff && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  const ftyp = bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  if (ftyp && bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66) {
    return "image/avif";
  }
  return null;
}

/**
 * Uploads a product image to Supabase Storage and returns its public URL.
 * Mirrors the MIME, magic-byte, media_assets, and audit defences of /api/foisal/media.
 */
export async function POST(req: Request) {
  try {
    const actor = await requirePermission("media.write");

    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) return fail("ফাইল পাওয়া যায়নি", 422);
    if (!EXT[file.type]) return fail("শুধু JPG, PNG, WebP বা AVIF ছবি আপলোড করুন", 415);
    if (file.size > MAX_BYTES) return fail("ছবির আকার ৪MB এর কম হতে হবে", 413);

    const bytes = new Uint8Array(await file.arrayBuffer());
    const sniffed = sniff(bytes);
    if (!sniffed || !EXT[sniffed]) return fail("ফাইলটি আসলে বৈধ ছবি নয়", 415);

    const ext = EXT[sniffed];
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const client = db();

    const { error } = await client.storage.from(BUCKET).upload(name, bytes, {
      contentType: sniffed,
      cacheControl: "31536000",
      upsert: false,
    });

    if (error) {
      return fail(
        `Storage আপলোড ব্যর্থ: ${error.message}. Supabase-এ "${BUCKET}" নামের পাবলিক বাকেট তৈরি করুন।`,
        502
      );
    }

    const { data } = client.storage.from(BUCKET).getPublicUrl(name);
    const url = data.publicUrl;

    await client
      .from("media_assets")
      .upsert(
        {
          bucket: BUCKET,
          path: name,
          url,
          mime: sniffed,
          bytes: bytes.byteLength,
          alt_bn: null,
          uploaded_by: actor.id,
        },
        { onConflict: "bucket,path" }
      );

    await recordAudit({
      actor,
      action: "create",
      entity: "media_assets",
      entityId: name,
      diff: { bucket: BUCKET, path: name, via: "upload" },
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });

    return ok({ url, name });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 401) return fail("অনুমতি নেই", 401);
    if (status === 403) return fail("এই কাজের অনুমতি আপনার নেই", 403);
    return handleError(error);
  }
}
