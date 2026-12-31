import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { fail } from "@/lib/api";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/cam/live/<cameraId>/index.m3u8?t=<token>
 * GET /api/cam/live/<cameraId>/seg/<b64url url>?s=<sig>&t=<token>
 * --------------------------------------------------------------------------
 * Streaming proxy for cloud cameras (Imou / EZVIZ / direct HLS).
 *
 * Three independent gates, cheapest first:
 *   1. `t`  — a signed 5-minute JWT minted by /api/cam/token, bound to ONE
 *             camera. Minting requires an active subscription or live trial,
 *             so a lapsed customer is cut off within one token lifetime.
 *   2. path — the camera must exist, be active and not be offline.
 *   3. `s`  — an HMAC over (cameraId, exact upstream URL), only produced when we
 *             rewrite a playlist we fetched ourselves. Without it `?u=` would be
 *             an open relay into the internal network.
 */
export async function GET(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const { path } = await ctx.params;
  const [cameraId, ...rest] = path ?? [];
  if (!cameraId) return fail("ক্যামেরা আইডি নেই", 400);

  const url = new URL(req.url);
  const token = url.searchParams.get("t");

  // Signed by /api/cam/token for THIS camera and this camera only.
  const { verifyStreamToken } = await import("@/lib/stream-auth");
  const payload = await verifyStreamToken(token).catch(() => null);
  if (!payload || payload.cam !== cameraId) {
    return fail("লাইভ লিংক সঠিক নয় বা মেয়াদ শেষ — পেজ রিফ্রেশ করুন", 401);
  }

  /* The signed token is this route's entitlement gate: it was minted by
     /api/cam/token, which refuses anyone without an active subscription or a
     live trial, and it names exactly one camera. Re-running the premium query
     here would cost a DB round-trip on every segment for no extra safety — and
     a lapsed subscription still stops within one 5-minute TTL, because the
     player re-mints and the mint refuses.

     REVOCATION, though, is a different question. /api/cam/token reserves a
     `stream_tokens` row (jti) through checkWatchRights() — the same row the
     proxy path checks on every request. Without checking it here, "log them
     out of every device" or "the viewer cap dropped them" had no effect on
     cloud cameras for up to 5 minutes, while the same action cut a MediaMTX
     viewer off immediately. One indexed primary-key read closes that gap and
     keeps both paths honest. */
  /* The camera row is needed FIRST now, because whether a session row exists
     depends on what the source is: a free `tv` channel reserves no viewer slot
     (lib/watch-rights.ts), so there is no row to verify and none to miss. */
  const { data: camera, error } = await db()
    .from("cameras")
    .select("id, cloud_provider, cloud_serial, cloud_channel, stream_url, is_active, status")
    .eq("id", cameraId)
    .maybeSingle();

  if (error) return fail("ক্যামেরার তথ্য পাওয়া যাচ্ছে না", 503);
  if (!camera) return fail("ক্যামেরা পাওয়া যায়নি", 404);

  /* Free public sources have no viewer cap, hence no reserved slot. Skipping
     the row check is not a weakening: the token is still signed, still bound
     to this exact camera id, and still expires — there is simply nothing
     countable on the other end. */
  const freePublic = camera.cloud_provider === "tv";

  if (!freePublic) {
    const { data: session } = await db()
      .from("stream_tokens")
      .select("jti, camera_id, expires_at")
      .eq("jti", payload.jti)
      .maybeSingle();

    if (!session || new Date(session.expires_at) < new Date() || session.camera_id !== cameraId) {
      return fail("লাইভ সেশন শেষ — পেজ রিফ্রেশ করুন", 401);
    }
  }

  if (!camera.is_active || camera.status === "offline" || camera.status === "maintenance") {
    return fail("ক্যামেরাটি এখন অফলাইন", 409);
  }

  const upstreamPath = rest.join("/");

  // ---- playlist: resolve the vendor URL, rewrite every URI through this proxy
  if (upstreamPath.endsWith(".m3u8") || upstreamPath === "") {
    let resolved: { url: string };
    try {
      /* Cached briefly: a player re-fetches this playlist every few seconds and
         the vendor bills per call (Imou: 30k calls + 2 GB/month free, then
         paid). See resolveCloudHlsCached for the arithmetic. */
      const { resolveCloudHlsCached } = await import("@/lib/camera-cloud");
      resolved = await resolveCloudHlsCached(camera);
    } catch (err) {
      const message = err instanceof Error ? err.message : "স্ট্রিম শুরু করা যাচ্ছে না";
      return NextResponse.json({ ok: false, message }, { status: 502 });
    }

    /* `resolveCloudHls` already screened the owner-supplied URL (and, for a
       vendor provider, the URL the vendor returned). Re-checking costs nothing
       and covers the one case that file cannot: a redirect that lands on an
       internal host. `redirect: "follow"` would take us there silently. */
    const { checkUpstreamUrl } = await import("@/lib/upstream-guard");
    const playlistCheck = checkUpstreamUrl(resolved.url);
    if (!playlistCheck.ok) return fail(playlistCheck.reason, 403);

    const { safeFetch } = await import("@/lib/safe-fetch");
    const fetched = await safeFetch(playlistCheck.url.toString(), {
      headers: { "user-agent": "BishwasAgro-CamProxy/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    }).catch(() => null);
    const upstream = fetched?.response;

    if (!fetched || !upstream?.ok) return fail("ক্যামেরাটি এখন লাইভ দিচ্ছে না", 404);

    const text = await upstream.text();
    const base = fetched.finalUrl.replace(/[^/]*$/, "");
    /** Every segment URL carries its own origin, pinned in the path. That is
     *  the allowlist: a segment is only fetched from the same host the playlist
     *  itself came from. Vendors rotate CDN hosts between playlists, so a
     *  hardcoded host list would break real streams; this cannot be spoofed
     *  because the value is produced here, not by the browser. */
    const { signSegment } = await import("@/lib/camera-cloud");
    const pin = (absolute: string) => {
      const sig = signSegment(cameraId, absolute);
      const carried = Buffer.from(absolute).toString("base64url");
      return `/api/cam/live/${cameraId}/seg/${carried}?s=${sig}&t=${token}`;
    };

    /* Fail CLOSED. A raw vendor URL in this playlist would let the browser talk
       straight to the CDN, skipping the premium check on every segment — so a
       line we cannot rewrite aborts the whole playlist instead of being passed
       through. (This is also what happens when STREAM_TOKEN_SECRET and the
       Supabase credentials are both missing: 502, not a free stream.) */
    let rewritten: string;
    try {
      rewritten = rewritePlaylistUris(text, base, pin);
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          message:
            err instanceof Error && /স্ট্রিম কী/.test(err.message)
              ? "স্ট্রিম কী কনফিগার করা নেই (STREAM_TOKEN_SECRET)"
              : "প্লেলিস্ট পড়া যাচ্ছে না",
        },
        { status: 502 }
      );
    }

    return new NextResponse(rewritten, {
      status: 200,
      headers: {
        "content-type": "application/vnd.apple.mpegurl",
        "cache-control": "no-store, no-cache, must-revalidate",
      },
    });
  }

  // ---- segments: /seg/<base64url vendor URL>?s=<signature>
  // The URL travels in the PATH, not the query: Next normalises hostnames like
  // 127.0.0.1 → localhost inside search params, which broke the signature on
  // every segment. Path segments come through byte-for-byte.
  const carried = rest[1] ?? "";
  let absolute = "";
  try {
    absolute = Buffer.from(carried, "base64url").toString("utf8");
  } catch {
    absolute = "";
  }
  if (!absolute) return fail("সেগমেন্টের ঠিকানা নেই", 400);

  let target: URL;
  try {
    target = new URL(absolute);
  } catch {
    return fail("সেগমেন্টের ঠিকানা ভুল", 400);
  }

  // `s` is an HMAC over this exact camera + this exact URL, minted only when we
  // rewrote a playlist we fetched ourselves. Without it this endpoint would be an
  // open relay: a caller could hand us 169.254.169.254 or a 10.x host and read
  // whatever came back. The origin in the path is a readability aid only — the
  // signature is the gate.
  const { verifySegment } = await import("@/lib/camera-cloud");
  if (!verifySegment(cameraId, absolute, url.searchParams.get("s"))) {
    return fail("অনুমোদিত নয় এমন স্ট্রিম সার্ভার", 403);
  }

  /* Direct-HLS CAMERAS are opt-in: an admin-typed URL would otherwise let the
     proxy reach anything that admin's row names.

     `tv` is deliberately NOT behind this switch. It is the same transport (a
     pasted .m3u8), but it is now the primary way the site plays live video
     while there is no public IP, and requiring an env var to make a TV channel
     a TV channel would mean "it does not work" on a fresh deploy for no safety
     gain: the URL is still typed by a panel user, still signed per segment, and
     still unreachable from the browser without a token for that exact row. */

  /* The signature proves WE minted this URL — it does not prove the URL points
     somewhere harmless. A playlist from a hostile host can name any address it
     likes, and the response would be streamed straight back to the viewer.
     So the host is checked again here, at the moment of the fetch: https only,
     public host only, 443 only. See lib/upstream-guard.ts. */
  const { checkUpstreamUrl } = await import("@/lib/upstream-guard");
  const allowed = checkUpstreamUrl(target.toString());
  if (!allowed.ok) return fail(allowed.reason, 403);

  const { safeFetch } = await import("@/lib/safe-fetch");
  const fetchedSegment = await safeFetch(allowed.url.toString(), {
    headers: { "user-agent": "BishwasAgro-CamProxy/1.0" },
    cache: "no-store",
    /* A stalled segment must not hold a viewer's connection open forever —
       the same pathology lib/read-deadline.ts fixed for page renders. */
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const upstream = fetchedSegment?.response;

  if (!fetchedSegment || !upstream?.ok) return fail("সেগমেন্ট লোড হয়নি", 502);

  const headers = new Headers();
  /* Somebody else's bytes served from OUR origin: whatever they claim to be,
     the browser must never run them as a page. */
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-security-policy", "default-src 'none'; sandbox");
  /* ⚠️ THE CONTENT-TYPE DECIDES WHETHER hls.js PARSES AT ALL.
     A segment route can also be asked for a NESTED PLAYLIST — an IPTV channel
     often points at another .m3u8 (the deshitv case), and the browser then
     requests that through this same signed segment path. Passing the upstream
     header through blindly is what a CDN does but not what a player can use:
     many IPTV hosts serve playlists as text/plain or application/octet-stream,
     hls.js sees "not a playlist", and the UI sits on "লাইভ লোড হচ্ছে…" with no
     error to show. So the type is inferred from what we actually know: the
     path the viewer asked for, then the upstream header, then a sane default.
     The body is streamed, never inspected twice. */
  const askedForPlaylist = /\.m3u8?(\?|$)/i.test(carried ? absolute : "") || /\.m3u8?(\?|$)/i.test(target.pathname);
  const upstreamType = upstream.headers.get("content-type") ?? "";
  const isPlaylistType = /mpegurl|x-mpegurl/i.test(upstreamType);

  /* ⚠️ A PLAYLIST FETCHED THROUGH THE SEGMENT ROUTE STILL HAS TO BE REWRITTEN.
     This is the master-playlist case, and it was a real bug rather than a
     nicety: hls.js asks `/api/cam/live/<id>/index.m3u8`, gets a master (one
     `#EXT-X-STREAM-INF` per bitrate), and then asks for the variant it picked.
     That variant URL went out through the FIRST branch — which returns the
     body verbatim — so the media playlist arrived with segment paths relative
     to `/api/cam/live/<id>/seg/<base64>/` instead of to the CDN. Every segment
     then resolved to a page that does not exist, and the channel sat on
     "লাইভ লোড হচ্ছে…" exactly like the list-in-a-stream-extension bug. Rewrite
     it here too, so the chain holds however deep the channel nests. */
  if (isPlaylistType || askedForPlaylist) {
    const body = await upstream.text();
    if (/^\s*#EXTM3U/i.test(body)) {
      headers.set("content-type", "application/vnd.apple.mpegurl");
      headers.set("cache-control", "no-store");
      const { signSegment } = await import("@/lib/camera-cloud");
      const pin = (abs: string) =>
        `/api/cam/live/${cameraId}/seg/${Buffer.from(abs).toString("base64url")}?s=${signSegment(
          cameraId,
          abs
        )}&t=${token}`;
      const base = fetchedSegment.finalUrl.replace(/[^/]*$/, "");
      try {
        return new NextResponse(rewritePlaylistUris(body, base, pin), {
          status: 200,
          headers,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "প্লেলিস্ট পড়া যাচ্ছে না";
        return fail(message, 502);
      }
    }
    /* Not actually a playlist despite the name — an HTML "offline" page from an
       IPTV host, which used to be streamed to hls.js as if it were media. It
       cannot be passed through even as an error: `upstream.text()` above has
       already consumed the body, so `upstream.body` would be empty by now. Say
       so plainly instead; the player shows the message rather than spinning. */
    return fail("স্ট্রিম সার্ভার প্লেলিস্টের বদলে অন্য কিছু পাঠিয়েছে — চ্যানেলটি সম্ভবত বন্ধ", 502);
  } else if (upstreamType) {
    const media = /^(video|audio)\/|^application\/(mp4|octet-stream)/i.test(upstreamType);
    headers.set("content-type", media ? upstreamType : "application/octet-stream");
  }

  const length = upstream.headers.get("content-length");
  if (length) headers.set("content-length", length);
  headers.set("cache-control", "no-store");

  return new NextResponse(upstream.body, { status: 200, headers });
}

/* ==========================================================================
   rewritePlaylistUris — one place that turns a playlist into OUR playlist.
   --------------------------------------------------------------------------
   Every URI a playlist names (media lines, and the URI="…" inside #EXT-X-KEY /
   #EXT-X-MAP / #EXT-X-MEDIA tags) is replaced with a signed proxy path. A line
   we cannot resolve throws, because passing it through would send the browser
   straight to the CDN and skip the per-segment signature.

   `classifyPlaylistText` is deliberately NOT consulted here. Rewriting is a
   transport concern: whatever the body is, if it names URIs we must pin them.
   The classifier answers a different question — "does this chain end at a
   stream?" — and is used by resolvePlaylistUrl and the admin link tester.
   ========================================================================== */
function rewritePlaylistUris(text: string, base: string, pin: (absolute: string) => string): string {
  return text
    .split("\n")
    .map((line) => {
      const value = line.trim();
      if (!value) return line;
      if (value.startsWith("#")) {
        // key / map / media URIs live inside tags — route those too
        return value.replace(/URI="([^"]+)"/g, (_all, uri: string) => {
          const absolute = /^https?:/i.test(uri) ? uri : new URL(uri, base).toString();
          return `URI="${pin(absolute)}"`;
        });
      }
      const absolute = /^https?:/i.test(value) ? value : new URL(value, base).toString();
      return pin(absolute);
    })
    .join("\n");
}
