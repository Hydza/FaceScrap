# Workflow

Every fix or improvement follows this loop and ends with evidence, not assumptions.

## 1. Reproduce live

1. Reload the unpacked extension at `chrome://extensions` and refresh Facebook.
2. Open the exact case and record the result in the matrix below.
3. If it fails, export the **diagnostic report** from Settings. Counters such as `captureNetwork`, `harvestDepthExceeded` or `repNoFbcdnBase` show which layer loses the media (network, page data, DOM). URLs are redacted in the report; to inspect stored captures, open the panel's DevTools and read `chrome.storage.session` keys starting with `media_`.

## 2. Find the layer

| Symptom | Where to look |
| --- | --- |
| Missing from Library | `page-hook.js` (`VIDEO_KEYS`, `MPD_STRING_KEYS`, `harvest`) and network capture in `service-worker.js` (`onBeforeRequest`, `pairNetworkDash`) |
| Present but silent | `pairNetworkDash`, `ladderPairs`, `willHaveAudio` |
| Resolution shown as "Video" | `resolutionOf` (worker and panel) |
| Wrong type or source | `mediaSourceFromLocation` (same in all four bundles) |
| "Nothing downloadable" in Now | `playingVideoGroup`, `isExactPlayingItem` |
| MP4 combining fails | `offscreen/offscreen.js` and the `remux-*` runners |

## 3. Write the test first

Add a case to `tests/*.test.cjs` that reproduces the failure with synthetic data and confirm it fails. Tests extract bundle sections between two anchors, so place new code where those sections stay valid.

## 4. Fix and verify

```powershell
./scripts/Verify.ps1
```

Runs syntax, manifest and unit checks, plus the MP4 combining runners (FFmpeg) and browser runners (`FACESCRAP_PLAYWRIGHT`, `FACESCRAP_CHROME`) when available, and reports what was skipped. Then repeat step 1 live.

## 5. Release

1. Bump the version in `manifest.json` and `README.md` and add a `CHANGELOG.md` entry.
2. `./scripts/Verify.ps1 -Release` verifies again and, only if nothing failed, builds the ZIP, inventory and SHA-256 under `releases/`.

## Live matrix

Fill every cell for each version. An untested cell does not count as passed.

| Type | Detected | Qualities | Has audio | On-page button | Shortcut |
| --- | --- | --- | --- | --- | --- |
| Reel (`/reel/`) | | | | | |
| Reel from feed | | | | | |
| Shared reel (`/share/r/`) | | | | | |
| Own story | | | | | |
| Someone else's story | | | | | |
| Highlight | | | | | |
| Feed video | | | | | |
| Watch (`/watch`) | | | | | |
| Page or group video | | | | | |
| Photo | | — | — | | |

Out of scope: live broadcasts and external players.
