'use strict';

(function () {
  const Proto = window.GP4KProto;
  const DEFAULT_SETTINGS = {
    useUnifiedPlayer: true,
    autoUpgrade4K: true,
    autoUpgradeMaxMB: 600,
    showFilterBar: true,
    showStatsHud: false,
    preferFastStartDirect: false,
    defaultLoop: false
  };

  const fields = {
    useUnifiedPlayer: document.getElementById('useUnifiedPlayer'),
    autoUpgrade4K: document.getElementById('autoUpgrade4K'),
    autoUpgradeMaxMB: document.getElementById('autoUpgradeMaxMB'),
    preferFastStartDirect: document.getElementById('preferFastStartDirect'),
    showFilterBar: document.getElementById('showFilterBar'),
    showStatsHud: document.getElementById('showStatsHud'),
    defaultLoop: document.getElementById('defaultLoop')
  };
  const statusEl = document.getElementById('status');

  let statusTimer = null;
  function flashStatus(msg) {
    statusEl.textContent = msg;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 1800);
  }

  function applyToForm(s) {
    fields.useUnifiedPlayer.checked = Boolean(s.useUnifiedPlayer);
    fields.autoUpgrade4K.checked = Boolean(s.autoUpgrade4K);
    fields.autoUpgradeMaxMB.value = String(s.autoUpgradeMaxMB || 600);
    fields.preferFastStartDirect.checked = Boolean(s.preferFastStartDirect);
    fields.showFilterBar.checked = Boolean(s.showFilterBar);
    fields.showStatsHud.checked = Boolean(s.showStatsHud);
    fields.defaultLoop.checked = Boolean(s.defaultLoop);
  }

  async function save() {
    const next = {
      useUnifiedPlayer: fields.useUnifiedPlayer.checked,
      autoUpgrade4K: fields.autoUpgrade4K.checked,
      autoUpgradeMaxMB: Math.max(10, Number(fields.autoUpgradeMaxMB.value) || 600),
      preferFastStartDirect: fields.preferFastStartDirect.checked,
      showFilterBar: fields.showFilterBar.checked,
      showStatsHud: fields.showStatsHud.checked,
      defaultLoop: fields.defaultLoop.checked
    };
    await chrome.storage.sync.set(next);
    flashStatus('Saved');
  }

  function openUrl(url) {
    chrome.tabs.create({ url });
  }

  async function init() {
    const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
    applyToForm({ ...DEFAULT_SETTINGS, ...stored });

    for (const input of Object.values(fields)) {
      input.addEventListener('change', save);
    }

    document.getElementById('presetFavVideos').addEventListener('click', () => {
      openUrl(Proto.buildSearchUrl({ filters: ['videos', 'favorites'] }));
    });
    document.getElementById('presetRecentVideos').addEventListener('click', () => {
      openUrl(Proto.buildSearchUrl({ filters: ['videos', 'recent'] }));
    });
    document.getElementById('presetFavScreenshots').addEventListener('click', () => {
      openUrl(Proto.buildSearchUrl({ filters: ['screenshots', 'favorites'] }));
    });
    document.getElementById('presetSlowMo').addEventListener('click', () => {
      openUrl(Proto.buildSearchUrl({ filters: ['slowmo'] }));
    });
    document.getElementById('viewRecent').addEventListener('click', () => {
      openUrl('https://photos.google.com/search/_tra_');
    });
    document.getElementById('viewUnsaved').addEventListener('click', () => {
      openUrl('https://photos.google.com/unsaved');
    });
    document.getElementById('viewDocs').addEventListener('click', () => {
      openUrl('https://photos.google.com/documents');
    });
    document.getElementById('viewStorage').addEventListener('click', () => {
      openUrl('https://one.google.com/storage/management');
    });
  }

  init();
})();
