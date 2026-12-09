"use strict";
(() => {
  // src/shared/media-id.ts
  var NUMERIC_MEDIA_ID_SOURCE = "\\d{5,20}";
  var NUMERIC_MEDIA_ID_RE = new RegExp(`^${NUMERIC_MEDIA_ID_SOURCE}$`);
  function isNumericMediaId(value) {
    return typeof value === "string" && NUMERIC_MEDIA_ID_RE.test(value);
  }

  // src/shared/story-mark.ts
  var STORY_DOM_ID = /^Uz[A-Za-z0-9_-]{10,252}={0,2}$/;
  var DECODED_STORY_DOM_ID_PREFIXES = ["S:_ISC:", "S3:"];
  function isDecodedStoryDomId(decoded) {
    for (const prefix of DECODED_STORY_DOM_ID_PREFIXES) {
      if (decoded.startsWith(prefix) && isNumericMediaId(decoded.slice(prefix.length))) return true;
    }
    return false;
  }
  function isStoryDomId(value) {
    if (typeof value !== "string" || !STORY_DOM_ID.test(value)) return false;
    const decoded = decodeStoryDomId(value);
    return decoded != null && isDecodedStoryDomId(decoded);
  }
  function decodeStoryDomId(value) {
    try {
      let encoded = value.replace(/-/g, "+").replace(/_/g, "/");
      while (encoded.length % 4 !== 0) encoded += "=";
      return atob(encoded);
    } catch {
      return null;
    }
  }
  function storyDomIdFromGraphqlNode(value) {
    if (value == null || typeof value !== "object") return void 0;
    const node = value;
    if (!isStoryDomId(node.id)) return void 0;
    const info = node.story_card_info;
    if (info == null || typeof info !== "object") return void 0;
    const rawCardId = info.story_card_id;
    const cardId = typeof rawCardId === "number" ? String(rawCardId) : rawCardId;
    if (!isNumericMediaId(cardId)) return void 0;
    const decoded = decodeStoryDomId(node.id);
    return decoded === `S:_ISC:${cardId}` || decoded === `S3:${cardId}` ? node.id : void 0;
  }
  function storyDomIdForGraphqlChild(directStoryId, inheritedStoryId, childKey) {
    if (directStoryId == null) return inheritedStoryId;
    return childKey === "attachments" ? directStoryId : void 0;
  }

  // src/shared/media.ts
  function isFbcdn(url) {
    if (!/fbcdn\.net/i.test(url)) return false;
    try {
      const u = new URL(url);
      if (u.protocol !== "https:") return false;
      const h = u.hostname.toLowerCase();
      return h === "fbcdn.net" || h.endsWith(".fbcdn.net");
    } catch {
      return false;
    }
  }
  function isProfilePicCrop(url) {
    try {
      return /\/t[\d.]+-1\//.test(new URL(url).pathname);
    } catch {
      return false;
    }
  }
  var MIN_MEDIA_DIMENSION_PX = 200;
  var DASH_BYTE_RANGE_PARAMS = ["bytestart", "byteend"];
  var DASH_BYTE_RANGE_RE = new RegExp(`[?&](?:${DASH_BYTE_RANGE_PARAMS.join("|")})=`);
  function widenDashUrl(url) {
    try {
      const u = new URL(url);
      const wasSegment = DASH_BYTE_RANGE_PARAMS.some((param) => u.searchParams.has(param));
      for (const param of DASH_BYTE_RANGE_PARAMS) u.searchParams.delete(param);
      return wasSegment ? u.toString() : url;
    } catch {
      return url;
    }
  }
  var HIGHLIGHT_SEGMENT_RE = /(?:^|\/)highlights?(?:\/|$)/i;
  var HIGHLIGHT_SOURCE_PARAM_RE = /(?:^|_)highlights?(?:_|$)/i;
  function isHighlightQuery(search) {
    const source = new URLSearchParams(search).get("source");
    return source != null && HIGHLIGHT_SOURCE_PARAM_RE.test(source);
  }
  function mediaSourceFromLocation(pathname, search) {
    if (HIGHLIGHT_SEGMENT_RE.test(pathname) || isHighlightQuery(search)) return "highlight";
    if (/\/stories\//.test(pathname)) return "story";
    if (/\/reels?\/|^\/share\/r\//.test(pathname)) return "reel";
    return "video";
  }
  var IMAGE_EXTENSIONS = "avif|gif|jpe?g|png|webp";
  var AUDIO_EXTENSIONS = "aac|m4a|mp3|ogg|opus|wav";
  var VIDEO_EXTENSIONS = "m4v|mov|mp4|webm";
  var IMAGE_EXTENSION_RE = new RegExp(`\\.(?:${IMAGE_EXTENSIONS})$`, "i");
  var AUDIO_EXTENSION_RE = new RegExp(`\\.(?:${AUDIO_EXTENSIONS})$`, "i");
  var VIDEO_EXTENSION_RE = new RegExp(`\\.(?:${VIDEO_EXTENSIONS})$`, "i");
  var KNOWN_MEDIA_EXTENSION_RE = new RegExp(
    `\\.(?:${IMAGE_EXTENSIONS}|${AUDIO_EXTENSIONS}|${VIDEO_EXTENSIONS})$`,
    "i"
  );
  var AUDIO_ENCODE_TAG_RE = /(?:^|[._-])audio(?:$|[._-])/i;
  function mediaKindFromUrl(url, hint) {
    try {
      const parsed = new URL(url);
      const path = parsed.pathname.toLowerCase();
      if (IMAGE_EXTENSION_RE.test(path) || /\/safe_image\.php$/i.test(path)) return "image";
      if (AUDIO_EXTENSION_RE.test(path)) return "audio";
      const mime = parsed.searchParams.get("mime") ?? parsed.searchParams.get("mime_type");
      const mimeKind = mime?.toLowerCase().startsWith("image/") ? "image" : mime?.toLowerCase().startsWith("audio/") ? "audio" : mime?.toLowerCase().startsWith("video/") ? "video" : void 0;
      let efgKind;
      const encodedEfg = decodeEfg(url);
      if (encodedEfg != null) {
        try {
          const efg = JSON.parse(encodedEfg);
          const efgMime = typeof efg.mime === "string" ? efg.mime : typeof efg.mime_type === "string" ? efg.mime_type : void 0;
          if (efgMime?.toLowerCase().startsWith("image/")) efgKind = "image";
          else if (efgMime?.toLowerCase().startsWith("audio/")) efgKind = "audio";
          else if (efgMime?.toLowerCase().startsWith("video/")) efgKind = "video";
          if (efg.is_audio === true || efg.is_audio === 1 || efg.is_audio === "true" || efg.is_audio === "1") {
            efgKind = "audio";
          } else if (typeof efg.vencode_tag === "string" && AUDIO_ENCODE_TAG_RE.test(efg.vencode_tag)) {
            efgKind = "audio";
          }
        } catch {
        }
      }
      if (VIDEO_EXTENSION_RE.test(path)) {
        return hint === "audio" || mimeKind === "audio" || efgKind === "audio" ? "audio" : "video";
      }
      return mimeKind ?? efgKind;
    } catch {
      return void 0;
    }
  }
  function identityHash(value) {
    let hash = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    for (let index = 0; index < value.length; index++) {
      hash ^= BigInt(value.charCodeAt(index));
      hash = BigInt.asUintN(64, hash * prime);
    }
    return hash.toString(16).padStart(16, "0");
  }
  var REPRESENTATION_FIELDS = [
    "audio_bitrate",
    "bitrate",
    "codec",
    "codecs",
    "height",
    "is_audio",
    "mime",
    "mime_type",
    "quality",
    "quality_label",
    "stream_type",
    "tag",
    "vencode_tag",
    "width"
  ];
  function representationValue(value) {
    if (typeof value === "boolean") return value ? "1" : "0";
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : void 0;
  }
  function genericRepresentationKey(url, parsed) {
    const fields = [];
    for (const key of REPRESENTATION_FIELDS) {
      const value = parsed.searchParams.get(key);
      if (value != null && value !== "") fields.push([`q:${key}`, value]);
    }
    const encodedEfg = decodeEfg(url);
    if (encodedEfg != null) {
      try {
        const efg = JSON.parse(encodedEfg);
        for (const key of REPRESENTATION_FIELDS) {
          const value = representationValue(efg[key]);
          if (value != null) fields.push([`e:${key}`, value]);
        }
      } catch {
      }
    }
    if (fields.length === 0) return void 0;
    fields.sort(([leftKey, leftValue], [rightKey, rightValue]) => leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue));
    return identityHash(JSON.stringify(fields));
  }
  var MEDIA_ID_MAX_LEN = 256;
  function boundMediaId(candidate) {
    return candidate.length <= MEDIA_ID_MAX_LEN ? candidate : `asset:q=${identityHash(candidate)}`;
  }
  function genericEndpointId(url, parsed, path) {
    const asset = fbAssetKeys(url)[0];
    if (asset != null) {
      const representation = genericRepresentationKey(url, parsed);
      return `asset:${path}?${asset}${representation == null ? "" : `&rep=${representation}`}`;
    }
    const nestedUrl = parsed.searchParams.get("url");
    if (nestedUrl != null && nestedUrl !== "") {
      let resourceIdentity = nestedUrl;
      if (isFbcdn(nestedUrl)) {
        resourceIdentity = mediaIdCandidate(nestedUrl);
      }
      return `asset:${path}?resource=${identityHash(resourceIdentity)}`;
    }
    const query = new URLSearchParams(parsed.search);
    query.sort();
    const serialized = query.toString();
    return `asset:${path}${serialized === "" ? "" : `?${serialized}`}`;
  }
  function mediaIdCandidate(url) {
    try {
      const u = new URL(url);
      const path = u.pathname.replace(/^\/o\d+\/(?=v\/)/, "/");
      const tag = u.searchParams.get("tag");
      const simpleVideo = path.match(/^\/v\/t42\/([^/]+)\.mp4$/);
      if (simpleVideo) return `video-${simpleVideo[1]}${tag == null ? "" : `?tag=${encodeURIComponent(tag)}`}`;
      if (!path.startsWith("/v/") && !KNOWN_MEDIA_EXTENSION_RE.test(path)) {
        return genericEndpointId(url, u, path);
      }
      return `asset:${path}${tag == null ? "" : `?tag=${encodeURIComponent(tag)}`}`;
    } catch {
      return `invalid:${url}`;
    }
  }
  function mediaId(url) {
    return boundMediaId(mediaIdCandidate(url));
  }
  function trackKey(url) {
    try {
      const u = new URL(url);
      const seg = u.pathname.split("/").filter(Boolean).pop();
      return seg ?? u.pathname;
    } catch {
      return url;
    }
  }
  var lastEfgUrl;
  var lastEfgValue = null;
  function decodeEfg(url) {
    if (url === lastEfgUrl) return lastEfgValue;
    lastEfgUrl = url;
    lastEfgValue = decodeEfgUncached(url);
    return lastEfgValue;
  }
  function decodeEfgUncached(url) {
    const m = url.match(/[?&]efg=([^&]+)/);
    if (!m) return null;
    try {
      let b64 = decodeURIComponent(m[1]).replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4 !== 0) b64 += "=";
      return atob(b64);
    } catch {
      return null;
    }
  }
  function fbAssetKeys(url) {
    const json = decodeEfg(url);
    if (json == null) return [];
    const keys = [];
    const xpv = json.match(/"xpv_asset_id":\s*"?(\d+)/);
    if (xpv) keys.push(`xpv:${xpv[1]}`);
    const vid = json.match(/"video_id":\s*"?(\d+)/);
    if (vid) keys.push(`vid:${vid[1]}`);
    return keys;
  }
  function makeItem(url, kind, source, origin, now, dash = false) {
    return { id: mediaId(url), url, kind: mediaKindFromUrl(url, kind) ?? kind, source, origin, dash, addedAt: now };
  }
  var MAX_ITEMS_PER_MESSAGE = 500;
  var MAX_MEDIA_ITEM_BYTES = 64 * 1024;
  var MAX_MEDIA_BATCH_BYTES = 512 * 1024;
  var MAX_MEDIA_DIMENSION = 1e5;
  var MAX_CAPTURE_AGE_MS = 10 * 60 * 1e3;
  var MAX_CAPTURE_FUTURE_SKEW_MS = 2 * 60 * 1e3;
  var mediaItemWeightEncoder = new TextEncoder();

  // src/shared/diag.ts
  var REASONS = {
    graphqlBodyTooLarge: true,
    scanQueueEvicted: true,
    jsonLineTooLarge: true,
    jsonLineParseError: true,
    harvestDepthExceeded: true,
    scanOutputCapped: true,
    documentScanCapped: true,
    mediaIngressRejected: true,
    unknownCodec: true,
    mpdParseError: true,
    drmSkipped: true,
    repNoFbcdnBase: true,
    storageMaxItemsEvicted: true,
    storageQuotaEvicted: true,
    playingAmbiguous: true,
    playingNoTrackMatch: true,
    playingUnanchored: true,
    playingCaptureWait: true,
    captureGraphql: true,
    captureDom: true,
    captureNetwork: true,
    buttonOffered: true,
    buttonHidden: true,
    overlayQueryFailed: true
  };
  var DIAG_REASONS = Object.keys(REASONS);
  var counters = new Map();
  function diagBump(reason, n = 1) {
    counters.set(reason, (counters.get(reason) ?? 0) + n);
  }
  function diagSnapshot() {
    return Object.fromEntries(counters);
  }
  function diagDrain() {
    const out = diagSnapshot();
    counters.clear();
    return out;
  }

  // src/shared/graphql-media.ts
  var GRAPHQL_DIRECT_URL_KEYS = ["uri", "url", "src", "base_url"];
  function directFbcdnUrl(value, keys) {
    if (typeof value === "string") return isFbcdn(value) ? value : void 0;
    if (value == null || typeof value !== "object" || Array.isArray(value)) return void 0;
    const record = value;
    for (const key of keys) {
      const candidate = record[key];
      if (typeof candidate === "string" && isFbcdn(candidate)) return candidate;
    }
    return void 0;
  }
  function graphqlVideoUrl(value) {
    return directFbcdnUrl(value, GRAPHQL_DIRECT_URL_KEYS);
  }
  function graphqlDimension(value) {
    const parsed = typeof value === "number" ? value : typeof value === "string" && /^\d{1,6}$/.test(value) ? Number(value) : Number.NaN;
    return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= MAX_MEDIA_DIMENSION ? parsed : void 0;
  }
  function graphqlImageCandidate(value, storyMediaBranch) {
    if (value == null || typeof value !== "object" || Array.isArray(value)) return void 0;
    const node = value;
    const url = directFbcdnUrl(node, ["uri", "url"]);
    if (url == null || isProfilePicCrop(url)) return void 0;
    const explicitKind = mediaKindFromUrl(url);
    if (explicitKind === "video" || explicitKind === "audio") return void 0;
    const width = graphqlDimension(node.width);
    const height = graphqlDimension(node.height);
    if (node.width != null && width == null) return void 0;
    if (node.height != null && height == null) return void 0;
    if (width != null && width < MIN_MEDIA_DIMENSION_PX || height != null && height < MIN_MEDIA_DIMENSION_PX) {
      return void 0;
    }
    if (width == null && height == null && !storyMediaBranch) return void 0;
    return {
      url,
      ...width == null ? {} : { width },
      ...height == null ? {} : { height }
    };
  }

  // src/shared/dash.ts
  var VIDEO_KEYS = [
    "playable_url",
    "playable_url_quality_hd",
    "playable_url_quality_sd",
    "browser_native_hd_url",
    "browser_native_sd_url",
    "progressive_url",
    "hd_src",
    "hd_src_no_ratelimit",
    "sd_src_no_ratelimit",
    "sd_src"
  ];
  var MPD_STRING_KEYS = [
    "dash_manifest",
    "dash_manifest_xml",
    "dash_manifest_xml_string",
    "manifest_xml",
    "playlist"
  ];
  var PREFETCH_KEY = JSON.stringify("all_video_dash_prefetch_representations");
  var MAX_PREFETCH_FRAGMENT_CHARS = 4 * 1024 * 1024;
  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function extractJsonStrings(text, keys) {
    const alternatives = keys.map(escapeRegExp).join("|");
    const re = new RegExp(`"(?:${alternatives})"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`, "g");
    const out = [];
    for (let match = re.exec(text); match != null; match = re.exec(text)) {
      try {
        const value = JSON.parse(`"${match[1]}"`);
        if (typeof value === "string") out.push(value);
      } catch {
      }
    }
    return out;
  }
  var MAX_DIRECT_URL_OBJECT_CHARS = 8 * 1024;
  function readJsonString(text, start, limit) {
    if (text[start] !== '"') return void 0;
    let escaped = false;
    for (let i = start + 1; i < limit; i++) {
      const char = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char !== '"') continue;
      try {
        const value = JSON.parse(text.slice(start, i + 1));
        return typeof value === "string" ? { value, end: i + 1 } : void 0;
      } catch {
        return void 0;
      }
    }
    return void 0;
  }
  function directObjectStrings(text, objectStart, innerKeys) {
    const limit = Math.min(text.length, objectStart + MAX_DIRECT_URL_OBJECT_CHARS + 1);
    const expectedClosers = [];
    const values = [];
    let i = objectStart;
    while (i < limit) {
      const char = text[i];
      if (char === '"') {
        const key = readJsonString(text, i, limit);
        if (key == null) return { end: i + 1 };
        if (expectedClosers.length === 1) {
          let colon = key.end;
          while (colon < limit && /\s/.test(text[colon])) colon++;
          if (text[colon] === ":") {
            let valueStart = colon + 1;
            while (valueStart < limit && /\s/.test(text[valueStart])) valueStart++;
            if (text[valueStart] === '"') {
              const value = readJsonString(text, valueStart, limit);
              if (value == null) return { end: valueStart + 1 };
              if (innerKeys.has(key.value)) values.push(value.value);
              i = value.end;
              continue;
            }
          }
        }
        i = key.end;
        continue;
      }
      if (char === "{") expectedClosers.push("}");
      else if (char === "[") expectedClosers.push("]");
      else if (char === "}" || char === "]") {
        if (expectedClosers.pop() !== char) return { end: i + 1 };
        if (expectedClosers.length === 0) return { values, end: i + 1 };
      }
      i++;
    }
    return { end: limit };
  }
  function extractJsonObjectStrings(text, outerKeys, innerKeys) {
    const alternatives = outerKeys.map(escapeRegExp).join("|");
    const start = new RegExp(`"(?:${alternatives})"\\s*:\\s*\\{`, "g");
    const directKeys = new Set(innerKeys);
    const out = [];
    while (start.exec(text) != null) {
      const objectStart = start.lastIndex - 1;
      const object = directObjectStrings(text, objectStart, directKeys);
      start.lastIndex = Math.max(objectStart + 1, object.end);
      if (object.values != null) out.push(...object.values);
    }
    return out;
  }
  function extractUrlsByKey(text) {
    return [
      ...new Set([
        ...extractJsonStrings(text, VIDEO_KEYS),
        ...extractJsonObjectStrings(text, VIDEO_KEYS, GRAPHQL_DIRECT_URL_KEYS)
      ].filter(isFbcdn))
    ];
  }
  function extractStringsByKey(text) {
    return extractJsonStrings(text, MPD_STRING_KEYS);
  }
  function num(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : void 0;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      return Number.isFinite(n) ? n : void 0;
    }
    return void 0;
  }
  function kindFromCodecs(codecs) {
    if (typeof codecs !== "string") return null;
    if (/^(avc|hev|hvc|vp0?9|av01)/i.test(codecs)) return "video";
    if (/^(mp4a|opus|ac-3|ec-3|aac|vorbis)/i.test(codecs)) return "audio";
    return null;
  }
  function kindOf(mime, codecs) {
    const fromCodecs = kindFromCodecs(codecs);
    if (fromCodecs) return fromCodecs;
    if (mime.startsWith("audio")) return "audio";
    if (mime.startsWith("video")) return "video";
    return null;
  }
  function canRemuxMp4(mime, codecs, kind, url) {
    const container = mime.toLowerCase().split(";", 1)[0].trim();
    // A known non-MP4 MIME always wins over the URL suffix. Some manifests
    // only declare contentType; in that case the file suffix supplies the hint.
    if (container !== `${kind}/mp4`) {
      if (container !== "" && container !== kind) return false;
      try {
        if (!/\.(?:mp4|m4a|m4v|mov)$/i.test(new URL(url).pathname)) return false;
      } catch {
        return false;
      }
    }
    if (typeof codecs !== "string" || codecs.trim() === "") return false;
    const codec = codecs.trim();
    // The writer copies one MP4 sample description. Do not route WebM codecs,
    // unknown descriptions or multiplexed representations into that writer.
    return kind === "video" ? /^(?:avc[1-4]|hev1|hvc1|vp09|av01)(?:\.[a-z0-9]+)*$/i.test(codec) : /^(?:mp4a(?:\.[a-z0-9]+)*|opus|ac-3|ec-3|aac)$/i.test(codec);
  }
  function ladderPairs(reps, durationSec) {
    const videos = reps.filter((r) => r.kind === "video").sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || b.bandwidth - a.bandwidth);
    const audio = reps.filter((r) => r.kind === "audio" && r.remuxable).sort((a, b) => b.bandwidth - a.bandwidth)[0];
    const trackUrls = reps.map((r) => r.url);
    return videos.map((v) => ({
      videoUrl: v.url,
      audioUrl: v.remuxable ? audio?.url : void 0,
      height: v.height,
      width: v.width,
      trackUrls,
      durationSec
    }));
  }
  function parseIsoDuration(d, allowZero = false) {
    if (!d) return void 0;
    const m = d.match(/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/);
    if (!m) return void 0;
    const total = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
    return Number.isFinite(total) && (allowZero ? total >= 0 : total > 0) ? total : void 0;
  }
  function fromPrefetchReps(input) {
    if (!Array.isArray(input)) return [];
    const reps = [];
    for (const el of input) {
      const inner = el && typeof el === "object" ? el.representations : void 0;
      if (Array.isArray(inner)) reps.push(...inner);
      else reps.push(el);
    }
    const parsed = [];
    for (const r of reps) {
      if (!r || typeof r !== "object") continue;
      const o = r;
      const url = typeof o.base_url === "string" ? o.base_url : void 0;
      if (!url || !isFbcdn(url)) {
        diagBump("repNoFbcdnBase");
        continue;
      }
      const mime = typeof o.mime_type === "string" ? o.mime_type : "";
      const kind = kindOf(mime, o.codecs);
      if (!kind) {
        diagBump("unknownCodec");
        continue;
      }
      parsed.push({
        url: widenDashUrl(url),
        bandwidth: num(o.bandwidth) ?? num(o.bitrate) ?? 0,
        kind,
        remuxable: canRemuxMp4(mime, o.codecs, kind, url),
        height: num(o.height),
        width: num(o.width)
      });
    }
    return ladderPairs(parsed);
  }
  function isJsonWhitespace(char) {
    return char === " " || char === "	" || char === "\n" || char === "\r";
  }
  function arrayStartAfterKey(text, keyEnd) {
    let i = keyEnd;
    while (isJsonWhitespace(text[i])) i += 1;
    if (text[i] !== ":") return -1;
    i += 1;
    while (isJsonWhitespace(text[i])) i += 1;
    return text[i] === "[" ? i : -1;
  }
  function balancedArrayEnd(text, start) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    const limit = Math.min(text.length, start + MAX_PREFETCH_FRAGMENT_CHARS + 1);
    for (let i = start; i < limit; i += 1) {
      const char = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === "[") depth += 1;
      else if (char === "]") {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
    }
    return -1;
  }
  function extractPrefetchPairs(text) {
    const out = [];
    let searchFrom = 0;
    while (searchFrom < text.length) {
      const keyAt = text.indexOf(PREFETCH_KEY, searchFrom);
      if (keyAt < 0) break;
      const keyEnd = keyAt + PREFETCH_KEY.length;
      searchFrom = keyEnd;
      const start = arrayStartAfterKey(text, keyEnd);
      if (start < 0) continue;
      const end = balancedArrayEnd(text, start);
      if (end < 0) break;
      searchFrom = end;
      try {
        out.push(...fromPrefetchReps(JSON.parse(text.slice(start, end))));
      } catch {
      }
    }
    return out;
  }
  function hasDirectContentProtection(el) {
    return Array.from(el.getElementsByTagName("ContentProtection")).some((cp) => cp.parentNode === el);
  }
  function fromMpdXml(xml) {
    let doc;
    try {
      doc = new DOMParser().parseFromString(xml, "application/xml");
    } catch {
      diagBump("mpdParseError");
      return [];
    }
    if (doc.getElementsByTagName("parsererror").length > 0) {
      diagBump("mpdParseError");
      return [];
    }
    const mpd = doc.getElementsByTagName("MPD")[0];
    if (!mpd) return [];
    const durationSec = parseIsoDuration(mpd.getAttribute("mediaPresentationDuration"));
    const periods = Array.from(mpd.getElementsByTagName("Period"));
    const scopes = periods.length > 0 ? periods : [mpd];
    let inferredStart = 0;
    const timeline = scopes.map((period) => {
      const start = parseIsoDuration(period.getAttribute("start"), true) ?? inferredStart;
      const duration = parseIsoDuration(period.getAttribute("duration"));
      inferredStart = start != null && duration != null ? start + duration : void 0;
      return { start, duration };
    });
    const pairs = [];
    for (let index = 0; index < scopes.length; index++) {
      const period = scopes[index];
      const { start, duration } = timeline[index];
      const nextStart = timeline[index + 1]?.start;
      const periodDuration = duration ?? (start != null && nextStart != null && nextStart > start ? nextStart - start : index === scopes.length - 1 && start != null && durationSec != null && durationSec > start ? durationSec - start : void 0);
      const reps = [];
      for (const as of Array.from(period.getElementsByTagName("AdaptationSet"))) {
        if (hasDirectContentProtection(as)) {
          diagBump("drmSkipped");
          continue;
        }
        const asMime = as.getAttribute("mimeType") || as.getAttribute("contentType") || "";
        const asCodecs = as.getAttribute("codecs") || "";
        for (const rep of Array.from(as.getElementsByTagName("Representation"))) {
          if (hasDirectContentProtection(rep)) {
            diagBump("drmSkipped");
            continue;
          }
          const mime = rep.getAttribute("mimeType") || asMime;
          const codecs = rep.getAttribute("codecs") || asCodecs;
          const kind = kindOf(mime, codecs);
          if (!kind) {
            diagBump("unknownCodec");
            continue;
          }
          const baseEls = rep.getElementsByTagName("BaseURL");
          const base = baseEls.length > 0 ? baseEls[0].textContent?.trim() : void 0;
          if (!base || !isFbcdn(base)) {
            diagBump("repNoFbcdnBase");
            continue;
          }
          reps.push({
            url: widenDashUrl(base),
            bandwidth: num(rep.getAttribute("bandwidth")) ?? 0,
            kind,
            remuxable: canRemuxMp4(mime, codecs, kind, base),
            height: num(rep.getAttribute("height")),
            width: num(rep.getAttribute("width"))
          });
        }
      }
      pairs.push(...ladderPairs(reps, periodDuration));
    }
    return pairs;
  }
  function decodeMpd(raw) {
    let s = raw;
    if (!/^\s*<\??(xml|MPD)/i.test(s) && /%[0-9a-f]{2}/i.test(s)) {
      try {
        s = decodeURIComponent(s.replace(/\+/g, " "));
      } catch {
      }
    }
    s = s.replace(/\\\//g, "/");
    if (!/^\s*<\??(xml|MPD)/i.test(s)) s = s.replace(/&amp;/g, "&");
    return s;
  }

  // src/shared/diag-log.ts
  var DIAG_EVENT_MAX = 400;
  var MAX_DATA_KEYS = 12;
  var MAX_STRING = 200;
  var MAX_EV_NAME = 48;
  var MAX_URL = 160;
  function createEventRing(max) {
    const events = [];
    let dropped = 0;
    return {
      get length() {
        return events.length;
      },
      push(event) {
        events.push(event);
        if (events.length > max) {
          events.shift();
          dropped += 1;
        }
      },
      /** Put already-drained events back at the front after a failed write, so the
       *  retained trace keeps its order. Not re-bounded here: the next push trims, and
       *  it trims the old end — which is the right one to lose. */
      requeue(retained) {
        events.unshift(...retained.slice(-max));
      },
      clear() {
        events.length = 0;
        dropped = 0;
      },
      drain(ctx, extra) {
        const out = events.splice(0, events.length);
        if (dropped > 0) {
          out.unshift({ at: Date.now(), ctx, ev: "logOverflow", lvl: "warn", data: { dropped, ...extra } });
          dropped = 0;
        }
        return out;
      }
    };
  }
  var context = "content";
  var ring = createEventRing(DIAG_EVENT_MAX);
  function setDiagContext(ctx) {
    context = ctx;
  }
  function clampString(value, max) {
    return value.length <= max ? value : `${value.slice(0, max - 1)}\u2026`;
  }
  function redactUrl(raw) {
    if (typeof raw !== "string" || raw.length === 0) return "";
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return clampString(parsed.protocol + "…", 160);
      // The origin is useful for diagnostics; paths, query tokens and fragments
      // can identify a profile or grant access to a signed media URL.
      return clampString(parsed.protocol + "//" + parsed.host + (parsed.pathname === "/" ? "/" : "/…"), 160);
    } catch {
      return raw.startsWith("/") ? "/…" : "[url]";
    }
  }
  function diagnosticString(key, value) {
    if (/^(?:url|src|video|audio)$/i.test(key)) return redactUrl(value);
    if (/^(?:file|filename)$/i.test(key)) return "[file]";
    if (/^(?:id|token|password|cookie|authorization|secret)$/i.test(key)) return "[redacted]";
    return clampString(value.replace(/https?:\/\/[^\s"'<>)\]]+/g, (url) => redactUrl(url)), MAX_STRING);
  }
  function clampData(raw) {
    if (raw == null) return void 0;
    const out = {};
    let keys = 0;
    for (const [key, value] of Object.entries(raw)) {
      if (keys >= MAX_DATA_KEYS) break;
      if (value === void 0 || value === null) continue;
      if (typeof value === "string") out[clampString(key, 32)] = diagnosticString(key, value);
      else if (typeof value === "number" && Number.isFinite(value)) out[clampString(key, 32)] = value;
      else if (typeof value === "boolean") out[clampString(key, 32)] = value;
      else continue;
      keys += 1;
    }
    return keys > 0 ? out : void 0;
  }
  function diagLog(ev, data, lvl) {
    const event = { at: Date.now(), ctx: context, ev: clampString(ev, MAX_EV_NAME) };
    if (lvl != null) event.lvl = lvl;
    const clean = clampData(data);
    if (clean != null) event.data = clean;
    ring.push(event);
  }
  var EMBEDDED_URL = /https?:\/\/[^\s"'<>)\]]+/g;
  function errorText(error) {
    const redactEmbedded = (text) => clampString(text.replace(EMBEDDED_URL, (url) => redactUrl(url)), MAX_STRING);
    if (error instanceof Error) return redactEmbedded(`${error.name}: ${error.message}`);
    if (typeof error === "string") return redactEmbedded(error);
    try {
      return redactEmbedded(String(error));
    } catch {
      return "unknown error";
    }
  }
  function diagLogDrain() {
    return ring.drain(context);
  }

  // src/shared/page-hook-limits.ts
  async function readClonedResponseTextLimited(response, maxBytes) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError("maxBytes");
    const clone = response.clone();
    const declared = Number(clone.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      void clone.body?.cancel("body size limit").catch(() => void 0);
      return { ok: false, text: "", bytesRead: 0 };
    }
    if (!clone.body) return { ok: true, text: "", bytesRead: 0 };
    const reader = clone.body.getReader();
    const decoder = new TextDecoder();
    const parts = [];
    let bytesRead = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytesRead += value.byteLength;
        if (bytesRead > maxBytes) {
          void reader.cancel("body size limit").catch(() => void 0);
          return { ok: false, text: "", bytesRead };
        }
        parts.push(decoder.decode(value, { stream: true }));
      }
      parts.push(decoder.decode());
      return { ok: true, text: parts.join(""), bytesRead };
    } finally {
      reader.releaseLock();
    }
  }
  function createTextBudget(maxChars) {
    if (!Number.isSafeInteger(maxChars) || maxChars < 0) throw new RangeError("maxChars");
    const parts = [];
    let usedChars = 0;
    let full = false;
    return {
      maxChars,
      get usedChars() {
        return usedChars;
      },
      get full() {
        return full;
      },
      add(text, separator = "") {
        if (full) return false;
        const extra = text.length + (parts.length === 0 ? 0 : separator.length);
        if (extra > maxChars - usedChars) {
          full = true;
          return false;
        }
        if (parts.length > 0 && separator) parts.push(separator);
        parts.push(text);
        usedChars += extra;
        return true;
      },
      value() {
        return parts.join("");
      }
    };
  }
  function createBoundedCollector(options) {
    const { maxItems, maxWeight, weightOf } = options;
    if (!Number.isSafeInteger(maxItems) || maxItems < 0) throw new RangeError("maxItems");
    if (!Number.isSafeInteger(maxWeight) || maxWeight < 0) throw new RangeError("maxWeight");
    const items = [];
    let weight = 0;
    let full = false;
    return {
      items,
      get weight() {
        return weight;
      },
      get full() {
        return full;
      },
      add(item) {
        if (full) return false;
        const itemWeight = weightOf(item);
        if (!Number.isSafeInteger(itemWeight) || itemWeight < 0) return false;
        if (items.length >= maxItems || itemWeight > maxWeight - weight) {
          full = true;
          return false;
        }
        items.push(item);
        weight += itemWeight;
        return true;
      }
    };
  }
  function trimQueueToBudget(options) {
    const { queue, maxItems, maxWeight, weightOf, isDisposable } = options;
    let weight = queue.reduce((sum, item) => sum + weightOf(item), 0);
    const dropped = [];
    while (queue.length > maxItems || weight > maxWeight) {
      const disposable = queue.findIndex(isDisposable);
      const [item] = queue.splice(disposable >= 0 ? disposable : 0, 1);
      if (item === void 0) break;
      weight -= weightOf(item);
      dropped.push(item);
    }
    return dropped;
  }

  // src/shared/hook-attr.ts
  var HOOK_ALIVE_ATTR = "data-vp-init";

  // src/content/page-hook.ts
  var alreadyHooked = document.documentElement.hasAttribute(HOOK_ALIVE_ATTR);
  function flushDiag() {
    const counters2 = diagDrain();
    const events = diagLogDrain();
    if (Object.keys(counters2).length === 0 && events.length === 0) return;
    window.postMessage({ __vpData: true, diag: counters2, log: events }, "*");
  }
  var diagFlushTimer;
  function scheduleDiagFlush() {
    if (diagFlushTimer !== void 0) return;
    diagFlushTimer = window.setTimeout(() => {
      diagFlushTimer = void 0;
      flushDiag();
    }, 2e3);
  }
  function onPageError(e) {
    diagLog("pageError", { message: errorText(e.message), src: redactUrl(e.filename), line: e.lineno ?? 0 }, "warn");
    scheduleDiagFlush();
  }
  function onPageRejection(e) {
    diagLog("pageRejection", { reason: errorText(e.reason) }, "warn");
    scheduleDiagFlush();
  }
  function post(items) {
    for (let i = 0; i < items.length; i += MAX_ITEMS_PER_MESSAGE) {
      window.postMessage({ __vpData: true, items: items.slice(i, i + MAX_ITEMS_PER_MESSAGE) }, "*");
    }
  }
  var THUMB_KEYS = [
    "preferred_thumbnail",
    "image",
    "thumbnailImage",
    "preview_image",
    "thumbnail",
    "poster_image",
    "first_frame_thumbnail",
    "video_thumbnail",
    "thumbnail_image",
    "previewImage",
    "thumbnail_src"
  ];
  function findThumb(rec) {
    for (const key of THUMB_KEYS) {
      const v = rec[key];
      if (typeof v === "string" && isFbcdn(v)) return v;
      if (v && typeof v === "object") {
        const o = v;
        if (typeof o.uri === "string" && isFbcdn(o.uri)) return o.uri;
        const img = o.image;
        if (img && typeof img.uri === "string" && isFbcdn(img.uri)) return img.uri;
      }
    }
    return void 0;
  }
  var posterByXpv = new Map();
  var POSTER_MAX = 400;
  function xpvOf(url) {
    return fbAssetKeys(url).find((k) => k.startsWith("xpv:"));
  }
  function rememberPoster(videoUrl, thumb) {
    if (!thumb) return;
    const x = xpvOf(videoUrl);
    if (!x || posterByXpv.has(x)) return;
    posterByXpv.set(x, thumb);
    if (posterByXpv.size > POSTER_MAX) {
      posterByXpv.delete(posterByXpv.keys().next().value);
    }
  }
  function tagStory(item, storyId) {
    if (storyId != null) item.storyIds = [storyId];
    return item;
  }
  function pushPair(pair, source, out, now, thumb, storyId) {
    const item = makeItem(pair.videoUrl, "video", source, "graphql", now, true);
    tagStory(item, storyId);
    item.audioUrl = pair.audioUrl;
    const x = xpvOf(pair.videoUrl);
    const poster = thumb ?? (x ? posterByXpv.get(x) : void 0);
    if (poster) item.thumbUrl = poster;
    rememberPoster(pair.videoUrl, poster);
    item.trackIds = pair.trackUrls.map(trackKey);
    if (pair.height != null) item.height = pair.height;
    if (pair.width != null) item.width = pair.width;
    if (pair.durationSec != null) item.durationSec = pair.durationSec;
    out.add(item);
  }
  function harvestDash(rec, source, out, now, storyId, poster) {
    if ("all_video_dash_prefetch_representations" in rec) {
      for (const pair of fromPrefetchReps(rec.all_video_dash_prefetch_representations)) {
        if (out.full) break;
        pushPair(pair, source, out, now, poster, storyId);
      }
    }
    for (const key of MPD_STRING_KEYS) {
      const val = rec[key];
      if (typeof val === "string" && val.length > 40) {
        const found = fromMpdXml(decodeMpd(val));
        if (found.length > 0) {
          for (const pair of found) {
            if (out.full) break;
            pushPair(pair, source, out, now, poster, storyId);
          }
          break;
        }
      }
    }
  }
  function pageSource() {
    return mediaSourceFromLocation(location.pathname, location.search);
  }
  var VIDEO_KEY_SET = new Set(VIDEO_KEYS);
  function harvest(obj, source, out, now, depth = 0, inheritedStoryId, inheritedThumb) {
    if (!obj || out.full) return;
    if (depth > 48) {
      diagBump("harvestDepthExceeded");
      return;
    }
    if (Array.isArray(obj)) {
      for (const v of obj) {
        if (out.full) break;
        harvest(v, source, out, now, depth + 1, inheritedStoryId, inheritedThumb);
      }
      return;
    }
    if (typeof obj !== "object") return;
    const rec = obj;
    const directStoryId = storyDomIdFromGraphqlNode(rec);
    const storyId = directStoryId ?? inheritedStoryId;
    const thumb = findThumb(rec) ?? inheritedThumb;
    harvestDash(rec, source, out, now, storyId, thumb);
    for (const [k, v] of Object.entries(rec)) {
      if (out.full) break;
      const videoUrl = VIDEO_KEY_SET.has(k) ? graphqlVideoUrl(v) : void 0;
      if (videoUrl != null) {
        const item = tagStory(makeItem(videoUrl, "video", source, "graphql", now), storyId);
        const th = thumb ?? (xpvOf(videoUrl) ? posterByXpv.get(xpvOf(videoUrl)) : void 0);
        if (th) item.thumbUrl = th;
        rememberPoster(videoUrl, th);
        out.add(item);
      } else if (k === "audio_url" && typeof v === "string" && isFbcdn(v)) {
        out.add(makeItem(v, "audio", source, "graphql", now, true));
      }
      if (v && typeof v === "object") {
        const childStoryId = storyDomIdForGraphqlChild(directStoryId, inheritedStoryId, k);
        const image = videoUrl == null ? graphqlImageCandidate(v, childStoryId != null) : null;
        if (image != null) {
          const item = tagStory(makeItem(image.url, "image", source, "graphql", now), storyId);
          if (image.width != null) item.width = image.width;
          if (image.height != null) item.height = image.height;
          out.add(item);
        }
        harvest(
          v,
          source,
          out,
          now,
          depth + 1,
          childStoryId,
          thumb
        );
      }
    }
  }
  function dedupeCollector(out) {
    const seen = new Set();
    return {
      get items() {
        return out.items;
      },
      get weight() {
        return out.weight;
      },
      get full() {
        return out.full;
      },
      add(item) {
        if (out.full) return false;
        // A later capture of this resource can add DASH audio, dimensions or
        // story evidence. Let the relay merge those; discard only exact copies.
        const signature = JSON.stringify(item);
        if (seen.has(signature)) return false;
        if (!out.add(item)) return false;
        // Remember only accepted captures, so both storage and signatures stay
        // within the collector's existing item and text budgets.
        seen.add(signature);
        return true;
      }
    };
  }
  var SCAN_YIELD_EVERY = 64;
  var yieldToPlayer = () => new Promise((resolve) => setTimeout(resolve, 0));
  async function processScan(text, source, label) {
    const out = dedupeCollector(
      createBoundedCollector({
        maxItems: 2500,
        maxWeight: 16 * 1024 * 1024,
        weightOf: (item) => JSON.stringify(item).length
      })
    );
    const now = Date.now();
    const MAX_JSON_LINE = 16 * 1024 * 1024;
    let sinceYield = 0;
    for (const line of text.split("\n")) {
      if (++sinceYield >= SCAN_YIELD_EVERY) {
        sinceYield = 0;
        await yieldToPlayer();
      }
      if (out.full) break;
      // Strip the JSON response guard as text; never execute the response.
      const s = line.trim().replace(/^for\s*\(\s*;\s*;\s*\)\s*;\s*/, "");
      if (s.length < 2 || s[0] !== "{") continue;
      if (s.length > MAX_JSON_LINE) {
        diagBump("jsonLineTooLarge");
        for (const pair of extractPrefetchPairs(s)) {
          if (out.full) break;
          pushPair(pair, source, out, now);
        }
        continue;
      }
      try {
        harvest(JSON.parse(s), source, out, now);
      } catch {
        diagBump("jsonLineParseError");
      }
    }
    for (const url of extractUrlsByKey(text)) {
      if (++sinceYield >= SCAN_YIELD_EVERY) {
        sinceYield = 0;
        await yieldToPlayer();
      }
      if (out.full) break;
      out.add(makeItem(url, "video", source, "graphql", now));
    }
    const seenMpd = new Set();
    for (const raw of extractStringsByKey(text)) {
      if (++sinceYield >= SCAN_YIELD_EVERY) {
        sinceYield = 0;
        await yieldToPlayer();
      }
      if (out.full) break;
      const xml = decodeMpd(raw);
      const sig = `${xml.length}:${xml.slice(0, 120)}:${xml.slice(-120)}`;
      if (seenMpd.has(sig)) continue;
      seenMpd.add(sig);
      for (const pair of fromMpdXml(xml)) {
        if (out.full) break;
        pushPair(pair, source, out, now);
      }
    }
    if (out.full) diagBump("scanOutputCapped");
    diagBump("captureGraphql", out.items.length);
    let videos = 0;
    let withAudio = 0;
    for (const item of out.items) {
      if (item.kind !== "video") continue;
      videos += 1;
      if (item.audioUrl != null) withAudio += 1;
    }
    diagLog("graphql", {
      q: label ?? "unknown",
      bytes: text.length,
      items: out.items.length,
      videos,
      withAudio,
      capped: out.full,
      source
    });
    post(out.items);
  }
  var scanQueue = [];
  var MAX_BODY_BYTES = 24 * 1024 * 1024;
  var SCAN_QUEUE_MAX = 8;
  var SCAN_QUEUE_MAX_BYTES = MAX_BODY_BYTES;
  var draining = false;
  var EMBEDDED_HTTPS_AUTHORITY_RE = /https(?::|%3a|\\+u003a)(?:(?:\/|\\+\/|%2f|\\+u002f)){2}([^/\\?#\s"'<>%]{1,512})/gi;
  function containsFbcdnUrl(text) {
    EMBEDDED_HTTPS_AUTHORITY_RE.lastIndex = 0;
    for (let match = EMBEDDED_HTTPS_AUTHORITY_RE.exec(text); match != null; match = EMBEDDED_HTTPS_AUTHORITY_RE.exec(text)) {
      const authority = match[1];
      if (authority && isFbcdn(`https://${authority}/`)) return true;
    }
    return false;
  }
  function scanText(text, source, keep = false, label) {
    if (!text || text.length < 20) return;
    if (text.length > MAX_BODY_BYTES) {
      diagBump("graphqlBodyTooLarge");
      diagLog("graphqlDropped", { q: label ?? "unknown", bytes: text.length, why: "bodyTooLarge" }, "warn");
      return;
    }
    if (!containsFbcdnUrl(text)) return;
    scanQueue.push({ text, source, keep, label });
    const droppedJobs = trimQueueToBudget({
      queue: scanQueue,
      maxItems: SCAN_QUEUE_MAX,
      maxWeight: SCAN_QUEUE_MAX_BYTES,
      weightOf: (job) => job.text.length,
      isDisposable: (job) => !job.keep
    });
    for (const dropped of droppedJobs) {
      diagBump("scanQueueEvicted");
      diagLog("graphqlDropped", { q: dropped.label ?? "unknown", bytes: dropped.text.length, why: "queueEvicted" }, "warn");
    }
    if (!draining) {
      draining = true;
      setTimeout(drainScans, 0);
    }
  }
  async function drainScans() {
    const job = scanQueue.shift();
    if (job === void 0) {
      draining = false;
      return;
    }
    try {
      await processScan(job.text, job.source, job.label);
    } catch (error) {
      diagLog("scanFailed", { q: job.label ?? "unknown", error: errorText(error) }, "error");
    }
    job.text = "";
    flushDiag();
    if (scanQueue.length) setTimeout(drainScans, 0);
    else draining = false;
  }
  function friendlyName(init) {
    try {
      const body = init?.body;
      const text = typeof body === "string" ? body : body instanceof URLSearchParams ? body.toString() : void 0;
      if (text == null) return void 0;
      return /fb_api_req_friendly_name=([A-Za-z0-9_]{1,64})/.exec(text)?.[1];
    } catch {
      return void 0;
    }
  }
  var origFetch = window.fetch;
  var hookedFetch = function(...args) {
    const p = origFetch.apply(this, args);
    try {
      const input = args[0];
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url && url.includes("/api/graphql")) {
        const source = pageSource();
        const label = friendlyName(args[1]);
        p.then(async (res) => {
          if (!res.ok) diagLog("graphqlHttp", { q: label ?? "unknown", status: res.status }, "warn");
          const result = await readClonedResponseTextLimited(res, MAX_BODY_BYTES);
          if (!result.ok) {
            diagBump("graphqlBodyTooLarge");
            diagLog("graphqlDropped", { q: label ?? "unknown", why: "bodyTooLarge" }, "warn");
            return "";
          }
          return result.text;
        }).then((text) => scanText(text, source, false, label)).catch((error) => {
          diagLog("graphqlFailed", { q: label ?? "unknown", error: errorText(error) }, "warn");
        });
      }
    } catch {
    }
    return p;
  };
  var origOpen = XMLHttpRequest.prototype.open;
  var hookedOpen = function(_method, url) {
    const self = this;
    self.__vpUrl = String(url);
    self.__vpSource = pageSource();
    if (!self.__vpHooked) {
      self.__vpHooked = true;
      this.addEventListener(
        "load",
        function() {
          try {
            if (this.__vpUrl?.includes("/api/graphql") && typeof this.responseText === "string") {
              scanText(this.responseText, this.__vpSource ?? "video", false, "xhr");
            }
          } catch {
          }
        }
      );
    }
    return origOpen.apply(this, arguments);
  };
  if (!alreadyHooked) {
    let notifyNav2 = function() {
      try {
        const url = redactUrl(location.href);
        if (url !== lastLoggedNav) {
          lastLoggedNav = url;
          diagLog("nav", { url });
          scheduleDiagFlush();
        }
        window.postMessage({ __vpData: true, nav: true }, "*");
      } catch {
      }
    };
    notifyNav = notifyNav2;
    document.documentElement.setAttribute(HOOK_ALIVE_ATTR, "1");
    setDiagContext("hook");
    diagLog("hookReady", { url: redactUrl(location.href) });
    scheduleDiagFlush();
    window.addEventListener("error", onPageError);
    window.addEventListener("unhandledrejection", onPageRejection);
    window.fetch = hookedFetch;
    XMLHttpRequest.prototype.open = hookedOpen;
    let lastLoggedNav;
    for (const name of ["pushState", "replaceState"]) {
      const original = history[name];
      history[name] = function(...args) {
        const result = original.apply(this, args);
        notifyNav2();
        return result;
      };
    }
    window.addEventListener("popstate", notifyNav2);
    const scannedScripts = new WeakSet();
    let documentScanRunning = false;
    async function scanDocument() {
      if (documentScanRunning) return;
      documentScanRunning = true;
      try {
        const budget = createTextBudget(MAX_BODY_BYTES);
        const scripts = document.querySelectorAll("script");
        for (let i = 0; i < scripts.length; i += 1) {
          const node = scripts[i];
          if (!scannedScripts.has(node)) {
            const c = node.textContent;
            if (c && c.length > 40 && containsFbcdnUrl(c)) {
              if (!budget.add(c, "\n")) {
                diagBump("documentScanCapped");
                break;
              }
            }
            scannedScripts.add(node);
          }
          if (i > 0 && i % 32 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
        }
        const text = budget.value();
        if (text) scanText(text, pageSource(), true, "document");
      } catch (error) {
        diagLog("documentScanFailed", { error: errorText(error) }, "error");
      } finally {
        documentScanRunning = false;
      }
    }
    void scanDocument();
    window.addEventListener("load", () => {
      void scanDocument();
      window.setTimeout(() => void scanDocument(), 2500);
    });
    window.addEventListener("pagehide", flushDiag);
  }
  var notifyNav;
})();
