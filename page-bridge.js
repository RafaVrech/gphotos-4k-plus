'use strict';

(function () {
  if (window.__gp4kBridgeInstalled) return;
  window.__gp4kBridgeInstalled = true;

  const BRIDGE_REQ = 'GP4K_BRIDGE_REQ';
  const BRIDGE_RES = 'GP4K_BRIDGE_RES';

  function getWizMeta() {
    const wiz = window.WIZ_global_data || {};
    return {
      at: wiz.SNlM0e || '',
      fSid: wiz.FdrFJe || '',
      bl: wiz.cfb2h || '',
      hl: document.documentElement.lang || 'en',
      userId: wiz.S06Grb || '',
      sourcePath: location.pathname || '/'
    };
  }

  function parseBatchExecuteResponse(text) {
    const results = {};
    const lines = text.split('\n');
    for (const line of lines) {
      if (!line.startsWith('[[')) continue;
      try {
        const outer = JSON.parse(line);
        for (const entry of outer) {
          if (Array.isArray(entry) && entry[0] === 'wrb.fr' && typeof entry[1] === 'string') {
            const rpcId = entry[1];
            const payload = entry[2];
            if (typeof payload === 'string') {
              results[rpcId] = JSON.parse(payload);
            } else {
              results[rpcId] = null;
            }
          }
        }
      } catch {
        // skip non-JSON chunks (length headers etc.)
      }
    }
    return results;
  }

  async function callBatchExecute(rpcCalls) {
    const meta = getWizMeta();
    if (!meta.at) {
      throw new Error('Google Photos session token (WIZ_global_data.SNlM0e) not found');
    }
    const rpcids = rpcCalls.map((c) => c.id).join(',');
    const fReq = JSON.stringify([
      rpcCalls.map((c) => [c.id, JSON.stringify(c.args), null, 'generic'])
    ]);
    const params = new URLSearchParams({
      rpcids,
      'source-path': meta.sourcePath,
      hl: meta.hl,
      rt: 'c'
    });
    if (meta.fSid) params.set('f.sid', meta.fSid);
    if (meta.bl) params.set('bl', meta.bl);

    const body = new URLSearchParams({
      'f.req': fReq,
      at: meta.at
    });

    const res = await fetch(`/_/PhotosUi/data/batchexecute?${params.toString()}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
      },
      body: body.toString()
    });

    if (!res.ok) {
      throw new Error(`batchexecute HTTP ${res.status}`);
    }
    const text = await res.text();
    return parseBatchExecuteResponse(text);
  }

  function extractExif(raw) {
    if (!raw || !Array.isArray(raw)) return null;
    try {
      const filename = typeof raw[2] === 'string' ? raw[2] : null;
      const description = typeof raw[1] === 'string' ? raw[1] : null;
      const timestampMs = typeof raw[3] === 'number' ? raw[3] : null;
      const tzOffsetMs = typeof raw[4] === 'number' ? raw[4] : null;
      const sizeBytes = typeof raw[5] === 'number' ? raw[5] : null;
      const width = typeof raw[6] === 'number' ? raw[6] : null;
      const height = typeof raw[7] === 'number' ? raw[7] : null;
      const cameraMake = raw[10] && typeof raw[10][0] === 'string' ? raw[10][0] : null;
      const cameraModel = raw[10] && typeof raw[10][1] === 'string' ? raw[10][1] : null;
      const aperture = raw[10] && typeof raw[10][2] === 'number' ? raw[10][2] : null;
      const exposure = raw[10] && typeof raw[10][3] === 'number' ? raw[10][3] : null;
      const focalLength = raw[10] && typeof raw[10][4] === 'number' ? raw[10][4] : null;
      const iso = raw[10] && typeof raw[10][5] === 'number' ? raw[10][5] : null;

      let locationName = null;
      if (Array.isArray(raw[13]) && Array.isArray(raw[13][0])) {
        locationName = typeof raw[13][0][0] === 'string' ? raw[13][0][0] : null;
      } else if (Array.isArray(raw[9]) && typeof raw[9][1] === 'string') {
        locationName = raw[9][1];
      }

      return {
        filename,
        description,
        timestampMs,
        tzOffsetMs,
        sizeBytes,
        width,
        height,
        cameraMake,
        cameraModel,
        aperture,
        exposure,
        focalLength,
        iso,
        locationName
      };
    } catch {
      return null;
    }
  }

  async function fetchMediaInfo(mediaKey) {
    if (!mediaKey || typeof mediaKey !== 'string') {
      throw new Error('Invalid mediaKey');
    }

    const [vrseRes, exifRes] = await Promise.allSettled([
      callBatchExecute([
        { id: 'VrseUb', args: [mediaKey, null, null, 1, null, null, null, [1]] }
      ]),
      callBatchExecute([
        { id: 'fDcn4b', args: [mediaKey, 1] }
      ])
    ]);

    if (vrseRes.status !== 'fulfilled' || !vrseRes.value || !vrseRes.value.VrseUb) {
      throw new Error('Failed to fetch VrseUb metadata for media item');
    }

    const data = vrseRes.value.VrseUb;
    const item = Array.isArray(data[0]) ? data[0] : null;
    if (!item || !Array.isArray(item[1])) {
      throw new Error('Unexpected VrseUb response format');
    }

    const baseUrl = typeof item[1][0] === 'string' ? item[1][0] : null;
    const origWidth = typeof item[1][1] === 'number' ? item[1][1] : null;
    const origHeight = typeof item[1][2] === 'number' ? item[1][2] : null;
    const timestampMs = typeof item[2] === 'number' ? item[2] : null;
    const ext = item[15] && typeof item[15] === 'object' ? item[15] : {};
    const videoMeta = Array.isArray(ext['76647426']) ? ext['76647426'] : null;
    const sizeExt = Array.isArray(ext['318563170']) ? ext['318563170'] : null;
    const fileSizeFromVrse =
      sizeExt && Array.isArray(sizeExt[0]) && typeof sizeExt[0][1] === 'number'
        ? sizeExt[0][1]
        : null;

    const altDownloadBase =
      data[4] && typeof data[4] === 'object' && typeof data[4]['13'] === 'string'
        ? data[4]['13']
        : null;

    const isVideo = Boolean(videoMeta);
    const durationMs = videoMeta && typeof videoMeta[0] === 'number' ? videoMeta[0] : null;
    const transcodedWidth = videoMeta && typeof videoMeta[2] === 'number' ? videoMeta[2] : null;
    const transcodedHeight = videoMeta && typeof videoMeta[3] === 'number' ? videoMeta[3] : null;
    const streamBaseUrl =
      videoMeta && Array.isArray(videoMeta[13]) && typeof videoMeta[13][0] === 'string'
        ? videoMeta[13][0]
        : null;
    const hbut =
      videoMeta && typeof videoMeta[15] === 'string'
        ? videoMeta[15]
        : null;
    const availableItags =
      videoMeta && Array.isArray(videoMeta[7])
        ? videoMeta[7]
            .filter((t) => Array.isArray(t) && typeof t[0] === 'number' && typeof t[1] === 'number' && typeof t[2] === 'number')
            .map((t) => ({ itag: t[0], width: t[1], height: t[2] }))
            .sort((a, b) => b.width * b.height - a.width * a.height)
        : [];

    const exifRaw =
      exifRes.status === 'fulfilled' && exifRes.value && exifRes.value.fDcn4b
        ? exifRes.value.fDcn4b[0]
        : null;
    const exif = extractExif(exifRaw);

    const fileSizeBytes = fileSizeFromVrse || (exif && exif.sizeBytes) || null;

    return {
      mediaKey,
      baseUrl,
      altDownloadBase,
      streamBaseUrl,
      hbut,
      availableItags,
      origWidth: origWidth || (exif && exif.width) || null,
      origHeight: origHeight || (exif && exif.height) || null,
      timestampMs: timestampMs || (exif && exif.timestampMs) || null,
      fileSizeBytes,
      isVideo,
      durationMs,
      transcodedWidth,
      transcodedHeight,
      exif
    };
  }

  let cachedPeople = null;

  function normalizeGridItem(x) {
    if (!Array.isArray(x) || typeof x[0] !== 'string' || !Array.isArray(x[1]) || typeof x[1][0] !== 'string') {
      return null;
    }
    const ext = x[15] && typeof x[15] === 'object' ? x[15] : null;
    const videoMeta = ext && Array.isArray(ext['76647426']) ? ext['76647426'] : null;
    const favMeta = ext && Array.isArray(ext['163238866']) ? ext['163238866'] : null;
    return {
      key: x[0],
      baseUrl: x[1][0],
      width: typeof x[1][1] === 'number' ? x[1][1] : 0,
      height: typeof x[1][2] === 'number' ? x[1][2] : 0,
      timestampMs: typeof x[2] === 'number' ? x[2] : 0,
      tzOffsetMs: typeof x[4] === 'number' ? x[4] : 0,
      isVideo: Boolean(videoMeta),
      durationMs: videoMeta && typeof videoMeta[0] === 'number' ? videoMeta[0] : 0,
      isFavorite: Boolean(favMeta && favMeta[0] === true)
    };
  }

  async function fetchPeople(forceRefresh = false) {
    if (cachedPeople && !forceRefresh) return cachedPeople;
    const res = await callBatchExecute([
      { id: 'yQelMe', args: [null, null, null, [[1, null, 1]]] }
    ]);
    const data = res && res.yQelMe;
    const groups = data && Array.isArray(data[1]) ? data[1] : [];
    let rawPeople = [];
    for (const g of groups) {
      if (Array.isArray(g) && g[0] === 1 && Array.isArray(g[1])) {
        rawPeople = g[1];
        break;
      }
    }
    const list = [];
    for (const p of rawPeople) {
      if (!Array.isArray(p) || !Array.isArray(p[0]) || typeof p[0][0] !== 'string') continue;
      const key = p[0][0];
      const numId = Array.isArray(p[0][1]) && typeof p[0][1][1] === 'string' ? p[0][1][1] : null;
      const meta = Array.isArray(p[1]) ? p[1] : [];
      const avatar = typeof meta[0] === 'string' ? meta[0] : null;
      const count = typeof meta[3] === 'number' ? meta[3] : 0;
      const name = typeof meta[5] === 'string' && meta[5].trim() ? meta[5].trim() : null;
      list.push({ key, numId, avatar, count, name });
    }
    list.sort((a, b) => {
      const aNamed = a.name ? 1 : 0;
      const bNamed = b.name ? 1 : 0;
      if (aNamed !== bNamed) return bNamed - aNamed;
      return b.count - a.count;
    });
    cachedPeople = list;
    return list;
  }

  async function fetchSearchPage({ searchFilterJspb, pageToken = null, pageSize = 200 } = {}) {
    if (!searchFilterJspb) {
      return { items: [], nextToken: null };
    }
    const size = Math.max(1, Math.min(500, Number(pageSize) || 200));
    const res = await callBatchExecute([
      {
        id: 'EzkLib',
        args: [null, null, pageToken || null, null, size, null, 1, searchFilterJspb, null, null, String(Date.now())]
      }
    ]);
    const payload = res && res.EzkLib;
    const rawItems = payload && Array.isArray(payload[0]) ? payload[0] : [];
    const nextToken = payload && typeof payload[1] === 'string' && payload[1] ? payload[1] : null;
    return {
      items: rawItems.map(normalizeGridItem).filter(Boolean),
      nextToken
    };
  }

  async function fetchTimelinePage({ pageToken = null } = {}) {
    const res = await callBatchExecute([
      {
        id: 'lcxiM',
        args: [pageToken || null, null, null, null, 1, 1, null, null, null, 1]
      }
    ]);
    const payload = res && res.lcxiM;
    const rawItems = payload && Array.isArray(payload[0]) ? payload[0] : [];
    const nextToken = payload && typeof payload[1] === 'string' && payload[1] ? payload[1] : null;
    return {
      items: rawItems.map(normalizeGridItem).filter(Boolean),
      nextToken
    };
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.type !== BRIDGE_REQ || typeof msg.id !== 'string') return;

    const respond = (payload) => {
      window.postMessage(
        { type: BRIDGE_RES, id: msg.id, ...payload },
        location.origin
      );
    };

    if (msg.action === 'GET_WIZ_META') {
      respond({ ok: true, data: getWizMeta() });
      return;
    }

    if (msg.action === 'FETCH_MEDIA_INFO') {
      fetchMediaInfo(msg.mediaKey)
        .then((data) => respond({ ok: true, data }))
        .catch((err) => respond({ ok: false, error: err && err.message ? err.message : String(err) }));
      return;
    }

    if (msg.action === 'FETCH_PEOPLE') {
      fetchPeople(Boolean(msg.forceRefresh))
        .then((data) => respond({ ok: true, data }))
        .catch((err) => respond({ ok: false, error: err && err.message ? err.message : String(err) }));
      return;
    }

    if (msg.action === 'FETCH_SEARCH_PAGE') {
      fetchSearchPage({
        searchFilterJspb: msg.searchFilterJspb,
        pageToken: msg.pageToken || null,
        pageSize: msg.pageSize || 200
      })
        .then((data) => respond({ ok: true, data }))
        .catch((err) => respond({ ok: false, error: err && err.message ? err.message : String(err) }));
      return;
    }

    if (msg.action === 'FETCH_TIMELINE_PAGE') {
      fetchTimelinePage({ pageToken: msg.pageToken || null })
        .then((data) => respond({ ok: true, data }))
        .catch((err) => respond({ ok: false, error: err && err.message ? err.message : String(err) }));
      return;
    }

    respond({ ok: false, error: `Unknown bridge action: ${msg.action}` });
  });
})();
