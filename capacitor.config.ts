/**
 * `@capacitor/cli` is only needed when you actually build the app shell:
 *   npm i -D @capacitor/cli @capacitor/core @capacitor/android
 * The type is declared locally so `tsc` stays clean without that install.
 */
type CapacitorConfig = {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime?: boolean;
  server?: {
    url?: string;
    cleartext?: boolean;
    androidScheme?: "http" | "https";
    allowNavigation?: string[];
  };
  android?: Record<string, unknown>;
  ios?: Record<string, unknown>;
  plugins?: Record<string, Record<string, unknown>>;
};

/**
 * Capacitor shell for the "বিশ্বাস এগ্রো" Android app.
 *
 * The WebView loads the deployed site (server.url) rather than a bundled
 * export, because the app depends on Server Components, API routes and the
 * live-stream proxy. That keeps one codebase and instant updates.
 *
 *   npx cap add android
 *   npx cap sync android
 *   npx cap open android
 *
 * For a fully offline bundle, run `next build` with `output: "export"` in a
 * separate config and point webDir at that folder instead.
 */
const PRODUCTION_URL = "https://bishwasagro.vercel.app";
const serverUrl = process.env.CAPACITOR_SERVER_URL || PRODUCTION_URL;

/* Pages allowed to load INSIDE the WebView (with the Capacitor bridge, i.e.
   native plugin access). Exact hosts only. `*.vercel.app` and `*.supabase.co`
   used to be here; anyone can deploy a site on either, so a link to
   https://evil.vercel.app in a review or a chat message would have opened
   in-app with the bridge attached and looked like part of the app. Anything
   not listed opens in the system browser instead. Google sign-in does not
   need supabase.co here: it finishes through /auth/callback and the
   biswasagro://auth-callback deep link (app/auth/native/page.tsx). */
function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}
const allowNavigation = Array.from(
  new Set(
    [
      "bishwasagro.vercel.app",
      "bishwasagro.com",
      "www.bishwasagro.com",
      hostOf(serverUrl),
    ].filter((h): h is string => Boolean(h) && h !== "localhost" && !h!.includes("*"))
  )
);

const config: CapacitorConfig = {
  appId: "com.bishwasagro.app",
  appName: "বিশ্বাস এগ্রো",
  webDir: "public",
  bundledWebRuntime: false,

  server: {
    // Production app → the live Vercel deployment (no custom domain yet).
    //   CAPACITOR_SERVER_URL=https://bishwasagro.vercel.app   ← free vercel.app URL
    // Later, after adding a domain: https://bishwasagro.com
    // For the Android emulator against a local dev server: http://10.0.2.2:3000
    url: serverUrl,
    cleartext: false,
    androidScheme: "https",
    allowNavigation,
  },

  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: "#111312",
  },

  ios: {
    contentInset: "always",
    backgroundColor: "#111312",
    limitsNavigationsToAppBoundDomains: false,
  },

  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: "#111312",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#111312",
    },
  },
};

export default config;
