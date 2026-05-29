import { defineConfig } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import manifest from './manifest.json' with { type: 'json' };
import path from 'path';

export default defineConfig({
  plugins: [
    crx({ manifest }),
    viteStaticCopy({
      targets: [
        {
          src: 'node_modules/@imgly/background-removal-data/dist/*',
          dest: 'assets'
        },
        {
          src: 'node_modules/onnxruntime-web/dist/*.wasm',
          dest: 'assets'
        }
      ]
    })
  ],
  resolve: {
    alias: {
      // Replace ndarray with a CSP-safe version that doesn't use new Function().
      // The original ndarray dynamically compiles array view constructors via
      // new Function(), which is forbidden by Manifest V3's CSP (no 'unsafe-eval').
      'ndarray': path.resolve(__dirname, 'src/lib/ndarray-csp-safe.js')
    },
    // Deduplicate onnxruntime-web to prevent multiple copies being bundled.
    dedupe: ['onnxruntime-web']
  },
  build: {
    rollupOptions: {
      input: {
        offscreen: 'src/offscreen/offscreen.html',
        options: 'src/options/options.html'
      }
    }
  }
});
