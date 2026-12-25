import type { NextConfig } from "next";
import { currentVersion } from "./src/lib/version";

// 'unsafe-eval' is required by Next.js dev-mode/HMR (Turbopack/webpack eval'd
// module wrappers), not by the app itself in production - see TFP-069.
const scriptSrc = process.env.NODE_ENV === "production"
  ? "script-src 'self' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

const securityHeaders = [
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "style-src 'self' 'unsafe-inline'",
      scriptSrc,
      "connect-src 'self' http: https: ws: wss:",
    ].join("; "),
  },
];

// TFP-257: a build carries what it was built from, for src/lib/version.ts. `next build` runs in production, and `env`
// is only inlined at build; dev reads it live.
const built = currentVersion();

const nextConfig: NextConfig = {
  // Off, so `next dev` and `next build` print no upgrade reminders and add no upgrade block to AGENTS.md: upgrading
  // Next.js is the owner's decision and goes through a ticket. The nightly audit and the monthly dependency check
  // cover security.
  experimental: { agentUpgrade: false },
  // TFP-332: `npm run app` (scripts/app/app.mjs) builds into a folder of its own, so a build into `.next` (the
  // regression suite's, the self-test's, `npm run build`) can't change the app while it runs. Fixed, not a path a
  // setting could name: Next.js deletes what is in its build folder.
  // Its own tsconfig too, which reads only `.next-app`'s generated types: with both folders in one, a route removed
  // since the other build failed this build's type check (the other folder's validator still imported it).
  ...(process.env.MRONION_APP_BUILD === "1" ? { distDir: ".next-app", typescript: { tsconfigPath: "tsconfig.app.json" } } : {}),
  ...(process.env.NODE_ENV === "production"
    ? { env: { MRONION_BUILD_VERSION: built.version, MRONION_BUILD_COMMIT: built.commit ?? "" } }
    : {}),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
