import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** `import x from './file.glb?bytes'` gives the file as a base64 string inside the bundle. */
const embed = {
  name: 'embed-bytes', enforce: 'pre',
  async resolveId(id, from) {
    if (!id.endsWith('?bytes')) return null;
    const r = await this.resolve(id.slice(0, -6), from, { skipSelf: true });
    return r && '\0bytes:' + r.id.split('?')[0] + '.js';
  },
  load(id) {
    if (!id.startsWith('\0bytes:')) return null;
    const file = id.slice(7, -3); this.addWatchFile(file);
    return { code: `export default ${JSON.stringify(readFileSync(file).toString('base64'))}`, moduleType: 'js' };
  },
};
// One self-contained index.html (engine, physics wasm and models inlined), so any static host can serve it.
export default defineConfig({
  base: './',
  plugins: [embed, viteSingleFile()],
  build: { target: 'es2020', chunkSizeWarningLimit: 20000 },
  optimizeDeps: { exclude: ['@babylonjs/havok'] },
});
