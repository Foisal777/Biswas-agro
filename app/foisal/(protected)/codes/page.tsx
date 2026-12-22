import { db, isDbConfigured } from "@/lib/db";
import { CodeManager } from "@/components/admin/code-manager";
import { hydrateAccessCodes, type AccessCodeItem, type RawAccessCode } from "@/lib/access-codes";
import { listPlans } from "@/lib/premium";

export const dynamic = "force-dynamic";

export default async function AdminCodesPage() {
  let rows: AccessCodeItem[] = [];

  if (isDbConfigured()) {
    try {
      const { data } = await db()
        .from("access_codes")
        .select("*")
        .order("issued_at", { ascending: false })
        .limit(300);
      rows = await hydrateAccessCodes((data ?? []) as RawAccessCode[]);
    } catch {
      /* offline */
    }
  }

  const plans = await listPlans(false).catch(() => []);

  return (
    <CodeManager
      initial={rows}
      plans={plans.map((p) => ({
        id: p.id,
        label: `${p.name_bn} (${p.duration_days} দিন · ${p.max_devices} ডিভাইস)`,
        max_devices: p.max_devices,
        duration_days: p.duration_days,
      }))}
      dbReady={isDbConfigured()}
    />
  );
}
