import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Generates dist/sw.js after the build with a precache list of every emitted file.
 * All URLs are relative to the service worker, so the app works from any
 * GitHub Pages repository subpath (https://user.github.io/<repo>/).
 */
function serviceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'portion-sw',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const f of readdirSync(dir)) {
          const p = join(dir, f);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(relative(outDir, p).split('\\').join('/'));
        }
      };
      walk(outDir);
      const precache = files.filter((f) => f !== 'sw.js' && f !== '404.html' && !f.endsWith('.map'));
      const hash = createHash('sha256');
      for (const f of precache.sort()) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      const tpl = readFileSync('src/sw-template.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(['./', ...precache]));
      writeFileSync(join(outDir, 'sw.js'), tpl);
      // GitHub Pages: serve the app for unknown paths too (all routing is hash-based)
      writeFileSync(join(outDir, '404.html'), readFileSync(join(outDir, 'index.html')));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), serviceWorker()],
  build: { target: 'es2020', sourcemap: false },
});
