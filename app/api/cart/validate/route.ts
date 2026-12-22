import { NextResponse } from "next/server";
import { z } from "zod";
import { isDbConfigured } from "@/lib/db";
import { dbCatalogueEmpty } from "@/lib/data";
import { getProductsByIds, getProductsBySlugs, getCombosBySlugs, getCombos } from "@/lib/queries";
import { FALLBACK_COMBOS, FALLBACK_PRODUCTS } from "@/lib/fallback-catalog";
import { handleError } from "@/lib/api";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        kind: z.enum(["product", "combo"]).default("product"),
        slug: z.string().trim().max(120).optional(),
        quantity: z.number().int().min(1).max(99).default(1),
      })
    )
    .max(60),
});

type Line = {
  /** The id the client should now use — a repaired id when the row was re-keyed. */
  id: string;
  kind: "product" | "combo";
  slug: string | null;
  ok: boolean;
  name: string;
  name_en?: string;
  unit?: string;
  image?: string | null;
  price: number;
  stock: number;
  reason?: string;
};

/**
 * POST /api/cart/validate
 *
 * Cheap, read-only re-check of a cart (or guest recently-viewed list) against
 * the live catalogue. Demo fallback rows are consulted ONLY when the DB is
 * unconfigured, genuinely unseeded, or the read errored — never when a live
 * DB confirms a product/combo was deleted.
 */
export async function POST(req: Request) {
  try {
    const { items } = bodySchema.parse(await req.json());
    if (!items.length) return NextResponse.json({ ok: true, data: { lines: [] } });

    const productIds = Array.from(
      new Set(items.filter((i) => i.kind === "product" && UUID_RE.test(i.id)).map((i) => i.id))
    );
    const productSlugs = Array.from(
      new Set(items.filter((i) => i.kind === "product" && i.slug).map((i) => i.slug as string))
    );
    const needsCombos = items.some((i) => i.kind === "combo");
    const comboSlugs = Array.from(
      new Set(items.filter((i) => i.kind === "combo" && i.slug).map((i) => i.slug as string))
    );

    const dbReady = isDbConfigured();
    let productsFailed = !dbReady;
    let combosFailed = !dbReady;

    const [byId, bySlug, allCombos, combosBySlug, catalogueEmpty] = await Promise.all([
      dbReady && productIds.length
        ? getProductsByIds(productIds).catch(() => {
            productsFailed = true;
            return [];
          })
        : Promise.resolve([]),
      dbReady && productSlugs.length
        ? getProductsBySlugs(productSlugs).catch(() => {
            productsFailed = true;
            return [];
          })
        : Promise.resolve([]),
      dbReady && needsCombos
        ? getCombos().catch(() => {
            combosFailed = true;
            return [];
          })
        : Promise.resolve([]),
      dbReady && comboSlugs.length
        ? getCombosBySlugs(comboSlugs).catch(() => {
            combosFailed = true;
            return [];
          })
        : Promise.resolve([]),
      dbReady ? dbCatalogueEmpty().catch(() => false) : Promise.resolve(true),
    ]);

    const useFallbackProducts = productsFailed || catalogueEmpty;
    const useFallbackCombos = combosFailed || catalogueEmpty;
    const products = useFallbackProducts ? [...byId, ...bySlug, ...FALLBACK_PRODUCTS] : [...byId, ...bySlug];
    const combos = useFallbackCombos ? [...allCombos, ...combosBySlug, ...FALLBACK_COMBOS] : [...allCombos, ...combosBySlug];

    const lines: Line[] = items.map((item) => {
      if (item.kind === "product") {
        const product =
          products.find((p) => p.id === item.id) ??
          (item.slug ? products.find((p) => p.slug === item.slug) : undefined);

        if (!product || (product.approval_status && product.approval_status !== "approved")) {
          return {
            id: item.id,
            kind: "product",
            slug: item.slug ?? null,
            ok: false,
            name: "",
            price: 0,
            stock: 0,
            reason: "পণ্যটি আর বিক্রিতে নেই",
          };
        }
        const reason =
          product.is_active === false
            ? "পণ্যটি বন্ধ আছে"
            : product.stock <= 0
              ? "স্টক শেষ"
              : undefined;
        return {
          id: product.id,
          kind: "product",
          slug: product.slug,
          ok: !reason,
          name: product.name_bn,
          name_en: product.name_en ?? product.name_bn,
          unit: product.unit ?? "",
          image: product.image ?? null,
          price: Number(product.price),
          stock: product.stock,
          reason,
        };
      }

      const combo =
        combos.find((c) => c.id === item.id) ??
        (item.slug ? combos.find((c) => c.slug === item.slug) : undefined);

      if (!combo) {
        return {
          id: item.id,
          kind: "combo",
          slug: item.slug ?? null,
          ok: false,
          name: "",
          price: 0,
          stock: 0,
          reason: "কম্বোটি আর পাওয়া যাচ্ছে না",
        };
      }
      return {
        id: combo.id,
        kind: "combo",
        slug: combo.slug,
        ok: combo.is_active !== false,
        name: combo.name_bn,
        name_en: combo.name_en ?? combo.name_bn,
        unit: "কম্বো",
        image: combo.image ?? null,
        price: Number(combo.price),
        stock: 99,
        reason: combo.is_active === false ? "কম্বোটি বন্ধ আছে" : undefined,
      };
    });

    return NextResponse.json({ ok: true, data: { lines } });
  } catch (error) {
    console.error("[cart/validate] failed:", (error as Error).message, error);
    return handleError(error);
  }
}
