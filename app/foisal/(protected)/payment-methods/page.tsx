import { isDbConfigured } from "@/lib/db";
import { listAllMethods } from "@/lib/payment-methods";
import { defaultPaymentSettings, getPaymentSettings } from "@/lib/site-settings";
import type { PaymentMethodRow } from "@/lib/types";
import { PaymentMethodManager } from "@/components/admin/payment-method-manager";

export const dynamic = "force-dynamic";

export default async function AdminPaymentMethodsPage() {
  let methods: PaymentMethodRow[] = [];
  let paymentSettings = defaultPaymentSettings;

  if (isDbConfigured()) {
    const [list, settings] = await Promise.all([
      listAllMethods().catch(() => [] as PaymentMethodRow[]),
      getPaymentSettings().catch(() => defaultPaymentSettings),
    ]);
    methods = list;
    paymentSettings = settings;
  }

  return (
    <PaymentMethodManager
      initial={methods}
      initialSettings={paymentSettings}
      dbReady={isDbConfigured()}
      configured={Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL)}
    />
  );
}
