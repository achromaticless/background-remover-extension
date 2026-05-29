chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "copy-no-bg",
    title: "Copy without background",
    contexts: ["image"]
  });
});

async function setupOffscreenDocument(path: string) {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: path,
    reasons: [chrome.offscreen.Reason.BLOBS],
    justification: 'Execute AI background removal'
  });
}

chrome.contextMenus.onClicked.addListener(async (info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) => {
  if (info.menuItemId === "copy-no-bg") {
    let imageUrl = info.srcUrl;
    
    if (!tab || !tab.id) return;

    try {
      if (imageUrl && imageUrl.startsWith('http')) {
        const response = await fetch(imageUrl);
        const buffer = await response.arrayBuffer();
        
        let binary = '';
        const bytes = new Uint8Array(buffer);
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)));
        }
        const base64 = btoa(binary);
        
        const contentType = response.headers.get('content-type') || 'image/jpeg';
        imageUrl = `data:${contentType};base64,${base64}`;
      }
    } catch (e) {
      console.error("Failed to fetch image in background script:", e);
    }

    try {
      await chrome.tabs.sendMessage(tab.id, { action: "showToast", message: "Removing background...", type: "loading" });
    } catch (e) {
      console.error("Failed to send message to content script:", e);
    }

    try {
      await setupOffscreenDocument('src/offscreen/offscreen.html');

      const response = await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'remove-background',
        data: { imageUrl }
      });

      if (response && response.success && response.dataUrl) {
        // Forward the processed image to the content script for clipboard write
        // (offscreen documents can't access clipboard — they're never focused)
        try {
          const clipResponse = await chrome.tabs.sendMessage(tab.id, {
            action: "copyToClipboard",
            dataUrl: response.dataUrl
          });
          if (clipResponse?.success) {
            chrome.tabs.sendMessage(tab.id, { action: "showToast", message: "Copied to clipboard!", type: "success" }).catch(() => {});
          } else {
            chrome.tabs.sendMessage(tab.id, { action: "showToast", message: clipResponse?.error || "Failed to copy", type: "error" }).catch(() => {});
          }
        } catch (e) {
          console.error("Failed to copy to clipboard via content script:", e);
          chrome.tabs.sendMessage(tab.id, { action: "showToast", message: "Error: Failed to copy to clipboard", type: "error" }).catch(() => {});
        }
      } else {
        chrome.tabs.sendMessage(tab.id, { action: "showToast", message: response?.error || "Error: Image not supported", type: "error" }).catch(() => {});
      }
    } catch (error) {
      console.error(error);
      chrome.tabs.sendMessage(tab.id, { action: "showToast", message: "Error: Failed to process image", type: "error" }).catch(() => {});
    }
  }
});

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});
