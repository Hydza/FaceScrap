# FaceScrap 1.0.0

FaceScrap detects the photos and videos that load while you browse Facebook and lets you choose which ones to save from a side panel. It covers feed videos, reels, stories, highlights, Watch and photos.

[Download FaceScrap 1.0.0](https://github.com/Hydza/FaceScrap/releases/tag/v1.0.0)

## Screenshots

The side panel with sample media in Chromium.

| Library | Now playing | Settings in Spanish |
| --- | --- | --- |
| <img src="https://raw.githubusercontent.com/Hydza/FaceScrap/v1.0.0/docs/screenshots/library.png" width="220" alt="Library with media filters, search and eight selected items"> | <img src="https://raw.githubusercontent.com/Hydza/FaceScrap/v1.0.0/docs/screenshots/now-playing.png" width="220" alt="Now playing view with a reel preview and resolution selector"> | <img src="https://raw.githubusercontent.com/Hydza/FaceScrap/v1.0.0/docs/screenshots/settings-es.png" width="220" alt="Ajustes in Spanish with quality, download folder and video button settings"> |


## Usage

1. Open a Facebook page and select the FaceScrap icon to open the side panel. The first time, read the notice and select **Agree and enable detection**.
2. Refresh Facebook and let its photos or videos load.
3. In **Now**, choose an available quality and press **Play video** to watch the captured video in the panel. In **Library**, filter and select several items.
4. Select the download button to save your selection. You can also use the on-page button or the browser shortcut, `Alt+Shift+D` by default when available.
5. In **Saved**, review receipts for downloads Chrome confirmed as complete during the tab's session.

Settings cover language, appearance, file naming and download preferences. Browser shortcuts are configured at `chrome://extensions/shortcuts`.

Library and Saved support search by type, source, resolution or file name/identifier. Words can be combined and matching ignores case and accents, for example `reel 1080p`. Search only uses detected data; it does not search authors or post text.

The **Order** selector shows newest, oldest or highest-resolution media first. Newest/oldest follows the Settings preference; resolution order lasts while that panel stays open. Saved uses the receipt's resolution. Counts next to the filters count grouped media, not each quality of one video.

**Select all** selects the visible downloadable results. Searching or changing filters keeps the existing selection, and the tray shows how many selected items are outside the filter. **Save** downloads the whole selection; **Clear selection** empties it even when nothing is visible. Clearing the search or resetting filters keeps captured media.

When Facebook delivers compatible separate tracks, FaceScrap combines video and audio locally into one MP4. In-panel playback can prepare up to 128 MiB of separate tracks. Direct download mode may save silent video when audio is delivered separately.

## Installation

Requires desktop Chrome 116 or later.

1. Download the extension ZIP from [GitHub Releases](https://github.com/Hydza/FaceScrap/releases/latest) and extract it into a folder you will keep.
2. Open `chrome://extensions` and enable Developer mode.
3. Select **Load unpacked** and choose the folder that contains `manifest.json`.
4. Open Facebook, open the FaceScrap panel, accept the notice and refresh any Facebook tabs that were already open.

After replacing a manually installed version, select **Reload** on the FaceScrap card and refresh Facebook. Reloading clears temporary captures and keeps local preferences.

## Data and privacy

Detection starts when you select **Agree and enable detection**. FaceScrap inspects elements, data and media requests on the Facebook pages you visit to identify their media. Preferences, the acceptance record, the optional background and diagnostics are stored locally in the browser. Host permissions are limited to Facebook and its CDN over HTTPS. Disable or uninstall the extension to stop detection.

Library and Saved receipts use per-tab session storage. **Saved is not a permanent archive:** receipts disappear when the tab closes or the extension session restarts. Clearing the Library keeps Saved receipts and does not delete downloaded files. Lists may be trimmed by capacity limits.

Showing thumbnails, playing a video and downloading files send requests to Facebook and its CDN. FaceScrap does not send captures to any server of its own. Diagnostic reports are exported only on request; they may include your preferences and technical data, so review them before sharing.

See the [privacy policy](PRIVACY.html), also available as [Markdown](PRIVACY.md).

## Scope and limits

Detection depends on what Facebook exposes on each page. FaceScrap does not crawl whole profiles or albums and does not support live broadcasts or external players. Media links can expire and site changes can affect detection or downloads.

If media does not appear, open or play it on Facebook, wait for it to load and check the Library. If a link has expired, reload the Facebook content so the extension can detect a fresh link.

Only use FaceScrap with content you have the right to save. FaceScrap is independent and not affiliated with Meta or Facebook.

## Development

- [Workflow](https://github.com/Hydza/FaceScrap/blob/v1.0.0/docs/WORKFLOW.md): how to reproduce, fix and verify changes.
- [Tests](https://github.com/Hydza/FaceScrap/blob/v1.0.0/tests/README.md): unit suite and browser/remux runners.
- `./scripts/Verify.ps1` runs every available check; `-Release` also builds the package.

See the [changelog](CHANGELOG.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
