import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "script-src-attr 'none'",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "connect-src 'self' blob: data:",
  "img-src 'self' blob: data:",
  "style-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "media-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
];

const META_CSP = CSP_DIRECTIVES.join('; ') + ';';
const HEADER_CSP = [...CSP_DIRECTIVES, "frame-ancestors 'none'"].join('; ') + ';';

function strictCspPlugin(): Plugin {
  let builtShellAssets: string[] = [];

  return {
    name: 'hide-strict-csp',
    generateBundle(_options, bundle) {
      builtShellAssets = Object.keys(bundle)
        .filter((fileName) => /^assets\/.*\.(?:js|css)$/.test(fileName))
        .sort();
    },
    writeBundle(options) {
      const outDir = options.dir ?? 'dist';
      const swPath = path.join(outDir, 'sw.js');
      if (!existsSync(swPath)) return;
      const source = readFileSync(swPath, 'utf8');
      const placeholder = '/*__PRECACHE_ASSETS__*/';
      if (!source.includes(placeholder)) {
        throw new Error('dist/sw.js is missing /*__PRECACHE_ASSETS__*/ placeholder');
      }
      const entries = builtShellAssets.map((asset) => `'./${asset}'`).join(',\n  ');
      writeFileSync(swPath, source.replace(placeholder, entries), 'utf8');
    },
    transformIndexHtml(html, ctx) {
      if (!ctx.bundle) {
        return html;
      }
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: META_CSP,
            },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        res.setHeader('Content-Security-Policy', HEADER_CSP);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader(
          'Permissions-Policy',
          'camera=(self), geolocation=(), microphone=(), payment=(), usb=(), bluetooth=(), serial=(), hid=(), display-capture=()',
        );
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [strictCspPlugin()],
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
