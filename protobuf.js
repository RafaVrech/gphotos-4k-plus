'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GP4KProto = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const utf8Encoder = new TextEncoder();
  const utf8Decoder = new TextDecoder();

  function encodeVarint(num) {
    let n = num >>> 0;
    const out = [];
    while (n > 0x7f) {
      out.push((n & 0x7f) | 0x80);
      n >>>= 7;
    }
    out.push(n);
    return out;
  }

  function makeTag(fieldNum, wireType) {
    return encodeVarint((fieldNum << 3) | wireType);
  }

  function makeLenDelim(fieldNum, bytes) {
    return [...makeTag(fieldNum, 2), ...encodeVarint(bytes.length), ...bytes];
  }

  function makeString(fieldNum, str) {
    const bytes = Array.from(utf8Encoder.encode(str));
    return makeLenDelim(fieldNum, bytes);
  }

  function makeVarintField(fieldNum, value) {
    return [...makeTag(fieldNum, 0), ...encodeVarint(value)];
  }

  function bytesToBase64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
      return Buffer.from(arr).toString('base64');
    }
    let bin = '';
    for (let i = 0; i < arr.length; i++) {
      bin += String.fromCharCode(arr[i]);
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const normalized = decodeURIComponent(b64);
    if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
      return new Uint8Array(Buffer.from(normalized, 'base64'));
    }
    const bin = atob(normalized);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function readVarint(bytes, offset) {
    let result = 0;
    let shift = 0;
    let pos = offset;
    while (pos < bytes.length && shift < 35) {
      const b = bytes[pos++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return { value: result >>> 0, nextOffset: pos };
      shift += 7;
    }
    return null;
  }

  function parseProtoFields(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const fields = [];
    let pos = 0;
    while (pos < arr.length) {
      const tagRes = readVarint(arr, pos);
      if (!tagRes) return null;
      pos = tagRes.nextOffset;
      const fieldNum = tagRes.value >>> 3;
      const wireType = tagRes.value & 0x07;
      if (fieldNum === 0) return null;

      if (wireType === 0) {
        const valRes = readVarint(arr, pos);
        if (!valRes) return null;
        fields.push({ fieldNum, wireType, value: valRes.value });
        pos = valRes.nextOffset;
      } else if (wireType === 1) {
        if (pos + 8 > arr.length) return null;
        fields.push({ fieldNum, wireType, value: arr.subarray(pos, pos + 8) });
        pos += 8;
      } else if (wireType === 2) {
        const lenRes = readVarint(arr, pos);
        if (!lenRes || lenRes.nextOffset + lenRes.value > arr.length) return null;
        pos = lenRes.nextOffset;
        fields.push({ fieldNum, wireType, value: arr.subarray(pos, pos + lenRes.value) });
        pos += lenRes.value;
      } else if (wireType === 5) {
        if (pos + 4 > arr.length) return null;
        fields.push({ fieldNum, wireType, value: arr.subarray(pos, pos + 4) });
        pos += 4;
      } else {
        return null;
      }
    }
    return fields;
  }

  function bytesEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  /**
   * Verified FilterClause wire payloads (field 1 inside AndGroup field 2 inside SearchFilter field 4).
   */
  const FILTERS = {
    videos:       { id: 'videos',       label: 'Videos',         bytes: [0x2a, 0x02, 0x08, 0x01] },
    favorites:    { id: 'favorites',    label: 'Favorites',      bytes: [0x3a, 0x02, 0x08, 0x01] },
    recent:       { id: 'recent',       label: 'Recently Added', bytes: [0x72, 0x02, 0x0a, 0x00] },
    screenshots:  { id: 'screenshots',  label: 'Screenshots',    bytes: [0xb2, 0x01, 0x02, 0x18, 0x0e] },
    creations:    { id: 'creations',    label: 'Creations',      bytes: [0x52, 0x02, 0x08, 0x01] },
    collages:     { id: 'collages',     label: 'Collages',       bytes: [0x52, 0x02, 0x08, 0x02] },
    movies:       { id: 'movies',       label: 'Movies',         bytes: [0x52, 0x02, 0x08, 0x03] },
    animations:   { id: 'animations',   label: 'Animations',     bytes: [0x52, 0x02, 0x08, 0x04] },
    stylized:     { id: 'stylized',     label: 'Stylized',       bytes: [0x52, 0x02, 0x08, 0x05] },
    cinematic:    { id: 'cinematic',    label: 'Cinematic',      bytes: [0x52, 0x02, 0x08, 0x06] },
    panoramas:    { id: 'panoramas',    label: 'Panoramas',      bytes: [0x32, 0x02, 0x08, 0x01] },
    motion360:    { id: 'motion360',    label: '360° / Motion',  bytes: [0x42, 0x02, 0x08, 0x01] },
    specialVideo: { id: 'specialVideo', label: 'Special Video',  bytes: [0x4a, 0x02, 0x08, 0x02] },
    slowmo:       { id: 'slowmo',       label: 'Slow-Mo',        bytes: [0x4a, 0x02, 0x08, 0x04] },
    selfies:      { id: 'selfies',      label: 'Selfies',        bytes: [0x5a, 0x02, 0x08, 0x01] }
  };

  const HIDDEN_VIEWS = [
    { id: 'recently-added', label: 'Recently Added (Upload Date)', path: '/search/_tra_' },
    { id: 'unsaved',        label: 'Unsaved Creations',            path: '/unsaved' },
    { id: 'documents',      label: 'Documents & Receipts',         path: '/documents' },
    { id: 'archive',        label: 'Archive',                      path: '/archive' },
    { id: 'people',         label: 'People & Pets',                path: '/people' },
    { id: 'places',         label: 'Places (Map)',                 path: '/places' },
    { id: 'lockedfolder',   label: 'Locked Folder',                path: '/lockedfolder' },
    { id: 'storage',        label: 'Storage Management',           url: 'https://one.google.com/storage/management' }
  ];

  const FILTER_JSPB = {
    videos:       [5,  [1]],
    panoramas:    [6,  [1]],
    favorites:    [7,  [1]],
    motion360:    [8,  [1]],
    specialVideo: [9,  [2]],
    slowmo:       [9,  [4]],
    creations:    [10, [1]],
    collages:     [10, [2]],
    movies:       [10, [3]],
    animations:   [10, [4]],
    stylized:     [10, [5]],
    cinematic:    [10, [6]],
    selfies:      [11, [1]],
    recent:       [14, ['']],
    screenshots:  [22, [null, null, 14]]
  };

  function makeSparseClause(fieldNum, value) {
    const arr = new Array(fieldNum).fill(null);
    arr[fieldNum - 1] = value;
    return arr;
  }

  function encodeTextClause(text) {
    // Field 2 (message) -> Field 1 (UTF-8 string)
    return makeLenDelim(2, makeString(1, text));
  }

  function encodePersonClause(clusterKey) {
    // Field 1 -> Field 1 -> Field 1 -> Field 1 (UTF-8 cluster key)
    return makeLenDelim(1, makeLenDelim(1, makeLenDelim(1, makeString(1, clusterKey))));
  }

  function normalizePeopleInput(people) {
    if (!Array.isArray(people)) return [];
    const out = [];
    for (const p of people) {
      if (typeof p === 'string') {
        const key = p.trim();
        if (key) out.push({ key, name: 'Person' });
      } else if (p && typeof p === 'object' && typeof p.key === 'string') {
        const key = p.key.trim();
        if (key) out.push({ key, name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Person' });
      }
    }
    return out;
  }

  function buildSearchProtobuf({ label, filters = [], people = [], textClauses = [], includeArchive = false } = {}) {
    const cleanPeople = normalizePeopleInput(people);
    const cleanFilters = filters.filter((f) => FILTERS[f]);
    const cleanText = textClauses.map((t) => String(t).trim()).filter(Boolean);

    const displayLabel =
      typeof label === 'string'
        ? label
        : [
            ...cleanPeople.map((p) => p.name),
            ...cleanFilters.map((f) => FILTERS[f].label),
            ...cleanText
          ].join(' + ');

    const andGroupInner = [];
    for (const p of cleanPeople) {
      andGroupInner.push(...makeLenDelim(1, encodePersonClause(p.key)));
    }
    for (const f of cleanFilters) {
      andGroupInner.push(...makeLenDelim(1, FILTERS[f].bytes));
    }
    for (const t of cleanText) {
      andGroupInner.push(...makeLenDelim(1, encodeTextClause(t)));
    }

    const field1 = makeString(1, displayLabel);
    const field2 = makeLenDelim(2, andGroupInner);
    const field4 = makeLenDelim(4, field2);

    const msg = [...field1, ...field4];
    if (includeArchive) {
      msg.push(...makeVarintField(6, 1)); // 0x30, 0x01
    }
    return new Uint8Array(msg);
  }

  function buildSearchFilterJspb({ filters = [], people = [], textClauses = [] } = {}) {
    const cleanPeople = normalizePeopleInput(people);
    const cleanFilters = Array.isArray(filters) ? filters.filter((f) => FILTER_JSPB[f]) : [];
    const cleanText = Array.isArray(textClauses)
      ? textClauses.map((t) => String(t).trim()).filter(Boolean)
      : [];

    const clauses = [];
    for (const p of cleanPeople) {
      clauses.push([[[[p.key]]]]);
    }
    for (const f of cleanFilters) {
      const [fieldNum, val] = FILTER_JSPB[f];
      clauses.push(makeSparseClause(fieldNum, val));
    }
    for (const t of cleanText) {
      clauses.push([null, [t]]);
    }

    if (clauses.length === 0) return null;
    return [null, [clauses]];
  }

  function encodePowerQueryHash(spec = {}) {
    const clean = {
      pIn: Array.isArray(spec.pIn) ? spec.pIn.map((k) => String(k).trim()).filter(Boolean) : [],
      pEx: Array.isArray(spec.pEx) ? spec.pEx.map((k) => String(k).trim()).filter(Boolean) : [],
      pMode: spec.pMode === 'or' ? 'or' : 'and',
      fIn: Array.isArray(spec.fIn) ? spec.fIn.filter((f) => FILTERS[f]) : [],
      fEx: Array.isArray(spec.fEx) ? spec.fEx.filter((f) => FILTERS[f]) : [],
      tags: Array.isArray(spec.tags) ? spec.tags.map((t) => String(t).trim()).filter(Boolean) : [],
      q: typeof spec.q === 'string' ? spec.q.trim() : '',
      minRes: spec.minRes === '4k' || spec.minRes === '1080p' ? spec.minRes : 'all',
      orient: spec.orient === 'landscape' || spec.orient === 'portrait' ? spec.orient : 'all',
      dateFrom: typeof spec.dateFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(spec.dateFrom) ? spec.dateFrom : '',
      dateTo: typeof spec.dateTo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(spec.dateTo) ? spec.dateTo : ''
    };
    const bytes = utf8Encoder.encode(JSON.stringify(clean));
    const urlSafe = bytesToBase64(bytes)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    return `#gp4k=${urlSafe}`;
  }

  function decodePowerQueryHash(hash) {
    if (typeof hash !== 'string' || !hash.startsWith('#gp4k=')) return null;
    const raw = hash.slice(6).trim();
    if (!raw) return null;
    try {
      let b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4;
      if (pad) b64 += '='.repeat(4 - pad);
      const bytes = base64ToBytes(b64);
      const parsed = JSON.parse(utf8Decoder.decode(bytes));
      if (!parsed || typeof parsed !== 'object') return null;
      return {
        pIn: Array.isArray(parsed.pIn) ? parsed.pIn.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim()) : [],
        pEx: Array.isArray(parsed.pEx) ? parsed.pEx.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim()) : [],
        pMode: parsed.pMode === 'or' ? 'or' : 'and',
        fIn: Array.isArray(parsed.fIn) ? parsed.fIn.filter((f) => typeof f === 'string' && FILTERS[f]) : [],
        fEx: Array.isArray(parsed.fEx) ? parsed.fEx.filter((f) => typeof f === 'string' && FILTERS[f]) : [],
        tags: Array.isArray(parsed.tags) ? parsed.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()) : [],
        q: typeof parsed.q === 'string' ? parsed.q.trim() : '',
        minRes: parsed.minRes === '4k' || parsed.minRes === '1080p' ? parsed.minRes : 'all',
        orient: parsed.orient === 'landscape' || parsed.orient === 'portrait' ? parsed.orient : 'all',
        dateFrom: typeof parsed.dateFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dateFrom) ? parsed.dateFrom : '',
        dateTo: typeof parsed.dateTo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.dateTo) ? parsed.dateTo : ''
      };
    } catch {
      return null;
    }
  }

  function buildSearchBase64(options) {
    return bytesToBase64(buildSearchProtobuf(options));
  }

  function buildSearchUrl(options, origin = 'https://photos.google.com') {
    const b64 = buildSearchBase64(options);
    return `${origin}/search/${encodeURIComponent(b64)}`;
  }

  function decodeSearchProtobuf(input) {
    try {
      const bytes = input instanceof Uint8Array ? input : base64ToBytes(String(input));
      const topFields = parseProtoFields(bytes);
      if (!topFields) return null;

      let label = '';
      let includeArchive = false;
      const filters = [];
      const people = [];
      const textClauses = [];
      const filterEntries = Object.entries(FILTERS);

      for (const f of topFields) {
        if (f.fieldNum === 1 && f.wireType === 2) {
          label = utf8Decoder.decode(f.value);
        } else if (f.fieldNum === 6 && f.wireType === 0) {
          includeArchive = f.value === 1;
        } else if (f.fieldNum === 4 && f.wireType === 2) {
          const sfFields = parseProtoFields(f.value);
          if (!sfFields) continue;
          for (const sf of sfFields) {
            if (sf.fieldNum === 1 && sf.wireType === 2) {
              const s = utf8Decoder.decode(sf.value).trim();
              if (/^[A-Za-z0-9_-]{20,}$/.test(s) && !people.includes(s)) {
                people.push(s);
              }
            } else if (sf.fieldNum === 2 && sf.wireType === 2) {
              const agFields = parseProtoFields(sf.value);
              if (!agFields) continue;
              for (const ag of agFields) {
                if (ag.fieldNum !== 1 || ag.wireType !== 2) continue;
                const clauseBytes = ag.value;
                let matchedFilter = null;
                for (const [id, def] of filterEntries) {
                  if (bytesEqual(clauseBytes, def.bytes)) {
                    matchedFilter = id;
                    break;
                  }
                }
                if (matchedFilter) {
                  if (!filters.includes(matchedFilter)) filters.push(matchedFilter);
                  continue;
                }
                const cFields = parseProtoFields(clauseBytes);
                if (!cFields || cFields.length === 0) continue;
                const f1 = cFields.find((x) => x.fieldNum === 1 && x.wireType === 2);
                const f2 = cFields.find((x) => x.fieldNum === 2 && x.wireType === 2);
                if (f1) {
                  const l2 = parseProtoFields(f1.value);
                  const l2f1 = l2 && l2.find((x) => x.fieldNum === 1 && x.wireType === 2);
                  const l3 = l2f1 && parseProtoFields(l2f1.value);
                  const l3f1 = l3 && l3.find((x) => x.fieldNum === 1 && x.wireType === 2);
                  const l4 = l3f1 && parseProtoFields(l3f1.value);
                  const keyField = l4 && l4.find((x) => x.fieldNum === 1 && x.wireType === 2);
                  if (keyField) {
                    const key = utf8Decoder.decode(keyField.value).trim();
                    if (key && !people.includes(key)) people.push(key);
                  }
                } else if (f2) {
                  const tFields = parseProtoFields(f2.value);
                  const tField = tFields && tFields.find((x) => x.fieldNum === 1 && x.wireType === 2);
                  if (tField) {
                    const txt = utf8Decoder.decode(tField.value).trim();
                    if (txt) textClauses.push(txt);
                  }
                }
              }
            }
          }
        }
      }

      if (filters.length === 0 && people.length === 0 && textClauses.length === 0 && !includeArchive) {
        return null;
      }
      return { label, filters, people, textClauses, includeArchive };
    } catch {
      return null;
    }
  }

  function decodeSearchUrl(pathname) {
    if (typeof pathname !== 'string') return null;
    const m = pathname.match(/^\/search\/([^/?#]+)/);
    if (!m) return null;
    const raw = m[1];
    if (!raw || raw.startsWith('_')) return null;
    return decodeSearchProtobuf(raw);
  }

  /**
   * Inspect top-level ISO BMFF (MP4) boxes in the initial buffer to determine
   * whether `moov` appears before `mdat` (fast-start / web-optimized).
   */
  function detectMp4FastStart(uint8Array) {
    const buf = uint8Array instanceof Uint8Array ? uint8Array : new Uint8Array(uint8Array);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let offset = 0;
    const boxes = [];
    let moovIndex = -1;
    let mdatIndex = -1;
    let ftypBrand = null;

    while (offset + 8 <= buf.byteLength) {
      let size = view.getUint32(offset, false);
      const type = String.fromCharCode(
        buf[offset + 4],
        buf[offset + 5],
        buf[offset + 6],
        buf[offset + 7]
      );

      let headerSize = 8;
      if (size === 1) {
        if (offset + 16 > buf.byteLength) {
          boxes.push({ type, offset, size: null, truncated: true });
          break;
        }
        const hi = view.getUint32(offset + 8, false);
        const lo = view.getUint32(offset + 12, false);
        size = hi * 0x100000000 + lo;
        headerSize = 16;
      } else if (size === 0) {
        // extends to EOF
        size = Infinity;
      }

      if (type === 'ftyp' && offset + headerSize + 4 <= buf.byteLength) {
        ftypBrand = String.fromCharCode(
          buf[offset + headerSize],
          buf[offset + headerSize + 1],
          buf[offset + headerSize + 2],
          buf[offset + headerSize + 3]
        );
      }

      if (type === 'moov' && moovIndex === -1) moovIndex = boxes.length;
      if (type === 'mdat' && mdatIndex === -1) mdatIndex = boxes.length;

      boxes.push({ type, offset, size: Number.isFinite(size) ? size : null });

      if (!Number.isFinite(size) || size < headerSize) break;
      if (moovIndex !== -1 || mdatIndex !== -1) {
        // Stop once we know which comes first
        if (moovIndex !== -1 && mdatIndex !== -1) break;
        if (type === 'mdat') break;
      }
      offset += size;
    }

    const isMp4 = boxes.length > 0 && (boxes[0].type === 'ftyp' || boxes[0].type === 'moov' || boxes[0].type === 'wide' || boxes[0].type === 'free');
    const fastStart = moovIndex !== -1 && (mdatIndex === -1 || moovIndex < mdatIndex);
    const moovAtEnd = mdatIndex !== -1 && moovIndex === -1;

    return {
      isMp4,
      ftypBrand,
      fastStart,
      moovAtEnd,
      boxes
    };
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
  }

  function formatBitrate(bytes, durationMs) {
    if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(durationMs) || durationMs <= 0) {
      return '—';
    }
    const mbps = (bytes * 8) / (durationMs / 1000) / 1e6;
    if (mbps >= 100) return `${mbps.toFixed(0)} Mbps`;
    if (mbps >= 1) return `${mbps.toFixed(1)} Mbps`;
    return `${Math.round(mbps * 1000)} kbps`;
  }

  function formatDuration(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const total = Math.floor(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ss = String(s).padStart(2, '0');
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
    return `${m}:${ss}`;
  }

  return {
    FILTERS,
    FILTER_JSPB,
    HIDDEN_VIEWS,
    encodeVarint,
    encodePersonClause,
    bytesToBase64,
    base64ToBytes,
    buildSearchProtobuf,
    buildSearchFilterJspb,
    buildSearchBase64,
    buildSearchUrl,
    decodeSearchProtobuf,
    decodeSearchUrl,
    encodePowerQueryHash,
    decodePowerQueryHash,
    detectMp4FastStart,
    formatBytes,
    formatBitrate,
    formatDuration
  };
});
