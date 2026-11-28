import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Public address of the deployed game, used for canonical/Open Graph URLs, sitemap and llms.txt.
// Set it when building for the web:  SITE_URL=https://your-domain npm run build
const SITE_URL = (process.env.SITE_URL || 'http://localhost:5199').replace(/\/$/, '');
const PAGES = ['/', '/about.html'];

function seo() {
  return {
    name: 'turbo-rush-seo',
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', SITE_URL),
    // dev server: serve llms.txt with the real URL too
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url === '/robots.txt') { res.setHeader('Content-Type', 'text/plain'); res.end(robots()); return; }
        if (req.url === '/sitemap.xml') { res.setHeader('Content-Type', 'application/xml'); res.end(sitemap()); return; }
        next();
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots() });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap() });
      if (!process.env.SITE_URL) this.warn('SITE_URL not set: canonical, Open Graph and sitemap URLs point at localhost.');
    },
    async writeBundle(opts) {
      const fs = await import('node:fs/promises');
      const p = resolve(opts.dir, 'llms.txt');
      const txt = await fs.readFile(p, 'utf8').catch(() => null);
      if (txt) await fs.writeFile(p, txt.replaceAll('%SITE_URL%', SITE_URL));
    },
  };
}
const robots = () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
const sitemap = () => {
  const day = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PAGES.map((p) => `  <url><loc>${SITE_URL}${p}</loc><lastmod>${day}</lastmod></url>`).join('\n')}\n</urlset>\n`;
};

// n8ao imports 'three' and 'three/examples/jsm/...'; make sure everything shares one three.js instance
export default defineConfig({
  // relative base: the same build works at a domain root (Netlify/Vercel) and in a sub-folder (GitHub Pages)
  base: './',
  plugins: [seo()],
  resolve: { dedupe: ['three'] },
  optimizeDeps: { include: ['three', 'n8ao', 'postprocessing'] },
  build: { rollupOptions: { input: { main: resolve(__dirname, 'index.html'), about: resolve(__dirname, 'about.html') } } },
});
