import { defineConfig, type Plugin } from 'vite'; import react from '@vitejs/plugin-react'; import { createHash } from 'node:crypto'; import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
/** writes sw.js: every built file is stored on first visit, so the game opens without a connection */
const offline = (): Plugin => ({ name: 'offline', apply: 'build', closeBundle() {
  const files = (readdirSync('dist', { recursive: true, withFileTypes: true })).filter(f => f.isFile() && f.name !== 'sw.js' && !f.name.endsWith('.map')).map(f => `${f.parentPath}/${f.name}`.replace(/^dist\//, '')).sort(), h = createHash('sha256'); for (const f of files) h.update(f).update(readFileSync(`dist/${f}`));
  writeFileSync('dist/sw.js', readFileSync('src/sw.js', 'utf8').replace('__FILES__', JSON.stringify(['./', ...files.filter(f => f !== 'index.html')])).replace('__ID__', h.digest('hex').slice(0, 12)));
} });
export default defineConfig({ base: './', plugins: [react(), offline()], worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 1500 } });
