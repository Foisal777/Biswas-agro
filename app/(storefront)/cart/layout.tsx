import type { Metadata } from "next";
import { alternatesFor } from "@/lib/seo";

/* The cart page itself is a client component, so it cannot export
   metadata. Without this layout it inherited the root layout's
   `canonical: "/"` and `index: true` — a private, robots-disallowed
   page advertising itself as indexable and canonical to the homepage.
   Server layouts wrap client pages, so the noindex + own canonical
   belong here. */
export const metadata: Metadata = {
  title: "কার্ট",
  robots: { index: false, follow: false },
  alternates: alternatesFor("/cart"),
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
