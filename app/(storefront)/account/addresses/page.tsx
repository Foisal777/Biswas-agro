import type { Metadata } from "next";
import { currentUser } from "@/lib/api";
import { DbUnavailable } from "@/components/account/db-unavailable";
import { db, isDbConfigured } from "@/lib/db";
import { AddressManager } from "@/components/address-manager";
import type { Address } from "@/lib/types";

export const dynamic = "force-dynamic";

/* Private surface — keep it out of the index and out of snippets. */
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};


export default async function AddressesPage() {
  /* No database → do not crash; the panel explains why. */
  if (!isDbConfigured()) return <DbUnavailable />;

  const user = await currentUser();
  if (!user) return null;

  const { data } = await db()
    .from("addresses")
    .select("*")
    .eq("user_id", user.id)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: false });

  return <AddressManager initial={(data ?? []) as Address[]} />;
}
