import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const API_ROUTES = new Set([
  "admin",
  "community-upload",
  "group-photos",
  "manage-participant",
  "presign-upload",
  "public-gallery",
  "register-participant",
  "staff-wall",
  "upload-photo",
]);

function getMockStorage() {
  if (!globalThis.__unviMockStorage) {
    globalThis.__unviMockStorage = new Map();
  }
  return globalThis.__unviMockStorage;
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function localApiPlugin() {
  return {
    name: "unvi-local-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || "";
        if (!rawUrl.startsWith("/api/")) return next();

        const url = new URL(rawUrl, "http://localhost:3000");

        // Handle in-memory object storage PUT uploads
        if (url.pathname === "/api/_storage/upload") {
          if (req.method === "OPTIONS") {
            res.statusCode = 204;
            res.setHeader("Access-Control-Allow-Origin", "*");
            res.setHeader("Access-Control-Allow-Methods", "PUT, OPTIONS");
            res.setHeader("Access-Control-Allow-Headers", "Content-Type");
            res.end();
            return;
          }
          if (req.method !== "PUT") {
            res.statusCode = 405;
            res.end("Method not allowed");
            return;
          }
          try {
            const bucket = url.searchParams.get("bucket") || "memory-media";
            const objPath = url.searchParams.get("path") || "";
            const contentType =
              req.headers["content-type"] ||
              url.searchParams.get("contentType") ||
              "application/octet-stream";
            const body = await readRawBody(req);
            getMockStorage().set(`${bucket}::${objPath}`, {
              body,
              sizeBytes: body.length,
              contentType: String(contentType),
            });
            res.statusCode = 200;
            res.setHeader("Access-Control-Allow-Origin", "*");
            res.end();
          } catch (error) {
            res.statusCode = 500;
            res.end(error instanceof Error ? error.message : "Upload failed");
          }
          return;
        }

        // Handle in-memory object storage GET/HEAD reads
        if (url.pathname === "/api/_storage/file") {
          const bucket = url.searchParams.get("bucket") || "memory-media";
          const objPath = url.searchParams.get("path") || "";
          const entry = getMockStorage().get(`${bucket}::${objPath}`);
          if (!entry) {
            res.statusCode = 404;
            res.end("Not found");
            return;
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", entry.contentType || "application/octet-stream");
          res.setHeader("Content-Length", String(entry.sizeBytes));
          res.setHeader("Cache-Control", "no-store");
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          res.end(entry.body);
          return;
        }

        const route = url.pathname.slice("/api/".length).replace(/\/+$/, "");
        if (!API_ROUTES.has(route)) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "API route not found." }));
          return;
        }

        try {
          const mod = await server.ssrLoadModule(`/api/${route}.ts`);
          const handler = mod.default;
          if (typeof handler !== "function") {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "API handler missing." }));
            return;
          }
          await handler(req, res);
        } catch (error) {
          console.error(`[UNVI local API] /api/${route} failed:`, error);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "The server is temporarily unavailable. Please try again." }));
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [
    localApiPlugin(),
    VitePWA({
      registerType: "autoUpdate",
      devOptions: {
        enabled: true,
        type: "module",
      },
      includeAssets: [
        "favicon.svg",
        "apple-touch-icon.png",
        "pwa-192x192.png",
        "pwa-512x512.png",
        "pwa-maskable-512x512.png",
        "assets-manifest.json",
      ],
      manifest: {
        id: "/",
        name: "UNVI 2K26 — The Memory Club",
        short_name: "UNVI 2K26",
        description: "Four campuses. One living 3D archive. Walk the promenade, visit the Memory Wall, and preserve your stories together.",
        start_url: "/",
        scope: "/",
        display: "fullscreen",
        display_override: ["fullscreen", "standalone"],
        orientation: "landscape",
        theme_color: "#1a1214",
        background_color: "#1a1214",
        icons: [
          {
            src: "/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2,json}"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//, /^\/models\//],
        runtimeCaching: [
          {
            urlPattern: /^\/models\/.*\.glb$/i,
            handler: "CacheFirst",
            options: {
              cacheName: "unvi-3d-models",
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^\/api\//i,
            handler: "NetworkOnly",
          },
          {
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "unvi-fonts",
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
        ],
      },
    }),
  ],
  server: { host: "0.0.0.0", port: 3000, open: false, allowedHosts: true },
  preview: { host: "0.0.0.0", port: 3000, allowedHosts: true },
  build: { outDir: "dist", sourcemap: false, target: "es2020" },
});
