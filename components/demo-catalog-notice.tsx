/**
 * Shown only while the built-in sample catalogue is being served instead of
 * live rows (a database read failed or timed out for this page render).
 *
 * Customers see a plain, true statement: the live list is not loading right
 * now and sample products are shown. Admin instructions used to appear here
 * too, and the text claimed the database had no products, which was false
 * whenever the real cause was a timeout. Admin guidance lives in the admin
 * panel, not on the public storefront.
 */
export function DemoCatalogNotice() {
  return (
    <div className="container-x pt-4" role="status">
      <p className="rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-900">
        এই মুহূর্তে সব পণ্যের তালিকা লোড হচ্ছে না, তাই নমুনা পণ্য দেখানো হচ্ছে। একটু পরে পেজটি
        রিফ্রেশ করুন।{" "}
        <span className="text-amber-800/80">
          (Live product list is temporarily unavailable — showing sample products. Please refresh shortly.)
        </span>
      </p>
    </div>
  );
}
