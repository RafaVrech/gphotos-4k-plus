# Google Photos 4K+ & Power Filters

Chrome Manifest V3 extension that unlocks **original bit-for-bit 4K+ video streaming**, **full-resolution (`=s0`) photo inspection**, **multi-filter protobuf search combinations**, and **hidden Google Photos views** directly inside `photos.google.com`.

## Install (3 Steps)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/RafaVrech/gphotos-4k-plus.git
   ```
2. Open `chrome://extensions` in Chrome (or any Chromium browser) and enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the cloned `gphotos-4k-plus` folder.

## Features

### Unified Pro Video Player (1080p60 HDR & Original 4K+)
Google Photos web wraps video playback inside a `youtube.googleapis.com` iframe capped at **1080p30**. This extension replaces it with an overlaid Pro HTML5 player that streams immediately and seamlessly upgrades to the original file:
- **Instant 1080p60 HDR & SDR streaming**: Adaptive MSE playback (`mse-hdr.js`) from `=mm,hbp` supporting **VP9.2 HLG/PQ HDR** and **1080p60 SDR** with AAC audio, WebM EBML `Cues` and MP4 `sidx` seeking.
- **Original 4K+ background buffering**: Resolves the authenticated `=dv` download redirect (`video-downloads.googleusercontent.com`) and buffers into coalesced 8 MB `Blob` slabs for instant seeking (since `video-downloads.googleusercontent.com` ignores HTTP `Range` headers), then hot-swaps at your exact timestamp with instant `4K ↔ 1080p` switching.
- **Pro player controls**: Live FPS measurement, FPS-aware frame-stepping (`,` / `.`), playback speed (`0.25×`–`3×`), loop, A-B loop, **200% audio boost** (`AudioContext` + `GainNode`), **4K PNG frame snapshot**, Picture-in-Picture, Fullscreen (`F` or double-click), **Stats for Nerds HUD** (`S`), **MPV / VLC URL copy**, and one-click fallback to the native **YT** embed.

### Full-Resolution Photo Viewer
- Original dimensions, megapixels, and file size badge.
- One-click **View `=s0`** full-resolution pan/zoom lightbox.
- **Original EXIF** popover (camera, aperture, shutter, focal length, ISO, location).
- Direct original (`=d`) download button.

### Collapsible Inline Header Filter Bar, People Multi-Select & Power Search
Fits directly inside the Google Photos header bar (no floating overlay blocking photos) with dark/light theme support:
- **People & Pets multi-select (`People ▾`)**: Searchable face-avatar picker with **`All (AND)`**, **`Any (OR)`**, and **`−` Exclude** controls plus an optional `Unnamed` toggle.
- **Protobuf AND-combined filters**: Combine any of `Videos`, `Favorites`, `Screenshots`, `Recently Added`, `Slow-Mo`, `360° / Motion`, `Panoramas`, `Selfies`, `Movies`, `Animations`, `Collages`, `Cinematic`, `Stylized`, quick tags (`2026`, `2025`, `2024`, `4K`, `RAW`, `HDR`, `MP4`), free-text queries, and `+ Archive` (protobuf field `6`).
- **Exclusions & Power Filters**: Right-click or Shift+click any filter chip to **exclude** it (`−`). Open `More ▾` for **Resolution** (`4K+` / `1080p+`), **Orientation** (`Landscape` / `Portrait`), and **Date Range** filters.
- **Gapless Streaming Power Results Grid**: Pure positive AND queries navigate straight to Google Photos' native `/search/<base64>` view; queries with exclusions, `OR` mode, or resolution/orientation/date filters stream into a date-grouped justified results grid powered by `EzkLib` / `lcxiM` with parallel intersection exclusion cursors and cached Back navigation.
- **Hidden Views menu**: `/search/_tra_` (upload date sort), `/unsaved` (Unsaved Creations), `/documents`, `/archive`, `/people`, `/places`, `/lockedfolder`, and Google One Storage Management.
- **Live Grid Filter** pills (`All`, `Videos`, `Photos`, `Landscape`, `Portrait`, `Fav`) for instant client-side filtering.

## Keyboard Shortcuts (4K Video Active)
| Key | Action |
|---|---|
| `Space` | Play / Pause |
| `←` / `→` | Seek −5s / +5s |
| `,` / `.` | Step back / forward 1 frame |
| `L` | Toggle Loop |
| `P` | Toggle Picture-in-Picture |
| `S` | Toggle Stats for Nerds HUD |
| `F` | Toggle Fullscreen |

## Notes
- `photos.google.com` enforces Trusted Types CSP (`require-trusted-types-for 'script'`), so all injected UI is built strictly with `createElement` / `createElementNS` / `textContent` (zero `innerHTML`).
- `rules.json` uses MV3 `declarativeNetRequest` header modification strictly scoped to `initiatorDomains: ["photos.google.com"]` so `fetch()` can stream from `video-downloads.googleusercontent.com`.
