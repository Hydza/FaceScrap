# Chrome Web Store listing

Listing text and declarations based on the local package. This is preparation only, not a submission or an approval.

## Listing

**Name:** FaceScrap

**Short description:** Detect photos and videos loaded on Facebook and save your selection from a side panel.

**Full description:**

FaceScrap gathers photos and videos that Facebook loads while you browse and lets you choose which ones to save to your device.

- Browse detected media in a side panel, separately for each tab.
- Filter photos and videos and choose an available quality.
- Save individual items or a selection from the Library.
- Download visible or playing media with an on-page button or a configurable shortcut.
- Combine video and audio locally when Facebook provides compatible separate tracks.
- View completed download receipts during the tab's session.
- Adjust language, appearance and download preferences.

FaceScrap inspects media and data loaded by Facebook on the pages you visit, together with media requests, to identify media and associate it with the correct tab. Captures, preferences and diagnostics are processed and stored in your browser. Thumbnails and downloads are requested from Facebook and its CDN; they are not sent to a FaceScrap server. Diagnostic reports are exported only when you request them.

Open Facebook and select the FaceScrap icon, read the notice and select "Agree and enable detection" to start. Then refresh Facebook and let its content load. Detection depends on what Facebook exposes on that page: it does not automatically crawl entire profiles or albums and does not guarantee compatibility with every Facebook format or variation. Links may expire. Direct download mode may save silent video when audio is delivered separately.

The Library and Saved receipts are temporary. They are removed when the tab closes or the extension session restarts; downloaded files stay on your device.

Use FaceScrap with content you have the right to save. FaceScrap is independent and is not affiliated with Meta or Facebook.

## Single purpose

Detect the media loaded on the Facebook pages the user visits and let the user select and save that media to their device. The Library, current-media detection, preferences and local diagnostics all serve that purpose. Do not describe the extension as a general tool for collecting profiles, messages or history. [Quality guidelines](https://developer.chrome.com/docs/webstore/program-policies/quality-guidelines).

## Permission justifications

Declarations must match the `manifest.json` in the final ZIP. [Permission use](https://developer.chrome.com/docs/webstore/program-policies/permissions).

| Permission | Justification |
| --- | --- |
| `webRequest` | Observe media requests to Facebook's CDN and associate tracks and links with media detected in Facebook tabs. |
| `webNavigation` | Detect navigation and document changes to reset or keep each tab's captures correctly. |
| `scripting` | Register the packaged scripts after detection is accepted and recover them in already open Facebook tabs. No remote scripts are downloaded or run. |
| `storage` | Store preferences, language, notice acceptance, background and local diagnostics; keep per-tab captures, bindings and receipts temporarily. |
| `downloads` | Save the files the user requests, track completion or interruption and open the downloads folder through Chrome. |
| `declarativeNetRequestWithHostAccess` | Set Facebook's referrer header on requests to `fbcdn.net` to access media. The rule is limited to that domain and the declared resource types. |
| `offscreen` | Run a local document that fetches and combines video and audio tracks and prepares the downloadable file. |
| `sidePanel` | Show the Library, current media, download receipts and settings in the side panel. |
| `https://*.facebook.com/*` | Inspect the HTTPS Facebook pages the user loads and detect their media. |
| `https://*.fbcdn.net/*` | Identify HTTPS media links, show thumbnails, fetch media and apply the CDN referrer rule. |

## Privacy declarations

The user-facing policy is [PRIVACY.md](../PRIVACY.md). It must be hosted at a public URL and entered in the store's privacy field; a file inside the ZIP or a `chrome-extension://` URL does not replace that link. [Privacy policies](https://developer.chrome.com/docs/webstore/program-policies/privacy).

The extension handles website content and activity related to media and navigation on Facebook, even though it keeps it locally, plus preferences and technical diagnostics. Do not declare "no data handled" because there is no server: disclosure also covers local processing and storage. [User data FAQ, section 3](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).

| Data or practice | Declaration |
| --- | --- |
| Website content | Data and media loaded by Facebook are inspected; required links and metadata are kept and requested files are saved. |
| Browsing activity and usage | Tab, navigation and media requests are used for detection; technical events are logged locally. No general history of other sites is kept. |
| Preferences, acceptance and background | Stored locally, including notice version and acceptance date. The chosen background image is resized on the device. |
| Diagnostics | Limited local log with manual export. Nothing is sent to the publisher automatically. |
| Request recipients | Facebook and its CDN receive thumbnail and media requests. Browser requests may include host cookies; track fetches by the combining document omit credentials. |
| Own server, advertising or data sale | None implemented. |
| Remote code | Not used. Executable scripts ship in the package; media resources are data. |

Complete the form categories according to their current definitions, without confusing "not sent to the publisher" with "not handled". The listing, product and policy must agree. [Dashboard privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy). The policy includes the Limited Use commitment: data is used only for the declared features, with no sale, advertising or commercial profiling. [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

## Pre-submission checklist

1. **Policy hosting:** publish the policy at a public URL under the publisher's control and confirm it opens without signing in.
2. **Publisher and contact:** confirm the display name and a verifiable contact email. [Account setup](https://developer.chrome.com/docs/webstore/set-up-account).
3. **Disclosure and consent:** in the final ZIP, confirm nothing is detected before "Agree and enable detection", the notice describes the processing and the policy link works. [Disclosure requirements](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements).
4. **Security:** media URLs are HTTPS. Captures and receipts use `storage.session` (memory only). Preferences, background and diagnostics use `storage.local`, which is not encrypted; do not certify encryption at rest. [Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage), [data handling](https://developer.chrome.com/docs/webstore/program-policies/data-handling).
5. **Graphics:** 128 × 128 PNG icon, at least one 1280 × 800 or 640 × 400 screenshot of the current product with owned or authorized content, and a 440 × 280 promo image. [Image requirements](https://developer.chrome.com/docs/webstore/images).
6. **Final package:** verify the ZIP to upload, its permissions, version, links, locales and a test install. Keep the required legal notices, including `sidepanel/fonts/OFL.txt`.

## Prepared question on persistent storage

> FaceScrap keeps per-tab media links and receipts in `chrome.storage.session` and does not send them to a publisher server. Preferences, an optional background image, the acceptance record and a limited, partially redacted technical log are kept in `chrome.storage.local`. The storage API provides no application-level encryption and the extension does not add its own. The user data FAQ, section 9, mentions strong encryption at rest, while the extension documentation recommends session storage for sensitive data. What classification and protection does review require for this persistent local data? We want to complete the declarations without claiming encryption the product does not implement.

Not sent yet.
