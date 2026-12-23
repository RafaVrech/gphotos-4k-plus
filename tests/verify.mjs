import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

console.log('Verifying extension at:', ROOT);

// 1. Validate manifest.json & rules.json
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
assert.equal(manifest.manifest_version, 3, 'manifest_version must be 3');
assert.ok(manifest.name && manifest.version, 'name and version required');
assert.ok(manifest.permissions.includes('storage'), 'storage permission required');
assert.ok(manifest.permissions.includes('declarativeNetRequest'), 'declarativeNetRequest required');
assert.equal(manifest.background.service_worker, 'background.js');
assert.equal(manifest.content_scripts.length, 2, 'must have MAIN and ISOLATED content scripts');
assert.equal(manifest.content_scripts[0].world, 'MAIN');
assert.equal(manifest.content_scripts[1].world, 'ISOLATED');

const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'rules.json'), 'utf8'));
assert.ok(Array.isArray(rules) && rules.length >= 1, 'rules.json must contain at least 1 rule');
assert.equal(rules[0].action.type, 'modifyHeaders');
assert.deepEqual(rules[0].condition.initiatorDomains, ['photos.google.com']);
console.log('✓ manifest.json and rules.json valid');

// 2. Verify icons exist with valid PNG magic bytes
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
for (const sz of [16, 48, 128]) {
  const iconPath = path.join(ROOT, 'icons', `icon${sz}.png`);
  assert.ok(fs.existsSync(iconPath), `missing icon${sz}.png`);
  const buf = fs.readFileSync(iconPath);
  assert.ok(buf.length > 50, `icon${sz}.png too small`);
  assert.ok(buf.subarray(0, 8).equals(PNG_SIG), `icon${sz}.png invalid PNG header`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, sz, `icon${sz}.png width mismatch`);
  assert.equal(height, sz, `icon${sz}.png height mismatch`);
}
console.log('✓ PNG icons (16, 48, 128) valid');

// 3. Syntax check all JS files
const jsFiles = ['background.js', 'page-bridge.js', 'protobuf.js', 'mse-hdr.js', 'content.js', 'popup.js'];
for (const f of jsFiles) {
  execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'inherit' });
}
console.log('✓ All JS files pass node --check');

// 4. Static Trusted-Types CSP safety scan
const forbidden = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write'];
for (const f of ['content.js', 'page-bridge.js', 'protobuf.js', 'mse-hdr.js', 'popup.js']) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const token of forbidden) {
    assert.ok(!src.includes(token), `Forbidden Trusted-Types sink "${token}" found in ${f}`);
  }
}
console.log('✓ Zero forbidden innerHTML/outerHTML/insertAdjacentHTML/document.write sinks');

// 5. Unit test protobuf.js against verified Google Photos wire sequences
const Proto = require(path.join(ROOT, 'protobuf.js'));

const toHex = (arr) => Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join(' ');

// Exact verified Videos+Fav base64 from live Google Photos
const vidFavB64 = Proto.buildSearchBase64({ label: 'Videos+Fav', filters: ['videos', 'favorites'] });
assert.equal(
  vidFavB64,
  'CgpWaWRlb3MrRmF2Ig4SDAoEKgIIAQoEOgIIAQ==',
  `Expected exact Videos+Fav base64, got ${vidFavB64}`
);
console.log('✓ Videos+Fav matches exact verified base64:', vidFavB64);

// Single filter checks
const favBytes = Proto.buildSearchProtobuf({ label: 'Favoritas', filters: ['favorites'] });
assert.ok(toHex(favBytes).endsWith('3a 02 08 01'), `Favorites bytes mismatch: ${toHex(favBytes)}`);

const vidBytes = Proto.buildSearchProtobuf({ label: 'Videos', filters: ['videos'] });
assert.ok(toHex(vidBytes).endsWith('2a 02 08 01'), `Videos bytes mismatch: ${toHex(vidBytes)}`);

const recentBytes = Proto.buildSearchProtobuf({ label: 'Recent', filters: ['recent'] });
assert.ok(toHex(recentBytes).endsWith('72 02 0a 00'), `Recent bytes mismatch: ${toHex(recentBytes)}`);

const ssBytes = Proto.buildSearchProtobuf({ label: 'Screenshots', filters: ['screenshots'] });
assert.ok(toHex(ssBytes).endsWith('b2 01 02 18 0e'), `Screenshots bytes mismatch: ${toHex(ssBytes)}`);

// Include Archive flag (field 6 varint 1 => 30 01)
const archBytes = Proto.buildSearchProtobuf({ filters: ['videos'], includeArchive: true });
assert.ok(toHex(archBytes).endsWith('30 01'), `Archive flag missing: ${toHex(archBytes)}`);

// Filter + Free-text clause
const textCombo = Proto.buildSearchProtobuf({ filters: ['videos'], textClauses: ['beach'] });
const textHex = toHex(textCombo);
assert.ok(textHex.includes('2a 02 08 01'), 'Videos clause missing in text combo');
assert.ok(textHex.includes('12 07 0a 05 62 65 61 63 68'), `Free-text clause "beach" mismatch: ${textHex}`);

// buildSearchUrl sanity
const url = Proto.buildSearchUrl({ filters: ['videos', 'favorites'] });
assert.ok(url.startsWith('https://photos.google.com/search/'));
console.log('✓ All protobuf filter encodings verified');

// Multi-person protobuf encoding verification using synthetic fixtures
const synthPeople = [
  'AF1QipSyntheticPersonKeyAlpha000000001',
  'AF1QipSyntheticPersonKeyBeta0000000002'
];
const multiPersonBytes = Proto.buildSearchProtobuf({
  label: 'Alice + Bob',
  people: synthPeople
});
const multiPersonHex = toHex(multiPersonBytes);
for (const key of synthPeople) {
  const clauseHex = toHex(Proto.encodePersonClause(key));
  assert.ok(multiPersonHex.includes(clauseHex), `Missing encoded person clause for ${key}`);
}
const multiPersonB64 = Proto.buildSearchBase64({
  label: 'Alice + Bob',
  people: synthPeople
});
console.log('✓ Multi-person protobuf encoding verified (synthetic fixtures)');

// Person clause helper + object normalization + default display label
const personClauseHex = toHex(Proto.encodePersonClause('AF1QipTestKey'));
assert.ok(personClauseHex.includes('0a 0d 41 46 31 51 69 70 54 65 73 74 4b 65 79'), `encodePersonClause mismatch: ${personClauseHex}`);

// buildSearchFilterJspb verification
assert.equal(Proto.buildSearchFilterJspb({}), null, 'Empty JSPB filter should return null');
const jspbCombo = Proto.buildSearchFilterJspb({
  people: [{ key: 'AF1QipA', name: 'Alice' }],
  filters: ['videos', 'favorites', 'screenshots'],
  textClauses: ['beach']
});
assert.ok(Array.isArray(jspbCombo) && jspbCombo[0] === null && Array.isArray(jspbCombo[1][0]));
const clauses = jspbCombo[1][0];
assert.equal(clauses.length, 5);
assert.deepEqual(clauses[0], [[[['AF1QipA']]]]);
assert.deepEqual(clauses[1], [null, null, null, null, [1]]); // videos (field 5)
assert.deepEqual(clauses[2], [null, null, null, null, null, null, [1]]); // favorites (field 7)
assert.equal(clauses[3].length, 22);
assert.deepEqual(clauses[3][21], [null, null, 14]); // screenshots (field 22)
assert.deepEqual(clauses[4], [null, ['beach']]); // text clause (field 2)
console.log('✓ buildSearchFilterJspb verified for people + filters + text');

// encodePowerQueryHash / decodePowerQueryHash roundtrip (including non-ASCII)
const sampleSpec = {
  pIn: ['AF1QipA', 'AF1QipB'],
  pEx: ['AF1QipC'],
  pMode: 'or',
  fIn: ['videos', 'favorites'],
  fEx: ['screenshots'],
  tags: ['4K', 'São Paulo'],
  q: 'aniversário João',
  minRes: '4k',
  orient: 'landscape',
  dateFrom: '2025-01-01',
  dateTo: '2026-12-31'
};
const hash = Proto.encodePowerQueryHash(sampleSpec);
assert.ok(hash.startsWith('#gp4k='), 'Hash must start with #gp4k=');
assert.deepEqual(Proto.decodePowerQueryHash(hash), sampleSpec, 'Power query hash roundtrip mismatch');
assert.equal(Proto.decodePowerQueryHash(''), null);
assert.equal(Proto.decodePowerQueryHash('#other=123'), null);
assert.equal(Proto.decodePowerQueryHash('#gp4k=!!!not-base64!!!'), null);
console.log('✓ Power query hash encode/decode roundtrip (incl. UTF-8) verified');

// decodeSearchProtobuf / decodeSearchUrl verification
const ssDecoded = Proto.decodeSearchUrl('/search/CgtTY3JlZW5zaG90cyIJEgcKBbIBAhgO');
assert.deepEqual(ssDecoded, {
  label: 'Screenshots',
  filters: ['screenshots'],
  people: [],
  textClauses: [],
  includeArchive: false
});

const vfDecoded = Proto.decodeSearchUrl('/search/CgpWaWRlb3MrRmF2Ig4SDAoEKgIIAQoEOgIIAQ==');
assert.deepEqual(vfDecoded.filters, ['videos', 'favorites']);

const mpDecoded = Proto.decodeSearchUrl('/search/' + encodeURIComponent(multiPersonB64));
assert.deepEqual(mpDecoded, {
  label: 'Alice + Bob',
  filters: [],
  people: synthPeople,
  textClauses: [],
  includeArchive: false
});

const roundtripBytes = Proto.buildSearchProtobuf({
  people: [{ key: 'AF1QipA12345678901234567890', name: 'Alice' }],
  filters: ['videos', 'favorites'],
  textClauses: ['4K', 'beach'],
  includeArchive: true
});
const roundtripDecoded = Proto.decodeSearchProtobuf(roundtripBytes);
assert.deepEqual(roundtripDecoded.people, ['AF1QipA12345678901234567890']);
assert.deepEqual(roundtripDecoded.filters, ['videos', 'favorites']);
assert.deepEqual(roundtripDecoded.textClauses, ['4K', 'beach']);
assert.equal(roundtripDecoded.includeArchive, true);

assert.equal(Proto.decodeSearchUrl('/search/_tra_'), null);
assert.equal(Proto.decodeSearchUrl('/'), null);
console.log('✓ decodeSearchProtobuf / decodeSearchUrl verified');

// 6. Unit test detectMp4FastStart()
function makeBox(type, payloadSize, brand = null) {
  const size = 8 + payloadSize;
  const buf = Buffer.alloc(size);
  buf.writeUInt32BE(size, 0);
  buf.write(type, 4, 4, 'ascii');
  if (brand && payloadSize >= 4) buf.write(brand, 8, 4, 'ascii');
  return buf;
}

const fastStartMp4 = new Uint8Array(
  Buffer.concat([makeBox('ftyp', 12, 'isom'), makeBox('moov', 32), makeBox('mdat', 64)])
);
const fsRes = Proto.detectMp4FastStart(fastStartMp4);
assert.equal(fsRes.isMp4, true);
assert.equal(fsRes.ftypBrand, 'isom');
assert.equal(fsRes.fastStart, true);
assert.equal(fsRes.moovAtEnd, false);

const moovEndMp4 = new Uint8Array(
  Buffer.concat([makeBox('ftyp', 12, 'mp42'), makeBox('mdat', 64)])
);
const meRes = Proto.detectMp4FastStart(moovEndMp4);
assert.equal(meRes.isMp4, true);
assert.equal(meRes.ftypBrand, 'mp42');
assert.equal(meRes.fastStart, false);
assert.equal(meRes.moovAtEnd, true);

// 64-bit extended size box test
const extMdat = Buffer.alloc(16 + 16);
extMdat.writeUInt32BE(1, 0);
extMdat.write('mdat', 4, 4, 'ascii');
extMdat.writeUInt32BE(0, 8);
extMdat.writeUInt32BE(32, 12);
const extRes = Proto.detectMp4FastStart(new Uint8Array(Buffer.concat([makeBox('ftyp', 8, 'isom'), extMdat])));
assert.equal(extRes.moovAtEnd, true);
assert.equal(extRes.fastStart, false);

// Helper formatting tests
assert.equal(Proto.formatBytes(481674122), '459 MB');
assert.equal(Proto.formatBitrate(481674122, 43477), '88.6 Mbps');
assert.equal(Proto.formatDuration(125), '2:05');
assert.equal(Proto.formatDuration(3661), '1:01:01');
console.log('✓ detectMp4FastStart() and formatting helpers verified');

// 7. Unit test mse-hdr.js
const MseHdr = require(path.join(ROOT, 'mse-hdr.js'));

// parseHbpResponse (protobuf 0x0a + varint len + JSON)
const sampleJson = JSON.stringify({
  streamingData: {
    adaptiveFormats: [
      {
        itag: 137, width: 1920, height: 1080, fps: 30,
        mimeType: 'video/mp4; codecs="avc1.640028"', bitrate: 7700000, qualityLabel: '1080p',
        url: 'https://rr1.googlevideo.com/videoplayback?itag=137&alr=yes',
        initRange: { start: '0', end: '700' }, indexRange: { start: '701', end: '900' }, contentLength: '100000'
      },
      {
        itag: 335, width: 1920, height: 1080, fps: 60,
        mimeType: 'video/webm; codecs="vp9.2"', bitrate: 4140000, qualityLabel: '1080p60 HDR',
        colorInfo: { primaries: 'COLOR_PRIMARIES_BT2020', transferCharacteristics: 'COLOR_TRANSFER_CHARACTERISTICS_ARIB_STD_B67' },
        url: 'https://rr1.googlevideo.com/videoplayback?itag=335&alr=yes&sig=abc',
        initRange: { start: '0', end: '309' }, indexRange: { start: '310', end: '761' }, contentLength: '106386558'
      },
      {
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=140&alr=yes&sig=def',
        initRange: { start: '0', end: '631' }, indexRange: { start: '632', end: '819' }, contentLength: '2090810'
      }
    ]
  }
});
const jsonBytes = Buffer.from(sampleJson, 'utf8');
const hbpBuf = Buffer.concat([Buffer.from([0x0a, ...Proto.encodeVarint(jsonBytes.length)]), jsonBytes]);
const parsedHbp = MseHdr.parseHbpResponse(hbpBuf);
assert.equal(parsedHbp.streamingData.adaptiveFormats.length, 3);

// stripAlr
assert.equal(
  MseHdr.stripAlr('https://rr1.googlevideo.com/videoplayback?itag=335&alr=yes&sig=abc'),
  'https://rr1.googlevideo.com/videoplayback?itag=335&sig=abc'
);

// selectHdrStreams
const hdrSel = MseHdr.selectHdrStreams(parsedHbp, { checkSupport: false });
assert.ok(hdrSel, 'Expected HDR stream selection');
assert.equal(hdrSel.videoFormat.itag, 335);
assert.equal(hdrSel.audioFormat.itag, 140);
assert.equal(hdrSel.videoMime, 'video/webm; codecs="vp09.02.41.10.01.09.18.09.00"');
assert.equal(hdrSel.transfer, 'HLG');
assert.equal(hdrSel.videoUrl.includes('alr='), false);

// parseMp4Sidx (synthetic v0 sidx box with 2 segments)
const sidxBuf = Buffer.alloc(56);
sidxBuf.writeUInt32BE(56, 0);
sidxBuf.write('sidx', 4, 4, 'ascii');
sidxBuf[8] = 0; // version 0
sidxBuf.writeUInt32BE(1000, 16); // timescale 1000 Hz
sidxBuf.writeUInt32BE(0, 20); // earliest_presentation_time = 0
sidxBuf.writeUInt32BE(0, 24); // first_offset = 0
sidxBuf.writeUInt16BE(2, 30); // reference_count = 2
sidxBuf.writeUInt32BE(5000, 32); // seg 0 size = 5000
sidxBuf.writeUInt32BE(10000, 36); // seg 0 dur = 10s
sidxBuf.writeUInt32BE(6000, 44); // seg 1 size = 6000
sidxBuf.writeUInt32BE(8000, 48); // seg 1 dur = 8s
const sidxSegs = MseHdr.parseMp4Sidx(new Uint8Array(sidxBuf), 819);
assert.equal(sidxSegs.length, 2);
assert.equal(sidxSegs[0].byteStart, 820);
assert.equal(sidxSegs[0].byteEnd, 5819);
assert.equal(sidxSegs[0].endTimeSec, 10);
assert.equal(sidxSegs[1].byteStart, 5820);
assert.equal(sidxSegs[1].byteEnd, 11819);
assert.equal(sidxSegs[1].endTimeSec, 18);

// parseWebmCues (synthetic Segment + Info(TimestampScale=1e6) + Cues(0ms->100, 5000ms->5000))
const cuePt0 = Buffer.from([0xbb, 0x89, 0xb3, 0x81, 0x00, 0xb7, 0x84, 0xf1, 0x82, 0x00, 0x64]);
const cuePt1 = Buffer.from([0xbb, 0x8a, 0xb3, 0x82, 0x13, 0x88, 0xb7, 0x84, 0xf1, 0x82, 0x13, 0x88]);
const cuesPayload = Buffer.concat([cuePt0, cuePt1]);
const cuesBox = Buffer.concat([Buffer.from([0x1c, 0x53, 0xbb, 0x6b, 0x80 | cuesPayload.length]), cuesPayload]);
const infoPayload = Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]); // 1,000,000 ns
const infoBox = Buffer.concat([Buffer.from([0x15, 0x49, 0xa9, 0x66, 0x80 | infoPayload.length]), infoPayload]);
const segHdr = Buffer.from([0x18, 0x53, 0x80, 0x67, 0x80 | (infoBox.length + cuesBox.length)]);
const webmBuf = new Uint8Array(Buffer.concat([segHdr, infoBox, cuesBox]));
const cueSegs = MseHdr.parseWebmCues(webmBuf, segHdr.length + infoBox.length - 1, segHdr.length + infoBox.length, 20000);
assert.equal(cueSegs.length, 2);
assert.equal(cueSegs[0].timeSec, 0);
assert.equal(cueSegs[0].byteStart, segHdr.length + 100);
assert.equal(cueSegs[1].timeSec, 5);
assert.equal(cueSegs[1].byteStart, segHdr.length + 5000);
assert.equal(cueSegs[0].byteEnd, cueSegs[1].byteStart - 1);
assert.equal(cueSegs[1].byteEnd, 19999);
console.log('✓ mse-hdr.js HBP, HDR selector, sidx, and WebM Cues parsers verified');

// Verify selectHdrStreams() picks 1080p60 SDR when no HDR format exists, and returns null for 30fps-only SDR
const sdr60Hbp = {
  streamingData: {
    adaptiveFormats: [
      {
        itag: 137, width: 1920, height: 1080, fps: 30,
        mimeType: 'video/mp4; codecs="avc1.640028"', bitrate: 4000000, qualityLabel: '1080p',
        url: 'https://rr1.googlevideo.com/videoplayback?itag=137',
        initRange: { start: '0', end: '700' }, indexRange: { start: '701', end: '900' }, contentLength: '100000'
      },
      {
        itag: 303, width: 1920, height: 1080, fps: 60,
        mimeType: 'video/webm; codecs="vp9"', bitrate: 6000000, qualityLabel: '1080p60',
        url: 'https://rr1.googlevideo.com/videoplayback?itag=303&alr=yes',
        initRange: { start: '0', end: '309' }, indexRange: { start: '310', end: '761' }, contentLength: '90000000'
      },
      {
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=140',
        initRange: { start: '0', end: '631' }, indexRange: { start: '632', end: '819' }, contentLength: '2000000'
      }
    ]
  }
};
const sdr60Sel = MseHdr.selectHdrStreams(sdr60Hbp, { checkSupport: false });
assert.ok(sdr60Sel, 'Expected 1080p60 SDR stream selection');
assert.equal(sdr60Sel.videoFormat.itag, 303);
assert.equal(sdr60Sel.fps, 60);
assert.equal(sdr60Sel.isHdr, false);
assert.equal(sdr60Sel.transfer, 'SDR');

const sdr30OnlyHbp = {
  streamingData: {
    adaptiveFormats: [sdr60Hbp.streamingData.adaptiveFormats[0], sdr60Hbp.streamingData.adaptiveFormats[2]]
  }
};
assert.equal(MseHdr.selectHdrStreams(sdr30OnlyHbp, { checkSupport: false }), null);
console.log('✓ 60fps SDR fallback & 30fps null-skip verified');

console.log('\nALL VERIFICATION CHECKS PASSED!');
