import { readFileSync } from 'node:fs';
import { defineConfig, transformWithOxc } from 'vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import { fileURLToPath } from 'node:url';
import manifest from './src/manifest.json' with { type: 'json' };

const srcDir = fileURLToPath(new URL('./src', import.meta.url));
const popupHtml = fileURLToPath(new URL('./src/popup/index.html', import.meta.url));
const speechHtml = fileURLToPath(new URL('./src/speech/index.html', import.meta.url));
const vocabularyHtml = fileURLToPath(new URL('./src/vocabulary/index.html', import.meta.url));

export default defineConfig(({ mode }) => ({
  define: {
    // Vitest exercises the retained translation implementation by default.
    'import.meta.env.FEATURE_AUTO_TRANSLATE': JSON.stringify(
      process.env.FEATURE_AUTO_TRANSLATE === '1' ||
      (process.env.FEATURE_AUTO_TRANSLATE === undefined && mode === 'test')
    )
  },
  plugins: [react(), crx({ manifest }), {
    name: 'language-bee-main-world',
    async generateBundle() {
      const read = (name: string) => {
        const path = fileURLToPath(new URL(`./src/content/${name}`, import.meta.url));
        this.addWatchFile(path);
        return readFileSync(path, 'utf8');
      };
      for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
        const runtime = new URL(`./node_modules/onnxruntime-web/dist/${name}`, import.meta.url);
        this.emitFile({ type: 'asset', fileName: `kokoro/${name}`, source: readFileSync(runtime) });
      }
      const classifier = await transformWithOxc(read('netflix-tracks.ts').replace(/^export /gm, ''), 'netflix-tracks.ts');
      this.emitFile({ type: 'asset', fileName: 'injected.js', source: `(() => {
${classifier.code}
${read('main-world.js')}
})();` });
    }
  }],
  resolve: {
    alias: { '@': srcDir },
    conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production']
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: { popup: popupHtml, vocabulary: vocabularyHtml, speech: speechHtml }
    }
  }
}));
