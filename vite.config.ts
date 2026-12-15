import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // BUILD_CHANNEL=beta builds the Beta copy, served from <site base>beta/ next to the Current one.
  const channel = env.BUILD_CHANNEL === "beta" ? "beta" : "current";
  // SITE_BASE is where the Current copy lives: "/map-engine/" on GitHub Pages (default), "/" on Cloudflare Pages.
  const rawBase = env.SITE_BASE?.trim() || "/map-engine/";
  const siteBase = `/${rawBase.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");
  return {
  base: channel === "beta" ? `${siteBase}beta/` : siteBase,
  plugins: [react(), {
    // The Beta copy gets its own home-screen name and amber-badged icons.
    name: "channel-icons",
    transformIndexHtml: { order: "pre" as const, handler(html: string) {
      if (channel !== "beta") return html;
      return html
        .replace('href="/manifest.webmanifest"', 'href="/manifest-beta.webmanifest"')
        .replace('href="/icon-192.png"', 'href="/beta-icon-192.png"')
        .replace('href="/apple-touch-icon.png"', 'href="/beta-apple-touch-icon.png"')
        .replace('content="Map Engine"', 'content="Map Beta"');
    } },
  }],
  // Local preview only: keep the V2 OpenFreeMap provider, but route its
  // requests through Vite because the in-app browser blocks that domain.
  optimizeDeps: {
    entries: ["index.html"],
  },
  server: {
    proxy: {
      "/__v2_tiles": {
        target: "https://tiles.openfreemap.org",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/__v2_tiles/, ""),
      },
    },
  },
  define: {
    __TOMTOM_API_KEY__: JSON.stringify(env.TOMTOM_API_KEY ?? ""),
    __STATIC_BUILD__: "true",
    __BUILD_CHANNEL__: JSON.stringify(channel),
  },
};
});
