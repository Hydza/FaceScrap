# FaceScrap privacy policy

Last updated: October 1, 2026.

FaceScrap detects photos and videos loaded while you browse Facebook so you can select and save them to your device. Processing and settings stay in your browser. FaceScrap does not operate a server that receives your captured media, files or diagnostic reports.

Detection starts when you read the panel notice and select **Agree and enable detection**. You can close the panel without enabling it. After acceptance, detection continues on permitted Facebook pages while the extension is enabled. To stop it, disable or uninstall FaceScrap through your browser's extension settings.

## Information used

| Information | Purpose | Storage |
| --- | --- | --- |
| Loaded Facebook media: photo, video, audio and thumbnail URLs; available identifiers, dimensions, duration, quality and capture time | Show media from the current tab, identify visible or playing media and prepare requested downloads | Extension memory and session storage |
| Tab information, navigation within Facebook and requests to its CDN | Associate media with the correct tab and avoid mixing content during navigation | Memory and session state; some technical events are included in local diagnostics |
| Completed download receipts and auxiliary download state: media, type, time, available metadata, track URLs and filename | Show each tab's Saved view and avoid repeated downloads | Extension session storage |
| Preferences, language and an optional panel background | Remember settings and appearance | Extension local storage |
| Accepted notice version and acceptance time | Remember that you enabled detection for that notice | Extension local storage |
| Technical counters, operational events and errors | Diagnose detection, panel and download problems | Extension local storage |

FaceScrap inspects page elements, embedded data and certain responses that Facebook already loads to detect media. This material may contain personal information within Facebook content. The extension retains the links and metadata needed for its features; it does not create a complete archive of visited pages.

FaceScrap does not ask for a separate account, passwords, payment details or email access. It does not use Chrome Sync to send its preferences or captures to other devices.

If you select a panel background image, FaceScrap stores a resized copy locally. It does not modify the original file or upload it to a service.

## Connections and files

Thumbnails and media are requested from Facebook and its `fbcdn.net` content delivery network. Displaying a thumbnail or playing a video in the panel may contact those servers before you download the media. Facebook receives normal connection information, such as your IP address and the requested resource, under its own policies.

FaceScrap uses HTTPS media URLs. Direct downloads and images use browser mechanisms, which may send cookies according to browser rules. Requests for separate tracks to combine video and audio omit credentials, and the files are combined on your device. The extension also sets a Facebook referrer on CDN requests to access the media.

FaceScrap does not send your captured media to a conversion, advertising or analytics service. Files are saved through your browser's download manager to the location you choose or configure.

## Diagnostics and voluntary export

Diagnostics are recorded locally while the extension runs. Up to 2,000 events are retained; older events are removed when the log reaches its storage limit. They are not automatically sent to the publisher.

Exporting a report creates a file on your device containing the FaceScrap version, browser information, language, your settings (including filename templates), counters and technical events. It does not include your background image or the complete capture list. The log reduces URLs and identifiers, but does not guarantee an anonymous report. Review it before sharing. The extension does not send the report for you.

## Retention and removal

- Captures and visible Saved receipts belong to the tab's session. Closing the tab removes those lists. Auxiliary state used to avoid repeated downloads may remain until a later cleanup or the end of the session. All session storage is cleared when the browser restarts or the extension is disabled, reloaded or updated. Capacity limits may reduce these lists sooner.
- Clearing the Library removes that tab's captures and keeps its Saved receipts. It does not delete downloaded files, preferences or diagnostics.
- Local preferences, the acceptance record, the background and diagnostics survive browser restarts. You can change preferences and remove the background in Settings. Uninstalling the extension removes its browser storage.
- Downloaded files and exported reports remain on your device until you delete them. Browser download history and cache are managed through the browser itself.

FaceScrap uses the browser's extension storage without adding its own encryption layer. Access to your browser profile and files depends on your device's protection.

## Limited use

FaceScrap limits data use to detecting, displaying and saving the media you choose, retaining preferences and diagnosing those features. It does not sell data or use it for advertising, commercial profiling or credit decisions. FaceScrap's use of user data adheres to the Limited Use restrictions of the Chrome Web Store User Data Policy.
