# FaceScrap tests

The repository ships the compiled bundles only. Tests load the modules they need straight from those bundles, using the `// src/...` section markers as anchors, so keep those markers when editing.

The quickest way to run everything available is:

```powershell
./scripts/Verify.ps1
```

## Unit suite

No npm dependencies and no network. Responses are simulated.

```powershell
node --test (Get-ChildItem tests -Filter '*.test.cjs' -File).FullName
```

## Browser runners

These load the real extension into a temporary Chrome for Testing profile and intercept Facebook requests; no personal profile is used and no media is downloaded. They need an existing Playwright install and the Chrome for Testing executable whose version matches `.cft-version` (override with `FACESCRAP_EXPECTED_CHROME`).

```powershell
$env:FACESCRAP_PLAYWRIGHT = 'C:/path/node_modules/playwright'
$env:FACESCRAP_CHROME = 'C:/path/chrome-win64/chrome.exe'
```

| Runner | Run name variable | Covers |
| --- | --- | --- |
| `browser-smoke.cjs` | — | Worker startup, DNR ruleset, panel at 400 px, persisted language and theme, offscreen lifecycle, a simulated capture and overlay geometry. |
| `sections-browser.cjs` | `FACESCRAP_SECTION_RUN` | 13 synthetic page types: initial DOM, embedded JSON, late loads, GraphQL, SPA navigation, DASH metadata merging and current-media selection. |
| `ui-browser.cjs` | `FACESCRAP_UI_RUN` | Panel navigation, empty states, filters, search, settings, selection, keyboard focus and layout from 320 to 600 px. |
| `now-playback-browser.cjs` | `FACESCRAP_PLAYBACK_RUN` | Inline playback of synthetic direct and split-track videos, sound, seeking, cancellation and retry. Requires FFmpeg with `libx264` and AAC. |

`FACESCRAP_UI_SOURCE`, `FACESCRAP_SMOKE_SOURCE`, `FACESCRAP_SECTION_SOURCE` and `FACESCRAP_PLAYBACK_SOURCE` point a runner at a staged build instead of the source folder.

Store screenshots with synthetic content: set `FACESCRAP_UI_STORE=1`, `FACESCRAP_UI_STORE_LANG` (`en` or `es`) and `FACESCRAP_UI_STORE_SIZE` (`1280x800` or `640x400`), then run `ui-browser.cjs`. Review the images before publishing them.

## MP4 combining runners

These run the combining module from `offscreen/offscreen.js` on locally generated H.264/AAC media and check the result with ffprobe and a full decode. They need FFmpeg and ffprobe with `libx264` and `aac`, from `PATH` or `FACESCRAP_FFMPEG` / `FACESCRAP_FFPROBE`.

| Runner | Run name variable | Covers |
| --- | --- | --- |
| `remux-interop.cjs` | `FACESCRAP_REMUX_RUN` | Flat and fragmented MP4 inputs: tracks, codecs, dimensions, duration and sample counts. |
| `remux-preservation.cjs` | `FACESCRAP_PRESERVATION_RUN` | `tkhd` v0/v1 rotation matrices and the capture → fetch → combine flow, with packet hashes. |
| `remux-timeline.cjs` | `FACESCRAP_TIMELINE_RUN` | Edit lists, shorter/longer audio, AAC priming and composition offsets. |

## Outputs

Runners write results under `tests/artifacts/<name>-<run>/`. Use a new lower-case run name each time; existing results are never overwritten. The folder is disposable.

## Download overlay

```powershell
node tests/overlay-browser.cjs
```

Open `http://127.0.0.1:8765/` and `http://127.0.0.1:8765/?recovery`; each page reports its results. It uses local test photos and a video without a source and never contacts Facebook. Stop it with Ctrl+C.

After editing the `download-overlay.ts` module embedded in `content.js`, sync its lazily initialized copy in `content-recovery.js`:

```powershell
node tests/sync-overlay.cjs
```

## Building a release

```powershell
./scripts/Build-Release.ps1 -StageOnly
./scripts/Build-Release.ps1 -PackageExisting
```

The first command stages the public files under `releases/`; the second checks the stage still matches the sources and writes the ZIP, its inventory and SHA-256. Existing versions are never overwritten. `-RenderPolicyOnly` regenerates `PRIVACY.html` from `PRIVACY.md`.
