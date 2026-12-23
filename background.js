'use strict';

const DEFAULT_SETTINGS = {
  useUnifiedPlayer: true,
  autoUpgrade4K: true,
  autoUpgradeMaxMB: 600,
  showFilterBar: true,
  showStatsHud: false,
  preferFastStartDirect: false,
  defaultLoop: false
};

async function getSettings() {
  try {
    const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS, ...stored };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.sync.set(next);
  return next;
}

function parseFilenameFromDisposition(disposition) {
  if (!disposition) return null;
  const starMatch = disposition.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (starMatch) {
    try {
      return decodeURIComponent(starMatch[1].trim());
    } catch {
      return starMatch[1].trim();
    }
  }
  const plainMatch = disposition.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
  return plainMatch ? plainMatch[1].trim() : null;
}

async function resolveOriginalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Missing URL to resolve');
  }
  const targetUrl = rawUrl.includes('=') ? rawUrl : `${rawUrl}=dv`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      credentials: 'include',
      redirect: 'follow',
      signal: controller.signal
    });

    const finalUrl = res.url || targetUrl;
    const status = res.status;
    const contentLengthHeader = res.headers.get('content-length');
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : null;
    const contentType = res.headers.get('content-type') || 'video/mp4';
    const contentDisposition = res.headers.get('content-disposition') || '';
    const filename = parseFilenameFromDisposition(contentDisposition);
    const acceptRanges = res.headers.get('accept-ranges') || '';

    // Abort body immediately so the service worker doesn't download gigabytes.
    try {
      controller.abort();
    } catch {
      // ignore
    }

    if (status < 200 || status >= 400) {
      throw new Error(`HTTP ${status} resolving original media URL`);
    }

    return {
      ok: true,
      finalUrl,
      status,
      contentLength: Number.isFinite(contentLength) && contentLength > 0 ? contentLength : null,
      contentType,
      filename,
      acceptRanges
    };
  } finally {
    clearTimeout(timeout);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(null);
  const toSet = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in existing)) toSet[k] = v;
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.sync.set(toSet);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'RESOLVE_ORIGINAL_URL') {
    resolveOriginalUrl(msg.url)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'GET_SETTINGS') {
    getSettings()
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === 'SAVE_SETTINGS') {
    saveSettings(msg.settings || {})
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  return false;
});
