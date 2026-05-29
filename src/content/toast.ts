declare global {
  interface Window {
    hasBgRemoverToastListener?: boolean;
  }
}

if (!window.hasBgRemoverToastListener) {
  chrome.runtime.onMessage.addListener((message: any, sender: chrome.runtime.MessageSender, sendResponse: (response?: any) => void) => {
    if (message.action === "showToast") {
      showToast(message.message, message.type);
    } else if (message.action === "copyToClipboard") {
      copyDataUrlToClipboard(message.dataUrl)
        .then(() => sendResponse({ success: true }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true; // Keep channel open for async response
    }
  });
  window.hasBgRemoverToastListener = true;
}

async function copyDataUrlToClipboard(dataUrl: string) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const item = new ClipboardItem({ "image/png": blob });
  await navigator.clipboard.write([item]);
}

function showToast(text: string, type: 'loading' | 'success' | 'error') {
  // Remove existing toast if present
  const existing = document.getElementById('bg-remover-toast');
  if (existing) {
    existing.remove();
  }

  const toast = document.createElement('div');
  toast.id = 'bg-remover-toast';
  toast.className = `bg-remover-toast-${type}`;
  toast.innerText = text;

  document.body.appendChild(toast);

  // Trigger animation
  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';
  });

  // Remove after 3 seconds if not loading
  if (type !== 'loading') {
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-20px)';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  } else {
    // If loading, add a pulsing effect
    toast.style.animation = 'bg-remover-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite';
  }
}
