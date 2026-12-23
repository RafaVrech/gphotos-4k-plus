'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GP4KMseHdr = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const utf8Decoder = new TextDecoder('utf-8');
  const HDR_ITAGS = [337, 336, 335, 334, 333, 332, 331, 330];
  const VP9_HLG_MIME = 'video/webm; codecs="vp09.02.41.10.01.09.18.09.00"';
  const VP9_PQ_MIME = 'video/webm; codecs="vp09.02.41.10.01.09.16.09.00"';
  const AHEAD_BUFFER_SEC = 25;
  const PRUNE_DIST_SEC = 30;

  function randomCpn() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let out = '';
    for (let i = 0; i < 16; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function parseHbpResponse(input) {
    const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (buf.length === 0) throw new Error('Empty HBP response');

    if (buf[0] === 0x7b) {
      return JSON.parse(utf8Decoder.decode(buf));
    }
    if (buf[0] !== 0x0a) {
      throw new Error(`Unexpected HBP protobuf tag: 0x${buf[0].toString(16)}`);
    }

    let pos = 1;
    let len = 0;
    let shift = 0;
    while (pos < buf.length) {
      const b = buf[pos++];
      len |= (b & 0x7f) << shift;
      shift += 7;
      if ((b & 0x80) === 0) break;
    }
    if (len <= 0 || pos + len > buf.length) {
      throw new Error('Invalid HBP protobuf length');
    }
    return JSON.parse(utf8Decoder.decode(buf.subarray(pos, pos + len)));
  }

  function stripAlr(rawUrl) {
    const u = new URL(rawUrl);
    u.searchParams.delete('alr');
    return u.toString();
  }

  function isHdrFormat(f) {
    if (!f || !f.url) return false;
    const tc = f.colorInfo && f.colorInfo.transferCharacteristics;
    if (tc === 'COLOR_TRANSFER_CHARACTERISTICS_ARIB_STD_B67' || tc === 'COLOR_TRANSFER_CHARACTERISTICS_SMPTEST2084') {
      return true;
    }
    if (typeof f.qualityLabel === 'string' && f.qualityLabel.includes('HDR')) {
      return true;
    }
    return HDR_ITAGS.includes(Number(f.itag));
  }

  function resolveHdrMime(f) {
    const tc = f.colorInfo && f.colorInfo.transferCharacteristics;
    const isPq = tc === 'COLOR_TRANSFER_CHARACTERISTICS_SMPTEST2084';
    const mime = isPq ? VP9_PQ_MIME : VP9_HLG_MIME;
    const transfer = isPq ? 'PQ' : 'HLG';
    return { mime, transfer };
  }

  function selectHdrStreams(hbpData, { checkSupport = true } = {}) {
    const formats = hbpData && hbpData.streamingData && Array.isArray(hbpData.streamingData.adaptiveFormats)
      ? hbpData.streamingData.adaptiveFormats
      : [];
    if (formats.length === 0) return null;

    const hdrCandidates = formats
      .filter((f) => isHdrFormat(f) && f.initRange && f.indexRange && f.contentLength)
      .sort((a, b) => {
        const areaDiff = ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0));
        if (areaDiff !== 0) return areaDiff;
        const fpsDiff = (b.fps || 0) - (a.fps || 0);
        if (fpsDiff !== 0) return fpsDiff;
        return (b.bitrate || 0) - (a.bitrate || 0);
      });

    const canCheck = checkSupport && typeof MediaSource !== 'undefined' && typeof MediaSource.isTypeSupported === 'function';
    let chosenVideo = null;
    let chosenMime = null;
    let chosenTransfer = null;
    let isHdr = false;

    for (const f of hdrCandidates) {
      const { mime, transfer } = resolveHdrMime(f);
      if (canCheck && !MediaSource.isTypeSupported(mime)) {
        if (!MediaSource.isTypeSupported(f.mimeType || '')) continue;
        chosenVideo = f;
        chosenMime = f.mimeType;
        chosenTransfer = transfer;
        isHdr = true;
        break;
      }
      chosenVideo = f;
      chosenMime = mime;
      chosenTransfer = transfer;
      isHdr = true;
      break;
    }

    // If no HDR format, check for high-FPS (>30fps) SDR adaptive streams (e.g., itag 303 VP9 / 299 H.264 1080p60)
    if (!chosenVideo) {
      const hfrCandidates = formats
        .filter(
          (f) =>
            typeof f.mimeType === 'string' &&
            f.mimeType.startsWith('video/') &&
            f.url &&
            (f.fps || 0) > 30 &&
            f.initRange &&
            f.indexRange &&
            f.contentLength
        )
        .sort((a, b) => {
          const areaDiff = ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0));
          if (areaDiff !== 0) return areaDiff;
          const fpsDiff = (b.fps || 0) - (a.fps || 0);
          if (fpsDiff !== 0) return fpsDiff;
          return (b.bitrate || 0) - (a.bitrate || 0);
        });

      for (const f of hfrCandidates) {
        if (canCheck && !MediaSource.isTypeSupported(f.mimeType)) continue;
        chosenVideo = f;
        chosenMime = f.mimeType;
        chosenTransfer = 'SDR';
        isHdr = false;
        break;
      }
    }

    if (!chosenVideo) return null;

    // Pair with AAC MP4 (itag 140) first, else any supported audio format with initRange + indexRange
    const audioCandidates = formats.filter(
      (f) => typeof f.mimeType === 'string' && f.mimeType.startsWith('audio/') && f.url && f.initRange && f.indexRange && f.contentLength
    );
    const itag140 = audioCandidates.find((f) => Number(f.itag) === 140);
    const chosenAudio =
      (itag140 && (!canCheck || MediaSource.isTypeSupported(itag140.mimeType)) ? itag140 : null) ||
      audioCandidates.find((f) => !canCheck || MediaSource.isTypeSupported(f.mimeType)) ||
      null;

    if (!chosenAudio) return null;

    const h = chosenVideo.height || 1080;
    const w = chosenVideo.width || 1920;
    const fps = chosenVideo.fps || 60;
    const label =
      chosenVideo.qualityLabel ||
      `${h}p${fps > 30 ? fps : ''}${isHdr ? ' HDR' : ''}`;

    return {
      videoFormat: chosenVideo,
      audioFormat: chosenAudio,
      videoUrl: stripAlr(chosenVideo.url),
      audioUrl: stripAlr(chosenAudio.url),
      videoMime: chosenMime,
      audioMime: chosenAudio.mimeType,
      width: w,
      height: h,
      fps,
      isHdr,
      transfer: chosenTransfer,
      label
    };
  }

  // ==================== EBML WebM Cues Parser ====================

  function readEbmlVint(u8, off, keepMarker = false) {
    if (off >= u8.length) return { val: 0, width: 0 };
    const first = u8[off];
    let width = 1;
    let mask = 0x80;
    while (width <= 8 && (first & mask) === 0) {
      width++;
      mask >>= 1;
    }
    if (width > 8 || off + width > u8.length) return { val: 0, width: 0 };
    let val = keepMarker ? first : (first & (mask - 1));
    for (let i = 1; i < width; i++) {
      val = val * 256 + u8[off + i];
    }
    return { val, width };
  }

  function readUintBE(u8, off, n) {
    let v = 0;
    for (let i = 0; i < n && off + i < u8.length; i++) {
      v = v * 256 + u8[off + i];
    }
    return v;
  }

  function parseWebmCues(vHeadBytes, initEnd, indexStart, totalBytes) {
    const u8 = vHeadBytes instanceof Uint8Array ? vHeadBytes : new Uint8Array(vHeadBytes);
    const initLimit = Math.min(u8.length, Number(initEnd) + 1);
    let segDataOff = 0;
    let tsScale = 1000000; // default 1ms in ns

    let p = 0;
    while (p < initLimit) {
      const id = readEbmlVint(u8, p, true);
      if (!id.width) break;
      p += id.width;
      const sz = readEbmlVint(u8, p, false);
      if (!sz.width) break;
      p += sz.width;
      if (id.val === 0x18538067) { // Segment
        segDataOff = p;
        break;
      }
      p += sz.val;
    }

    let p2 = segDataOff;
    while (p2 < initLimit) {
      const id = readEbmlVint(u8, p2, true);
      if (!id.width) break;
      p2 += id.width;
      const sz = readEbmlVint(u8, p2, false);
      if (!sz.width) break;
      p2 += sz.width;
      if (id.val === 0x1549a966) { // Info
        let ip = p2;
        const iEnd = Math.min(initLimit, p2 + sz.val);
        while (ip < iEnd) {
          const cid = readEbmlVint(u8, ip, true);
          if (!cid.width) break;
          ip += cid.width;
          const csz = readEbmlVint(u8, ip, false);
          if (!csz.width) break;
          ip += csz.width;
          if (cid.val === 0x2ad7b1) { // TimestampScale
            tsScale = readUintBE(u8, ip, csz.val) || 1000000;
          }
          ip += csz.val;
        }
        break;
      }
      p2 += sz.val;
    }

    const rawCues = [];
    let cp = Number(indexStart);
    if (cp < u8.length) {
      const cId = readEbmlVint(u8, cp, true);
      cp += cId.width;
      const cSz = readEbmlVint(u8, cp, false);
      cp += cSz.width;
      const cEnd = Math.min(u8.length, cp + cSz.val);
      if (cId.val === 0x1c53bb6b) { // Cues
        while (cp < cEnd) {
          const pid = readEbmlVint(u8, cp, true);
          if (!pid.width) break;
          cp += pid.width;
          const psz = readEbmlVint(u8, cp, false);
          if (!psz.width) break;
          cp += psz.width;
          const pEnd = Math.min(cEnd, cp + psz.val);
          if (pid.val === 0xbb) { // CuePoint
            let cueTime = 0;
            let clusterPos = 0;
            let q = cp;
            while (q < pEnd) {
              const qid = readEbmlVint(u8, q, true);
              if (!qid.width) break;
              q += qid.width;
              const qsz = readEbmlVint(u8, q, false);
              if (!qsz.width) break;
              q += qsz.width;
              if (qid.val === 0xb3) { // CueTime
                cueTime = readUintBE(u8, q, qsz.val);
              } else if (qid.val === 0xb7) { // CueTrackPositions
                let r2 = q;
                const rEnd = Math.min(pEnd, q + qsz.val);
                while (r2 < rEnd) {
                  const rid = readEbmlVint(u8, r2, true);
                  if (!rid.width) break;
                  r2 += rid.width;
                  const rsz = readEbmlVint(u8, r2, false);
                  if (!rsz.width) break;
                  r2 += rsz.width;
                  if (rid.val === 0xf1) { // CueClusterPosition
                    clusterPos = readUintBE(u8, r2, rsz.val);
                  }
                  r2 += rsz.val;
                }
              }
              q += qsz.val;
            }
            rawCues.push({
              timeSec: (cueTime * tsScale) / 1e9,
              byteStart: segDataOff + clusterPos
            });
          }
          cp = pEnd;
        }
      }
    }

    const clen = Number(totalBytes) || 0;
    const segments = [];
    for (let i = 0; i < rawCues.length; i++) {
      const cur = rawCues[i];
      const next = rawCues[i + 1];
      segments.push({
        timeSec: cur.timeSec,
        endTimeSec: next ? next.timeSec : Infinity,
        byteStart: cur.byteStart,
        byteEnd: next ? next.byteStart - 1 : clen - 1
      });
    }
    return segments;
  }

  // ==================== MP4 sidx Parser ====================

  function parseMp4Sidx(aIdxBytes, indexEnd) {
    const u8 = aIdxBytes instanceof Uint8Array ? aIdxBytes : new Uint8Array(aIdxBytes);
    if (u8.byteLength < 28) return [];
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const boxType = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
    if (boxType !== 'sidx') return [];

    const version = u8[8];
    const timescale = dv.getUint32(16, false);
    if (!timescale) return [];

    let off = 20;
    let earliest = 0;
    let firstOffset = 0;
    if (version === 0) {
      earliest = dv.getUint32(off, false);
      firstOffset = dv.getUint32(off + 4, false);
      off += 8;
    } else {
      earliest = dv.getUint32(off, false) * 0x100000000 + dv.getUint32(off + 4, false);
      firstOffset = dv.getUint32(off + 8, false) * 0x100000000 + dv.getUint32(off + 12, false);
      off += 16;
    }

    if (off + 4 > u8.byteLength) return [];
    const refCount = dv.getUint16(off + 2, false);
    off += 4;

    let curByte = Number(indexEnd) + 1 + firstOffset;
    let curTime = earliest;
    const segments = [];
    for (let i = 0; i < refCount && off + 12 <= u8.byteLength; i++) {
      const refSize = dv.getUint32(off, false) & 0x7fffffff;
      const subDur = dv.getUint32(off + 4, false);
      const timeSec = curTime / timescale;
      const durSec = subDur / timescale;
      segments.push({
        timeSec,
        endTimeSec: timeSec + durSec,
        byteStart: curByte,
        byteEnd: curByte + refSize - 1
      });
      curByte += refSize;
      curTime += subDur;
      off += 12;
    }
    return segments;
  }

  // ==================== Manifest Fetch & MSE Session ====================

  async function fetchHdrManifest(baseUrl, hbut) {
    if (!baseUrl || !hbut) return null;
    const url = `${baseUrl}=mm,hbp?cpn=${randomCpn()}&hbut=${encodeURIComponent(hbut)}&authuser=0`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    const data = parseHbpResponse(buf);
    return selectHdrStreams(data, { checkSupport: true });
  }

  function findSegmentIndex(segments, timeSec) {
    if (!segments || segments.length === 0) return -1;
    let best = 0;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].timeSec <= timeSec) best = i;
      else break;
    }
    return best;
  }

  async function createHdrMseSession(videoEl, hdrStreams, { startTime = 0, onError } = {}) {
    let destroyed = false;
    let fetchCtrl = new AbortController();
    let pumpTimer = null;
    let ms = null;
    let objectUrl = null;

    const vFmt = hdrStreams.videoFormat;
    const aFmt = hdrStreams.audioFormat;

    const [vHeadBuf, aHeadBuf] = await Promise.all([
      fetch(`${hdrStreams.videoUrl}&range=0-${vFmt.indexRange.end}`).then((r) => {
        if (!r.ok) throw new Error(`HDR video init HTTP ${r.status}`);
        return r.arrayBuffer();
      }),
      fetch(`${hdrStreams.audioUrl}&range=0-${aFmt.indexRange.end}`).then((r) => {
        if (!r.ok) throw new Error(`HDR audio init HTTP ${r.status}`);
        return r.arrayBuffer();
      })
    ]);

    const vHead = new Uint8Array(vHeadBuf);
    const aHead = new Uint8Array(aHeadBuf);
    const vInit = vHead.subarray(0, Number(vFmt.initRange.end) + 1);
    const aInit = aHead.subarray(0, Number(aFmt.initRange.end) + 1);
    const vIdxStart = Number(vFmt.indexRange.start);
    const vIdxEnd = Number(vFmt.indexRange.end);
    const aIdxStart = Number(aFmt.indexRange.start);
    const aIdxEnd = Number(aFmt.indexRange.end);

    const vSegs = hdrStreams.videoMime.includes('mp4')
      ? parseMp4Sidx(vHead.subarray(vIdxStart, vIdxEnd + 1), vIdxEnd)
      : parseWebmCues(vHead, vFmt.initRange.end, vIdxStart, vFmt.contentLength);
    const aSegs = hdrStreams.audioMime.includes('webm')
      ? parseWebmCues(aHead, aFmt.initRange.end, aIdxStart, aFmt.contentLength)
      : parseMp4Sidx(aHead.subarray(aIdxStart, aIdxEnd + 1), aIdxEnd);
    if (vSegs.length === 0 || aSegs.length === 0) {
      throw new Error('Could not parse MSE segment index (Cues/sidx)');
    }

    const vAppended = new Set();
    const aAppended = new Set();
    const vInFlight = new Set();
    const aInFlight = new Set();

    function makeQueue(sb) {
      const q = [];
      let busy = false;
      function drain() {
        if (destroyed || busy || !sb || sb.updating || q.length === 0) return;
        if (!ms || ms.readyState !== 'open') return;
        const job = q.shift();
        busy = true;
        try {
          if (job.type === 'append') {
            sb.appendBuffer(job.data);
          } else if (job.type === 'remove') {
            sb.remove(job.start, job.end);
          }
        } catch (err) {
          busy = false;
          if (err && err.name === 'QuotaExceededError' && job.onQuota) {
            job.onQuota();
          } else if (job.reject) {
            job.reject(err);
          }
          return;
        }
        const onDone = () => {
          sb.removeEventListener('updateend', onDone);
          busy = false;
          if (job.resolve) job.resolve();
          drain();
        };
        sb.addEventListener('updateend', onDone);
      }
      return {
        append(data, onQuota) {
          return new Promise((resolve, reject) => {
            q.push({ type: 'append', data, onQuota, resolve, reject });
            drain();
          });
        },
        remove(start, end) {
          return new Promise((resolve, reject) => {
            q.push({ type: 'remove', start, end, resolve, reject });
            drain();
          });
        },
        clear() {
          q.length = 0;
        },
        isIdle() {
          return !busy && q.length === 0 && (!sb || !sb.updating);
        }
      };
    }

    ms = new MediaSource();
    objectUrl = URL.createObjectURL(ms);

    let vsb = null;
    let asb = null;
    let vQ = null;
    let aQ = null;
    let initialLoaded = false;

    function pruneDistant(sb, q, appendedSet, segs, curTime) {
      if (!sb || !sb.buffered || sb.buffered.length === 0) return;
      for (let i = 0; i < sb.buffered.length; i++) {
        const s = sb.buffered.start(i);
        const e = sb.buffered.end(i);
        if (e < curTime - PRUNE_DIST_SEC) {
          q.remove(s, e).catch(() => {});
          for (let j = 0; j < segs.length; j++) {
            if (segs[j].endTimeSec <= e) appendedSet.delete(j);
          }
        } else if (s > curTime + PRUNE_DIST_SEC + AHEAD_BUFFER_SEC) {
          q.remove(s, e).catch(() => {});
          for (let j = 0; j < segs.length; j++) {
            if (segs[j].timeSec >= s) appendedSet.delete(j);
          }
        }
      }
    }

    async function fetchAndAppend(kind, idx) {
      if (destroyed) return;
      const isVid = kind === 'v';
      const segs = isVid ? vSegs : aSegs;
      const appended = isVid ? vAppended : aAppended;
      const inFlight = isVid ? vInFlight : aInFlight;
      const q = isVid ? vQ : aQ;
      const sb = isVid ? vsb : asb;
      const baseUrl = isVid ? hdrStreams.videoUrl : hdrStreams.audioUrl;

      if (idx < 0 || idx >= segs.length || appended.has(idx) || inFlight.has(idx)) return;
      inFlight.add(idx);
      const seg = segs[idx];
      const signal = fetchCtrl.signal;

      try {
        const res = await fetch(`${baseUrl}&range=${seg.byteStart}-${seg.byteEnd}`, { signal });
        if (!res.ok) throw new Error(`Segment HTTP ${res.status}`);
        const data = await res.arrayBuffer();
        if (destroyed || signal.aborted) return;
        await q.append(data, () => {
          pruneDistant(sb, q, appended, segs, videoEl.currentTime || 0);
        });
        appended.add(idx);
      } catch (err) {
        if (!destroyed && (!err || err.name !== 'AbortError')) {
          if (onError) onError(err);
        }
      } finally {
        inFlight.delete(idx);
      }
    }

    function maybeEndStream() {
      if (
        !destroyed &&
        ms &&
        ms.readyState === 'open' &&
        vAppended.size === vSegs.length &&
        aAppended.size === aSegs.length &&
        vQ && aQ && vQ.isIdle() && aQ.isIdle()
      ) {
        try { ms.endOfStream(); } catch {}
      }
    }

    function pump(overrideTime) {
      if (destroyed || !initialLoaded || !ms || ms.readyState !== 'open') return;
      const cur = typeof overrideTime === 'number' ? overrideTime : (videoEl.currentTime || 0);
      const targetEnd = cur + AHEAD_BUFFER_SEC;

      const vStart = findSegmentIndex(vSegs, cur);
      for (let i = vStart; i < vSegs.length && vSegs[i].timeSec <= targetEnd; i++) {
        if (!vAppended.has(i) && !vInFlight.has(i)) {
          fetchAndAppend('v', i);
          break; // fetch 1 video segment at a time to stay light
        }
      }

      const aStart = findSegmentIndex(aSegs, cur);
      for (let i = aStart; i < aSegs.length && aSegs[i].timeSec <= targetEnd; i++) {
        if (!aAppended.has(i) && !aInFlight.has(i)) {
          fetchAndAppend('a', i);
          break;
        }
      }

      maybeEndStream();
    }

    function onSeeking() {
      if (destroyed) return;
      const t = videoEl.currentTime || 0;
      const vIdx = findSegmentIndex(vSegs, t);
      const aIdx = findSegmentIndex(aSegs, t);
      if (!vAppended.has(vIdx) || !aAppended.has(aIdx)) {
        try { fetchCtrl.abort(); } catch {}
        fetchCtrl = new AbortController();
        vInFlight.clear();
        aInFlight.clear();
        if (vQ) vQ.clear();
        if (aQ) aQ.clear();
        fetchAndAppend('v', vIdx);
        fetchAndAppend('a', aIdx);
      }
    }

    function onTimeUpdate() {
      pump();
    }

    ms.addEventListener('sourceopen', async () => {
      if (destroyed) return;
      try {
        const durSec = Number(vFmt.approxDurationMs) ? Number(vFmt.approxDurationMs) / 1000 : NaN;
        if (Number.isFinite(durSec) && durSec > 0) {
          try { ms.duration = durSec; } catch {}
        }
        vsb = ms.addSourceBuffer(hdrStreams.videoMime);
        asb = ms.addSourceBuffer(hdrStreams.audioMime);
        vQ = makeQueue(vsb);
        aQ = makeQueue(asb);

        await Promise.all([vQ.append(vInit), aQ.append(aInit)]);
        initialLoaded = true;
        if (startTime > 0) {
          try { videoEl.currentTime = startTime; } catch {}
        }
        pump(startTime);
        pumpTimer = setInterval(() => pump(), 500);
      } catch (err) {
        if (!destroyed && onError) onError(err);
      }
    }, { once: true });

    videoEl.addEventListener('seeking', onSeeking);
    videoEl.addEventListener('timeupdate', onTimeUpdate);
    videoEl.src = objectUrl;

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (pumpTimer) {
        clearInterval(pumpTimer);
        pumpTimer = null;
      }
      try { fetchCtrl.abort(); } catch {}
      videoEl.removeEventListener('seeking', onSeeking);
      videoEl.removeEventListener('timeupdate', onTimeUpdate);
      if (vQ) vQ.clear();
      if (aQ) aQ.clear();
      if (ms && ms.readyState === 'open') {
        try { ms.endOfStream(); } catch {}
      }
      if (objectUrl) {
        try { URL.revokeObjectURL(objectUrl); } catch {}
        objectUrl = null;
      }
      ms = null;
    }

    return { url: objectUrl, destroy };
  }

  return {
    parseHbpResponse,
    stripAlr,
    selectHdrStreams,
    parseWebmCues,
    parseMp4Sidx,
    fetchHdrManifest,
    createHdrMseSession
  };
});
