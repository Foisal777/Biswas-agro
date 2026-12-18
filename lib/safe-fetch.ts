import { lookup } from "node:dns/promises";
import { checkUpstreamUrl, isPrivateHost } from "./upstream-guard";

/* ==========================================================================
   safeFetch — fetch() for URLs somebody else chose
   --------------------------------------------------------------------------
   checkUpstreamUrl() looks at the text of one URL. That is not enough:
     • a public host can answer 302 → http://127.0.0.1/ (redirects are
       followed here by hand, and every hop is checked again);
     • a public name can resolve to a private address (resolved first).
   A resolver that changes its answer between this lookup and the connect is
   still possible; closing that needs a custom dispatcher.
   ========================================================================== */

export class UnsafeUrlError extends Error {}

const MAX_REDIRECTS = 5;

export async function assertPublicUrl(raw: string): Promise<URL> {
  const check = checkUpstreamUrl(raw);
  if (!check.ok) throw new UnsafeUrlError(check.reason);

  const host = check.url.hostname.replace(/^\[|\]$/g, "");
  if (!host.includes(":")) {
    const addresses = await lookup(host, { all: true });
    for (const { address } of addresses) {
      if (isPrivateHost(address)) {
        throw new UnsafeUrlError("এই ঠিকানায় স্ট্রিম করা যাবে না (ভেতরের নেটওয়ার্ক)");
      }
    }
  }
  return check.url;
}

/** Returns the response plus the URL it finally came from (for relative links). */
export async function safeFetch(
  raw: string,
  init: RequestInit = {}
): Promise<{ response: Response; finalUrl: string }> {
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertPublicUrl(current);
    const response = await fetch(url, { ...init, redirect: "manual" });
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) {
      return { response, finalUrl: url.toString() };
    }
    await response.body?.cancel().catch(() => {});
    current = new URL(location, url).toString();
  }
  throw new UnsafeUrlError("বারবার রিডাইরেক্ট হচ্ছে");
}
