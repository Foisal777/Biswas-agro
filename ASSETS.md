# Images and fonts — remote, no local binaries

This is the clean professional build. It ships **no binary photo, font
or icon files**, so it can be pushed and cloned anywhere without a
separate asset upload.

- **Photos:** hero, category, farm and auth images come from Unsplash.
  The full list, with the checked URLs, lives in `lib/remote-images.ts`
  (`REMOTE_IMAGES` / `CATEGORY_IMAGES`). All of them were verified to
  return HTTP 200. Product photos themselves still come from Supabase
  Storage when configured; these URLs are only the site's own hero /
  category / farm imagery and the Open Graph fallback.
- **Logo:** a local SVG — `public/brand/logo.svg` (wordmark) and
  `public/favicon.svg` (square mark, also used as the PWA icon).
- **Fonts:** Hind Siliguri and Noto Sans Bengali load from Google Fonts
  (`app/fonts.css`). No `.woff2` files are shipped.

To use your own photos instead, edit `lib/remote-images.ts` — one file
changes every hero, category and farm image on the site — or upload
photos in Supabase Storage and set them as product / farm covers in
the admin panel at `/foisal`.
