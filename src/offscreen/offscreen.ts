import { removeBackground, type Config } from "@imgly/background-removal";

// ─── Chrome Extension WASM Fix ──────────────────────────────────────────────
// ONNX Runtime (bundled inside @imgly/background-removal) uses Emscripten's
// `locateFile` and `fetch()` to load .wasm files. In a Chrome Extension's
// offscreen document:
//   1. `document.currentScript` is null (ES modules), so Emscripten's script
//      directory detection resolves to "" (empty string).
//   2. The library's `createOnnxSession` sets `wasmPaths` on `ort.env.wasm`,
//      but the Emscripten module's `locateFile` may still resolve relative to
//      the script directory (empty) instead of using the configured paths.
//
// Solution: Intercept fetch() calls for .wasm files and redirect them to the
// correct chrome-extension:// URL. This is the most robust approach because it
// works regardless of how ONNX Runtime resolves paths internally.
// ─────────────────────────────────────────────────────────────────────────────

const ASSETS_BASE = chrome.runtime.getURL("/assets/");
const originalFetch = globalThis.fetch;

globalThis.fetch = function patchedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let url: string;

  if (input instanceof Request) {
    url = input.url;
  } else if (input instanceof URL) {
    url = input.toString();
  } else {
    url = input;
  }

  // Redirect bare .wasm filenames or wrong-path .wasm requests to assets/
  if (url.endsWith('.wasm')) {
    const filename = url.split('/').pop()!;
    const correctUrl = ASSETS_BASE + filename;

    if (!url.startsWith('chrome-extension://') || !url.includes('/assets/')) {
      console.debug(`[WASM Redirect] ${url} → ${correctUrl}`);
      return originalFetch.call(globalThis, correctUrl, init);
    }
  }

  return originalFetch.call(globalThis, input, init);
};

// ─── Force single-threaded mode ──────────────────────────────────────────────
// SharedArrayBuffer and Web Workers (blob workers with importScripts) fail in
// Manifest V3 due to CSP restrictions. We must force single-threaded WASM.
// The @imgly library reads navigator.hardwareConcurrency to decide numThreads,
// so we mock it to 1. We also need to prevent SharedArrayBuffer detection from
// enabling threads.
// ─────────────────────────────────────────────────────────────────────────────

Object.defineProperty(navigator, 'hardwareConcurrency', {
  get: () => 1,
  configurable: true
});

// Prevent thread detection by disabling SharedArrayBuffer
// The @imgly library's threads() check: new MessageChannel().port1.postMessage(new SharedArrayBuffer(1))
// If this succeeds, it enables multi-threaded WASM which crashes in extensions.
const OriginalSharedArrayBuffer = globalThis.SharedArrayBuffer;
Object.defineProperty(globalThis, 'SharedArrayBuffer', {
  get: () => undefined,
  configurable: true
});

// ─── Message handler ────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message: any, _sender: chrome.runtime.MessageSender, sendResponse: (response?: any) => void) => {
  if (message.target === 'offscreen' && message.type === 'remove-background') {
    handleRemoveBackground(message.data.imageUrl)
      .then((dataUrl) => sendResponse({ success: true, dataUrl }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true; // Keep message channel open for async response
  }
});

async function handleRemoveBackground(imageUrl: string): Promise<string> {
  const config: Config = {
    publicPath: ASSETS_BASE,
    model: "medium",
    proxyToWorker: false,
    debug: true
  };

  try {
    const blob = await removeBackground(imageUrl, config);

    // Convert blob to data URL to send back via message
    // (offscreen documents can't use navigator.clipboard — they're never focused)
    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

    return dataUrl;
  } catch (error) {
    console.error("Background removal failed:", error);
    throw error;
  }
}

