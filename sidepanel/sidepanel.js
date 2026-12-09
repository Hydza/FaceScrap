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
  function storyDomIdFromMark(mark) {
    const story = durableStoryMarkPortion(mark);
    if (story == null) return void 0;
    const slash = story.lastIndexOf("/");
    if (slash < 0) return void 0;
    const domId = story.slice(slash + 1);
    return isStoryDomId(domId) ? domId : void 0;
  }
  function durableStoryMarkPortion(mark) {
    if (typeof mark !== "string" || !mark.startsWith("u:")) return void 0;
    const separator = mark.indexOf("#");
    const story = separator >= 0 ? mark.slice(0, separator) : mark;
    const match = story.match(/^u:([^/#]+)\/([^/#]+)$/);
    if (match == null || !isStoryDomId(match[2])) return void 0;
    return story;
  }
  function durableStoryCardKey(mark) {
    const domId = storyDomIdFromMark(mark);
    return domId != null ? `u:${domId}` : void 0;
  }
  function isProvisionalStoryMark(mark) {
    return mark?.startsWith("p:") === true;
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
  function isStaticFbAsset(url) {
    try {
      const u = new URL(url);
      return u.pathname.startsWith("/rsrc.php/") || u.hostname.startsWith("static.");
    } catch {
      return false;
    }
  }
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
  var DEFAULT_EXTENSION = { image: "jpg", audio: "m4a", video: "mp4" };
  var KIND_EXTENSION_RE = {
    image: IMAGE_EXTENSION_RE,
    audio: AUDIO_EXTENSION_RE,
    video: VIDEO_EXTENSION_RE
  };
  function fileExtensionFor(item) {
    try {
      const path = new URL(item.url).pathname.toLowerCase();
      if (KIND_EXTENSION_RE[item.kind].test(path)) {
        const ext = /\.([a-z0-9]+)$/.exec(path)?.[1];
        if (ext != null) return ext;
      }
    } catch {
    }
    return DEFAULT_EXTENSION[item.kind];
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
  function historicalMediaIds(url) {
    try {
      const parsed = new URL(url);
      const path = parsed.pathname.replace(/^\/o\d+\/(?=v\/)/, "/");
      const pathOnly = `asset:${path}`;
      const current = mediaId(url);
      if (!current.startsWith("asset:")) return [];
      return pathOnly === current ? [] : [pathOnly];
    } catch {
      return [];
    }
  }
  function canonicalizeHistoricalMediaId(id) {
    if (!id.startsWith("asset:/")) return void 0;
    const resource = id.slice("asset:".length);
    try {
      return mediaId(`https://identity.invalid.fbcdn.net${resource}`);
    } catch {
      return void 0;
    }
  }
  function legacyMediaId(url) {
    try {
      const pathname = new URL(url).pathname;
      const numeric = pathname.match(/(\d{8,})/);
      return boundMediaId(numeric ? `fb:${numeric[1]}` : `path:${pathname}`);
    } catch {
      return void 0;
    }
  }
  function historicalAliasOwners(items) {
    const owners = new Map();
    for (const item of items) {
      for (const alias of historicalMediaIds(item.url)) {
        const owned = owners.get(alias) ?? new Set();
        owned.add(item.id);
        owners.set(alias, owned);
      }
    }
    return owners;
  }
  function activeMediaIds(ids) {
    const active = new Set(ids ?? []);
    for (const id of [...active]) {
      const canonical = canonicalizeHistoricalMediaId(id);
      if (canonical != null) active.add(canonical);
    }
    return active;
  }
  function matchesActiveMediaId(item, active, owners) {
    if (active.has(item.id)) return true;
    if (active.has(mediaId(item.url))) return true;
    const legacy = legacyMediaId(item.url);
    if (legacy != null && active.has(legacy)) return true;
    return historicalMediaIds(item.url).some((alias) => active.has(alias) && owners.get(alias)?.size === 1);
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
  function isMp4RemuxUrl(url, kind) {
    try {
      const parsed = new URL(url);
      if (/\.(?:webm|ogg|ogv|oga|opus|mkv|mp3|aac|wav|ts)$/i.test(parsed.pathname)) return false;
      let metadata;
      try {
        metadata = JSON.parse(decodeEfg(url) ?? "null");
      } catch {
      }
      const types = [parsed.searchParams.get("mime"), parsed.searchParams.get("mime_type"), metadata?.mime, metadata?.mime_type]
        .filter((value) => typeof value === "string")
        .map((value) => value.toLowerCase().split(";", 1)[0].trim());
      const mp4Types = [kind + "/mp4", "application/mp4", "video/quicktime", "audio/x-m4a", "video/x-m4v"];
      if (types.some((value) => /^(?:video|audio)\//.test(value) && !mp4Types.includes(value))) return false;
      const tag = typeof metadata?.vencode_tag === "string" ? metadata.vencode_tag : "";
      if (/webm|(?:^|[._-])vorbis(?:$|[._-])/i.test(tag)) return false;
      const explicitMp4 = types.some((value) => mp4Types.includes(value));
      if (!explicitMp4 && /(?:^|[._-])opus(?:$|[._-])/i.test(tag)) return false;
      return explicitMp4 || /\.(?:mp4|m4a|m4v|mov)$/i.test(parsed.pathname);
    } catch {
      return false;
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
  function resolutionOf(item) {
    const tag = item.url.match(/[?&]tag=[^&]*?(\d{3,4})p/i);
    if (tag) return { label: `${tag[1]}p`, rank: Number(tag[1]) };
    const short = item.width != null && item.width > 0 && item.height != null && item.height > 0 ? Math.min(item.width, item.height) : item.height;
    if (short != null && short > 0) return { label: `${short}p`, rank: short };
    const json = decodeEfg(item.url);
    if (json != null) {
      const vt = json.match(/"vencode_tag":"[^"]*?[._](\d{3,4})(?:p(?=["._])|\.)/);
      if (vt) return { label: `${vt[1]}p`, rank: Number(vt[1]) };
    }
    return { label: "Video", rank: 0 };
  }
  function videoGroupKey(item) {
    return fbAssetKeys(item.url)[0] ?? item.id;
  }
  function makeItem(url, kind, source, origin, now, dash = false) {
    return { id: mediaId(url), url, kind: mediaKindFromUrl(url, kind) ?? kind, source, origin, dash, addedAt: now };
  }
  var MEDIA_KINDS = new Set(["video", "image", "audio"]);
  var MEDIA_SOURCES = new Set(["reel", "story", "highlight", "video", "page"]);
  var ORIGINS = new Set(["network", "graphql", "dom"]);
  var MAX_MEDIA_URL_LEN = 8192;
  var MAX_TRACK_IDS = 64;
  var MAX_MEDIA_ITEM_BYTES = 64 * 1024;
  var MAX_MEDIA_BATCH_BYTES = 512 * 1024;
  var MAX_STORY_IDS = 8;
  var MAX_MEDIA_DIMENSION = 1e5;
  var MAX_TIME = 864e13;
  var MAX_CAPTURE_AGE_MS = 10 * 60 * 1e3;
  var MAX_CAPTURE_FUTURE_SKEW_MS = 2 * 60 * 1e3;
  function normalizeAddedAt(raw, now, allowHistorical) {
    const safeNow = Number.isFinite(now) && Math.abs(now) <= MAX_TIME ? now : Date.now();
    if (typeof raw !== "number" || !Number.isFinite(raw) || Math.abs(raw) > MAX_TIME) return safeNow;
    if (raw <= 0 || raw > safeNow + MAX_CAPTURE_FUTURE_SKEW_MS) return safeNow;
    if (!allowHistorical && raw < safeNow - MAX_CAPTURE_AGE_MS) return safeNow;
    return raw;
  }
  function normalizeMediaDimension(raw) {
    return typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0 && raw <= MAX_MEDIA_DIMENSION ? raw : void 0;
  }
  function imagePixelArea(item) {
    if (item.kind !== "image") return 0;
    const width = normalizeMediaDimension(item.width);
    const height = normalizeMediaDimension(item.height);
    return width != null && height != null ? width * height : 0;
  }
  function imageDimensionsLabel(item) {
    if (imagePixelArea(item) === 0) return void 0;
    return `${item.width}\xD7${item.height}`;
  }
  var mediaItemWeightEncoder = new TextEncoder();
  var mediaItemWeightCache = new WeakMap();
  function mediaItemWeight(value) {
    const cacheable = value != null && typeof value === "object";
    if (cacheable) {
      const cached = mediaItemWeightCache.get(value);
      if (cached !== void 0) return cached;
    }
    let weight;
    try {
      const serialized = JSON.stringify(value);
      weight = typeof serialized === "string" ? mediaItemWeightEncoder.encode(serialized).byteLength : Number.POSITIVE_INFINITY;
    } catch {
      weight = Number.POSITIVE_INFINITY;
    }
    if (cacheable) mediaItemWeightCache.set(value, weight);
    return weight;
  }
  function normalizeTrackIds(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const track of raw.slice(0, MAX_TRACK_IDS)) {
      if (typeof track === "string" && track.length <= 512) out.push(track);
    }
    return out;
  }
  function normalizeStoryIds(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const value of raw.slice(0, MAX_STORY_IDS * 4)) {
      if (!isStoryDomId(value) || seen.has(value)) continue;
      seen.add(value);
      out.push(value);
      if (out.length === MAX_STORY_IDS) break;
    }
    return out;
  }
  function mergeStoryIds(older, newer) {
    const out = [];
    for (const id of [...normalizeStoryIds(older), ...normalizeStoryIds(newer)]) {
      const previous = out.indexOf(id);
      if (previous >= 0) out.splice(previous, 1);
      out.push(id);
    }
    if (out.length > MAX_STORY_IDS) out.splice(0, out.length - MAX_STORY_IDS);
    return out;
  }
  function normalizeMediaCandidate(raw, now, allowHistorical) {
    if (!raw || typeof raw !== "object") return null;
    const it = raw;
    if (typeof it.url !== "string" || it.url.length > MAX_MEDIA_URL_LEN || !isFbcdn(it.url)) return null;
    if (isStaticFbAsset(it.url)) return null;
    if (typeof it.kind !== "string" || !MEDIA_KINDS.has(it.kind)) return null;
    if (typeof it.source !== "string" || !MEDIA_SOURCES.has(it.source)) return null;
    if (typeof it.origin !== "string" || !ORIGINS.has(it.origin)) return null;
    if (it.audioUrl !== void 0 && (typeof it.audioUrl !== "string" || it.audioUrl.length > MAX_MEDIA_URL_LEN || !isFbcdn(it.audioUrl))) {
      return null;
    }
    if (it.thumbUrl !== void 0 && (typeof it.thumbUrl !== "string" || it.thumbUrl.length > MAX_MEDIA_URL_LEN || !isFbcdn(it.thumbUrl))) {
      return null;
    }
    const clean = {
      id: mediaId(it.url),
      url: it.url,
      kind: mediaKindFromUrl(it.url, it.kind) ?? it.kind,
      source: it.source,
      origin: it.origin,
      addedAt: normalizeAddedAt(it.addedAt, now, allowHistorical)
    };
    if (typeof it.dash === "boolean") clean.dash = it.dash;
    if (typeof it.audioUrl === "string" && clean.kind === "video" && isMp4RemuxUrl(clean.url, "video") && isMp4RemuxUrl(it.audioUrl, "audio")) {
      clean.audioUrl = it.audioUrl;
      if (ORIGINS.has(it.audioOrigin)) clean.audioOrigin = it.audioOrigin;
      else if (!allowHistorical) clean.audioOrigin = it.origin;
    }
    if (typeof it.thumbUrl === "string") clean.thumbUrl = it.thumbUrl;
    const width = normalizeMediaDimension(it.width);
    const height = normalizeMediaDimension(it.height);
    if (width != null) clean.width = width;
    if (height != null) clean.height = height;
    if (typeof it.durationSec === "number" && Number.isFinite(it.durationSec)) clean.durationSec = it.durationSec;
    const trackIds = normalizeTrackIds(it.trackIds);
    if (trackIds.length > 0) clean.trackIds = trackIds;
    const storyIds = normalizeStoryIds(it.storyIds);
    if (storyIds.length > 0) clean.storyIds = storyIds;
    return clean;
  }
  function normalizeMergeCandidate(raw, now, allowHistorical) {
    if (mediaItemWeight(raw) > MAX_MEDIA_ITEM_BYTES) return null;
    const it = normalizeMediaCandidate(raw, now, allowHistorical);
    return it != null && mediaItemWeight(it) <= MAX_MEDIA_ITEM_BYTES ? it : null;
  }
  // Heuristic for Facebook's observed hexadecimal oe expiry, not a public API.
  // Keep the same representation; equal/unknown expiries cannot order signatures.
  function isNewerSignedMediaUrl(previousUrl, incomingUrl) {
    if (previousUrl === incomingUrl || !isFbcdn(previousUrl) || !isFbcdn(incomingUrl)) return false;
    if (mediaId(previousUrl) !== mediaId(incomingUrl)) return false;
    try {
      const previous = new URL(previousUrl);
      const incoming = new URL(incomingUrl);
      if (previous.pathname !== incoming.pathname) return false;
      const before = previous.searchParams.get("oe");
      const after = incoming.searchParams.get("oe");
      if (!/^[0-9a-f]{1,12}$/i.test(before ?? "") || !/^[0-9a-f]{1,12}$/i.test(after ?? "")) return false;
      if (parseInt(after, 16) <= parseInt(before, 16)) return false;
      for (const key of ["oe", "oh", "_nc_ohc", "_nc_ht", "_nc_gid"]) {
        previous.searchParams.delete(key);
        incoming.searchParams.delete(key);
      }
      previous.searchParams.sort();
      incoming.searchParams.sort();
      return previous.searchParams.toString() === incoming.searchParams.toString();
    } catch {
      return false;
    }
  }
  function mergeMedia(existing, incoming, now = Date.now()) {
    const byId2 = new Map();
    let changed = false;
    const insert = (raw, allowHistorical, isIncoming) => {
      const it = normalizeMergeCandidate(raw, now, allowHistorical);
      if (!it) {
        if (!isIncoming) changed = true;
        return;
      }
      if (!isIncoming && (raw.id !== it.id || raw.addedAt !== it.addedAt || mediaItemWeight(raw) !== mediaItemWeight(it))) {
        changed = true;
      }
      const prev = byId2.get(it.id);
      if (!prev) {
        byId2.set(it.id, it);
        if (isIncoming) changed = true;
        return;
      }
      if (!isIncoming) changed = true;
      const gainsThumb = Boolean(it.thumbUrl) && (!prev.thumbUrl || isNewerSignedMediaUrl(prev.thumbUrl, it.thumbUrl));
      const gainsTracks = Boolean(it.trackIds?.length) && !prev.trackIds?.length;
      const previousStoryIds = normalizeStoryIds(prev.storyIds);
      const mergedStoryIds = mergeStoryIds(previousStoryIds, it.storyIds);
      const storyOrderChanged = mergedStoryIds.length !== previousStoryIds.length || mergedStoryIds.some((id, index) => id !== previousStoryIds[index]);
      let enriched = prev;
      let enrichedChanged = false;
      const accept = (candidate) => {
        if (mediaItemWeight(candidate) > MAX_MEDIA_ITEM_BYTES) return false;
        enriched = candidate;
        enrichedChanged = true;
        return true;
      };
      const lowerImageResolution = prev.kind === "image" && imagePixelArea(it) > 0 && imagePixelArea(it) < imagePixelArea(prev);
      if (prev.kind === it.kind && !lowerImageResolution && isNewerSignedMediaUrl(prev.url, it.url)) {
        accept({ ...enriched, url: it.url });
      }
      if (storyOrderChanged) {
        const candidate = { ...enriched };
        if (mergedStoryIds.length > 0) candidate.storyIds = mergedStoryIds;
        else delete candidate.storyIds;
        accept(candidate);
      }
      if (enriched.audioUrl != null && !isMp4RemuxUrl(enriched.url, "video")) {
        const { audioUrl, audioOrigin, ...direct } = enriched;
        accept(direct);
      }
      if (it.audioUrl != null && enriched.kind === "video" && isMp4RemuxUrl(enriched.url, "video")) {
        const audioOrigin = it.audioOrigin ?? it.origin;
        const preferGraphql = audioOrigin === "graphql" && (enriched.audioOrigin ?? enriched.origin) === "network";
        if (!enriched.audioUrl || preferGraphql || isNewerSignedMediaUrl(enriched.audioUrl, it.audioUrl)) {
          accept({ ...enriched, audioUrl: it.audioUrl, audioOrigin: preferGraphql ? audioOrigin : enriched.audioOrigin ?? audioOrigin, dash: true });
        }
      }
      if (gainsTracks && it.trackIds != null) {
        const base = enriched;
        let low = 1;
        let high = it.trackIds.length;
        let best = null;
        while (low <= high) {
          const count = Math.floor((low + high) / 2);
          const candidate = { ...base, trackIds: it.trackIds.slice(0, count) };
          if (mediaItemWeight(candidate) <= MAX_MEDIA_ITEM_BYTES) {
            best = candidate;
            low = count + 1;
          } else {
            high = count - 1;
          }
        }
        if (best != null) accept(best);
      }
      if (gainsThumb && it.thumbUrl != null) {
        accept({ ...enriched, thumbUrl: it.thumbUrl });
      }
      if (it.height != null && enriched.height == null || it.width != null && enriched.width == null) {
        const candidate = { ...enriched };
        if (it.height != null && candidate.height == null) candidate.height = it.height;
        if (it.width != null && candidate.width == null) candidate.width = it.width;
        accept(candidate);
      }
      if (prev.kind === "image" && it.kind === "image") {
        const previousArea = imagePixelArea(prev);
        const incomingArea = imagePixelArea(it);
        const promotesVariant = incomingArea > previousArea;
        if (promotesVariant) {
          accept({
            ...enriched,
            url: it.url,
            width: it.width,
            height: it.height
          });
        }
      }
      if (enrichedChanged) {
        byId2.set(it.id, enriched);
        changed = true;
      }
    };
    for (const raw of existing) insert(raw, true, false);
    for (const raw of incoming) insert(raw, false, true);
    return [Array.from(byId2.values()), changed];
  }

  // src/shared/appearance.ts
  var ACCENTS = [
    {
      id: "brand",
      group: "solid",
      label: "accent_brand",
      solid: "#0866ff",
      grad: "#0866ff",
      onAccent: "#ffffff",
      softDark: "#4d93ff",
      softLight: "#0a5ae0",
      rgb: "8,102,255"
    },
    {
      id: "alert",
      group: "solid",
      label: "accent_alert",
      solid: "#e41e3f",
      grad: "#e41e3f",
      onAccent: "#ffffff",
      softDark: "#ff8a97",
      softLight: "#b81a35",
      rgb: "228,30,63"
    },
    {
      id: "sun",
      group: "solid",
      label: "accent_sun",
      solid: "#f7b125",
      grad: "#f7b125",
      onAccent: "#16181c",
      softDark: "#f8c65e",
      softLight: "#7a5300",
      rgb: "247,177,37"
    },
    {
      id: "violet",
      group: "solid",
      label: "accent_violet",
      solid: "#7c3aed",
      grad: "#7c3aed",
      onAccent: "#ffffff",
      softDark: "#c4a4fb",
      softLight: "#5b21b6",
      rgb: "124,58,237"
    },
    {
      id: "indigo",
      group: "solid",
      label: "accent_indigo",
      solid: "#4f46e5",
      grad: "#4f46e5",
      onAccent: "#ffffff",
      softDark: "#a5b4fc",
      softLight: "#3730a3",
      rgb: "79,70,229"
    },
    {
      id: "pink",
      group: "solid",
      label: "accent_pink",
      solid: "#db2777",
      grad: "#db2777",
      onAccent: "#ffffff",
      softDark: "#f9a8d4",
      softLight: "#9d174d",
      rgb: "219,39,119"
    },
    {
      id: "orange",
      group: "solid",
      label: "accent_orange",
      solid: "#ea580c",
      grad: "#ea580c",
      onAccent: "#1f0a02",
      softDark: "#fdba74",
      softLight: "#9a3412",
      rgb: "234,88,12"
    },
    {
      id: "forest",
      group: "solid",
      label: "accent_forest",
      solid: "#1a7f37",
      grad: "#1a7f37",
      onAccent: "#ffffff",
      softDark: "#7ee2a8",
      softLight: "#116329",
      rgb: "26,127,55"
    },
    {
      id: "pine",
      group: "solid",
      label: "accent_pine",
      solid: "#0f766e",
      grad: "#0f766e",
      onAccent: "#ffffff",
      softDark: "#5eead4",
      softLight: "#115e59",
      rgb: "15,118,110"
    },
    {
      id: "slate",
      group: "solid",
      label: "accent_slate",
      solid: "#475569",
      grad: "#475569",
      onAccent: "#ffffff",
      softDark: "#cbd5e1",
      softLight: "#334155",
      rgb: "71,85,105"
    },
    {
      id: "meta",
      group: "gradient",
      label: "accent_meta",
      solid: "#0064e0",
      grad: "linear-gradient(180deg,#0082fb,#0064e0)",
      onAccent: "#ffffff",
      softDark: "#4d9bff",
      softLight: "#0056c2",
      rgb: "0,100,224"
    },
    {
      id: "messenger",
      group: "gradient",
      label: "accent_messenger",
      solid: "#006aff",
      grad: "linear-gradient(135deg,#00b2ff,#006aff 38%,#a033ff 72%,#ff5c87)",
      onAccent: "#ffffff",
      softDark: "#4d97ff",
      softLight: "#0057cc",
      rgb: "0,106,255"
    },
    {
      id: "story",
      group: "gradient",
      label: "accent_story",
      solid: "#a033ff",
      grad: "linear-gradient(135deg,#a033ff,#ff5c87)",
      onAccent: "#ffffff",
      softDark: "#c489ff",
      softLight: "#7d1fd1",
      rgb: "160,51,255"
    },
    {
      id: "grow",
      group: "gradient",
      label: "accent_grow",
      solid: "#31a24c",
      grad: "linear-gradient(180deg,#42b72a,#31a24c)",
      onAccent: "#16181c",
      softDark: "#62d67e",
      softLight: "#1b6b2f",
      rgb: "49,162,76"
    },
    {
      id: "dusk",
      group: "gradient",
      label: "accent_dusk",
      solid: "#7b3ff2",
      grad: "linear-gradient(135deg,#a033ff,#4d6bff)",
      onAccent: "#ffffff",
      softDark: "#c08cff",
      softLight: "#6428d4",
      rgb: "123,63,242"
    },
    {
      id: "ember",
      group: "gradient",
      label: "accent_ember",
      solid: "#f2683c",
      grad: "linear-gradient(135deg,#ff5c87,#f7b125)",
      onAccent: "#231007",
      softDark: "#ffa07a",
      softLight: "#9c3510",
      rgb: "242,104,60"
    },
    {
      id: "teal",
      group: "gradient",
      label: "accent_teal",
      solid: "#00a58c",
      grad: "linear-gradient(135deg,#00c6a7,#0082fb)",
      onAccent: "#04201b",
      softDark: "#4fd6c0",
      softLight: "#00695a",
      rgb: "0,165,140"
    },
    {
      id: "midnight",
      group: "gradient",
      label: "accent_midnight",
      solid: "#3730a3",
      grad: "linear-gradient(135deg,#1e3a8a,#4338ca)",
      onAccent: "#ffffff",
      softDark: "#a5b4fc",
      softLight: "#312e81",
      rgb: "55,48,163"
    },
    {
      id: "sunset",
      group: "gradient",
      label: "accent_sunset",
      solid: "#ff4d3d",
      grad: "linear-gradient(135deg,#ff7a18,#ff2d55)",
      onAccent: "#2a0a05",
      softDark: "#ff9a86",
      softLight: "#b3241d",
      rgb: "255,77,61"
    },
    {
      id: "lime",
      group: "gradient",
      label: "accent_lime",
      solid: "#4d9a2a",
      grad: "linear-gradient(135deg,#a3e635,#15803d)",
      onAccent: "#0f2009",
      softDark: "#9ae65f",
      softLight: "#2f6b17",
      rgb: "77,154,42"
    },
    {
      id: "copper",
      group: "gradient",
      label: "accent_copper",
      solid: "#b45309",
      grad: "linear-gradient(135deg,#f59e0b,#7c2d12)",
      onAccent: "#ffffff",
      softDark: "#f0b45f",
      softLight: "#8a3f06",
      rgb: "180,83,9"
    },
    {
      id: "ice",
      group: "gradient",
      label: "accent_ice",
      solid: "#38a1f0",
      grad: "linear-gradient(135deg,#7dd3fc,#2563eb)",
      onAccent: "#06131f",
      softDark: "#8ecdf7",
      softLight: "#1668b0",
      rgb: "56,161,240"
    },
    {
      id: "steel",
      group: "gradient",
      label: "accent_steel",
      solid: "#64748b",
      grad: "linear-gradient(135deg,#94a3b8,#334155)",
      onAccent: "#ffffff",
      softDark: "#cbd5e1",
      softLight: "#475569",
      rgb: "100,116,139"
    }
  ];
  var DEFAULT_ACCENT = "brand";
  var PANEL_TINTS = [
    {
      id: "slate",
      label: "tint_slate",
      dark: ["#0a0c0f", "#141821", "#1b2029", "#242a34"],
      light: ["#e8ecf2", "#ffffff", "#f3f6fa", "#d7dee8"]
    },
    {
      id: "graphite",
      label: "tint_graphite",
      dark: ["#101214", "#1a1d21", "#212529", "#2c3138"],
      light: ["#eaebec", "#ffffff", "#f4f5f6", "#d9dbdd"]
    },
    {
      id: "navy",
      label: "tint_navy",
      dark: ["#080d18", "#111827", "#182030", "#232d40"],
      light: ["#dde6f5", "#ffffff", "#eef3fc", "#c5d4ec"]
    },
    {
      id: "plum",
      label: "tint_plum",
      dark: ["#0e0a12", "#1a1420", "#221a2a", "#2e2438"],
      light: ["#eee2f6", "#ffffff", "#f8f0fc", "#dbc7e9"]
    },
    {
      id: "moss",
      label: "tint_moss",
      dark: ["#080f0c", "#121b17", "#18231e", "#22302a"],
      light: ["#dcede3", "#ffffff", "#eef9f2", "#c3ddcf"]
    },
    {
      id: "sand",
      label: "tint_sand",
      dark: ["#100e0a", "#1c1913", "#241f18", "#302a20"],
      light: ["#f2e7d5", "#fffdfa", "#faf3e6", "#e0d2b6"]
    }
  ];
  var DEFAULT_TINT = "slate";
  var BACKDROPS = ["solid", "frosted", "glass"];
  var CORNERS = ["sharp", "soft", "round"];

  // src/shared/settings.ts
  var KEY_ACTIONS = [
    "togglePick",
    "downloadCard",
    "selectAll",
    "downloadPicks",
    "viewNow",
    "viewLibrary",
    "viewSaved",
    "cycleFilter",
    "openSettings"
  ];
  function isAssignableKey(key) {
    return typeof key === "string" && key.length === 1 && key.trim().length === 1;
  }
  var DEFAULT_KEYMAP = {
    togglePick: "s",
    downloadCard: "d",
    selectAll: "a",
    downloadPicks: "q",
    viewNow: "1",
    viewLibrary: "2",
    viewSaved: "3",
    cycleFilter: "f",
    openSettings: ","
  };
  function normalizeKeymap(raw) {
    const stored = raw ?? {};
    const map = {};
    const taken = new Set();
    for (const action of KEY_ACTIONS) {
      const value = stored[action];
      const wanted = typeof value === "string" ? value.toLowerCase() : void 0;
      if (wanted === "") {
        map[action] = "";
        continue;
      }
      const fallback = DEFAULT_KEYMAP[action];
      const key = wanted != null && isAssignableKey(wanted) && !taken.has(wanted) ? wanted : taken.has(fallback) ? "" : fallback;
      map[action] = key;
      if (key !== "") taken.add(key);
    }
    return map;
  }
  var DEFAULT_SETTINGS = {
    filenameTemplate: "{source}-{date}-{id}",
    subfolder: true,
    defaultQuality: "highest",
    directDownload: false,
    inPageButton: true,
    followBrowserLang: false,
    theme: "auto",
    listOrder: "newest",
    columns: 2,
    accent: DEFAULT_ACCENT,
    panelTint: DEFAULT_TINT,
    panelBackdrop: "solid",
    panelCorners: "soft",
    keysEnabled: true,
    // A copy: loadSettings' error path spreads DEFAULT_SETTINGS shallowly, and a shared
    // map would let one panel's edit rewrite the defaults for every later reader.
    keymap: { ...DEFAULT_KEYMAP },
    confirmClear: false,
    videosOnly: false,
    minResolution: 0,
    maxItems: 1500
  };
  var SETTINGS_KEY = "settings";
  var QUALITY = ["highest", "lowest", "ask"];
  var ORDER = ["newest", "oldest"];
  var COLUMN_CHOICES = [1, 2, 3, 4];
  var THEME = ["auto", "light", "dark"];
  var SETTINGS_FIELDS = Object.keys(DEFAULT_SETTINGS);
  var isNonNegativeSafeInteger = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  function sanitizeMaxItemsInput(value) {
    return value.replace(/[^0-9]/g, "");
  }
  function parseMaxItemsInput(value) {
    if (!/^[0-9]+$/.test(value)) return void 0;
    const parsed = Number(value);
    return isNonNegativeSafeInteger(parsed) ? parsed : void 0;
  }
  function normalizeSettings(raw) {
    const r = raw ?? {};
    const bool = (v, d) => typeof v === "boolean" ? v : d;
    const num = (v, d) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d;
    return {
      filenameTemplate: typeof r.filenameTemplate === "string" && r.filenameTemplate.length > 0 && r.filenameTemplate.length <= 200 ? r.filenameTemplate : DEFAULT_SETTINGS.filenameTemplate,
      subfolder: bool(r.subfolder, DEFAULT_SETTINGS.subfolder),
      defaultQuality: QUALITY.includes(r.defaultQuality) ? r.defaultQuality : DEFAULT_SETTINGS.defaultQuality,
      directDownload: bool(r.directDownload, DEFAULT_SETTINGS.directDownload),
      inPageButton: bool(r.inPageButton, DEFAULT_SETTINGS.inPageButton),
      followBrowserLang: bool(r.followBrowserLang, DEFAULT_SETTINGS.followBrowserLang),
      theme: THEME.includes(r.theme) ? r.theme : DEFAULT_SETTINGS.theme,
      listOrder: ORDER.includes(r.listOrder) ? r.listOrder : DEFAULT_SETTINGS.listOrder,
      columns: COLUMN_CHOICES.includes(r.columns) ? r.columns : DEFAULT_SETTINGS.columns,
      accent: ACCENTS.some((a) => a.id === r.accent) ? r.accent : DEFAULT_SETTINGS.accent,
      panelTint: PANEL_TINTS.some((tint) => tint.id === r.panelTint) ? r.panelTint : DEFAULT_SETTINGS.panelTint,
      panelBackdrop: BACKDROPS.includes(r.panelBackdrop) ? r.panelBackdrop : DEFAULT_SETTINGS.panelBackdrop,
      panelCorners: CORNERS.includes(r.panelCorners) ? r.panelCorners : DEFAULT_SETTINGS.panelCorners,
      keysEnabled: bool(r.keysEnabled, DEFAULT_SETTINGS.keysEnabled),
      keymap: normalizeKeymap(r.keymap),
      confirmClear: bool(r.confirmClear, DEFAULT_SETTINGS.confirmClear),
      videosOnly: bool(r.videosOnly, DEFAULT_SETTINGS.videosOnly),
      minResolution: num(r.minResolution, DEFAULT_SETTINGS.minResolution),
      maxItems: isNonNegativeSafeInteger(r.maxItems) ? r.maxItems : DEFAULT_SETTINGS.maxItems
    };
  }
  async function loadSettings() {
    try {
      const raw = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY];
      return normalizeSettings(raw);
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }
  function applyPatch(base, patch) {
    return normalizeSettings({ ...base, ...patch, keymap: { ...base.keymap, ...patch.keymap } });
  }
  function createSettingsPatchWriter(storage) {
    let waitForPrevious = Promise.resolve();
    return async (patch) => {
      const pendingPatch = { ...patch };
      const previous = waitForPrevious;
      let release;
      waitForPrevious = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        const area = storage ?? chrome.storage.local;
        const raw = (await area.get(SETTINGS_KEY))[SETTINGS_KEY];
        const next = applyPatch(normalizeSettings(raw), pendingPatch);
        await area.set({ [SETTINGS_KEY]: next });
        return next;
      } finally {
        release();
      }
    };
  }
  var settingsPatchWriter = createSettingsPatchWriter();
  function extensionPageUrl(url, runtime) {
    if (typeof url !== "string") return false;
    const root = runtime.getURL("");
    const origin = root.endsWith("/") ? root.slice(0, -1) : root;
    return url === origin || url.startsWith(root);
  }
  function runtimeSettingsBroker() {
    const runtime = chrome.runtime;
    if (runtime == null || typeof runtime.getURL !== "function" || typeof runtime.sendMessage !== "function") {
      return void 0;
    }
    return runtime;
  }
  function currentContextIsExtensionPage(runtime) {
    return extensionPageUrl(globalThis.location?.href, runtime);
  }
  function settingsUpdateAck(raw) {
    if (raw == null || typeof raw !== "object") return void 0;
    const response = raw;
    if (response.ok === true) return { ok: true };
    if (response.ok === false && typeof response.error === "string") {
      return { ok: false, error: response.error };
    }
    return void 0;
  }
  function missingMessageReceiver(error) {
    const message = error instanceof Error ? error.message : String(error);
    return /receiving end does not exist/i.test(message);
  }
  async function saveSettings(patch) {
    const pendingPatch = { ...patch };
    const runtime = runtimeSettingsBroker();
    if (runtime) {
      if (!currentContextIsExtensionPage(runtime)) {
        throw new Error("Settings updates are restricted to extension pages.");
      }
      let rawResponse;
      try {
        rawResponse = await runtime.sendMessage({
          type: "FACESCRAP_UPDATE_SETTINGS",
          patch: pendingPatch
        });
      } catch (error) {
        if (!missingMessageReceiver(error)) throw error;
      }
      if (rawResponse !== void 0) {
        const response = settingsUpdateAck(rawResponse);
        if (response == null) throw new Error("Invalid settings update response.");
        if (!response.ok) throw new Error(response.error);
        return;
      }
    }
    await settingsPatchWriter(pendingPatch);
  }
  async function writeSettingOptimistically(previous, patch, hooks) {
    const next = applyPatch(previous, patch);
    try {
      await hooks.applyOptimistic?.(next);
      await hooks.save(patch);
    } catch (error) {
      await hooks.onRolledBack?.(previous);
      hooks.onError?.(error);
      return previous;
    }
    await hooks.onCommitted?.(next, patch);
    return next;
  }

  // src/shared/download-naming.ts
  var videoCardId = (gkey) => `v:${gkey}`;
  var itemCardId = (itemId) => `i:${itemId}`;
  function downloadFilename(item, settings2) {
    const stamp = new Date(item.addedAt).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const id = item.id.replace(/[^a-z0-9]/gi, "").slice(-8) || "file";
    let base = (settings2.filenameTemplate || DEFAULT_SETTINGS.filenameTemplate).replace(/\{source\}/g, item.source).replace(/\{date\}/g, stamp).replace(/\{id\}/g, id).replace(/[^a-z0-9._-]+/gi, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 120).replace(/[-.]+$/, "") || "facescrap";
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = "_" + base;
    const extension = item.kind === "video" && item.audioUrl != null ? "mp4" : fileExtensionFor(item);
    const name = `${base}.${extension}`;
    return settings2.subfolder ? `FaceScrap/${name}` : name;
  }
  function savedEntryForItem(cardId, item, hints = {}, now = Date.now()) {
    return {
      id: cardId,
      kind: item.kind,
      source: item.source,
      savedAt: now,
      thumbUrl: hints.thumbUrl ?? (item.kind === "image" ? item.url : item.thumbUrl),
      resLabel: item.kind === "video" ? resolutionOf(item).label : void 0,
      durationSec: hints.durationSec ?? item.durationSec
    };
  }

  // src/shared/video-options.ts
  function belowMinResolution(group, minResolution) {
    if (minResolution <= 0) return false;
    const maxHeight = Math.max(0, ...group.map((i) => i.height ?? 0));
    return maxHeight > 0 && maxHeight < minResolution;
  }
  function isDownloadable(item) {
    return isFbcdn(item.url);
  }
  function bitrate(url) {
    const m = url.match(/[?&]bitrate=(\d+)/);
    return m ? Number(m[1]) : 0;
  }
  function willHaveAudio(i) {
    return i.audioUrl != null || !i.dash;
  }
  function videoOptions(group, context2) {
    const src = context2.stripAudio ? group.map((i) => i.audioUrl != null ? { ...i, audioUrl: void 0 } : i) : group;
    const downloadable = src.filter(isDownloadable);
    const score = (i) => (willHaveAudio(i) ? 4 : 0) + (i.width != null && i.width > 0 && i.height != null && i.height > 0 ? 2 : 0) + (i.audioUrl == null ? 1 : 0);
    const byRes = new Map();
    for (const i of downloadable) {
      const { label } = resolutionOf(i);
      if (label === "Video") {
        byRes.set(`Video:${i.id}`, i);
        continue;
      }
      const prev = byRes.get(label);
      if (!prev) {
        byRes.set(label, i);
        continue;
      }
      const ds = score(i) - score(prev);
      if (ds > 0 || ds === 0 && bitrate(i.url) > bitrate(prev.url)) byRes.set(label, i);
    }
    const options = [...byRes.values()].sort(
      (a, b) => resolutionOf(b).rank - resolutionOf(a).rank || bitrate(b.url) - bitrate(a.url)
    );
    const gkey = src.length > 0 ? videoGroupKey(src[0]) : "";
    return {
      options,
      gkey,
      // Captured poster first; else the on-screen cover learned while it played.
      thumbUrl: src.find((i) => i.thumbUrl != null)?.thumbUrl ?? context2.groupCover?.(gkey),
      durationSec: src.find((i) => i.durationSec != null)?.durationSec
    };
  }
  function defaultTarget(options, defaultQuality) {
    return defaultQuality === "lowest" ? options[options.length - 1] : options[0];
  }

  // src/shared/i18n.ts
  var MESSAGES = {
    en: {
      statusCapturing: "Capturing",
      statusWatching: "Watching",
      statusQueue: "{n} in queue",
      statusQueueOne: "1 in queue",
      viewNowPlaying: "Now",
      viewLibrary: "Library",
      viewSaved: "Saved",
      ariaViews: "Views",
      ariaFilters: "Media filters",
      ariaGridDensity: "Grid density",
      nowStatus: "Now playing",
      nowPlayVideo: "Play video",
      nowVideoPlayer: "Video player",
      nowVideoPreparing: "Preparing video…",
      nowVideoError: "This video could not play. Try again or choose another resolution.",
      nowEmptyTitle: "No media selected",
      nowEmptyBody: "Open a photo or play a video on this tab to see it here.",
      nowEmptyPromise: "Media detection stays in this browser. Files download only when you choose to save.",
      privacyLink: "Privacy policy",
      consentTitle: "Choose when detection starts",
      consentBody: "When enabled, FaceScrap inspects photos, videos, page data and media requests loaded on Facebook to show media you can save. Detection continues on permitted Facebook pages while the extension is enabled.",
      consentStorage: "Media links and download receipts stay in this browser session. Preferences and technical diagnostics are stored locally. Thumbnails, playback and downloads contact Facebook and its CDN. Nothing is sent to a FaceScrap server.",
      consentAccept: "Agree and enable detection",
      consentNote: "Detection is off until you agree. You can close this panel without enabling it. Disable or uninstall the extension to stop detection later.",
      consentError: "Detection could not be enabled. Try again.",
      nowEmptyToLibrary: "View captures on this tab",
      videoQuality: "Resolution",
      piecesInPost: "{n} items",
      piecesInPostOne: "1 item",
      resAvailable: "{n} available",
      resUpTo: "up to {dims}",
      ariaResolutionList: "Available resolutions",
      mediaAudioOk: "Has audio",
      mediaAudioMuted: "No audio",
      savesToFolder: "Saves to FaceScrap/",
      savesToRoot: "Saves to Downloads/",
      saveAs: "Save as\u2026",
      nowSave: "Save {kind}",
      downloadMerging: "Merging tracks\u2026",
      downloadSaving: "Saving\u2026",
      downloadRetry: "Retry",
      unavailable: "Unavailable",
      libraryTitle: "Library",
      savedTitle: "Saved",
      onThisTab: "{n} on this tab",
      onThisTabOne: "1 on this tab",
      filesCount: "{n} files",
      filesCountOne: "1 file",
      openFolder: "Open folder \u2197",
      scrollForMore: "Scroll for more \u2193",
      filterAll: "All",
      filterVideos: "Videos",
      filterImages: "Images",
      mediaSearch: "Search type, resolution or filename",
      clearMediaSearch: "Clear search",
      mediaSort: "Order",
      orderResolution: "Resolution \u2193",
      mediaResults: "{shown} of {total}",
      mediaNoResultsTitle: "No matching media",
      mediaNoResultsBody: "Try a type, resolution or filename, or reset the filters.",
      resetMediaFilters: "Reset filters",
      hiddenSelected: "{n} selected outside this filter",
      hiddenSelectedOne: "1 selected outside this filter",
      selectAll: "Select all",
      deselectAll: "Deselect all",
      selectItem: "Select",
      cardPhoto: "Photo",
      badgeOnDisk: "On disk",
      availableResolution: "Available: {resolution}",
      badgeCaptureGone: "Capture expired",
      titleRevealFolder: "Show in folder",
      libraryEmptyTitle: "Nothing captured yet",
      libraryEmptyBody: "Open a Facebook tab and scroll. Captures appear here.",
      savedEmptyTitle: "No downloads yet",
      savedEmptyBody: "Downloads made from this tab appear here.",
      selectedCount: "{n} selected",
      selectedCountOne: "1 selected",
      traySave: "Save {n}",
      trayRemux: "{n} need merging",
      trayRemuxOne: "1 needs merging",
      bulkBusy: "Saving {i}/{n}\u2026",
      composeVideo: "video",
      composeImage: "image",
      composeAudio: "audio",
      tagMayLackAudio: "may lack audio",
      tagAudioTrack: "audio track",
      tagFailed: "failed",
      titleBlobUnavailable: "This media is an MSE blob: URL and cannot be saved.",
      titleSavedGone: "Already downloaded. The capture has expired. Replay it on this tab to download it again.",
      bannerDegraded: "This browser cannot merge audio and video: an HD download arrives with no audio. Use Chrome or Edge to include it.",
      settings: "Settings",
      settingsAutosave: "saves automatically",
      settingsSearch: "Search settings",
      settingsSearchKbd: "Ctrl K",
      settingsSearchEmpty: "No setting matches that.",
      titleSettings: "Settings",
      titleCloseSettings: "Close settings",
      settingsBy: "by Hydza",
      settingsDownloads: "Downloads",
      settingsCapture: "Capture",
      settingsSavedData: "Saved data",
      settingsTemplate: "Filename",
      settingsSubfolder: "Save into FaceScrap/",
      settingsQuality: "Quality",
      settingsDirect: "Direct download",
      settingsDirectHint: "Skips the audio merge \xB7 the file may have no audio",
      settingsLanguage: "Language",
      settingsTheme: "Theme",
      settingsThemeHint: "Follows Facebook, then your device",
      settingsOrder: "List order",
      settingsVideosOnly: "Videos only",
      settingsMinRes: "Minimum resolution",
      settingsMaxItems: "Maximum saved items",
      settingsConfirmClear: "Confirm before clearing",
      settingsClearList: "Clear capture list",
      settingsClearHint: "Empties Library only \xB7 Saved is not affected",
      settingsDiagnostics: "Diagnostics",
      settingsDiagReport: "Diagnostic report",
      settingsDiagHint: "Always recording \xB7 saved locally, never uploaded",
      diagExport: "Export report",
      clear: "Clear",
      qualityHighest: "Highest",
      qualityLowest: "Lowest",
      qualityAsk: "Ask",
      themeAuto: "Auto",
      themeLight: "Light",
      themeDark: "Dark",
      orderNewest: "Newest",
      orderOldest: "Oldest",
      // The option that applies no minimum. "Off" read as a broken switch next to three
      // resolutions; this names what the setting DOES at that value.
      resNone: "Any",
      maxUnlimited: "Unlimited",
      confirmClearPrompt: "Clear all captured items for this tab?",
      sourceReel: "Reel",
      sourceStory: "Story",
      sourceHighlight: "Highlight",
      sourceVideo: "Video",
      sourcePage: "Image",
      kindVideo: "Video",
      kindImage: "Image",
      kindAudio: "Audio",
      errNoAudioTrack: "This video has no audio track.",
      errMergeTimedOut: "The merge timed out. Retry the download.",
      errMergeFailed: "The merge failed. Retry the download.",
      errDownloadFailed: "The download failed. Retry it.",
      errInvalidTab: "No valid tab for this download.",
      fatalStartup: "FaceScrap could not start on this browser ({message}). It needs a Chromium browser with the storage, tabs and side-panel APIs. Use Chrome or Edge.",
      fatalStartupVersion: " [v{version}]",
      overlayDownload: "Download",
      overlayPickQuality: "Choose a resolution",
      overlayWorking: "Saving\u2026",
      overlayDone: "Saved",
      overlayFailed: "Download failed",
      ariaSetTabs: "Settings pages",
      tabGeneral: "General",
      tabLook: "Look",
      tabKeys: "Keys",
      tabAdvanced: "Advanced",
      settingsQualityHint: "Highest selects the best representation the post offers",
      settingsSubfolderHint: "Keeps files out of the Downloads root",
      settingsInPage: "Button on the video",
      settingsInPageHint: "When off, nothing is added to the page",
      settingsLangTheme: "Language & theme",
      settingsLanguageHint: "Auto follows the browser language",
      langAuto: "Auto",
      settingsOrderHint: "Which end of the capture list appears first",
      settingsPanelLook: "Panel appearance",
      settingsColumns: "Grid",
      settingsColumnsHint: "Thumbnails per row in Library",
      settingsBackdrop: "Background",
      settingsBackdropHint: "Glass blurs what is behind the cards",
      backdropSolid: "Solid",
      backdropFrosted: "Frosted",
      backdropGlass: "Glass",
      settingsCorners: "Corners",
      settingsCornersHint: "The radius every card and control shares",
      cornersSharp: "Sharp",
      cornersSoft: "Soft",
      cornersRound: "Round",
      settingsColour: "Colour",
      settingsColourHint: "Accent for the controls, tint for the panel surface",
      swatchSolid: "Solid",
      swatchGradient: "Gradient",
      swatchTint: "Panel tint",
      accent_brand: "Facebook blue",
      accent_alert: "Notification red",
      accent_sun: "Reaction yellow",
      accent_violet: "Violet",
      accent_indigo: "Indigo",
      accent_pink: "Pink",
      accent_orange: "Orange",
      accent_forest: "Forest green",
      accent_pine: "Pine",
      accent_slate: "Slate",
      accent_meta: "Meta blue",
      accent_messenger: "Messenger",
      accent_story: "Story",
      accent_grow: "Facebook green",
      accent_dusk: "Dusk",
      accent_ember: "Ember",
      accent_teal: "Teal",
      accent_midnight: "Midnight",
      accent_sunset: "Sunset",
      accent_lime: "Lime",
      accent_copper: "Copper",
      accent_ice: "Ice",
      accent_steel: "Steel",
      tint_slate: "Slate",
      tint_graphite: "Graphite",
      tint_navy: "Navy",
      tint_plum: "Plum",
      tint_moss: "Moss",
      tint_sand: "Sand",
      settingsCustomBg: "Background image",
      settingsCustomBgHint: "One image behind the panel. It is kept on this device, resized before storage, and never uploaded.",
      settingsBgImage: "Image",
      settingsBgPick: "Choose\u2026",
      settingsBgClear: "Remove",
      bgNone: "None chosen",
      bgSet: "In use",
      bgTooLarge: "That image exceeds the size limit. Choose a smaller image.",
      bgNoRoom: "Storage is full. Clear the captured list and try again.",
      bgSuperseded: "Cancelled: the background image changed while that one was being prepared.",
      bgUnreadable: "That file could not be read as an image.",
      settingsFileName: "Filename",
      settingsPreview: "preview",
      settingsVideosOnlyHint: "Hides images \xB7 nothing is deleted",
      settingsMinResHint: "Hides videos below this \xB7 unknown resolutions are kept",
      settingsConfirmClearHint: "A confirmation stops one click from emptying the list",
      settingsKeysEnabled: "Keyboard control",
      settingsKeysEnabledHint: "Turn off if the keys conflict with an IME",
      settingsKeys: "Keyboard shortcuts",
      settingsKeysReset: "Restore default keys",
      keysReset: "Reset",
      keyPressPrompt: "Press a key\u2026",
      keyUnbound: "None",
      keyHint: "Esc cancels the key prompt",
      keyErrorSingle: "The shortcut must be a single character.",
      keyErrorPlain: "Press the key on its own, without Ctrl or Alt.",
      keyErrorTaken: 'That key is already used by "{action}".',
      keyTogglePick: "Toggle selection",
      keyDownloadCard: "Download card",
      keySelectAll: "Select all",
      keyDownloadPicks: "Download selection",
      keyViewNow: "Now playing",
      keyViewLibrary: "Library",
      keyViewSaved: "Saved",
      keyCycleFilter: "Cycle filter",
      keyOpenSettings: "Open settings",
      settingsWhileBrowsing: "While browsing",
      settingsGlobalKeyHint: "Download without opening the panel. The command is declared in manifest.json and is rebound at chrome://extensions/shortcuts."
    },
    es: {
      statusCapturing: "Capturando",
      statusWatching: "Observando",
      statusQueue: "{n} en cola",
      statusQueueOne: "1 en cola",
      viewNowPlaying: "Ahora",
      viewLibrary: "Biblioteca",
      viewSaved: "Guardados",
      ariaViews: "Vistas",
      ariaFilters: "Filtros de contenido",
      ariaGridDensity: "Densidad de la cuadr\xEDcula",
      nowStatus: "Reproduciendo ahora",
      nowPlayVideo: "Reproducir video",
      nowVideoPlayer: "Reproductor de video",
      nowVideoPreparing: "Preparando el video…",
      nowVideoError: "No se pudo reproducir el video. Intenta de nuevo o elige otra resolución.",
      nowEmptyTitle: "Ningún medio seleccionado",
      nowEmptyBody: "Abre una foto o reproduce un vídeo en esta pestaña para verlo aquí.",
      nowEmptyPromise: "Las capturas se procesan en este navegador. Solo se descargan archivos cuando eliges guardar.",
      privacyLink: "Política de privacidad",
      consentTitle: "Tú decides cuándo detectar medios",
      consentBody: "Al activarla, FaceScrap inspecciona fotos, vídeos, datos de la página y solicitudes multimedia de Facebook para mostrar los medios que puedes guardar. La detección continúa en las páginas de Facebook permitidas mientras la extensión esté habilitada.",
      consentStorage: "Los enlaces y los recibos de descarga se conservan durante la sesión del navegador. Las preferencias y el diagnóstico técnico se guardan localmente. Las miniaturas, la reproducción y las descargas contactan con Facebook y su CDN. No se envían datos a un servidor de FaceScrap.",
      consentAccept: "Aceptar y activar detección",
      consentNote: "La detección está desactivada hasta que aceptes. Puedes cerrar este panel sin activarla. Para detenerla después, deshabilita o desinstala la extensión.",
      consentError: "No se pudo activar la detección. Inténtalo de nuevo.",
      nowEmptyToLibrary: "Ver capturas de esta pesta\xF1a",
      videoQuality: "Resoluci\xF3n",
      piecesInPost: "{n} elementos",
      piecesInPostOne: "1 elemento",
      resAvailable: "{n} disponibles",
      resUpTo: "hasta {dims}",
      ariaResolutionList: "Resoluciones disponibles",
      mediaAudioOk: "Con audio",
      mediaAudioMuted: "Sin audio",
      savesToFolder: "Se guarda en FaceScrap/",
      savesToRoot: "Se guarda en Descargas/",
      saveAs: "Guardar como\u2026",
      nowSave: "Guardar {kind}",
      downloadMerging: "Uniendo pistas\u2026",
      downloadSaving: "Guardando\u2026",
      downloadRetry: "Reintentar",
      unavailable: "No disponible",
      libraryTitle: "Biblioteca",
      savedTitle: "Guardados",
      onThisTab: "{n} en esta pesta\xF1a",
      onThisTabOne: "1 en esta pesta\xF1a",
      filesCount: "{n} archivos",
      filesCountOne: "1 archivo",
      openFolder: "Abrir carpeta \u2197",
      scrollForMore: "Despl\xE1zate para ver m\xE1s \u2193",
      filterAll: "Todo",
      filterVideos: "Videos",
      filterImages: "Im\xE1genes",
      mediaSearch: "Buscar tipo, resolución o archivo",
      clearMediaSearch: "Borrar búsqueda",
      mediaSort: "Orden",
      orderResolution: "Resolución \u2193",
      mediaResults: "{shown} de {total}",
      mediaNoResultsTitle: "No hay coincidencias",
      mediaNoResultsBody: "Prueba con un tipo, resolución o archivo, o restablece los filtros.",
      resetMediaFilters: "Restablecer filtros",
      hiddenSelected: "{n} seleccionados fuera del filtro",
      hiddenSelectedOne: "1 seleccionado fuera del filtro",
      selectAll: "Seleccionar todo",
      deselectAll: "Quitar selecci\xF3n",
      selectItem: "Seleccionar",
      cardPhoto: "Foto",
      badgeOnDisk: "En disco",
      availableResolution: "Disponible: {resolution}",
      badgeCaptureGone: "Captura expirada",
      titleRevealFolder: "Mostrar en la carpeta",
      libraryEmptyTitle: "Nada capturado a\xFAn",
      libraryEmptyBody: "Abre una pesta\xF1a de Facebook y despl\xE1zate. Las capturas aparecen aqu\xED.",
      savedEmptyTitle: "Sin descargas a\xFAn",
      savedEmptyBody: "Las descargas hechas desde esta pesta\xF1a aparecen aqu\xED.",
      selectedCount: "{n} seleccionados",
      selectedCountOne: "1 seleccionado",
      traySave: "Guardar {n}",
      trayRemux: "{n} necesitan uni\xF3n",
      trayRemuxOne: "1 necesita uni\xF3n",
      bulkBusy: "Guardando {i}/{n}\u2026",
      composeVideo: "video",
      composeImage: "imagen",
      composeAudio: "audio",
      tagMayLackAudio: "puede quedar sin audio",
      tagAudioTrack: "pista de audio",
      tagFailed: "fall\xF3",
      titleBlobUnavailable: "Este medio es una URL blob: de MSE y no puede guardarse.",
      titleSavedGone: "Ya descargado. La captura expir\xF3. Reprod\xFAcelo en esta pesta\xF1a para descargarlo de nuevo.",
      bannerDegraded: "Este navegador no puede unir audio y video: las descargas HD quedan sin audio. Usa Chrome o Edge para incluirlo.",
      settings: "Ajustes",
      settingsAutosave: "guardado autom\xE1tico",
      settingsSearch: "Buscar en ajustes",
      settingsSearchKbd: "Ctrl K",
      settingsSearchEmpty: "Ning\xFAn ajuste coincide.",
      titleSettings: "Ajustes",
      titleCloseSettings: "Cerrar ajustes",
      settingsBy: "por Hydza",
      settingsDownloads: "Descargas",
      settingsCapture: "Captura",
      settingsSavedData: "Datos guardados",
      settingsTemplate: "Nombre de archivo",
      settingsSubfolder: "Guardar en FaceScrap/",
      settingsQuality: "Calidad",
      settingsDirect: "Descarga directa",
      settingsDirectHint: "Omite la uni\xF3n de pistas \xB7 el archivo puede quedar sin audio",
      settingsLanguage: "Idioma",
      settingsTheme: "Tema",
      settingsThemeHint: "Sigue Facebook y luego tu dispositivo",
      settingsOrder: "Orden de la lista",
      settingsVideosOnly: "Solo videos",
      settingsMinRes: "Resoluci\xF3n m\xEDnima",
      settingsMaxItems: "M\xE1ximo de elementos guardados",
      settingsConfirmClear: "Confirmar antes de vaciar",
      settingsClearList: "Vaciar la lista de capturas",
      settingsClearHint: "Vac\xEDa solo Biblioteca \xB7 Guardados no se modifica",
      settingsDiagnostics: "Diagn\xF3stico",
      settingsDiagReport: "Informe de diagn\xF3stico",
      settingsDiagHint: "Siempre activo \xB7 se guarda en local, nunca se sube",
      diagExport: "Exportar informe",
      clear: "Vaciar",
      qualityHighest: "Mayor",
      qualityLowest: "Menor",
      qualityAsk: "Preguntar",
      themeAuto: "Autom\xE1tico",
      themeLight: "Claro",
      themeDark: "Oscuro",
      orderNewest: "Nuevos",
      orderOldest: "Antiguos",
      resNone: "Cualquiera",
      maxUnlimited: "Sin l\xEDmite",
      confirmClearPrompt: "\xBFVaciar todos los elementos capturados de esta pesta\xF1a?",
      sourceReel: "Reel",
      sourceStory: "Historia",
      sourceHighlight: "Destacada",
      sourceVideo: "Video",
      sourcePage: "Imagen",
      kindVideo: "Video",
      kindImage: "Imagen",
      kindAudio: "Audio",
      errNoAudioTrack: "Este video no tiene pista de audio.",
      errMergeTimedOut: "La uni\xF3n de pistas tard\xF3 demasiado. Vuelve a intentar la descarga.",
      errMergeFailed: "Fall\xF3 la uni\xF3n de pistas. Vuelve a intentar la descarga.",
      errDownloadFailed: "Fall\xF3 la descarga. Vuelve a intentarla.",
      errInvalidTab: "No hay una pesta\xF1a v\xE1lida para esta descarga.",
      fatalStartup: "FaceScrap no pudo iniciarse en este navegador ({message}). Necesita un navegador Chromium con las APIs de storage, tabs y panel lateral. Usa Chrome o Edge.",
      fatalStartupVersion: " [v{version}]",
      overlayDownload: "Descargar",
      overlayPickQuality: "Elige una resoluci\xF3n",
      overlayWorking: "Guardando\u2026",
      overlayDone: "Guardado",
      overlayFailed: "Fall\xF3 la descarga",
      ariaSetTabs: "P\xE1ginas de ajustes",
      tabGeneral: "General",
      tabLook: "Aspecto",
      tabKeys: "Teclas",
      tabAdvanced: "Avanzado",
      settingsQualityHint: "Mayor elige la mejor representaci\xF3n que ofrece la publicaci\xF3n",
      settingsSubfolderHint: "Mantiene los archivos fuera de la ra\xEDz de Descargas",
      settingsInPage: "Bot\xF3n sobre el video",
      settingsInPageHint: "Desactivado no modifica la p\xE1gina",
      settingsLangTheme: "Idioma y tema",
      settingsLanguageHint: "Auto sigue el idioma del navegador",
      langAuto: "Auto",
      settingsOrderHint: "Qu\xE9 extremo de la lista se muestra primero",
      settingsPanelLook: "Apariencia del panel",
      settingsColumns: "Cuadr\xEDcula",
      settingsColumnsHint: "Miniaturas por fila en Biblioteca",
      settingsBackdrop: "Fondo",
      settingsBackdropHint: "Cristal difumina lo que hay detr\xE1s de las tarjetas",
      backdropSolid: "S\xF3lido",
      backdropFrosted: "Velado",
      backdropGlass: "Cristal",
      settingsCorners: "Esquinas",
      settingsCornersHint: "El radio que comparten todas las tarjetas y controles",
      cornersSharp: "Rectas",
      cornersSoft: "Suaves",
      cornersRound: "Redondas",
      settingsColour: "Color",
      settingsColourHint: "Acento para los controles, tinte para la superficie del panel",
      swatchSolid: "S\xF3lidos",
      swatchGradient: "Degradados",
      swatchTint: "Tinte del panel",
      accent_brand: "Azul de Facebook",
      accent_alert: "Rojo de notificaci\xF3n",
      accent_sun: "Amarillo de reacci\xF3n",
      accent_violet: "Violeta",
      accent_indigo: "\xCDndigo",
      accent_pink: "Rosa",
      accent_orange: "Naranja",
      accent_forest: "Verde bosque",
      accent_pine: "Pino",
      accent_slate: "Pizarra",
      accent_meta: "Azul de Meta",
      accent_messenger: "Messenger",
      accent_story: "Historia",
      accent_grow: "Verde de Facebook",
      accent_dusk: "Ocaso",
      accent_ember: "Brasa",
      accent_teal: "Turquesa",
      accent_midnight: "Medianoche",
      accent_sunset: "Atardecer",
      accent_lime: "Lima",
      accent_copper: "Cobre",
      accent_ice: "Hielo",
      accent_steel: "Acero",
      tint_slate: "Pizarra",
      tint_graphite: "Grafito",
      tint_navy: "Marino",
      tint_plum: "Ciruela",
      tint_moss: "Musgo",
      tint_sand: "Arena",
      settingsCustomBg: "Imagen de fondo",
      settingsCustomBgHint: "Una imagen detr\xE1s del panel. Se conserva en este dispositivo al cerrar el navegador, se redimensiona antes de guardarse y nunca se sube.",
      settingsBgImage: "Imagen",
      settingsBgPick: "Elegir\u2026",
      settingsBgClear: "Quitar",
      bgNone: "Ninguna elegida",
      bgSet: "En uso",
      bgTooLarge: "Esa imagen supera el l\xEDmite de tama\xF1o. Elige una imagen m\xE1s peque\xF1a.",
      bgNoRoom: "El almacenamiento est\xE1 lleno. Vac\xEDa la lista de capturas e int\xE9ntalo de nuevo.",
      bgSuperseded: "Cancelado: la imagen de fondo cambi\xF3 mientras esta se preparaba.",
      bgUnreadable: "No se pudo leer ese archivo como imagen.",
      settingsFileName: "Nombre de archivo",
      settingsPreview: "vista previa",
      settingsVideosOnlyHint: "Oculta las im\xE1genes \xB7 no se elimina nada",
      settingsMinResHint: "Oculta los videos por debajo \xB7 conserva los de resoluci\xF3n desconocida",
      settingsConfirmClearHint: "Una confirmaci\xF3n evita que un clic vac\xEDe la lista",
      settingsKeysEnabled: "Control por teclado",
      settingsKeysEnabledHint: "Desact\xEDvalo si las teclas interfieren con un IME",
      settingsKeys: "Atajos de teclado",
      settingsKeysReset: "Restaurar teclas por defecto",
      keysReset: "Restaurar",
      keyPressPrompt: "Presiona una tecla\u2026",
      keyUnbound: "Ninguna",
      keyHint: "Esc cancela la asignaci\xF3n de la tecla",
      keyErrorSingle: "El atajo tiene que ser un solo car\xE1cter.",
      keyErrorPlain: "Presiona la tecla sola, sin Ctrl ni Alt.",
      keyErrorTaken: "Esa tecla ya la usa \xAB{action}\xBB.",
      keyTogglePick: "Alternar selecci\xF3n",
      keyDownloadCard: "Descargar tarjeta",
      keySelectAll: "Seleccionar todo",
      keyDownloadPicks: "Descargar selecci\xF3n",
      keyViewNow: "Reproduciendo ahora",
      keyViewLibrary: "Biblioteca",
      keyViewSaved: "Guardados",
      keyCycleFilter: "Cambiar filtro",
      keyOpenSettings: "Abrir ajustes",
      settingsWhileBrowsing: "Mientras navegas",
      settingsGlobalKeyHint: "Descarga sin abrir el panel. El comando se declara en manifest.json y se reasigna en chrome://extensions/shortcuts."
    }
  };
  var currentLang = "en";
  function setLang(lang) {
    currentLang = lang;
  }
  function getLang() {
    return currentLang;
  }
  function t(key) {
    return MESSAGES[currentLang][key];
  }
  function fmt(key, vars) {
    let s = t(key);
    for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, () => String(v));
    return s;
  }
  var LANG_KEY = "lang";
  async function loadLang() {
    const stored = (await chrome.storage.local.get(LANG_KEY))[LANG_KEY];
    return stored === "es" ? "es" : "en";
  }
  async function saveLang(lang) {
    await chrome.storage.local.set({ [LANG_KEY]: lang });
  }
  async function resolveLang(followBrowserLang) {
    if (followBrowserLang) {
      return (navigator.language || "en").toLowerCase().startsWith("es") ? "es" : "en";
    }
    return loadLang();
  }

  // src/shared/diag-log.ts
  var CONTEXTS = {
    hook: true,
    content: true,
    worker: true,
    panel: true,
    offscreen: true
  };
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
  function diagError(ev, error, data) {
    console.error(`[FaceScrap] ${ev}`, errorText(error));
    diagLog(ev, { ...data, error: errorText(error) }, "error");
  }
  function diagLogDrain() {
    return ring.drain(context);
  }
  function sanitizeDiagEvents(raw, max = DIAG_EVENT_MAX) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const entry of raw) {
      if (out.length >= max) break;
      if (entry == null || typeof entry !== "object") continue;
      const candidate = entry;
      if (typeof candidate.at !== "number" || !Number.isFinite(candidate.at) || candidate.at < 0 || candidate.at > 864e13) continue;
      if (typeof candidate.ctx !== "string" || !Object.prototype.hasOwnProperty.call(CONTEXTS, candidate.ctx)) continue;
      if (typeof candidate.ev !== "string" || candidate.ev.length === 0) continue;
      const event = {
        at: Math.floor(candidate.at),
        ctx: candidate.ctx,
        ev: clampString(candidate.ev, MAX_EV_NAME)
      };
      if (candidate.lvl === "warn" || candidate.lvl === "error") event.lvl = candidate.lvl;
      const data = candidate.data != null && typeof candidate.data === "object" && !Array.isArray(candidate.data) ? clampData(candidate.data) : void 0;
      if (data != null) event.data = data;
      out.push(event);
    }
    return out;
  }
  function formatDiagEvent(event) {
    const time = new Date(event.at).toISOString().slice(11, 23);
    const level = event.lvl != null ? ` ${event.lvl.toUpperCase()}` : "";
    const data = event.data == null ? "" : ` ${Object.entries(event.data).map(([key, value]) => `${key}=${typeof value === "string" ? value : String(value)}`).join(" ")}`;
    return `${time} [${event.ctx}]${level} ${event.ev}${data}`;
  }

  // src/shared/async.ts
  function withHeartbeat(work, idleMs, hardCapMs, message) {
    let settled = false;
    let idleTimer;
    let hardTimer;
    let fail = () => {
    };
    const guard = new Promise((_, reject) => {
      fail = reject;
    });
    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => fail(new Error(message)), idleMs);
    };
    const armHard = () => {
      clearTimeout(hardTimer);
      hardTimer = setTimeout(() => fail(new Error(message)), hardCapMs);
    };
    armIdle();
    armHard();
    const promise = Promise.race([work, guard]).finally(() => {
      settled = true;
      clearTimeout(idleTimer);
      clearTimeout(hardTimer);
    });
    return {
      promise,
      // Guarded: a progress report that races the final answer must not leave a
      // timer armed against an already-settled promise (an unhandled rejection).
      beat: () => {
        if (!settled) armIdle();
      },
      armStarted: () => {
        if (!settled) armHard();
      }
    };
  }
  function withTimeout(p, ms, message) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      p.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        }
      );
    });
  }
  function createChainLock() {
    let chain = Promise.resolve();
    return function withLock(task) {
      const run = chain.then(task);
      chain = run.then(
        () => void 0,
        () => void 0
      );
      return run;
    };
  }
  function keyedSerialQueue() {
    const chains = new Map();
    return (key, task, onError) => {
      const run = (chains.get(key) ?? Promise.resolve()).then(task);
      const settled = run.catch(onError);
      chains.set(key, settled);
      void settled.then(() => {
        if (chains.get(key) === settled) chains.delete(key);
      });
      return settled;
    };
  }
  function serialQueue() {
    const lane = keyedSerialQueue();
    return (task, onError) => lane(0, task, onError);
  }
  function exponentialBackoffMs(attempt, baseMs, capMs) {
    const exponent = Math.min(Math.max(0, attempt), 5);
    return Math.min(capMs, baseMs * 2 ** exponent);
  }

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
  function sanitizeDiagCounters(raw) {
    if (!raw || typeof raw !== "object") return {};
    const out = {};
    const record = raw;
    for (const key of DIAG_REASONS) {
      const value = record[key];
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) continue;
      out[key] = value;
    }
    return out;
  }

  // src/shared/diag-store.ts
  var DIAG_KEY = "diag_counters";
  var LOG_KEY = "diag_log";
  var enqueueDiag = serialQueue();
  var enqueueLog = serialQueue();
  var DIAG_LOG_MAX_EVENTS = 2e3;
  var DIAG_LOG_MAX_BYTES = 700 * 1024;
  function trimDiagLog(events) {
    const out = events.length > DIAG_LOG_MAX_EVENTS ? events.slice(events.length - DIAG_LOG_MAX_EVENTS) : events;
    const sizes = out.map((event) => JSON.stringify(event).length);
    let total = 2;
    for (const size of sizes) total += size + 1;
    if (sizes.length > 0) total -= 1;
    let start = 0;
    while (start < out.length && total > DIAG_LOG_MAX_BYTES) {
      total -= sizes[start] + 1;
      start++;
    }
    return start === 0 ? out : out.slice(start);
  }
  async function getDiagCounters() {
    try {
      return sanitizeDiagCounters((await chrome.storage.local.get(DIAG_KEY))[DIAG_KEY]);
    } catch {
      return {};
    }
  }
  function addDiagEvents(events) {
    return enqueueLog(
      async () => {
        const clean = sanitizeDiagEvents(events, DIAG_LOG_MAX_EVENTS);
        if (clean.length === 0) return;
        const stored = sanitizeDiagEvents((await chrome.storage.local.get(LOG_KEY))[LOG_KEY], DIAG_LOG_MAX_EVENTS);
        await chrome.storage.local.set({ [LOG_KEY]: trimDiagLog([...stored, ...clean]) });
      },
      (err) => console.error("[FaceScrap] diag log write failed", err)
    );
  }
  async function getDiagEvents() {
    try {
      const stored = sanitizeDiagEvents((await chrome.storage.local.get(LOG_KEY))[LOG_KEY], DIAG_LOG_MAX_EVENTS);
      return stored.sort((a, b) => a.at - b.at);
    } catch {
      return [];
    }
  }

  // src/shared/playing-clock.ts
  var MAX_PLAYING_FUTURE_SKEW_MS = 1e3;
  function playingTimestampIsFutureEpoch(storedAt, receivedAt) {
    return Number.isFinite(storedAt) && Number.isFinite(receivedAt) && storedAt > receivedAt + MAX_PLAYING_FUTURE_SKEW_MS;
  }

  // src/shared/session-write.ts
  var CONTROL_HEADROOM_KEY = "capture_control_headroom_v1";
  var CONTROL_HEADROOM_BYTES = 512 * 1024;
  var CONTROL_HEADROOM_MIN_BYTES = 128 * 1024;
  var CONTROL_HEADROOM = "0".repeat(CONTROL_HEADROOM_BYTES);
  var CONTROL_HEADROOM_MIN = "0".repeat(CONTROL_HEADROOM_MIN_BYTES);
  var readKey = async (key, fallback) => (await chrome.storage.session.get(key))[key] ?? fallback;
  function dataValues(values) {
    return { [CONTROL_HEADROOM_KEY]: CONTROL_HEADROOM, ...values };
  }
  var logWriteError = (label) => (err) => {
    console.error(`[FaceScrap] ${label} write failed`, err);
  };
  function isStorageQuotaError(err) {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return /quota|QUOTA_BYTES|MAX_(?:WRITE|SUSTAINED_WRITE|ITEMS)/i.test(detail);
  }
  var withHeadroomLock = createChainLock();
  async function restoreControlHeadroom() {
    try {
      await chrome.storage.session.set({ [CONTROL_HEADROOM_KEY]: CONTROL_HEADROOM });
      return;
    } catch {
    }
    try {
      await chrome.storage.session.set({ [CONTROL_HEADROOM_KEY]: CONTROL_HEADROOM_MIN });
    } catch {
    }
  }
  async function writeCaptureState(values, options = {}) {
    let failure;
    try {
      await chrome.storage.session.set(values);
      return;
    } catch (err) {
      failure = err;
    }
    if (!isStorageQuotaError(failure) && options.retryTransient !== false) {
      try {
        await chrome.storage.session.set(values);
        return;
      } catch (err) {
        failure = err;
      }
    }
    if (!isStorageQuotaError(failure)) throw failure;
    if (options.compactValues != null) {
      try {
        await chrome.storage.session.set(options.compactValues);
        return;
      } catch (err) {
        failure = err;
        if (!isStorageQuotaError(failure)) throw failure;
      }
    }
    const criticalValues = options.compactValues ?? values;
    try {
      await withHeadroomLock(async () => {
        await chrome.storage.session.set({ [CONTROL_HEADROOM_KEY]: "", ...criticalValues });
        await restoreControlHeadroom();
      });
      return;
    } catch (err) {
      failure = err;
    }
    throw failure;
  }

  // src/shared/saved.ts
  var savedKey = (tabId2) => `saved_${tabId2}`;
  var SAVED_THUMB_MAX = 1024;
  var SAVED_LABEL_MAX = 16;
  var SAVED_ID_MAX = MEDIA_ID_MAX_LEN + 2;
  var enqueueSaved = serialQueue();
  function isSavedEntry(x) {
    if (x == null || typeof x !== "object") return false;
    const e = x;
    return typeof e.id === "string" && e.id.length > 0 && typeof e.kind === "string" && MEDIA_KINDS.has(e.kind) && typeof e.source === "string" && MEDIA_SOURCES.has(e.source) && typeof e.savedAt === "number" && Number.isFinite(e.savedAt);
  }
  function sanitizeEntry(e) {
    const out = {
      // Never below SAVED_ID_MAX: a truncated receipt can never re-link to its live card.
      id: e.id.slice(0, SAVED_ID_MAX),
      kind: e.kind,
      source: e.source,
      savedAt: e.savedAt
    };
    if (typeof e.thumbUrl === "string" && e.thumbUrl.length <= SAVED_THUMB_MAX && isFbcdn(e.thumbUrl)) {
      out.thumbUrl = e.thumbUrl;
    }
    if (typeof e.resLabel === "string") out.resLabel = e.resLabel.slice(0, SAVED_LABEL_MAX);
    if (typeof e.durationSec === "number" && Number.isFinite(e.durationSec)) out.durationSec = e.durationSec;
    return out;
  }
  async function readSaved(key) {
    const raw = await readKey(key, []);
    return Array.isArray(raw) ? raw.filter(isSavedEntry).map(sanitizeEntry) : [];
  }
  async function getSaved(tabId2) {
    return readSaved(savedKey(tabId2));
  }

  // src/shared/theme.ts
  function facebookThemeKey(tabId2) {
    return `facebook_theme_${tabId2}`;
  }
  function normalizeFacebookThemeRef(raw) {
    if (raw == null || typeof raw !== "object") return void 0;
    const candidate = raw;
    if (candidate.theme !== "light" && candidate.theme !== "dark") return void 0;
    if (typeof candidate.at !== "number" || !Number.isFinite(candidate.at) || candidate.at < 0) return void 0;
    return { theme: candidate.theme, at: candidate.at };
  }
  function resolveEffectiveTheme(preference, facebookTheme, systemTheme) {
    if (preference === "light" || preference === "dark") return preference;
    return facebookTheme ?? systemTheme;
  }

  // src/shared/storage.ts
  var keyFor = (tabId2) => `media_${tabId2}`;
  var maxItemsCache = DEFAULT_SETTINGS.maxItems;
  var MAX_ITEMS_HYSTERESIS = 50;
  function refreshFromSettings() {
    loadSettings().then((s) => {
      maxItemsCache = s.maxItems > 0 ? s.maxItems : Infinity;
    }).catch(() => {
    });
  }
  refreshFromSettings();
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && "settings" in changes) refreshFromSettings();
    });
  } catch {
  }
  var playingKey = (tabId2) => `playing_${tabId2}`;
  async function getPlaying(tabId2) {
    return readKey(playingKey(tabId2), null);
  }
  var recentKey = (tabId2) => `recent_${tabId2}`;
  async function getRecent(tabId2) {
    const key = recentKey(tabId2);
    const raw = (await chrome.storage.session.get(key))[key];
    return raw && Array.isArray(raw.tracks) ? raw : null;
  }
  var RECENT_BOUNDARY_MS = 12e3;
  var RECENT_BOUNDARY_GROUPS = 2;
  function recentGroupKey(track) {
    return fbAssetKeys(track.url)[0] ?? mediaId(track.url);
  }
  function boundaryRecentGroups(tracks, ref) {
    if (ref?.hasVideo !== true || tracks == null) return new Map();
    const distanceByGroup = new Map();
    for (const track of tracks) {
      const distance = Math.abs(track.at - ref.at);
      if (distance > RECENT_BOUNDARY_MS) continue;
      const group = recentGroupKey(track);
      distanceByGroup.set(group, Math.min(distance, distanceByGroup.get(group) ?? Infinity));
    }
    return new Map([...distanceByGroup].sort((a, b) => a[1] - b[1]).slice(0, RECENT_BOUNDARY_GROUPS));
  }
  function playingIdentity(ref) {
    if (ref == null) return "";
    const story = durableStoryMarkPortion(ref.mark);
    if (story != null) return `story:${story}`;
    if (ref.vid != null) return `video:${ref.vid}`;
    return `${ref.hasVideo ? "video" : "media"}|${[...ref.ids].sort().join(",")}|${ref.mark ?? ""}`;
  }
  function playingRetentionIdentity(ref) {
    const story = durableStoryMarkPortion(ref?.mark);
    return ref?.hasVideo === true && story != null ? `story:${story}` : void 0;
  }
  var PLAYING_PIN_GROUP_MAX = 8;
  var playingPinKey = (tabId2) => `playing_pin_${tabId2}`;
  function sanitizePlayingMediaPin(value) {
    if (value == null || typeof value !== "object") return null;
    const pin = value;
    if (typeof pin.identity !== "string" || pin.identity.length === 0 || pin.identity.length > 8192) return null;
    if (!Array.isArray(pin.groups)) return null;
    if (typeof pin.playingAt !== "number" || !Number.isFinite(pin.playingAt) || pin.playingAt < 0) return null;
    const groups = [...new Set(pin.groups.filter((group) => typeof group === "string" && group.length <= 512))].slice(0, PLAYING_PIN_GROUP_MAX);
    return groups.length > 0 ? { identity: pin.identity, groups, playingAt: pin.playingAt } : null;
  }
  async function getPlayingMediaPin(tabId2) {
    return sanitizePlayingMediaPin(await readKey(playingPinKey(tabId2), null));
  }
  function isExactPlayingItem(item, ref, active, owners) {
    if (ref == null) return false;
    if (matchesActiveMediaId(item, active, owners)) return true;
    if (item.thumbUrl != null && active.has(mediaId(item.thumbUrl))) return true;
    const storyId = storyDomIdFromMark(ref.mark);
    if (storyId != null && item.kind === "video" && item.storyIds?.includes(storyId) === true) return true;
    if (ref.vid == null || item.kind !== "video") return false;
    const wanted = `vid:${ref.vid}`;
    return fbAssetKeys(item.url).includes(wanted) || item.audioUrl != null && fbAssetKeys(item.audioUrl).includes(wanted);
  }
  async function partitionMediaForRetention(tabId2, items, overrides = {}) {
    const [storedRef, storedRecent, storedPin] = await Promise.all([
      overrides.ref === void 0 ? getPlaying(tabId2) : Promise.resolve(null),
      overrides.recent === void 0 ? getRecent(tabId2) : Promise.resolve(null),
      overrides.pin === void 0 ? getPlayingMediaPin(tabId2) : Promise.resolve(null)
    ]);
    const ref = overrides.ref === void 0 ? storedRef : overrides.ref;
    const recent = overrides.recent === void 0 ? storedRecent : overrides.recent;
    const pin = overrides.pin === void 0 ? storedPin : overrides.pin;
    const boundary = boundaryRecentGroups(recent?.tracks, ref);
    const retentionIdentity = playingRetentionIdentity(ref);
    const pinnedGroups = pin != null && pin.identity === retentionIdentity ? new Set(pin.groups) : new Set();
    const aliasOwners = historicalAliasOwners(items);
    const activeIds = activeMediaIds(ref?.ids);
    const ordinary = [];
    const protectedItems = [];
    for (const item of items) {
      const group = item.kind === "video" ? videoGroupKey(item) : void 0;
      const distance = group == null ? void 0 : boundary.get(group);
      const priority = isExactPlayingItem(item, ref, activeIds, aliasOwners) ? 3e6 : group != null && pinnedGroups.has(group) ? 2e6 : distance == null ? 0 : 1e6 - distance;
      if (priority > 0) protectedItems.push({ item, priority });
      else ordinary.push(item);
    }
    protectedItems.sort((a, b) => a.priority - b.priority);
    return { ordinary, reserved: protectedItems.map(({ item }) => item) };
  }
  var enqueueCaptureState = keyedSerialQueue();
  async function getFacebookTheme(tabId2) {
    return normalizeFacebookThemeRef(await readKey(facebookThemeKey(tabId2), null)) ?? null;
  }
  var withMediaGlobalLock = createChainLock();
  var withRetentionSnapshotLock = createChainLock();
  function setPlayingMediaPin(tabId2, identity, groups, playingAt, receivedAt) {
    if (receivedAt !== void 0 && (!Number.isFinite(receivedAt) || playingTimestampIsFutureEpoch(playingAt, receivedAt))) {
      return Promise.resolve(false);
    }
    const pin = sanitizePlayingMediaPin({ identity, groups: [...groups], playingAt });
    if (pin == null) return Promise.resolve(false);
    let completed = false;
    return enqueueCaptureState(
      tabId2,
      async () => {
        if (receivedAt !== void 0 && playingTimestampIsFutureEpoch(pin.playingAt, Date.now())) return;
        await withRetentionSnapshotLock(async () => {
          if (playingRetentionIdentity(await getPlaying(tabId2)) !== pin.identity) {
            completed = true;
            return;
          }
          const current = await getPlayingMediaPin(tabId2);
          if (current != null && current.playingAt > pin.playingAt) {
            completed = true;
            return;
          }
          if (current?.identity === pin.identity && current.playingAt === pin.playingAt && current.groups.length === pin.groups.length && current.groups.every((group, index) => group === pin.groups[index])) {
            completed = true;
            return;
          }
          await writeCaptureState({ [playingPinKey(tabId2)]: pin }, { retryTransient: false });
          completed = true;
        });
      },
      logWriteError("playing pin")
    ).then(() => completed);
  }
  async function reclaimGlobalMediaQuota(currentTabId, currentItems, incomingIds) {
    const snapshot = await chrome.storage.session.get(null);
    const itemsByKey = new Map();
    const tabByKey = new Map();
    const currentKey = keyFor(currentTabId);
    for (const [key, value] of Object.entries(snapshot)) {
      const match = /^media_(\d+)$/.exec(key);
      if (match == null || !Array.isArray(value)) continue;
      const tabId2 = Number(match[1]);
      if (!Number.isSafeInteger(tabId2)) continue;
      itemsByKey.set(key, value);
      tabByKey.set(key, tabId2);
    }
    itemsByKey.set(currentKey, currentItems);
    tabByKey.set(currentKey, currentTabId);
    const candidates = [];
    for (const [key, tabItems] of itemsByKey) {
      const tabId2 = tabByKey.get(key);
      if (tabId2 == null || tabItems.length <= 1) continue;
      const rawRecent = snapshot[recentKey(tabId2)];
      const overrides = {
        ref: snapshot[playingKey(tabId2)] ?? null,
        recent: rawRecent && Array.isArray(rawRecent.tracks) ? rawRecent : null,
        pin: sanitizePlayingMediaPin(snapshot[playingPinKey(tabId2)] ?? null)
      };
      const { ordinary } = await partitionMediaForRetention(tabId2, tabItems, overrides);
      const ordinaryItems = new Set(ordinary);
      const removable = tabItems.filter(
        (item) => ordinaryItems.has(item) && !(tabId2 === currentTabId && incomingIds.has(item.id))
      );
      const alreadyKept = tabItems.length - removable.length;
      removable.sort((a, b) => {
        const aAt = Number.isFinite(a.addedAt) ? a.addedAt : 0;
        const bAt = Number.isFinite(b.addedAt) ? b.addedAt : 0;
        return aAt - bAt;
      });
      const removableCount = alreadyKept > 0 ? removable.length : Math.max(0, removable.length - 1);
      for (const item of removable.slice(0, removableCount)) candidates.push({ key, tabId: tabId2, item });
    }
    candidates.sort((a, b) => {
      const aAt = Number.isFinite(a.item.addedAt) ? a.item.addedAt : 0;
      const bAt = Number.isFinite(b.item.addedAt) ? b.item.addedAt : 0;
      return aAt - bAt;
    });
    const working = new Map();
    for (const [key, tabItems] of itemsByKey) working.set(key, [...tabItems]);
    const changedKeys = new Set([currentKey]);
    let evicted = 0;
    let nextAttemptAt = 1;
    try {
      await chrome.storage.session.set(dataValues({ [currentKey]: currentItems }));
      return { count: currentItems.length, evicted: 0 };
    } catch (err) {
      if (!isStorageQuotaError(err)) throw err;
    }
    for (const candidate of candidates) {
      const tabItems = working.get(candidate.key);
      if (tabItems == null || tabItems.length <= 1) continue;
      const index = tabItems.indexOf(candidate.item);
      if (index < 0) continue;
      tabItems.splice(index, 1);
      changedKeys.add(candidate.key);
      evicted++;
      const isLast = candidate === candidates[candidates.length - 1];
      if (evicted < nextAttemptAt && !isLast) continue;
      const values = {};
      for (const key of changedKeys) values[key] = working.get(key) ?? [];
      try {
        await chrome.storage.session.set(dataValues(values));
        return { count: working.get(currentKey)?.length ?? 0, evicted };
      } catch (err) {
        if (!isStorageQuotaError(err)) throw err;
        nextAttemptAt *= 2;
      }
    }
    throw quotaErrorForGlobalReclaim();
  }
  function quotaErrorForGlobalReclaim() {
    const error = new Error("storage.session quota exhausted with no safe media rows to reclaim");
    error.name = "QuotaExceededError";
    return error;
  }
  function addMedia(tabId2, items) {
    let count = 0;
    let failure;
    return enqueueCaptureState(
      tabId2,
      async () => {
        await withMediaGlobalLock(async () => {
          const key = keyFor(tabId2);
          const stored = await readKey(key, []);
          const [merged, changed] = mergeMedia(stored, items);
          if (changed && merged.length > maxItemsCache) {
            const { ordinary, reserved } = await partitionMediaForRetention(tabId2, merged);
            merged.splice(0, merged.length, ...ordinary, ...reserved);
            const hysteresis = stored.length >= maxItemsCache ? Math.min(MAX_ITEMS_HYSTERESIS, Math.floor(maxItemsCache / 10)) : 0;
            const target = maxItemsCache - hysteresis;
            const evict = Math.min(merged.length - target, ordinary.length);
            if (evict > 0) {
              diagBump("storageMaxItemsEvicted", evict);
              merged.splice(0, evict);
            }
          }
          count = stored.length;
          if (!changed) return;
          try {
            await chrome.storage.session.set(dataValues({ [key]: merged }));
            count = merged.length;
          } catch (err) {
            if (!isStorageQuotaError(err)) {
              await chrome.storage.session.set(dataValues({ [key]: merged }));
              count = merged.length;
              return;
            }
            const incomingIds = new Set(items.map((item) => item.id));
            const recovered = await withRetentionSnapshotLock(
              () => reclaimGlobalMediaQuota(tabId2, merged, incomingIds)
            );
            count = recovered.count;
            diagBump("storageQuotaEvicted", recovered.evicted);
          }
        });
      },
      (err) => {
        failure = err;
        console.error("[FaceScrap] storage write failed", err);
      }
    ).then(() => {
      if (failure !== void 0) throw failure;
      return count;
    });
  }
  var isServiceWorkerContext = typeof document === "undefined";
  async function getMedia(tabId2) {
    const stored = await readKey(keyFor(tabId2), []);
    const [normalized, changed] = mergeMedia(stored, []);
    if (changed && isServiceWorkerContext) {
      void addMedia(tabId2, []).catch((error) => console.error("[FaceScrap] media id migration failed", error));
    }
    return normalized;
  }
  var BIND_VERSION = 1;
  var BIND_MAX_ENTRIES = 300;
  var BIND_MAX_BYTES = 96 * 1024;
  var BIND_TEXT_MAX = 8 * 1024;
  var bindKey = (tabId2) => `bind_${tabId2}`;
  function sanitizeBindEntries(raw, provisionalMarks = false) {
    if (!Array.isArray(raw)) return [];
    const deduped = new Map();
    for (const entry of raw) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [key, value] = entry;
      if (typeof key !== "string" || typeof value !== "string" || key.length === 0 || value.length === 0 || key.length > BIND_TEXT_MAX || value.length > BIND_TEXT_MAX || provisionalMarks && isProvisionalStoryMark(key)) {
        continue;
      }
      if (deduped.has(key)) deduped.delete(key);
      deduped.set(key, value);
    }
    return [...deduped.entries()].slice(-BIND_MAX_ENTRIES);
  }
  function bindBytes(state) {
    return new TextEncoder().encode(JSON.stringify(state)).byteLength;
  }
  function sanitizeBindState(raw) {
    if (raw == null || typeof raw !== "object") return null;
    const candidate = raw;
    const state = {
      coverBind: sanitizeBindEntries(candidate.coverBind),
      groupCover: sanitizeBindEntries(candidate.groupCover),
      markBind: sanitizeBindEntries(candidate.markBind, true)
    };
    while (bindBytes(state) > BIND_MAX_BYTES) {
      if (state.groupCover.length > 0) state.groupCover.shift();
      else if (state.coverBind.length > 0) state.coverBind.shift();
      else if (state.markBind.length > 0) state.markBind.shift();
      else return null;
    }
    return state;
  }
  function isCounter(value) {
    return Number.isSafeInteger(value) && value >= 0;
  }
  var EMPTY_BIND_RECORD = { version: BIND_VERSION, generation: 0, revision: 0, state: null };
  function parseBindRecord(raw) {
    if (raw == null || typeof raw !== "object") return EMPTY_BIND_RECORD;
    const record = raw;
    if (record.version === BIND_VERSION && isCounter(record.generation) && isCounter(record.revision)) {
      const state = record.state === null ? null : sanitizeBindState(record.state);
      if (record.state === null || state != null) {
        return { version: BIND_VERSION, generation: record.generation, revision: record.revision, state };
      }
    }
    const legacy = sanitizeBindState(raw);
    return legacy != null ? { version: BIND_VERSION, generation: 0, revision: 0, state: legacy } : EMPTY_BIND_RECORD;
  }
  async function readBindRecord(tabId2) {
    return parseBindRecord(await readKey(bindKey(tabId2), null));
  }
  function sameBindState(left, right) {
    return left != null && JSON.stringify(left) === JSON.stringify(right);
  }
  function persistBindings(tabId2, request) {
    const state = sanitizeBindState(request.state);
    if (!isCounter(request.generation) || !isCounter(request.baseRevision) || state == null) {
      return Promise.reject(new TypeError("Invalid binding persistence request."));
    }
    let result;
    let failure;
    return enqueueCaptureState(
      tabId2,
      async () => {
        const current = await readBindRecord(tabId2);
        if (current.generation !== request.generation) {
          result = { ok: false, conflict: true, record: current };
          return;
        }
        if (current.revision === request.baseRevision + 1 && sameBindState(current.state, state)) {
          result = { ok: true, generation: current.generation, revision: current.revision };
          return;
        }
        if (current.revision !== request.baseRevision) {
          result = { ok: false, conflict: true, record: current };
          return;
        }
        const next = {
          version: BIND_VERSION,
          generation: current.generation,
          revision: current.revision + 1,
          state
        };
        await writeCaptureState({ [bindKey(tabId2)]: next });
        result = { ok: true, generation: next.generation, revision: next.revision };
      },
      (error) => {
        failure = error;
      }
    ).then(() => {
      if (failure !== void 0) throw failure;
      return result;
    });
  }
  function getBindRecord(tabId2) {
    return readBindRecord(tabId2);
  }
  var CAPS_KEY = "caps";
  async function getCaps() {
    return readKey(CAPS_KEY, null);
  }

  // src/shared/now-playing.ts
  var PLAYING_GRACE_MS = 5 * 60 * 1e3;
  var TRACK_MATCH_WINDOW_MS = 12e4;
  var STREAM_SEED_MS = 3e4;
  var PLAYING_TAKEOVER_MS = 10 * 1e3;
  var FETCH_FRESH_MS = 12 * 1e3;
  var SLIDE_DETECTION_SKEW_MS = 1200;
  var POST_SLIDE_STREAM_MIN_TRACKS = 3;
  var POST_SLIDE_STREAM_MIN_SPAN_MS = 500;
  function atOrAfterDetectedSlide(trackAt, slideAt) {
    return trackAt >= slideAt - SLIDE_DETECTION_SKEW_MS;
  }
  function anchoredToSlide(trackAt, slideAt) {
    return atOrAfterDetectedSlide(trackAt, slideAt) && trackAt - slideAt < FETCH_FRESH_MS;
  }
  function anchoredAfterSlide(trackAt, slideAt) {
    return trackAt >= slideAt && trackAt - slideAt < FETCH_FRESH_MS;
  }
  var lastLive = new Map();
  var emptiedUnder = new Map();
  var coverBind = new Map();
  var groupCover = new Map();
  var markBind = new Map();
  var BIND_MAX = 300;
  var bindDisagree = new Map();
  var confirmedPinWrites = new Map();
  var PIN_ACK_TIMEOUT_MS = 5e3;
  var BIND_DISAGREE_STREAK = 2;
  var CAPTURE_WAIT_MS = 4e3;
  function remember(map, key, value) {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    if (map.size > BIND_MAX) map.delete(map.keys().next().value);
  }
  function getGroupCover(tid, groupKey) {
    return groupCover.get(`${tid}:${groupKey}`);
  }
  async function persistPlayingPin(tid, identity, groups, playingAt) {
    const orderedGroups = [...groups].sort();
    const signature = `${identity}|${playingAt}|${orderedGroups.join(",")}`;
    if (confirmedPinWrites.get(tid) === signature) return;
    const message = {
      type: "FACESCRAP_PIN_PLAYING_MEDIA",
      tabId: tid,
      identity,
      groups: orderedGroups,
      playingAt
    };
    if (typeof chrome.runtime?.sendMessage === "function") {
      try {
        const response = await withTimeout(
          chrome.runtime.sendMessage(message),
          PIN_ACK_TIMEOUT_MS,
          "Playing pin acknowledgement timed out."
        );
        if (response?.ok === true) {
          confirmedPinWrites.set(tid, signature);
        }
      } catch {
      }
      return;
    }
    if (await setPlayingMediaPin(tid, identity, orderedGroups, playingAt)) {
      confirmedPinWrites.set(tid, signature);
    }
  }
  var BIND_ACK_TIMEOUT_MS = 5e3;
  var BIND_RETRY_MIN_MS = 250;
  var BIND_RETRY_MAX_MS = 8e3;
  var bindingOutbox = new Map();
  function ensureBindingOutbox(tid) {
    let outbox = bindingOutbox.get(tid);
    if (outbox == null) {
      outbox = { generation: 0, revision: 0, dirty: false, retry: 0, epoch: 0 };
      bindingOutbox.set(tid, outbox);
    }
    return outbox;
  }
  function scheduleBindFlush(tid) {
    const outbox = ensureBindingOutbox(tid);
    outbox.dirty = true;
    if (outbox.timer !== void 0 || outbox.inFlight != null) return;
    outbox.timer = setTimeout(() => {
      outbox.timer = void 0;
      void pumpBindings(tid);
    }, 1e3);
  }
  function flushBindingsNow() {
    for (const [tid, outbox] of bindingOutbox) {
      if (outbox.timer !== void 0) {
        clearTimeout(outbox.timer);
        outbox.timer = void 0;
      }
      if (outbox.dirty) void pumpBindings(tid);
    }
  }
  function bindingState(tid) {
    const prefix = `${tid}:`;
    const strip = (m) => [...m.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]);
    return sanitizeBindState({
      coverBind: strip(coverBind),
      groupCover: strip(groupCover),
      markBind: strip(markBind)
    });
  }
  function sameBindingState(left, right) {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  function dropBindingMemory(tid) {
    const prefix = `${tid}:`;
    for (const m of [coverBind, groupCover, markBind, bindDisagree]) {
      for (const key of [...m.keys()]) if (key.startsWith(prefix)) m.delete(key);
    }
  }
  function restoreBindingState(tid, state) {
    if (state == null) return;
    const prefix = `${tid}:`;
    for (const [key, value] of state.coverBind) remember(coverBind, prefix + key, value);
    for (const [key, value] of state.groupCover) remember(groupCover, prefix + key, value);
    for (const [key, value] of state.markBind) {
      if (!isProvisionalStoryMark(key)) remember(markBind, prefix + key, value);
    }
  }
  function retryBindings(tid, outbox) {
    if (bindingOutbox.get(tid) !== outbox || !outbox.dirty || outbox.timer !== void 0) return;
    const delay = exponentialBackoffMs(outbox.retry++, BIND_RETRY_MIN_MS, BIND_RETRY_MAX_MS);
    outbox.timer = setTimeout(() => {
      outbox.timer = void 0;
      void pumpBindings(tid);
    }, delay);
  }
  async function deliverBindings(tid, snapshot) {
    const message = {
      type: "FACESCRAP_PERSIST_BINDINGS",
      tabId: tid,
      generation: snapshot.generation,
      baseRevision: snapshot.baseRevision,
      state: snapshot.state
    };
    if (typeof chrome.runtime?.sendMessage === "function") {
      return await withTimeout(
        chrome.runtime.sendMessage(message),
        BIND_ACK_TIMEOUT_MS,
        "Binding acknowledgement timed out."
      );
    }
    const result = await persistBindings(tid, message);
    return result.ok ? result : { ok: false, retryable: true, error: "Binding revision conflict.", conflict: result.record };
  }
  async function pumpBindings(tid) {
    const outbox = bindingOutbox.get(tid);
    if (outbox == null || !outbox.dirty || outbox.inFlight != null) return;
    const snapshot = {
      state: bindingState(tid),
      generation: outbox.generation,
      baseRevision: outbox.revision,
      epoch: outbox.epoch
    };
    outbox.inFlight = snapshot;
    let ack;
    try {
      ack = await deliverBindings(tid, snapshot);
    } catch {
    }
    if (bindingOutbox.get(tid) !== outbox || outbox.inFlight !== snapshot || outbox.epoch !== snapshot.epoch) return;
    outbox.inFlight = void 0;
    if (ack?.ok === true) {
      outbox.generation = ack.generation;
      outbox.revision = ack.revision;
      outbox.retry = 0;
      outbox.dirty = !sameBindingState(bindingState(tid), snapshot.state);
      if (outbox.dirty) retryBindings(tid, outbox);
      return;
    }
    if (ack?.conflict != null) {
      const current = ack.conflict;
      if (current.generation !== snapshot.generation) {
        dropBindingMemory(tid);
        outbox.generation = current.generation;
        outbox.revision = current.revision;
        outbox.dirty = false;
        outbox.retry = 0;
        return;
      }
      const local = bindingState(tid);
      dropBindingMemory(tid);
      restoreBindingState(tid, current.state);
      restoreBindingState(tid, local);
      outbox.revision = current.revision;
    }
    retryBindings(tid, outbox);
  }
  async function loadBindings(tid) {
    const existing = ensureBindingOutbox(tid);
    const epoch = existing.epoch;
    const record = await getBindRecord(tid);
    const current = bindingOutbox.get(tid);
    if (current == null || current.epoch !== epoch || current.dirty || current.inFlight != null) return;
    dropBindingMemory(tid);
    restoreBindingState(tid, record.state);
    const outbox = ensureBindingOutbox(tid);
    outbox.generation = record.generation;
    outbox.revision = record.revision;
    outbox.dirty = false;
    outbox.retry = 0;
  }
  function purgeTabBindings(tid) {
    dropBindingMemory(tid);
    lastLive.delete(tid);
    emptiedUnder.delete(tid);
    confirmedPinWrites.delete(tid);
    const outbox = ensureBindingOutbox(tid);
    if (outbox?.timer !== void 0) clearTimeout(outbox.timer);
    outbox.epoch++;
    outbox.timer = void 0;
    outbox.inFlight = void 0;
    outbox.dirty = false;
    outbox.retry = 0;
    outbox.generation = 0;
    outbox.revision = 0;
  }
  var NO_KEYS = { keys: [], audioKeys: [], audioMid: null };
  var ITEM_KEYS_CACHE_MAX = DEFAULT_SETTINGS.maxItems * 2;
  var itemKeysCache = new Map();
  function keysOf(tid, i) {
    const cacheKey = `${tid}:${i.id}`;
    const cached = itemKeysCache.get(cacheKey);
    if (cached != null && cached.url === i.url && cached.audioUrl === i.audioUrl) return cached.keys;
    const keys = {
      keys: fbAssetKeys(i.url),
      audioKeys: i.audioUrl != null ? fbAssetKeys(i.audioUrl) : [],
      audioMid: i.audioUrl != null ? mediaId(i.audioUrl) : null
    };
    if (itemKeysCache.has(cacheKey)) itemKeysCache.delete(cacheKey);
    itemKeysCache.set(cacheKey, { url: i.url, audioUrl: i.audioUrl, keys });
    if (itemKeysCache.size > ITEM_KEYS_CACHE_MAX) itemKeysCache.delete(itemKeysCache.keys().next().value);
    return keys;
  }
  function playingEvidence(tid, items, ref, recent, now, coverBind2, markBind2) {
    const active = activeMediaIds(ref?.ids);
    const historicalOwners = historicalAliasOwners(items);
    const tracks = ref?.hasVideo && recent ? recent.tracks.filter(
      (t2) => !playingTimestampIsFutureEpoch(t2.at, now) && now - t2.at < TRACK_MATCH_WINDOW_MS
    ) : [];
    const trackSigs = tracks.map((t2) => ({
      assets: fbAssetKeys(t2.url),
      mid: mediaId(t2.url),
      tk: trackKey(t2.url)
    }));
    const slideAt = ref?.at ?? 0;
    const matchesTrack = (i, k, s) => {
      if (s.assets.length > 0) {
        if (k.keys.some((x) => s.assets.includes(x))) return true;
        if (k.audioKeys.some((x) => s.assets.includes(x))) return true;
      }
      if (i.id === s.mid || k.audioMid != null && k.audioMid === s.mid) return true;
      if (i.trackIds != null && i.trackIds.includes(s.tk)) return true;
      return false;
    };
    const urlVid = ref?.vid != null ? `vid:${ref.vid}` : void 0;
    const storyDomId = storyDomIdFromMark(ref?.mark);
    const domMatchFresh = (i, k) => {
      if (matchesActiveMediaId(i, active, historicalOwners)) return true;
      if (i.thumbUrl != null && active.has(mediaId(i.thumbUrl))) return true;
      if (storyDomId != null && i.kind === "video" && i.storyIds?.includes(storyDomId) === true) return true;
      if (urlVid != null && i.kind === "video") {
        if (k.keys.includes(urlVid)) return true;
        if (k.audioKeys.includes(urlVid)) return true;
      }
      return false;
    };
    const coverBindMatch = (g) => {
      for (const id of active) {
        if (coverBind2.get(`${tid}:${id}`) === g) return true;
      }
      return false;
    };
    const domMatch = (i, g, k) => domMatchFresh(i, k) || coverBindMatch(g);
    const domLive = new Set();
    const fetchScore = new Map();
    const fetchNewest = new Map();
    const fetchClosestToSlide = new Map();
    const fetchOldestNear = new Map();
    const fetchOldestSince = new Map();
    const fetchSustainedAt = new Map();
    const freshGroups = new Set();
    const bindGroups = new Set();
    const trackMatched = new Array(trackSigs.length).fill(false);
    for (const i of items) {
      if (i.kind !== "video") continue;
      const k = keysOf(tid, i);
      const g = k.keys[0] ?? i.id;
      if (domMatchFresh(i, k)) {
        domLive.add(g);
        freshGroups.add(g);
        continue;
      }
      if (coverBindMatch(g)) {
        domLive.add(g);
        bindGroups.add(g);
        continue;
      }
      let score = 0;
      let newest = 0;
      let closestToSlide = Infinity;
      let oldestNear = Infinity;
      let oldestSince = Infinity;
      const postTimes = [];
      for (let ti = 0; ti < trackSigs.length; ti++) {
        if (matchesTrack(i, k, trackSigs[ti])) {
          trackMatched[ti] = true;
          score++;
          newest = Math.max(newest, tracks[ti].at);
          if (Math.abs(tracks[ti].at - slideAt) < Math.abs(closestToSlide - slideAt)) {
            closestToSlide = tracks[ti].at;
          }
          if (atOrAfterDetectedSlide(tracks[ti].at, slideAt)) {
            oldestNear = Math.min(oldestNear, tracks[ti].at);
          }
          if (tracks[ti].at >= slideAt) {
            oldestSince = Math.min(oldestSince, tracks[ti].at);
            postTimes.push(tracks[ti].at);
          }
        }
      }
      if (score > 0) {
        fetchScore.set(g, Math.max(score, fetchScore.get(g) ?? 0));
        fetchNewest.set(g, Math.max(newest, fetchNewest.get(g) ?? 0));
        const previousClosest = fetchClosestToSlide.get(g) ?? Infinity;
        if (Math.abs(closestToSlide - slideAt) < Math.abs(previousClosest - slideAt)) {
          fetchClosestToSlide.set(g, closestToSlide);
        }
        if (oldestNear !== Infinity) {
          fetchOldestNear.set(g, Math.min(oldestNear, fetchOldestNear.get(g) ?? Infinity));
        }
        if (oldestSince !== Infinity) {
          fetchOldestSince.set(g, Math.min(oldestSince, fetchOldestSince.get(g) ?? Infinity));
          postTimes.sort((a, b) => a - b);
          const sustainedAt = postTimes.find(
            (at, index) => index + 1 >= POST_SLIDE_STREAM_MIN_TRACKS && at - oldestSince >= POST_SLIDE_STREAM_MIN_SPAN_MS
          );
          if (sustainedAt != null && anchoredAfterSlide(oldestSince, slideAt) && oldestSince - slideAt <= SLIDE_DETECTION_SKEW_MS) {
            fetchSustainedAt.set(g, Math.min(sustainedAt, fetchSustainedAt.get(g) ?? Infinity));
          }
        }
      }
    }
    const hasSustainedAfterBoundary = (g) => {
      const newest = fetchNewest.get(g) ?? -Infinity;
      return fetchSustainedAt.has(g) && now - newest < FETCH_FRESH_MS;
    };
    const hasSlideStreamEvidence = (g) => {
      const near = fetchOldestNear.get(g) ?? Infinity;
      const newest = fetchNewest.get(g) ?? -Infinity;
      const crossedBoundary = near < slideAt && anchoredToSlide(near, slideAt) && newest >= slideAt && now - newest < FETCH_FRESH_MS;
      return crossedBoundary || hasSustainedAfterBoundary(g);
    };
    const fullMark = ref?.mark;
    if (ref?.hasVideo === true && fullMark != null && !isProvisionalStoryMark(fullMark)) {
      const mg = markBind2.get(`${tid}:${fullMark}`);
      if (mg != null) domLive.add(mg);
    }
    const storyPortion = durableStoryCardKey(ref?.mark);
    const boundGroup = ref?.hasVideo === true && storyPortion != null ? markBind2.get(`${tid}:${storyPortion}`) : void 0;
    if (boundGroup != null) {
      const otherStreamingFresh = [...fetchNewest].some(
        ([g, at]) => g !== boundGroup && hasSlideStreamEvidence(g) && now - at < FETCH_FRESH_MS
      );
      if (!otherStreamingFresh) domLive.add(boundGroup);
    }
    let firstUnmatchedTrackAt = Infinity;
    for (let ti = 0; ti < tracks.length; ti++) {
      const track = tracks[ti];
      if (!trackMatched[ti] && atOrAfterDetectedSlide(track.at, slideAt) && now - track.at < FETCH_FRESH_MS) {
        firstUnmatchedTrackAt = Math.min(firstUnmatchedTrackAt, track.at);
      }
    }
    const captureWait = now - slideAt < CAPTURE_WAIT_MS && firstUnmatchedTrackAt !== Infinity;
    const ranked = [...fetchScore.entries()].sort(
      (a, b) => (fetchNewest.get(b[0]) ?? 0) - (fetchNewest.get(a[0]) ?? 0) || b[1] - a[1]
    );
    const bestFetch = ranked[0]?.[0];
    const activeSig = playingIdentity(ref);
    const blind = active.size === 0 && (ref?.mark ?? "") === "";
    const relayable = (g) => {
      const newest = fetchNewest.get(g) ?? -Infinity;
      return hasSlideStreamEvidence(g) || blind && now - newest < FETCH_FRESH_MS;
    };
    return {
      active,
      slideAt,
      domMatch,
      domLive,
      fetchNewest,
      fetchClosestToSlide,
      fetchOldestNear,
      fetchOldestSince,
      fetchSustainedAt,
      freshGroups,
      bindGroups,
      hasSlideStreamEvidence,
      storyPortion,
      firstUnmatchedTrackAt,
      captureWait,
      ranked,
      bestFetch,
      activeSig,
      blind,
      relayable
    };
  }
  async function selectPlaying(tid, items) {
    const [ref, recent] = await Promise.all([getPlaying(tid), getRecent(tid)]);
    const now = Date.now();
    if (playingTimestampIsFutureEpoch(lastLive.get(tid)?.at ?? 0, now)) lastLive.delete(tid);
    const {
      active,
      slideAt,
      domMatch,
      domLive,
      fetchNewest,
      fetchClosestToSlide,
      fetchOldestNear,
      fetchOldestSince,
      fetchSustainedAt,
      freshGroups,
      bindGroups,
      hasSlideStreamEvidence,
      storyPortion,
      firstUnmatchedTrackAt,
      captureWait,
      ranked,
      bestFetch,
      activeSig,
      blind,
      relayable
    } = playingEvidence(tid, items, ref, recent, now, coverBind, markBind);
    for (const g of bindGroups) {
      const disagreeKey = `${tid}:${g}`;
      if (freshGroups.has(g)) {
        bindDisagree.delete(disagreeKey);
        continue;
      }
      const contradicted = [...fetchOldestNear.keys()].filter((other) => other !== g && relayable(other)).map((group) => ({ group, newest: fetchNewest.get(group) ?? -Infinity })).filter(({ newest }) => now - newest < FETCH_FRESH_MS).sort((a, b) => b.newest - a.newest)[0];
      if (contradicted == null) {
        bindDisagree.delete(disagreeKey);
        continue;
      }
      const previousDisagreement = bindDisagree.get(disagreeKey);
      if (previousDisagreement?.activeSig === activeSig && previousDisagreement?.group === contradicted.group && contradicted.newest <= previousDisagreement.newest) {
        continue;
      }
      const streak = previousDisagreement?.activeSig === activeSig && previousDisagreement.group === contradicted.group ? previousDisagreement.streak + 1 : 1;
      if (streak < BIND_DISAGREE_STREAK) {
        bindDisagree.set(disagreeKey, { activeSig, ...contradicted, streak });
        continue;
      }
      domLive.delete(g);
      for (const id of active) {
        if (coverBind.get(`${tid}:${id}`) === g) coverBind.delete(`${tid}:${id}`);
      }
      bindDisagree.delete(disagreeKey);
      scheduleBindFlush(tid);
      if (lastLive.get(tid)?.keys.has(g) === true) lastLive.delete(tid);
    }
    const prev = lastLive.get(tid);
    let bestOther;
    if (prev != null) {
      const others = ranked.filter(([g]) => !prev.keys.has(g) && relayable(g));
      if (!blind && others.length > 1) {
        others.sort(
          (a, b) => Math.abs((fetchClosestToSlide.get(a[0]) ?? Infinity) - slideAt) - Math.abs((fetchClosestToSlide.get(b[0]) ?? Infinity) - slideAt) || b[1] - a[1]
        );
      }
      bestOther = others[0]?.[0];
    }
    const bestOtherProvenBeforeCapture = bestOther != null && (fetchSustainedAt.get(bestOther) ?? Infinity) < firstUnmatchedTrackAt;
    const prevNewest = prev != null ? Math.max(0, ...[...prev.keys].map((k) => fetchNewest.get(k) ?? 0)) : 0;
    const prevStreaming = prev != null && now - prevNewest < FETCH_FRESH_MS;
    let pinWrite;
    const endorse = (keys, domGrade = false) => {
      lastLive.set(tid, { keys, at: now, seenActive: activeSig });
      emptiedUnder.delete(tid);
      const retentionIdentity = playingRetentionIdentity(ref);
      const strongForRetention = domGrade || [...keys].every((group) => hasSlideStreamEvidence(group));
      if (retentionIdentity != null && strongForRetention && ref != null) {
        pinWrite = persistPlayingPin(tid, retentionIdentity, keys, ref.at);
      }
      if (keys.size !== 1 || ref?.hasVideo !== true) return;
      const g = keys.values().next().value;
      const durableAnchor = anchoredAfterSlide(fetchOldestSince.get(g) ?? Infinity, slideAt);
      if (!domGrade && !durableAnchor) return;
      for (const id of active) remember(coverBind, `${tid}:${id}`, g);
      if (ref.mark != null && !isProvisionalStoryMark(ref.mark)) {
        const sp = durableStoryMarkPortion(ref.mark);
        const spKey = durableStoryCardKey(ref.mark);
        if (durableAnchor) remember(markBind, `${tid}:${ref.mark}`, g);
        if (sp != null && (durableAnchor || domGrade && freshGroups.has(g))) {
          remember(markBind, `${tid}:${sp}`, g);
          if (spKey != null) remember(markBind, `${tid}:${spKey}`, g);
        }
      }
      const cover = ref.coverUrls?.[0];
      if (cover != null) remember(groupCover, `${tid}:${g}`, cover);
      scheduleBindFlush(tid);
    };
    if (domLive.size > 0) {
      endorse(domLive, true);
    } else if (prev == null) {
      if (bestFetch != null) {
        let seed = bestFetch;
        if (ranked.length > 1) {
          seed = ranked.reduce(
            (a, b) => Math.abs((fetchClosestToSlide.get(b[0]) ?? Infinity) - slideAt) < Math.abs((fetchClosestToSlide.get(a[0]) ?? Infinity) - slideAt) ? b : a
          )[0];
        }
        const refusedHere = emptiedUnder.get(tid) === activeSig;
        const freshNow = (g) => now - (fetchNewest.get(g) ?? 0) < FETCH_FRESH_MS;
        const onlyFreshStreaming = freshNow(seed) && ranked.every(([g]) => g === seed || !freshNow(g));
        const freshlyDetectedNonBlind = !blind && now - slideAt < FETCH_FRESH_MS;
        const seedAllowed = relayable(seed) || !freshlyDetectedNonBlind && (!refusedHere || onlyFreshStreaming);
        if (now - (fetchNewest.get(seed) ?? 0) < STREAM_SEED_MS && seedAllowed) {
          endorse(new Set([seed]));
        } else if (freshlyDetectedNonBlind && !relayable(seed)) {
          emptiedUnder.set(tid, activeSig);
        }
      }
    } else if (bestOther != null && (!captureWait || bestOtherProvenBeforeCapture) && (activeSig !== prev.seenActive || blind && now - prev.at > PLAYING_TAKEOVER_MS)) {
      endorse(new Set([bestOther]));
    } else if (activeSig !== prev.seenActive && ref?.hasVideo === true && bestOther == null && !captureWait && now - slideAt > 1500) {
      lastLive.delete(tid);
      emptiedUnder.set(tid, activeSig);
    } else if (prevStreaming) {
      prev.at = now;
    } else if (ref?.hasVideo === true && storyPortion != null && activeSig === prev.seenActive) {
      prev.at = now;
    } else if (ref != null && !ref.hasVideo && (active.size > 0 || storyPortion != null || activeSig !== prev.seenActive)) {
      lastLive.delete(tid);
    }
    const sticky = lastLive.get(tid);
    const stickyKeys = sticky != null && now - sticky.at <= PLAYING_GRACE_MS ? sticky.keys : void 0;
    if (sticky != null && stickyKeys == null) lastLive.delete(tid);
    const selected2 = items.filter((i) => {
      const g = videoGroupKey(i);
      if (i.kind !== "video") return domMatch(i, g, NO_KEYS);
      return domLive.has(g) || stickyKeys != null && stickyKeys.has(g);
    });
    if (pinWrite != null) await pinWrite;
    return selected2;
  }

  // src/sidepanel/play-position.ts
  function createPlayPositionBatcher(requestFrame, flush) {
    let framePending = false;
    let globalPass = false;
    const pendingTargets = new Set();
    return {
      schedule(target) {
        if (target === void 0) {
          globalPass = true;
          pendingTargets.clear();
        } else if (!globalPass) {
          pendingTargets.add(target);
        }
        if (framePending) return;
        framePending = true;
        requestFrame(() => {
          framePending = false;
          const targets = globalPass ? null : [...pendingTargets];
          globalPass = false;
          pendingTargets.clear();
          flush(targets);
        });
      }
    };
  }
  function positive(value) {
    return value != null && Number.isFinite(value) && value > 0;
  }
  function computePlayCenterY(input) {
    const { frameWidth, frameHeight, mediaWidth, mediaHeight, fit, badgeSize, clearance, unobscuredBottom } = input;
    if (!positive(frameWidth) || !positive(frameHeight) || !positive(badgeSize) || clearance < 0) return null;
    let mediaTop = 0;
    let mediaBottom = frameHeight;
    if (fit === "contain" && positive(mediaWidth) && positive(mediaHeight)) {
      const scale = Math.min(frameWidth / mediaWidth, frameHeight / mediaHeight);
      const renderedHeight = mediaHeight * scale;
      mediaTop = (frameHeight - renderedHeight) / 2;
      mediaBottom = mediaTop + renderedHeight;
    }
    const bottomLimit = unobscuredBottom != null && Number.isFinite(unobscuredBottom) ? Math.max(0, Math.min(frameHeight, unobscuredBottom)) : frameHeight;
    const visibleTop = Math.max(0, mediaTop);
    const visibleBottom = Math.min(frameHeight, mediaBottom, bottomLimit);
    const radius = badgeSize / 2;
    if (visibleBottom - visibleTop < badgeSize + clearance * 2) return null;
    const center = (visibleTop + visibleBottom) / 2;
    return Math.max(visibleTop + radius + clearance, Math.min(visibleBottom - radius - clearance, center));
  }

  // src/sidepanel/media-play.ts
  var PORTRAIT_COVER_MAX_ASPECT = 0.7;
  var PREVIEW_PLAY_SIZE = 56;
  var CARD_PLAY_SIZE = 38;
  var PLAY_CLEARANCE = 12;
  function describeMediaPlay(container) {
    if (!container.isConnected) return null;
    const isPreview = container.id === "now-preview";
    if (!isPreview && !container.matches(".tile-thumb.is-video")) return null;
    return {
      container,
      image: container.querySelector(":scope > img:not(.thumb-bg)"),
      obstruction: isPreview ? document.getElementById("now-foot") : container.closest(".tile")?.querySelector(".tile-caption") ?? null,
      badgeSize: isPreview ? PREVIEW_PLAY_SIZE : CARD_PLAY_SIZE
    };
  }
  function measurePlayCenterY({ container, image, obstruction, badgeSize }) {
    const frame = container.getBoundingClientRect();
    const obstructionRect = obstruction?.getBoundingClientRect();
    return computePlayCenterY({
      frameWidth: frame.width,
      frameHeight: frame.height,
      mediaWidth: image?.naturalWidth,
      mediaHeight: image?.naturalHeight,
      fit: image == null || image.classList.contains("media-fit-cover") ? "cover" : "contain",
      unobscuredBottom: obstructionRect != null && obstructionRect.height > 0 ? obstructionRect.top - frame.top : void 0,
      badgeSize,
      clearance: PLAY_CLEARANCE
    });
  }
  function updatePlayPositions(requested) {
    const containers = requested ?? [
      document.getElementById("now-preview"),
      ...document.querySelectorAll(".tile-thumb.is-video")
    ].filter((element) => element instanceof HTMLElement);
    const measured = containers.map(describeMediaPlay).filter((target) => target != null).map((target) => [target.container, measurePlayCenterY(target)]);
    for (const [container, centerY] of measured) {
      container.classList.toggle("play-obstructed", centerY == null);
      if (centerY == null) container.style.removeProperty("--play-y");
      else container.style.setProperty("--play-y", `${centerY.toFixed(2)}px`);
    }
  }
  var playPositionBatcher = createPlayPositionBatcher(
    (callback) => window.requestAnimationFrame(callback),
    updatePlayPositions
  );
  function schedulePlayPositions(container) {
    playPositionBatcher.schedule(container);
  }
  function setupPlayPositioning() {
    const observer = new ResizeObserver(() => schedulePlayPositions());
    for (const element of [
      document.getElementById("now-preview"),
      // The control stack under the media: it is what decides how much height the frame
      // gets, so its own resize moves the glyph.
      document.getElementById("now-quality"),
      document.getElementById("list")
    ]) {
      if (element instanceof Element) observer.observe(element);
    }
    window.addEventListener("resize", () => schedulePlayPositions());
    void document.fonts.ready.then(() => schedulePlayPositions());
    schedulePlayPositions();
  }
  function applyMediaFit(image, container) {
    if (image.naturalWidth <= 0 || image.naturalHeight <= 0) return;
    const aspect = image.naturalWidth / image.naturalHeight;
    image.classList.toggle("media-fit-cover", aspect <= PORTRAIT_COVER_MAX_ASPECT);
    schedulePlayPositions(container);
  }
  function buildThumbPair(url, container, options = {}) {
    const bg = document.createElement("img");
    bg.className = "thumb-bg";
    bg.alt = "";
    if (options.lazy) bg.loading = "lazy";
    bg.addEventListener("error", () => bg.remove());
    const img = document.createElement("img");
    img.alt = "";
    if (options.lazy) img.loading = "lazy";
    img.addEventListener("load", () => {
      applyMediaFit(img, container);
      options.onLoad?.(img);
    });
    img.addEventListener("error", () => {
      img.remove();
      bg.remove();
      options.onError?.();
    });
    bg.src = url;
    img.src = url;
    return { bg, img };
  }

  // src/sidepanel/tab-state.ts
  var tabKey = (tid, id) => `${tid ?? -1}:${id}`;
  var cardBusy = new Set();
  var failReason = new Map();
  var qualityChoice = new Map();
  var tabResetGen = new Map();
  var resetGen = (tid) => tid === void 0 ? 0 : tabResetGen.get(tid) ?? 0;
  function pruneTabState(tid) {
    tabResetGen.set(tid, (tabResetGen.get(tid) ?? 0) + 1);
    const prefix = `${tid}:`;
    for (const k of [...failReason.keys()]) if (k.startsWith(prefix)) failReason.delete(k);
    for (const k of [...qualityChoice.keys()]) if (k.startsWith(prefix)) qualityChoice.delete(k);
  }

  // src/sidepanel/format.ts
  var SOURCE_KEY = {
    reel: "sourceReel",
    story: "sourceStory",
    highlight: "sourceHighlight",
    video: "sourceVideo",
    page: "sourcePage"
  };
  function presentationKey(kind, source) {
    return kind === "image" && source === "video" ? "kindImage" : SOURCE_KEY[source];
  }
  var KIND_ICON = {
    video: "icons/nav-now.svg",
    image: "icons/nav-library.svg",
    audio: "icons/nav-saved.svg"
  };
  var COMPOSE_KEY = {
    video: "composeVideo",
    image: "composeImage",
    audio: "composeAudio"
  };
  function tn(one, many, n) {
    return fmt(n === 1 ? one : many, { n });
  }
  function composeLine(kinds) {
    const present = new Set(kinds);
    return ["video", "image", "audio"].filter((k) => present.has(k)).map((k) => t(COMPOSE_KEY[k])).join(" + ");
  }
  function estimatedBytes(item, durationSec) {
    if (durationSec == null || durationSec <= 0) return 0;
    const bytes = bitrate(item.url) / 8 * durationSec;
    return Number.isFinite(bytes) && bytes >= 65536 ? bytes : 0;
  }
  function formatBytes(bytes, exact = false) {
    if (bytes <= 0) return "";
    const KB = 1024;
    const MB = 1048576;
    const GB = 1073741824;
    const num = (value2, decimals2) => new Intl.NumberFormat(getLang(), {
      minimumFractionDigits: decimals2,
      maximumFractionDigits: decimals2
    }).format(value2);
    const [value, decimals, unit] = bytes >= GB ? [bytes / GB, exact ? 2 : 1, "GB"] : bytes >= MB ? [bytes / MB, exact ? 1 : 0, "MB"] : [bytes / KB, 0, "KB"];
    return `${exact ? "" : "~"}${num(value, decimals)} ${unit}`;
  }
  function formatDuration(sec) {
    const s = Math.round(sec);
    const pad = (n) => String(n).padStart(2, "0");
    const h = Math.floor(s / 3600);
    const m = Math.floor(s % 3600 / 60);
    return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
  }
  function byId(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing #${id}`);
    return el;
  }
  function appendTag(meta, text, cls, title) {
    const s = document.createElement("span");
    s.className = cls ? `tag ${cls}` : "tag";
    s.textContent = text;
    if (title) s.title = title;
    meta.append(" \xB7 ", s);
  }
  function pressOnly(nav, active) {
    nav.querySelectorAll("[aria-pressed]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b === active));
    });
  }

  // src/shared/download-settlement.ts
  async function waitForDownloadJob(send, response, isActive = () => true, onProgress) {
    if (!response?.jobId) return response;
    let transportFailures = 0;
    while (isActive()) {
      let status;
      try {
        status = await send({ type: "FACESCRAP_DOWNLOAD_JOB_STATUS", jobId: response.jobId });
        if (!status) throw new Error("The download status is unavailable.");
        transportFailures = 0;
      } catch (error) {
        if (++transportFailures >= 3) throw error;
      }
      if (status && !status.pending) return status;
      if (status?.progress) onProgress?.(status.progress);
      await new Promise((resolve) => setTimeout(resolve, 1e3));
    }
  }

  // src/shared/messages.ts

  // src/sidepanel/download.ts
  var pendingDashJobKey = null;
  async function startDashDownload(tid, item, receipt, settings2, forceSaveAs) {
    const audioUrl = item.audioUrl;
    if (audioUrl == null) return t("errNoAudioTrack");
    const filename = downloadFilename(item, settings2);
    const saveAs = forceSaveAs || settings2.defaultQuality === "ask";
    const key = crypto.randomUUID();
    const send = (message) => chrome.runtime.sendMessage(message);
    try {
      pendingDashJobKey = key;
      const accepted = await send({
        type: "FACESCRAP_DOWNLOAD_DASH",
        tabId: tid,
        videoUrl: item.url,
        audioUrl,
        filename,
        saveAs,
        receipt,
        requestId: key
      });
      const r = await waitForDownloadJob(send, accepted, void 0, (progress) => {
        if (pendingDashJobKey === key && tabId === tid) updateMuxProgress(progress);
      });
      if (!r?.ok) throw new Error(r?.error || t("errMergeFailed"));
      return null;
    } catch (e) {
      console.error("[FaceScrap]", e);
      return e?.message || t("errMergeFailed");
    } finally {
      if (pendingDashJobKey === key) pendingDashJobKey = null;
    }
  }
  async function startDirectDownload(tid, item, receipt, settings2, forceSaveAs) {
    try {
      const send = (message) => chrome.runtime.sendMessage(message);
      const accepted = await send({
        type: "FACESCRAP_DOWNLOAD_DIRECT",
        tabId: tid,
        url: item.url,
        filename: downloadFilename(item, settings2),
        saveAs: forceSaveAs || settings2.defaultQuality === "ask",
        receipt
      });
      const response = await waitForDownloadJob(send, accepted);
      if (!response?.ok) throw new Error(response?.error || t("errDownloadFailed"));
      return null;
    } catch (e) {
      console.error("[FaceScrap]", e);
      return e?.message || t("errDownloadFailed");
    }
  }
  async function downloadOne(tid, item, receipt, settings2, saveAs = false) {
    if (tid === void 0) return t("errInvalidTab");
    return item.audioUrl != null ? startDashDownload(tid, item, receipt, settings2, saveAs) : startDirectDownload(tid, item, receipt, settings2, saveAs);
  }

  // src/sidepanel/panel-theme.ts
  var read = { theme: () => "auto", trackedTab: () => void 0 };
  var systemThemeQuery;
  var revisionCounter = 0;
  function getSystemTheme() {
    return systemThemeQuery == null || systemThemeQuery.matches ? "dark" : "light";
  }
  async function applyEffectiveTheme(themeChoice = read.theme()) {
    const revision = ++revisionCounter;
    const trackedTab = read.trackedTab();
    if (themeChoice !== "auto") {
      document.documentElement.dataset.theme = resolveEffectiveTheme(themeChoice, void 0, getSystemTheme());
      return;
    }
    const facebookTheme = trackedTab === void 0 ? null : await getFacebookTheme(trackedTab);
    if (revision !== revisionCounter || trackedTab !== read.trackedTab()) return;
    document.documentElement.dataset.theme = resolveEffectiveTheme(
      themeChoice,
      facebookTheme?.theme,
      getSystemTheme()
    );
  }
  function setupPanelTheme(inputs) {
    read = inputs;
    chrome.storage.session.onChanged.addListener((changes) => {
      const tab = read.trackedTab();
      if (read.theme() === "auto" && tab !== void 0 && facebookThemeKey(tab) in changes) {
        void applyEffectiveTheme();
      }
    });
    if (typeof window.matchMedia !== "function") return;
    systemThemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => {
      if (read.theme() === "auto") void applyEffectiveTheme();
    };
    if (typeof systemThemeQuery.addEventListener === "function") {
      systemThemeQuery.addEventListener("change", onSystemChange);
    } else if (typeof systemThemeQuery.addListener === "function") {
      systemThemeQuery.addListener(onSystemChange);
    }
    window.addEventListener("pagehide", () => {
      if (typeof systemThemeQuery?.removeEventListener === "function") {
        systemThemeQuery.removeEventListener("change", onSystemChange);
      } else if (typeof systemThemeQuery?.removeListener === "function") {
        systemThemeQuery.removeListener(onSystemChange);
      }
    });
  }

  // src/sidepanel/panel-background.ts
  var BACKGROUND_KEY = "panelBackground";
  var MAX_EDGE_PX = 1400;
  var ENCODE_QUALITY = 0.8;
  var MAX_STORED_BYTES = 2 * 1024 * 1024;
  var MAX_SOURCE_BYTES = 40 * 1024 * 1024;
  var MAX_SOURCE_PIXELS = 8e7;
  var generation = 0;
  function scaledSize(width, height) {
    const factor = Math.min(1, MAX_EDGE_PX / Math.max(width, height));
    return { width: Math.round(width * factor), height: Math.round(height * factor) };
  }
  function readAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error("unreadable"));
      reader.readAsDataURL(blob);
    });
  }
  async function storePanelBackground(file) {
    const mine = ++generation;
    const superseded = () => generation !== mine;
    if (file.size > MAX_SOURCE_BYTES) return { ok: false, reason: "bgTooLarge" };
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      return { ok: false, reason: "bgUnreadable" };
    }
    try {
      if (bitmap.width * bitmap.height > MAX_SOURCE_PIXELS) return { ok: false, reason: "bgTooLarge" };
      const { width, height } = scaledSize(bitmap.width, bitmap.height);
      const canvas = new OffscreenCanvas(width, height);
      const context2 = canvas.getContext("2d");
      if (context2 == null) return { ok: false, reason: "bgUnreadable" };
      context2.drawImage(bitmap, 0, 0, width, height);
      const encoded = await canvas.convertToBlob({ type: "image/webp", quality: ENCODE_QUALITY });
      const dataUrl = await readAsDataUrl(encoded);
      if (dataUrl.length > MAX_STORED_BYTES) return { ok: false, reason: "bgTooLarge" };
      if (superseded()) return { ok: false, reason: "bgSuperseded" };
      try {
        await chrome.storage.local.set({ [BACKGROUND_KEY]: dataUrl });
      } catch {
        return { ok: false, reason: "bgNoRoom" };
      }
      applyPanelBackground(dataUrl);
      return { ok: true };
    } catch {
      return { ok: false, reason: "bgUnreadable" };
    } finally {
      bitmap.close();
    }
  }
  async function loadPanelBackground() {
    try {
      const stored = (await chrome.storage.local.get(BACKGROUND_KEY))[BACKGROUND_KEY];
      return typeof stored === "string" && stored.startsWith("data:image/webp;base64,") ? stored : void 0;
    } catch {
      return void 0;
    }
  }
  async function clearPanelBackground() {
    generation++;
    await chrome.storage.local.remove(BACKGROUND_KEY);
    applyPanelBackground(void 0);
  }
  function applyPanelBackground(dataUrl) {
    const app = document.getElementById("app");
    if (app == null) return;
    app.classList.toggle("has-bg", dataUrl != null);
    if (dataUrl == null) app.style.removeProperty("--panel-bg");
    else app.style.setProperty("--panel-bg", `url("${dataUrl}")`);
  }

  // src/sidepanel/settings-sheet.ts
  var read2;
  var focusFrame;
  var page = "general";
  function showPage(name) {
    const tabs = byId("set-tabs");
    const tab = tabs.querySelector(`[data-tab="${name}"]`);
    if (tab == null) return;
    if (capturing != null) {
      capturing = void 0;
      keyRefusal = void 0;
      renderKeymapRows();
    }
    page = name;
    pressOnly(tabs, tab);
    applySearch();
    byId("set-body").scrollTop = 0;
  }
  function fold(text) {
    return text.normalize("NFD").replace(new RegExp("\\p{Diacritic}", "gu"), "").toLowerCase();
  }
  function applySearch() {
    const query = fold(byId("set-search").value.trim());
    const searching = query.length > 0;
    let hits = 0;
    for (const el of document.querySelectorAll(".set-page")) {
      el.hidden = !searching && el.dataset.page !== page;
    }
    for (const row of document.querySelectorAll("[data-search]")) {
      const match = !searching || fold(row.textContent ?? "").includes(query);
      row.hidden = !match;
      if (match && searching) hits += 1;
    }
    for (const card of document.querySelectorAll(".set-card")) {
      const rows = card.matches("[data-search]") ? [card] : [...card.querySelectorAll("[data-search]")];
      const empty = rows.every((row) => row.hidden);
      card.hidden = searching && empty;
      const label = card.previousElementSibling;
      if (label instanceof HTMLElement && label.classList.contains("set-label")) label.hidden = card.hidden;
    }
    byId("set-search-empty").hidden = !searching || hits > 0;
    byId("settings-footer").hidden = searching;
  }
  var SEGMENTS = {
    quality: {
      read: (s) => s.defaultQuality,
      patch: (v) => ({ defaultQuality: v })
    },
    theme: { read: (s) => s.theme, patch: (v) => ({ theme: v }) },
    order: { read: (s) => s.listOrder, patch: (v) => ({ listOrder: v }) },
    cols: { read: (s) => String(s.columns), patch: (v) => ({ columns: Number(v) }) },
    backdrop: {
      read: (s) => s.panelBackdrop,
      patch: (v) => ({ panelBackdrop: v })
    },
    corners: {
      read: (s) => s.panelCorners,
      patch: (v) => ({ panelCorners: v })
    },
    minres: { read: (s) => String(s.minResolution), patch: (v) => ({ minResolution: Number(v) }) }
  };
  function segment(name) {
    return document.querySelector(`.seg[data-seg="${name}"]`) ?? void 0;
  }
  function reflectSegment(name, value) {
    const group = segment(name);
    const button = group?.querySelector(`[data-value="${value}"]`);
    if (group == null) return;
    group.querySelectorAll("[aria-pressed]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b === button));
    });
  }
  function withFocusKept(host, attribute, rebuild) {
    const active = document.activeElement;
    const held = active instanceof HTMLElement && host.contains(active) ? active.getAttribute(`data-${attribute}`) : null;
    rebuild();
    if (held == null) return;
    host.querySelector(`[data-${attribute}="${held}"]`)?.focus();
  }
  var accentPainted = "";
  var tintPainted = "";
  var keysPainted = "";
  function renderSwatches(accent, tint) {
    const accentKey = `${getLang()}|${accent}`;
    if (accentPainted !== accentKey) {
      accentPainted = accentKey;
      for (const group of ["solid", "gradient"]) {
        const host2 = byId(`set-accent-${group}`);
        withFocusKept(host2, "accent", () => paintAccents(host2, group, accent));
      }
    }
    const tintKey = `${getLang()}|${tint}`;
    if (tintPainted === tintKey) return;
    tintPainted = tintKey;
    const host = byId("set-tint");
    withFocusKept(host, "tint", () => paintTints(host, tint));
  }
  function paintAccents(host, group, active) {
    host.textContent = "";
    for (const accent of ACCENTS) {
      if (accent.group !== group) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.dataset.accent = accent.id;
      button.style.background = accent.grad;
      button.setAttribute("aria-pressed", String(accent.id === active));
      const label = t(accent.label);
      button.title = label;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => read2?.apply({ accent: accent.id }));
      host.appendChild(button);
    }
  }
  function paintTints(host, active) {
    host.textContent = "";
    const light = document.documentElement.dataset.theme === "light";
    for (const tint of PANEL_TINTS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch swatch-tint";
      button.dataset.tint = tint.id;
      button.style.background = (light ? tint.light : tint.dark)[0];
      button.setAttribute("aria-pressed", String(tint.id === active));
      const label = t(tint.label);
      button.title = label;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => read2?.apply({ panelTint: tint.id }));
      host.appendChild(button);
    }
  }
  function repaintTintSwatches() {
    tintPainted = "";
    const settings2 = read2?.settings();
    if (settings2 != null) renderSwatches(settings2.accent, settings2.panelTint);
  }
  var TOKENS = ["{source}", "{date}", "{id}"];
  var SAMPLE = makeItem(
    "https://scontent.xx.fbcdn.net/v/t42.1790-2/sample.mp4",
    "video",
    "reel",
    "dom",
    Date.UTC(2026, 0, 31, 14, 2, 11)
  );
  function renderTemplatePreview() {
    const settings2 = read2?.settings();
    if (settings2 == null) return;
    const template = byId("set-template").value;
    byId("set-template-out").textContent = downloadFilename(SAMPLE, {
      filenameTemplate: template,
      subfolder: settings2.subfolder
    });
  }
  function insertToken(token) {
    const input = byId("set-template");
    const at = input.selectionStart ?? input.value.length;
    const to = input.selectionEnd ?? at;
    input.value = `${input.value.slice(0, at)}${token}${input.value.slice(to)}`;
    input.setSelectionRange(at + token.length, at + token.length);
    input.focus();
    renderTemplatePreview();
    read2?.apply({ filenameTemplate: input.value });
  }
  var KEY_LABEL = {
    togglePick: "keyTogglePick",
    downloadCard: "keyDownloadCard",
    selectAll: "keySelectAll",
    downloadPicks: "keyDownloadPicks",
    viewNow: "keyViewNow",
    viewLibrary: "keyViewLibrary",
    viewSaved: "keyViewSaved",
    cycleFilter: "keyCycleFilter",
    openSettings: "keyOpenSettings"
  };
  var capturing;
  var keyRefusal;
  function renderKeymapRows() {
    const keymap = read2?.settings().keymap ?? DEFAULT_KEYMAP;
    const state = JSON.stringify([getLang(), keymap, capturing ?? "", keyRefusal ?? ""]);
    if (keysPainted === state) return;
    keysPainted = state;
    const host = byId("set-keys");
    withFocusKept(host, "action", () => paintKeymapRows(host));
  }
  function paintKeymapRows(host) {
    host.textContent = "";
    const keymap = read2?.settings().keymap ?? DEFAULT_KEYMAP;
    for (const action of KEY_ACTIONS) {
      const row = document.createElement("div");
      row.className = "key-row";
      const label = document.createElement("span");
      label.className = "key-name";
      label.id = `label-key-${action}`;
      label.textContent = t(KEY_LABEL[action]);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "key-cap";
      button.dataset.action = action;
      button.setAttribute("aria-labelledby", label.id);
      const armed = capturing === action;
      button.classList.toggle("is-armed", armed);
      button.classList.toggle("is-unbound", !armed && keymap[action] === "");
      button.setAttribute("aria-pressed", String(armed));
      button.textContent = armed ? t("keyPressPrompt") : keymap[action] === "" ? t("keyUnbound") : keymap[action].toUpperCase();
      button.addEventListener("click", () => {
        capturing = capturing === action ? void 0 : action;
        keyRefusal = void 0;
        renderKeymapRows();
      });
      row.append(label, button);
      host.appendChild(row);
    }
    const error = byId("set-keys-error");
    error.textContent = keyRefusal ?? "";
    error.hidden = keyRefusal == null;
  }
  function bindKey2(action, key) {
    capturing = void 0;
    keyRefusal = void 0;
    renderKeymapRows();
    read2?.apply({ keymap: { [action]: key } });
  }
  function refuse(message) {
    keyRefusal = message;
    renderKeymapRows();
  }
  function onCaptureKey(e) {
    const action = capturing;
    if (action == null) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      capturing = void 0;
      keyRefusal = void 0;
      renderKeymapRows();
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      bindKey2(action, "");
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) {
      refuse(t("keyErrorPlain"));
      return;
    }
    const key = e.key.toLowerCase();
    if (!isAssignableKey(key)) {
      refuse(t("keyErrorSingle"));
      return;
    }
    const keymap = read2?.settings().keymap ?? DEFAULT_KEYMAP;
    const clash = KEY_ACTIONS.find((other) => other !== action && keymap[other] === key);
    if (clash != null) {
      refuse(fmt("keyErrorTaken", { action: t(KEY_LABEL[clash]) }));
      return;
    }
    bindKey2(action, key);
  }
  function reflectField(id, value) {
    const field = byId(id);
    if (field.value !== value) field.value = value;
  }
  var CODE_TERMS = ["manifest.json", "chrome://extensions/shortcuts"];
  function renderGlobalKeyHint() {
    const host = byId("set-globalkey");
    host.textContent = "";
    let rest = t("settingsGlobalKeyHint");
    while (rest.length > 0) {
      const next = CODE_TERMS.map((term) => ({ term, at: rest.indexOf(term) })).filter((hit) => hit.at >= 0).sort((a, b) => a.at - b.at)[0];
      if (next == null) {
        host.append(rest);
        return;
      }
      host.append(rest.slice(0, next.at));
      const code = document.createElement("code");
      code.textContent = next.term;
      host.appendChild(code);
      rest = rest.slice(next.at + next.term.length);
    }
  }
  function reflectSettings(settings2) {
    reflectField("set-template", settings2.filenameTemplate);
    byId("set-subfolder").checked = settings2.subfolder;
    byId("set-direct").checked = settings2.directDownload;
    byId("set-inpage").checked = settings2.inPageButton;
    byId("set-confirmclear").checked = settings2.confirmClear;
    byId("set-videosonly").checked = settings2.videosOnly;
    reflectField("set-maxitems", String(settings2.maxItems));
    byId("set-keysenabled").checked = settings2.keysEnabled;
    for (const [name, spec] of Object.entries(SEGMENTS)) reflectSegment(name, spec.read(settings2));
    const lang = byId("lang");
    const pressed = lang.querySelector(
      `[data-lang="${settings2.followBrowserLang ? "auto" : getLang()}"]`
    );
    if (pressed != null) pressOnly(lang, pressed);
    renderSwatches(settings2.accent, settings2.panelTint);
    renderKeymapRows();
    renderTemplatePreview();
    renderGlobalKeyHint();
    reflectPanelBackground();
  }
  function reflectPanelBackground(refusal) {
    const inUse = byId("app").classList.contains("has-bg");
    byId("set-bg-state").textContent = t(inUse ? "bgSet" : "bgNone");
    byId("set-bg-clear").disabled = !inUse;
    const error = byId("set-bg-error");
    error.textContent = refusal == null ? "" : t(refusal);
    error.hidden = refusal == null;
  }
  function setSheetOpen(open, restoreFocus = true) {
    const sheet = byId("settings");
    const trigger = byId("settings-open");
    const nav = byId("views");
    const hadFocus = sheet.contains(document.activeElement);
    if (focusFrame !== void 0) {
      window.cancelAnimationFrame(focusFrame);
      focusFrame = void 0;
    }
    sheet.hidden = !open;
    if (!open && capturing != null) {
      capturing = void 0;
      keyRefusal = void 0;
      renderKeymapRows();
    }
    byId("app").classList.toggle("is-settings", open);
    trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      pressOnly(nav, trigger);
      focusFrame = window.requestAnimationFrame(() => {
        focusFrame = void 0;
        if (!sheet.hidden) byId("set-search").focus();
      });
      return;
    }
    const route = nav.querySelector(`[data-view="${read2?.currentView() ?? "now"}"]`);
    if (route != null) pressOnly(nav, route);
    if (restoreFocus && hadFocus) trigger.focus();
  }
  function closeSettingsSheet() {
    setSheetOpen(false, false);
  }
  function isSettingsOpen() {
    return !byId("settings").hidden;
  }
  function toggleSettingsSheet() {
    byId(isSettingsOpen() ? "settings-close" : "settings-open").click();
  }
  async function buildDiagReport(settings2) {
    await addDiagEvents(diagLogDrain()).catch(() => {
    });
    const [counters2, events] = await Promise.all([getDiagCounters(), getDiagEvents()]);
    const manifest = chrome.runtime.getManifest();
    return JSON.stringify(
      {
        report: "facescrap-diagnostics",
        version: 1,
        generatedAt: (new Date()).toISOString(),
        extension: { version: manifest.version, name: manifest.name },
        browser: navigator.userAgent,
        lang: getLang(),
        settings: settings2,
        counters: counters2,
        eventCount: events.length,
        // Both shapes on purpose: the objects are what a script reads, the lines
        // are what a person reads without a JSON viewer.
        events,
        lines: events.map(formatDiagEvent)
      },
      null,
      2
    );
  }
  function saveDiagReport(text) {
    const stamp = (new Date()).toISOString().replace(/[:T]/g, "-").slice(0, 16);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `facescrap-diagnostics-${stamp}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 6e4);
  }
  function setupSettingsSheet(inputs) {
    read2 = inputs;
    const { settings: settings2, apply } = inputs;
    byId("settings-open").addEventListener("click", () => setSheetOpen(true));
    byId("settings-close").addEventListener("click", () => setSheetOpen(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !byId("settings").hidden) {
        e.preventDefault();
        setSheetOpen(false);
      }
    });
    byId("set-tabs").addEventListener("click", (e) => {
      const tab = e.target.closest("[data-tab]");
      if (tab?.dataset.tab != null) showPage(tab.dataset.tab);
    });
    byId("set-body").addEventListener("click", (e) => {
      const button = e.target.closest(".seg > [data-value]");
      const name = button?.parentElement?.dataset.seg;
      const spec = name == null ? void 0 : SEGMENTS[name];
      if (button?.dataset.value == null || spec == null) return;
      apply(spec.patch(button.dataset.value));
    });
    const search = byId("set-search");
    search.addEventListener("input", applySearch);
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || search.value === "") return;
      e.preventDefault();
      e.stopPropagation();
      search.value = "";
      applySearch();
    });
    const onCheck = (id, key) => {
      byId(id).addEventListener("change", (e) => {
        apply({ [key]: e.target.checked });
      });
    };
    onCheck("set-subfolder", "subfolder");
    onCheck("set-direct", "directDownload");
    onCheck("set-inpage", "inPageButton");
    onCheck("set-confirmclear", "confirmClear");
    onCheck("set-videosonly", "videosOnly");
    onCheck("set-keysenabled", "keysEnabled");
    byId("lang").addEventListener("click", (e) => {
      const choice = e.target.closest("[data-lang]")?.dataset.lang;
      if (choice === "auto" || choice === "en" || choice === "es") inputs.chooseLang(choice);
    });
    const template = byId("set-template");
    template.addEventListener("input", renderTemplatePreview);
    template.addEventListener("change", () => apply({ filenameTemplate: template.value }));
    const tokens = byId("set-template-tokens");
    for (const token of TOKENS) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "token";
      chip.textContent = token;
      chip.addEventListener("click", () => insertToken(token));
      tokens.appendChild(chip);
    }
    const maxItemsInput = byId("set-maxitems");
    maxItemsInput.addEventListener("input", () => {
      const digits = sanitizeMaxItemsInput(maxItemsInput.value);
      if (digits !== maxItemsInput.value) maxItemsInput.value = digits;
    });
    maxItemsInput.addEventListener("change", () => {
      const maxItems = parseMaxItemsInput(maxItemsInput.value);
      if (maxItems === void 0) {
        maxItemsInput.value = String(settings2().maxItems);
        return;
      }
      maxItemsInput.value = String(maxItems);
      if (maxItems !== settings2().maxItems) apply({ maxItems });
    });
    maxItemsInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      maxItemsInput.blur();
    });
    const file = byId("set-bg-file");
    file.parentElement?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      file.click();
    });
    file.addEventListener("change", () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (chosen == null) return;
      void storePanelBackground(chosen).then((result) => {
        reflectPanelBackground(result.ok ? void 0 : result.reason);
      });
    });
    byId("set-bg-clear").addEventListener("click", () => {
      void clearPanelBackground().then(() => reflectPanelBackground());
    });
    document.addEventListener("keydown", onCaptureKey, { capture: true });
    byId("keys-reset").addEventListener("click", () => {
      capturing = void 0;
      keyRefusal = void 0;
      renderKeymapRows();
      apply({ keymap: { ...DEFAULT_KEYMAP } });
    });
    const exportButton = byId("diag-export");
    exportButton.addEventListener("click", () => {
      exportButton.disabled = true;
      void buildDiagReport(settings2()).then(saveDiagReport).catch((error) => console.error("[FaceScrap] diagnostics export failed", error)).finally(() => {
        exportButton.disabled = false;
      });
    });
    showPage("general");
    reflectSettings(settings2());
  }
  function focusSettingsSearch() {
    if (!isSettingsOpen()) byId("settings-open").click();
    const search = byId("set-search");
    window.requestAnimationFrame(() => {
      search.focus();
      search.select();
    });
  }

  // src/sidepanel/panel-keys.ts
  var cursorId;
  function gridCards() {
    const list = byId("list");
    if (list.offsetParent == null) return [];
    return [...list.querySelectorAll(".tile[data-card-id]")];
  }
  function cursorCard() {
    return cursorId == null ? void 0 : gridCards().find((card) => card.dataset.cardId === cursorId);
  }
  function columnCount() {
    const declared = getComputedStyle(byId("list")).gridTemplateColumns.split(/\s+/);
    return Math.max(1, declared.filter((part) => part !== "" && part !== "none").length);
  }
  function focusCard(card) {
    if (card == null) return;
    cursorId = card.dataset.cardId;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: "nearest" });
  }
  function moveCursor(cards, step) {
    if (cards.length === 0) return;
    const at = cards.findIndex((card) => card.dataset.cardId === cursorId);
    focusCard(at < 0 ? cards[0] : cards[Math.min(cards.length - 1, Math.max(0, at + step))]);
  }
  function restoreKeyCursor() {
    if (cursorId == null) return;
    const card = cursorCard();
    if (card == null) {
      cursorId = void 0;
      return;
    }
    if (document.activeElement === document.body) card.focus({ preventScroll: true });
  }
  function typing(target) {
    const el = target;
    if (el == null) return false;
    return el.isContentEditable === true || /^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  }
  function setupPanelKeys(inputs) {
    document.addEventListener("keydown", (e) => {
      if (e.target?.tagName === "VIDEO" || (e.target?.id === "now-play" && (e.key === " " || e.key === "Enter"))) return;
      if (!inputs.enabled() || e.ctrlKey || e.altKey || e.metaKey || typing(e.target)) return;
      if (!inputs.settingsOpen()) {
        const vertical = e.key === "ArrowDown" || e.key === "ArrowUp";
        const columns = vertical ? columnCount() : 1;
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" ? columns : e.key === "ArrowUp" ? -columns : 0;
        const cards = step === 0 ? [] : gridCards();
        if (cards.length > 0) {
          e.preventDefault();
          moveCursor(cards, step);
          return;
        }
      }
      const keymap = inputs.keymap();
      const pressed = e.key.toLowerCase();
      const action = KEY_ACTIONS.find((name) => keymap[name] !== "" && keymap[name] === pressed);
      if (action == null) return;
      if (inputs.settingsOpen() && action !== "openSettings") return;
      e.preventDefault();
      inputs.run(action, cursorCard());
    });
  }

  // src/sidepanel/marquee.ts
  var DRAG_THRESHOLD_PX = 4;
  function intersects(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }
  function setupMarquee(select) {
    const list = byId("list");
    let origin;
    let band;
    let frame;
    const covered = new Set();
    const stop = () => {
      origin = void 0;
      if (frame !== void 0) window.cancelAnimationFrame(frame);
      frame = void 0;
      band?.remove();
      band = void 0;
      covered.clear();
    };
    list.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      if (e.target.closest(".tile-reveal, .pick") != null) return;
      origin = { x: e.clientX, y: e.clientY };
    });
    function update(x, y) {
      if (origin == null || band == null) return;
      const bounds = list.getBoundingClientRect();
      const clampX = (value) => Math.min(bounds.right, Math.max(bounds.left, value));
      const clampY = (value) => Math.min(bounds.bottom, Math.max(bounds.top, value));
      const rect = {
        left: Math.min(clampX(origin.x), clampX(x)),
        right: Math.max(clampX(origin.x), clampX(x)),
        top: Math.min(clampY(origin.y), clampY(y)),
        bottom: Math.max(clampY(origin.y), clampY(y))
      };
      const hits = [];
      for (const card of list.querySelectorAll(".tile[data-card-id]")) {
        if (!covered.has(card) && intersects(card.getBoundingClientRect(), rect)) hits.push(card);
      }
      band.style.left = `${rect.left}px`;
      band.style.top = `${rect.top}px`;
      band.style.width = `${rect.right - rect.left}px`;
      band.style.height = `${rect.bottom - rect.top}px`;
      for (const card of hits) {
        covered.add(card);
        select(card);
      }
    }
    window.addEventListener("pointermove", (e) => {
      if (origin == null) return;
      if ((e.buttons & 1) === 0) {
        stop();
        return;
      }
      if (band == null) {
        if (Math.abs(e.clientX - origin.x) < DRAG_THRESHOLD_PX && Math.abs(e.clientY - origin.y) < DRAG_THRESHOLD_PX) {
          return;
        }
        band = document.createElement("div");
        band.className = "marquee";
        document.body.appendChild(band);
      }
      const { clientX, clientY } = e;
      if (frame === void 0) {
        frame = window.requestAnimationFrame(() => {
          frame = void 0;
          update(clientX, clientY);
        });
      }
    });
    window.addEventListener("pointerup", () => {
      const dragged = band != null;
      stop();
      if (!dragged) return;
      const swallow = (e) => e.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    });
    window.addEventListener("pointercancel", stop);
  }

  // src/sidepanel/card-view.ts
  function stubCard(e) {
    return {
      id: e.id,
      at: e.savedAt,
      kind: e.kind,
      source: e.source,
      target: void 0,
      thumbUrl: e.thumbUrl,
      resLabel: e.resLabel,
      durationSec: e.durationSec,
      mayLackAudio: false,
      live: false,
      stale: true
    };
  }
  function savedCard(entry, current) {
    if (current == null) return stubCard(entry);
    return {
      ...current,
      at: entry.savedAt,
      kind: entry.kind,
      source: entry.source,
      thumbUrl: entry.thumbUrl ?? current.thumbUrl,
      resLabel: entry.resLabel,
      durationSec: entry.durationSec,
      stale: false,
      availableResLabel: current.resLabel !== entry.resLabel ? current.resLabel : void 0
    };
  }
  function paintCardPicked(card, picked) {
    card.classList.toggle("is-picked", picked);
    card.querySelector(".pick")?.setAttribute("aria-pressed", String(picked));
  }
  function cardMeta(card, failure) {
    const meta = document.createElement("p");
    meta.className = "tile-meta";
    if (card.kind === "video") {
      const parts = [card.durationSec != null ? formatDuration(card.durationSec) : null, card.resLabel].filter(
        (p) => p != null
      );
      meta.textContent = parts.length > 0 ? parts.join(" \xB7 ") : t("kindVideo");
      if (card.availableResLabel != null) appendTag(meta, fmt("availableResolution", { resolution: card.availableResLabel }));
    } else {
      meta.textContent = t(card.kind === "image" ? "cardPhoto" : "kindAudio");
    }
    if (card.target == null && !card.stale) appendTag(meta, t("unavailable"));
    if (card.kind === "audio") appendTag(meta, t("tagAudioTrack"));
    if (card.mayLackAudio) appendTag(meta, t("tagMayLackAudio"));
    if (failure != null) appendTag(meta, t("tagFailed"), "tag-fail", failure);
    return meta;
  }
  function savedBadge(card) {
    const badge = document.createElement("span");
    badge.className = card.stale ? "tile-badge is-gone" : "tile-badge";
    badge.textContent = t(card.stale ? "badgeCaptureGone" : "badgeOnDisk");
    if (card.stale) badge.title = t("titleSavedGone");
    return badge;
  }
  function renderCard(card, controls) {
    const el = document.createElement("article");
    el.className = "tile";
    if (card.live) {
      el.classList.add("is-live");
      el.setAttribute("aria-current", "true");
    }
    el.classList.toggle("is-picked", controls.picked);
    el.classList.toggle("has-saved-quality", card.availableResLabel != null);
    el.dataset.cardId = card.id;
    el.tabIndex = -1;
    const thumb = document.createElement("div");
    thumb.className = "tile-thumb";
    if (card.kind === "video") thumb.classList.add("is-video");
    const icon = document.createElement("span");
    icon.className = "kind-fallback";
    icon.style.setProperty("--kind-icon", `url("${KIND_ICON[card.kind]}")`);
    const showIcon = () => {
      thumb.classList.remove("is-video");
      thumb.prepend(icon);
    };
    if (card.thumbUrl != null) {
      const { bg, img } = buildThumbPair(card.thumbUrl, thumb, { lazy: true, onError: showIcon });
      thumb.append(bg, img);
    } else {
      showIcon();
    }
    const scrim = document.createElement("div");
    scrim.className = "tile-scrim";
    scrim.setAttribute("aria-hidden", "true");
    const why = t(card.stale ? "titleSavedGone" : "titleBlobUnavailable");
    if (card.target != null) {
      el.addEventListener("click", (e) => {
        if (e.target.closest(".tile-reveal, .pick") != null) return;
        paintCardPicked(el, controls.onPick());
      });
    } else {
      el.classList.add("is-inert");
    }
    el.append(thumb, scrim);
    const caption = document.createElement("div");
    caption.className = "tile-caption";
    const title = document.createElement("h3");
    title.className = "tile-title";
    title.textContent = t(presentationKey(card.kind, card.source));
    const meta = cardMeta(card, controls.failure);
    caption.append(title, meta);
    if (controls.saved) {
      el.appendChild(savedBadge(card));
      const reveal = document.createElement("button");
      reveal.className = "tile-reveal";
      reveal.type = "button";
      reveal.textContent = "\u2197";
      reveal.title = t("titleRevealFolder");
      reveal.setAttribute("aria-label", t("titleRevealFolder"));
      reveal.addEventListener("click", controls.onReveal);
      el.appendChild(reveal);
    } else {
      const pick = document.createElement("button");
      pick.className = "pick";
      pick.type = "button";
      pick.setAttribute("aria-pressed", String(controls.picked));
      if (card.target != null) {
        const name = [t("selectItem"), title.textContent, meta.textContent].filter((part) => part != null && part !== "").join(" \xB7 ");
        pick.title = t("selectItem");
        pick.setAttribute("aria-label", name);
        pick.addEventListener("click", () => paintCardPicked(el, controls.onPick()));
      } else {
        pick.disabled = true;
        pick.title = why;
        pick.setAttribute("aria-label", why);
      }
      el.appendChild(pick);
    }
    const failTag = meta.querySelector(".tag-fail");
    if (failTag != null) {
      failTag.id = `fail-${card.id}`;
      el.setAttribute("aria-describedby", failTag.id);
    }
    el.appendChild(caption);
    return el;
  }

  // src/sidepanel/now-playback.ts
  function setupNowPlayback() {
    const frame = byId("now-preview");
    const button = byId("now-play");
    const video = byId("now-video");
    const status = byId("now-playback-status");
    let key;
    let target;
    let playback;
    function showStatus(message) {
      status.hidden = message == null;
      if (message == null) delete status.dataset.i18n;
      else status.dataset.i18n = message;
      status.textContent = message == null ? "" : t(message);
    }
    function release() {
      const previous = playback;
      playback = void 0;
      previous?.worker?.terminate();
      if (video.hasAttribute("src")) {
        video.pause();
        video.removeAttribute("src");
        video.removeAttribute("poster");
        video.load();
      }
      if (previous?.blobUrl != null) URL.revokeObjectURL(previous.blobUrl);
      video.hidden = true;
      frame.classList.remove("show-player");
      button.hidden = target == null;
      button.removeAttribute("aria-disabled");
      showStatus();
    }
    function select(nextKey, nextTarget) {
      const changed = key !== nextKey || target?.id !== nextTarget?.id;
      key = nextKey;
      target = nextTarget;
      if (changed) release();
    }
    const clear = () => select(void 0, void 0);
    function fail(attempt) {
      if (attempt !== playback) return;
      const hadFocus = document.activeElement === video;
      release();
      showStatus("nowVideoError");
      if (hadFocus) button.focus({ preventScroll: true });
    }
    function play(attempt, url) {
      const hadFocus = document.activeElement === button;
      if (attempt.poster != null && isFbcdn(attempt.poster)) video.poster = attempt.poster;
      video.src = url;
      video.hidden = false;
      frame.classList.add("show-player");
      button.hidden = true;
      button.removeAttribute("aria-disabled");
      showStatus();
      if (hadFocus) video.focus({ preventScroll: true });
      void video.play().catch((error) => {
        // Chromium may require another gesture by the time both tracks are ready.
        if (error.name !== "NotAllowedError") fail(attempt);
      });
    }
    button.addEventListener("click", () => {
      if (playback != null || target == null) return;
      const attempt = { poster: target.thumbUrl };
      playback = attempt;
      const videoUrl = widenDashUrl(target.url);
      if (!isFbcdn(videoUrl)) {
        fail(attempt);
        return;
      }
      if (target.audioUrl == null || !isMp4RemuxUrl(videoUrl, "video") || !isMp4RemuxUrl(target.audioUrl, "audio")) {
        play(attempt, videoUrl);
        return;
      }
      button.setAttribute("aria-disabled", "true");
      showStatus("nowVideoPreparing");
      try {
        const worker = new Worker(chrome.runtime.getURL("offscreen/offscreen.js"));
        attempt.worker = worker;
        worker.addEventListener("message", ({ data }) => {
          worker.terminate();
          attempt.worker = void 0;
          if (attempt !== playback) return;
          if (!(data?.blob instanceof Blob)) {
            fail(attempt);
            return;
          }
          attempt.blobUrl = URL.createObjectURL(data.blob);
          play(attempt, attempt.blobUrl);
        }, { once: true });
        worker.addEventListener("error", (event) => {
          event.preventDefault();
          fail(attempt);
        }, { once: true });
        worker.addEventListener("messageerror", () => fail(attempt), { once: true });
        worker.postMessage({ videoUrl, audioUrl: widenDashUrl(target.audioUrl) });
      } catch {
        fail(attempt);
      }
    });
    video.addEventListener("error", () => {
      if (playback != null && video.error != null) fail(playback);
    });
    window.addEventListener("pagehide", clear);
    return { select, clear };
  }

  // src/sidepanel/now-view.ts
  var RATIOS = [
    ["16:9", 16 / 9],
    ["9:16", 9 / 16],
    ["4:5", 4 / 5],
    ["1:1", 1],
    ["4:3", 4 / 3],
    ["3:4", 3 / 4],
    ["2:3", 2 / 3],
    ["3:2", 3 / 2]
  ];
  function aspectLabel(item) {
    const { width, height } = item;
    if (width == null || height == null || width <= 0 || height <= 0) return void 0;
    const value = width / height;
    let best = RATIOS[0];
    for (const entry of RATIOS) {
      if (Math.abs(entry[1] - value) < Math.abs(best[1] - value)) best = entry;
    }
    return Math.abs(best[1] - value) / value <= 0.12 ? best[0] : void 0;
  }
  function formatLine(target, imageDimensions) {
    const detail = target.kind === "video" ? aspectLabel(target) : imageDimensions;
    return [fileExtensionFor(target).toUpperCase(), detail].filter((part) => part).join(" \xB7 ");
  }
  function dimsLabel(item) {
    const { width, height } = item;
    return width != null && height != null && width > 0 && height > 0 ? `${width}\xD7${height}` : "";
  }
  function sizeLabel(item, durationSec) {
    return formatBytes(estimatedBytes(item, durationSec));
  }
  var closePicker;
  function isResolutionPickerOpen() {
    return !byId("now-qlist").hidden;
  }
  function closeResolutionPicker() {
    closePicker?.();
  }
  function setPickerOpen(open) {
    byId("now-qlist").hidden = !open;
    byId("now-qtrigger").setAttribute("aria-expanded", String(open));
  }
  function paintNow(now, controls) {
    byId("now-empty").hidden = now != null;
    byId("now-content").hidden = now == null;
    if (now == null) {
      setPickerOpen(false);
      nowPlayback?.clear();
      return;
    }
    const isImage = now.kind === "image";
    const nowKey = tabKey(controls.tid, now.id);
    const groupKey = tabKey(controls.tid, now.gkey);
    const name = t(presentationKey(now.kind, now.source));
    const duration = now.durationSec != null ? formatDuration(now.durationSec) : "";
    const singleOption = now.options.length <= 1;
    let target = now.options.find((o) => o.id === qualityChoice.get(groupKey)) ?? defaultTarget(now.options, controls.defaultQuality);
    let imageResolutionLabel = imageDimensionsLabel(target);
    const paintImageResolution = (image) => {
      if (!isImage || !image.isConnected || image.naturalWidth <= 0 || image.naturalHeight <= 0) return;
      imageResolutionLabel = `${image.naturalWidth}\xD7${image.naturalHeight}`;
      byId("now-format").textContent = formatLine(target, imageResolutionLabel);
    };
    const preview = byId("now-preview");
    preview.querySelectorAll("img").forEach((el) => {
      el.remove();
    });
    if (now.thumbUrl != null) {
      const { bg, img } = buildThumbPair(now.thumbUrl, preview, { onLoad: paintImageResolution });
      preview.prepend(bg, img);
      if (img.complete) paintImageResolution(img);
    }
    byId("now-badge").textContent = name;
    byId("now-dur").textContent = isImage ? "" : duration;
    byId("now-pieces").textContent = fmt(now.pieces === 1 ? "piecesInPostOne" : "piecesInPost", { n: now.pieces });
    const dl = byId("now-download");
    const quality = byId("now-quality");
    const trigger = byId("now-qtrigger");
    const list = byId("now-qlist");
    const paintTarget = () => {
      byId("now-format").textContent = formatLine(target, imageResolutionLabel);
      if (now.kind === "video") {
        nowPlayback?.select(nowKey, {
          id: target.id,
          url: target.url,
          audioUrl: target.audioUrl ?? now.previewAudio?.get(target.id),
          thumbUrl: now.thumbUrl
        });
      } else {
        nowPlayback?.clear();
      }
      const audio = byId("now-audio");
      const hasAudio = willHaveAudio(target);
      audio.hidden = now.kind !== "video";
      audio.classList.toggle("is-muted", !hasAudio);
      audio.textContent = t(hasAudio ? "mediaAudioOk" : "mediaAudioMuted");
      byId("now-qlabel").textContent = resolutionOf(target).label;
      byId("now-qdims").textContent = dimsLabel(target);
      byId("now-qsize").textContent = sizeLabel(target, now.durationSec);
      dl.setAttribute("aria-disabled", String(controls.downloadsDisabled));
      const failure = failReason.get(nowKey);
      dl.textContent = cardBusy.has(nowKey) ? target.audioUrl != null ? t("downloadMerging") : t("downloadSaving") : failure != null ? t("downloadRetry") : fmt("nowSave", { kind: t(COMPOSE_KEY[now.kind]) });
      if (failure == null) dl.removeAttribute("title");
      else dl.title = failure;
    };
    quality.hidden = now.kind !== "video";
    const qcount = byId("now-qcount");
    const top = now.options[0];
    const upTo = top != null ? dimsLabel(top) : "";
    qcount.textContent = singleOption ? "" : [
      fmt("resAvailable", { n: now.options.length }),
      upTo === "" ? void 0 : fmt("resUpTo", { dims: upTo })
    ].filter((part) => part != null).join(" \xB7 ");
    trigger.disabled = singleOption;
    const commit = (option) => {
      target = option;
      qualityChoice.set(groupKey, option.id);
      setPickerOpen(false);
      paintRows();
      paintTarget();
      trigger.focus();
      controls.onQualityCommitted();
    };
    function paintRows() {
      list.querySelectorAll(".picker-row").forEach((row) => {
        row.remove();
      });
      for (const option of now.options) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "picker-row";
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(option.id === target.id));
        row.dataset.optionId = option.id;
        const tick = document.createElement("span");
        tick.className = "picker-tick";
        tick.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.className = "picker-label";
        label.textContent = resolutionOf(option).label;
        const dims = document.createElement("span");
        dims.className = "picker-dims";
        dims.textContent = dimsLabel(option);
        const size = document.createElement("span");
        size.className = "picker-size";
        size.textContent = sizeLabel(option, now.durationSec);
        row.append(tick, label, dims, size);
        row.addEventListener("click", () => commit(option));
        list.appendChild(row);
      }
    }
    const keyboardWasInList = list.contains(document.activeElement);
    paintRows();
    setPickerOpen(false);
    if (keyboardWasInList) trigger.focus();
    trigger.onclick = () => {
      if (trigger.disabled) return;
      const open = !isResolutionPickerOpen();
      setPickerOpen(open);
      if (open) list.querySelector('.picker-row[aria-selected="true"]')?.focus();
      else controls.onQualityCommitted();
    };
    closePicker = () => {
      if (!isResolutionPickerOpen()) return;
      setPickerOpen(false);
      controls.onQualityCommitted();
    };
    byId("now-dest").textContent = t(controls.subfolder ? "savesToFolder" : "savesToRoot");
    byId("now-saveas").onclick = () => controls.onDownload(now.id, target, true);
    dl.onclick = () => {
      if (controls.downloadsDisabled) return;
      controls.onDownload(now.id, target);
    };
    paintTarget();
    schedulePlayPositions();
  }
  function setupResolutionPicker() {
    const list = byId("now-qlist");
    const trigger = byId("now-qtrigger");
    document.addEventListener("pointerdown", (e) => {
      const target = e.target;
      if (list.contains(target) || trigger.contains(target)) return;
      closeResolutionPicker();
    });
    document.addEventListener("keydown", (e) => {
      if (!isResolutionPickerOpen()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeResolutionPicker();
        byId("now-qtrigger").focus();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const rows = [...list.querySelectorAll(".picker-row")];
      if (rows.length === 0) return;
      e.preventDefault();
      const at = rows.indexOf(document.activeElement);
      const step = e.key === "ArrowDown" ? 1 : -1;
      rows[(at + step + rows.length) % rows.length].focus();
    });
  }

  // src/sidepanel/sidepanel.ts
  var settings = { ...DEFAULT_SETTINGS };
  var nowPlayback;
  var view = "now";
  var mediaFilter = "all";
  var mediaQuery = "";
  var mediaSort = "";
  var tabId;
  var windowId;
  var ownPanelTabId;
  var ownPanelUrl = chrome.runtime.getURL("sidepanel/sidepanel.html");
  var selected = new Set();
  var bulkRunning = false;
  var bulkTab;
  var offscreenAvailable = true;
  // Search only existing metadata; signed URL parameters never become search terms.
  function normalizeMediaQuery(text) {
    return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }
  function mediaSearchText(card) {
    const target = card.target;
    const paths = [target?.url, card.thumbUrl].map((value) => {
      if (!value) return "";
      try {
        const pathname = new URL(value).pathname;
        try { return decodeURIComponent(pathname); } catch { return pathname; }
      } catch { return ""; }
    });
    return normalizeMediaQuery([
      card.kind, card.source, t(presentationKey(card.kind, card.source)),
      t(card.kind === "image" ? "kindImage" : card.kind === "video" ? "kindVideo" : "kindAudio"),
      card.resLabel, card.availableResLabel, card.searchTerms,
      target?.width && target?.height ? `${target.width}x${target.height}` : "",
      String(card.id ?? "").split(/[?#]/)[0], ...paths
    ].filter(Boolean).join(" "));
  }
  function matchesMediaQuery(card, query) {
    const terms = normalizeMediaQuery(query).split(/\s+/).filter(Boolean);
    if (terms.length === 0) return true;
    const text = mediaSearchText(card);
    return terms.every((term) => text.includes(term));
  }
  function mediaResolutionRank(card) {
    const label = /^(\d+)p\b/i.exec(card.resLabel ?? "");
    if (label) return Number(label[1]);
    const { width, height } = card.target ?? {};
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? Math.min(width, height) : 0;
  }
  function sortMediaCards(cards, order) {
    return [...cards].sort((a, b) => {
      if (order === "resolution") {
        const delta = mediaResolutionRank(b) - mediaResolutionRank(a);
        if (delta !== 0) return delta;
      }
      return order === "oldest" ? a.at - b.at : b.at - a.at;
    });
  }
  function offscreenBusyHere() {
    return bulkRunning || cardBusy.size > 0;
  }
  function setTrackedTab(nextTabId) {
    if (tabId !== nextTabId) nowPlayback?.clear();
    tabId = nextTabId;
    if (nextTabId === void 0) delete document.documentElement.dataset.trackedTab;
    else document.documentElement.dataset.trackedTab = String(nextTabId);
  }
  async function resolveActiveTab() {
    const win = await chrome.windows.getCurrent();
    windowId = win.id;
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    setTrackedTab(tab?.id);
  }
  function localize() {
    const nodes = document.querySelectorAll(
      "[data-i18n], [data-i18n-title], [data-i18n-aria], [data-i18n-placeholder]"
    );
    for (const el of nodes) {
      const { i18n, i18nTitle, i18nAria, i18nPlaceholder } = el.dataset;
      if (i18n) el.textContent = t(i18n);
      if (i18nTitle) el.title = t(i18nTitle);
      if (i18nAria) el.setAttribute("aria-label", t(i18nAria));
      if (i18nPlaceholder) el.setAttribute("placeholder", t(i18nPlaceholder));
    }
    document.documentElement.lang = getLang();
    applySearch();
  }
  async function chooseLang(choice) {
    if (choice !== "auto") {
      setLang(choice);
      await saveLang(choice);
    }
    await applySetting({ followBrowserLang: choice === "auto" });
  }
  var settingsReadRevision = 0;
  async function reloadPanelSettings() {
    const revision = ++settingsReadRevision;
    const next = await loadSettings();
    if (revision === settingsReadRevision) settings = next;
  }
  var settingsApplyQueue = Promise.resolve();
  async function applySetting(patch) {
    const pendingPatch = { ...patch };
    const work = settingsApplyQueue.then(() => applySettingNow(pendingPatch));
    settingsApplyQueue = work.catch(() => {});
    return work;
  }
  async function applySettingNow(patch) {
    await writeSettingOptimistically(settings, patch, {
      save: saveSettings,
      applyOptimistic: async (next) => {
        if ("theme" in patch) await applyEffectiveTheme(next.theme);
      },
      onRolledBack: async () => {
        await reloadPanelSettings();
        await applyEffectiveTheme();
        reflectSettings(settings);
        applyAppearance();
        await render();
      },
      onError: (error) => console.error("[FaceScrap] setting write failed", error),
      onCommitted: async () => {
        // The broker merges patches from every panel. Its stored value is
        // authoritative; the optimistic snapshot predates other callers.
        await reloadPanelSettings();
        await applyEffectiveTheme();
        if ("followBrowserLang" in patch) {
          setLang(await resolveLang(settings.followBrowserLang));
          localize();
        }
        reflectSettings(settings);
        applyAppearance();
        await render();
      }
    });
  }
  function videoOptionsContext(tid) {
    return {
      stripAudio: !offscreenAvailable || settings.directDownload,
      groupCover: (gkey) => tid !== void 0 ? getGroupCover(tid, gkey) : void 0
    };
  }
  function savedEntryFor(cardId, item) {
    const card = cardsById.get(cardId);
    return savedEntryForItem(cardId, item, { thumbUrl: card?.thumbUrl, durationSec: card?.durationSec });
  }
  async function downloadCard(cardId, item, saveAs) {
    const tid = tabId;
    const bkey = tabKey(tid, cardId);
    if (offscreenBusyHere()) return;
    const receipt = savedEntryFor(cardId, item);
    const gen = resetGen(tid);
    muxPhase = void 0;
    muxBytes = 0;
    cardBusy.add(bkey);
    failReason.delete(bkey);
    try {
      await render();
      const err = await downloadOne(tid, item, receipt, settings, saveAs);
      if (err && resetGen(tid) === gen) failReason.set(bkey, err);
    } finally {
      cardBusy.delete(bkey);
      await render();
    }
  }
  function buildVideoCard(group, tid, playing) {
    const { options, gkey, thumbUrl, durationSec } = videoOptions(group, videoOptionsContext(tid));
    const target = defaultTarget(options, settings.defaultQuality);
    return {
      id: videoCardId(gkey),
      at: Math.max(...group.map((i) => i.addedAt)),
      kind: "video",
      source: group[0].source,
      target,
      thumbUrl,
      thumbId: thumbUrl != null ? mediaId(thumbUrl) : void 0,
      resLabel: target != null ? resolutionOf(target).label : void 0,
      searchTerms: group.map((item) => resolutionOf(item).label).filter(Boolean).join(" "),
      durationSec,
      mayLackAudio: target != null && !willHaveAudio(target),
      live: group.some((i) => playing.has(i.id))
    };
  }
  function buildItemCard(item, playing) {
    return {
      id: itemCardId(item.id),
      at: item.addedAt,
      kind: item.kind,
      source: item.source,
      target: isDownloadable(item) ? item : void 0,
      // Images preview themselves; audio has no preview and falls to the icon.
      thumbUrl: item.kind === "image" ? item.url : item.thumbUrl,
      mayLackAudio: false,
      live: playing.has(item.id)
    };
  }
  function buildNowState(items, groups, tid, playing, pieces) {
    const playingItems = items.filter((i) => playing.has(i.id));
    if (playingItems.length === 0) return null;
    const playingVideo = playingItems.find((i) => i.kind === "video");
    if (playingVideo) {
      const key = videoGroupKey(playingVideo);
      const group = groups.get(key) ?? [playingVideo];
      if (belowMinResolution(group, settings.minResolution)) return null;
      const context = videoOptionsContext(tid);
      const { options, gkey, thumbUrl, durationSec } = videoOptions(group, context);
      if (options.length === 0) return null;
      const previewAudio = context.stripAudio ? new Map(group.map((i) => [i.id, i.audioUrl])) : void 0;
      return {
        id: videoCardId(gkey),
        kind: "video",
        source: playingVideo.source,
        thumbUrl,
        durationSec,
        pieces,
        options,
        previewAudio,
        gkey
      };
    }
    if (settings.videosOnly) return null;
    const img = playingItems.find((i) => i.kind === "image" && isDownloadable(i));
    if (!img) return null;
    return {
      id: itemCardId(img.id),
      kind: "image",
      source: img.source,
      thumbUrl: img.url,
      pieces,
      options: [img],
      gkey: itemCardId(img.id)
    };
  }
  var cardsById = new Map();
  var visibleCards = [];
  var anyLiveCards = false;
  function paintTray() {
    const n = selected.size;
    const tray = byId("tray");
    if (view === "now" || n === 0) {
      tray.hidden = true;
      syncSelectAll();
      return;
    }
    tray.hidden = false;
    byId("tray-count").textContent = tn("selectedCountOne", "selectedCount", n);
    const visibleIds = new Set(visibleCards.map((card) => card.id));
    const hiddenCount = [...selected].filter((id) => !visibleIds.has(id)).length;
    const hiddenNote = byId("tray-hidden");
    hiddenNote.hidden = hiddenCount === 0;
    hiddenNote.textContent = hiddenCount ? tn("hiddenSelectedOne", "hiddenSelected", hiddenCount) : "";
    const kinds = [];
    let bytes = 0;
    let remux = 0;
    for (const id of selected) {
      const c = cardsById.get(id);
      if (c == null) continue;
      kinds.push(c.kind);
      if (c.target == null) continue;
      bytes += estimatedBytes(c.target, c.durationSec);
      if (c.target.audioUrl != null) remux += 1;
    }
    byId("tray-meta").textContent = [
      formatBytes(bytes) || composeLine(kinds),
      remux > 0 ? tn("trayRemuxOne", "trayRemux", remux) : void 0
    ].filter((part) => part != null && part !== "").join(" \xB7 ");
    byId("clear-picks").hidden = n <= 3 && hiddenCount === 0;
    const btn = byId("bulk-dl");
    btn.disabled = offscreenBusyHere();
    if (!bulkRunning || bulkTab !== tabId) btn.textContent = fmt("traySave", { n });
    syncSelectAll();
  }
  var queueRemaining = 0;
  var muxPhase;
  var muxBytes = 0;
  chrome.runtime.onMessage.addListener((message) => {
    const m = message;
    if (m?.type === "FACESCRAP_MUX_PROGRESS" && m.key === pendingDashJobKey && m.tabId === tabId) updateMuxProgress(m);
  });
  function updateMuxProgress(progress) {
    muxPhase = progress.phase;
    muxBytes = typeof progress.bytes === "number" ? progress.bytes : 0;
    paintNowProgress();
  }
  function paintNowProgress() {
    const running = offscreenBusyHere() && !byId("now-content").hidden;
    byId("now-veil").hidden = !running;
    byId("now-progress").hidden = !running;
    byId("now-foot").hidden = running;
    if (!running) return;
    byId("now-progress-label").textContent = t(muxPhase === "remux" ? "downloadMerging" : "downloadSaving");
    byId("now-progress-pct").textContent = formatBytes(muxBytes, true);
  }
  function paintStatusPill(capturing2) {
    const pill = byId("now-live");
    const text = byId("now-live-text");
    const busy = offscreenBusyHere();
    pill.classList.toggle("is-busy", busy);
    pill.classList.toggle("is-idle", !busy && !capturing2);
    const pending = Math.max(queueRemaining, 1);
    text.textContent = busy ? fmt(pending === 1 ? "statusQueueOne" : "statusQueue", { n: pending }) : t(capturing2 ? "statusCapturing" : "statusWatching");
  }
  function togglePick(cardId) {
    const picked = !selected.has(cardId);
    if (picked) selected.add(cardId);
    else selected.delete(cardId);
    paintTray();
    return picked;
  }
  function pickableState() {
    const targets = visibleCards.filter((c) => c.target != null);
    return { targets, allPicked: targets.length > 0 && targets.every((c) => selected.has(c.id)) };
  }
  function syncSelectAll() {
    byId("select-all").textContent = pickableState().allPicked ? t("deselectAll") : t("selectAll");
  }
  async function runBulk() {
    if (offscreenBusyHere()) return;
    const tid = tabId;
    const gen = resetGen(tid);
    const queue = [];
    for (const id of selected) {
      const target = cardsById.get(id)?.target;
      if (target != null) queue.push({ id, item: target, receipt: savedEntryFor(id, target) });
    }
    if (queue.length === 0) return;
    const btn = byId("bulk-dl");
    bulkRunning = true;
    bulkTab = tid;
    queueRemaining = queue.length;
    btn.disabled = true;
    const done = [];
    const failed = [];
    try {
      for (const [i, { id, item, receipt }] of queue.entries()) {
        queueRemaining = queue.length - i;
        if (bulkTab === tabId) paintStatusPill(view === "now" && anyLiveCards);
        if (bulkTab === tabId && view !== "now") {
          btn.textContent = fmt("bulkBusy", { i: i + 1, n: queue.length });
        }
        const err = await downloadOne(tid, item, receipt, settings);
        if (err === null) done.push(id);
        else failed.push({ id, err });
      }
    } finally {
      bulkRunning = false;
      bulkTab = void 0;
      queueRemaining = 0;
      for (const id of done) {
        if (tid === tabId) selected.delete(id);
        failReason.delete(tabKey(tid, id));
      }
      if (resetGen(tid) === gen) {
        for (const { id, err } of failed) failReason.set(tabKey(tid, id), err);
      }
      // Busy state spans tabs. Release the visible controls and status even if
      // the user left the tab that owned this queue before it settled.
      invalidateRenderCache();
      await render();
      paintTray();
    }
  }
  var renderRunning = false;
  var renderQueued = false;
  var lastRenderSig = "";
  var lastCheapSig = "";
  function invalidateRenderCache() {
    lastRenderSig = "";
    lastCheapSig = "";
  }
  var renderBlockedSince = 0;
  var renderRetryTimer;
  var RENDER_HOLD_MAX_MS = 1e4;
  var RENDER_HOLD_RETRY_MS = 500;
  function finishQualityPickerInteraction() {
    if (renderBlockedSince === 0) return;
    renderBlockedSince = 0;
    if (renderRetryTimer !== void 0) {
      window.clearTimeout(renderRetryTimer);
      renderRetryTimer = void 0;
    }
    void render();
  }
  function qualityPickerRenderHoldMs() {
    return isResolutionPickerOpen() ? RENDER_HOLD_MAX_MS : 0;
  }
  async function render() {
    if (renderRunning) {
      renderQueued = true;
      return;
    }
    renderRunning = true;
    try {
      await doRender();
    } finally {
      renderRunning = false;
      if (renderQueued) {
        renderQueued = false;
        void render();
      }
    }
  }
  async function doRender() {
    const tid = tabId;
    const renderView = view;
    const gen = resetGen(tid);
    const obsolete = () => tid !== tabId || renderView !== view || gen !== resetGen(tid);
    const [items, savedEntries] = await Promise.all([
      tid === void 0 ? Promise.resolve([]) : getMedia(tid),
      // The ledger only feeds the Saved view (its cards and its signature term);
      // the other views skip the read.
      view !== "saved" || tid === void 0 ? Promise.resolve([]) : getSaved(tid)
    ]);
    if (obsolete()) {
      renderQueued = true;
      return;
    }
    const playing = tid === void 0 ? new Set() : new Set((await selectPlaying(tid, items)).map((i) => i.id));
    // A tab/view switch or capture reset can occur at either async boundary.
    // An obsolete snapshot must never repaint or prune the current selection.
    if (obsolete()) {
      renderQueued = true;
      return;
    }
    const tabPrefix = tabKey(tid, "");
    const settingsSig = JSON.stringify([
      settings.listOrder,
      settings.videosOnly,
      settings.minResolution,
      settings.directDownload,
      settings.defaultQuality,
      settings.subfolder
    ]);
    const coveredGroupKeys = new Set();
    for (const it of items) if (it.kind === "video") coveredGroupKeys.add(videoGroupKey(it));
    const savedSig = view === "saved" ? JSON.stringify(savedEntries) : "";
    const cheapSig = [
      tabPrefix,
      view,
      mediaFilter,
      mediaQuery,
      mediaSort,
      getLang(),
      String(offscreenAvailable),
      String(offscreenBusyHere()),
      settingsSig,
      items.map(
        (i) => `${i.id}|${i.url}|${i.kind}|${i.source}|${i.audioUrl ?? ""}|${i.dash ? 1 : 0}|${i.thumbUrl ?? ""}|${i.width ?? ""}x${i.height ?? ""}|${i.durationSec ?? ""}|${i.addedAt}`
      ).join("\n"),
      [...playing].sort().join(","),
      [...coveredGroupKeys].sort().map((k) => `${k}=${tid !== void 0 ? getGroupCover(tid, k) ?? "" : ""}`).join(","),
      savedSig,
      [...cardBusy].filter((k) => k.startsWith(tabPrefix)).sort().join(","),
      [...failReason.keys()].filter((k) => k.startsWith(tabPrefix)).sort().join(",")
    ].join("\n");
    if (cheapSig === lastCheapSig) {
      renderBlockedSince = 0;
      return;
    }
    const groups = new Map();
    const others = [];
    for (const it of items) {
      if (it.kind !== "video") {
        others.push(it);
        continue;
      }
      const key = videoGroupKey(it);
      const group = groups.get(key);
      if (group) group.push(it);
      else groups.set(key, [it]);
    }
    const cards = [];
    for (const group of groups.values()) {
      const card = buildVideoCard(group, tid, playing);
      if (belowMinResolution(group, settings.minResolution)) card.libraryHidden = true;
      cards.push(card);
    }
    const shownCovers = new Set(
      cards.filter((c) => !c.libraryHidden).map((c) => c.thumbId).filter((x) => x != null)
    );
    for (const it of others) {
      const card = buildItemCard(it, playing);
      if (it.kind === "image" && shownCovers.has(it.id)) card.coverOfShown = true;
      if (settings.videosOnly && it.kind !== "video") card.libraryHidden = true;
      cards.push(card);
    }
    cards.sort((a, b) => settings.listOrder === "oldest" ? a.at - b.at : b.at - a.at);
    anyLiveCards = cards.some((c) => c.live);
    cardsById.clear();
    for (const c of cards) cardsById.set(c.id, c);
    for (const group of groups.values()) {
      const card = cardsById.get(videoCardId(videoGroupKey(group[0])));
      if (card == null) continue;
      for (const item of group) {
        const legacy = legacyMediaId(item.url);
        if (legacy != null) cardsById.set(videoCardId(fbAssetKeys(item.url)[0] ?? legacy), card);
      }
    }
    for (const item of others) {
      const legacy = legacyMediaId(item.url);
      const card = cardsById.get(itemCardId(item.id));
      if (legacy != null && card != null) cardsById.set(itemCardId(legacy), card);
    }
    let pruned = false;
    for (const id of [...selected]) {
      if (cardsById.has(id)) continue;
      selected.delete(id);
      pruned = true;
    }
    const now = view === "now" ? buildNowState(items, groups, tid, playing, cards.filter((c) => c.live).length) : null;
    const candidates = view === "saved" ? savedEntries.map((e) => savedCard(e, cardsById.get(e.id))) : cards.filter((c) => !c.libraryHidden);
    const queried = candidates.filter((c) => matchesMediaQuery(c, mediaQuery));
    const acceptsFilter = (c, filter) => (view === "saved" || !c.coverOfShown || filter === "image") && (filter === "all" || c.kind === filter);
    const filterCounts = Object.fromEntries(["all", "video", "image"].map((filter) => [filter, queried.filter((c) => acceptsFilter(c, filter)).length]));
    const totalCount = candidates.filter((c) => acceptsFilter(c, mediaFilter)).length;
    const gridCards2 = view === "now" ? [] : sortMediaCards(queried.filter((c) => acceptsFilter(c, mediaFilter)), mediaSort || settings.listOrder);
    const nowSig = now == null ? "none" : `${now.id}|${now.source}|${now.thumbUrl ?? ""}|${now.durationSec ?? ""}|${now.pieces}|${now.kind}|${now.options.map((o) => `${o.id}:${o.url}:${o.audioUrl ?? ""}:${now.previewAudio?.get(o.id) ?? ""}:${o.dash ? 1 : 0}:${o.width ?? ""}x${o.height ?? ""}`).join("~")}|${cardBusy.has(tabKey(tid, now.id)) ? 1 : 0}|${failReason.has(tabKey(tid, now.id)) ? 1 : 0}`;
    const sig = [
      view,
      mediaFilter,
      mediaQuery,
      mediaSort,
      String(totalCount),
      JSON.stringify(filterCounts),
      getLang(),
      String(offscreenAvailable),
      // The whole busy predicate, not just bulkRunning: every download button gates on
      // it, so a download settling while its own card is filtered out of the view must
      // still move the signature, or the visible buttons stay stuck on a quiet tab.
      String(offscreenBusyHere()),
      settingsSig,
      // shared with cheapSig above — the two must never drift apart
      view === "now" ? nowSig : "",
      savedSig,
      view === "now" ? "" : gridCards2.map(
        (c) => (
          // source paints the card title, so it must move the signature: a
          // group's first item (its source authority) can change under a
          // stable card id when the retention cap evicts it.
          `${c.id}|${c.source}|${c.thumbUrl ?? ""}|${c.resLabel ?? ""}|${c.availableResLabel ?? ""}|${c.durationSec ?? ""}|${c.target != null ? 1 : 0}|${c.mayLackAudio ? 1 : 0}|${c.live ? 1 : 0}|${failReason.has(tabKey(tid, c.id)) ? 1 : 0}|${cardBusy.has(tabKey(tid, c.id)) ? 1 : 0}|${c.stale ? 1 : 0}`
        )
        // stale bit: a stub→live revival must repaint
      ).join("\n")
    ].join("\n");
    visibleCards = gridCards2;
    if (sig === lastRenderSig) {
      if (pruned) paintTray();
      renderBlockedSince = 0;
      return;
    }
    const renderHoldMaxMs = qualityPickerRenderHoldMs();
    if (renderHoldMaxMs > 0) {
      const nowMs = Date.now();
      if (renderBlockedSince === 0) renderBlockedSince = nowMs;
      if (nowMs - renderBlockedSince < renderHoldMaxMs) {
        if (renderRetryTimer === void 0) {
          renderRetryTimer = window.setTimeout(() => {
            renderRetryTimer = void 0;
            void render();
          }, RENDER_HOLD_RETRY_MS);
        }
        return;
      }
    }
    renderBlockedSince = 0;
    lastRenderSig = sig;
    lastCheapSig = cheapSig;
    byId("view-now").hidden = view !== "now";
    byId("view-grid").hidden = view === "now";
    paintStatusPill(now != null);
    if (view === "now") {
      paintNow(now, {
        tid,
        defaultQuality: settings.defaultQuality,
        subfolder: settings.subfolder,
        downloadsDisabled: offscreenBusyHere(),
        onDownload: (cardId, target, saveAs) => void downloadCard(cardId, target, saveAs),
        onQualityCommitted: finishQualityPickerInteraction
      });
      paintNowProgress();
      paintTray();
      return;
    }
    const saved = view === "saved";
    byId("grid-title").textContent = saved ? t("savedTitle") : t("libraryTitle");
    const count = byId("grid-count");
    count.hidden = gridCards2.length === 0 && !mediaQuery;
    count.textContent = mediaQuery ? fmt("mediaResults", { shown: gridCards2.length, total: totalCount }) : saved ? tn("filesCountOne", "filesCount", gridCards2.length) : tn("onThisTabOne", "onThisTab", gridCards2.length);
    byId("media-search-clear").hidden = !mediaQuery;
    byId("media-sort").value = mediaSort || settings.listOrder;
    for (const button of byId("filters").querySelectorAll("[data-filter]")) {
      const filter = button.dataset.filter;
      button.querySelector(".filter-count").textContent = String(filterCounts[filter]);
      button.setAttribute("aria-label", `${t({ all: "filterAll", video: "filterVideos", image: "filterImages" }[filter])}: ${filterCounts[filter]}`);
    }
    const empty = byId("grid-empty");
    empty.hidden = gridCards2.length > 0;
    byId("select-all").hidden = saved || gridCards2.length === 0;
    byId("open-folder").hidden = !saved || gridCards2.length === 0;
    const filteredEmpty = candidates.length > 0 && (mediaQuery !== "" || mediaFilter !== "all");
    byId("grid-reset").hidden = gridCards2.length > 0 || !filteredEmpty;
    if (gridCards2.length === 0) {
      const mark = empty.querySelector(".empty-mark");
      mark?.style.setProperty("--empty-icon", `url("icons/${saved ? "nav-saved" : "nav-library"}.svg")`);
      byId("grid-empty-title").textContent = filteredEmpty ? t("mediaNoResultsTitle") : saved ? t("savedEmptyTitle") : t("libraryEmptyTitle");
      byId("grid-empty-body").textContent = filteredEmpty ? t("mediaNoResultsBody") : saved ? t("savedEmptyBody") : t("libraryEmptyBody");
    }
    const list = byId("list");
    const active = document.activeElement;
    const focusedCard = active?.closest?.(".tile[data-card-id]");
    const focusedId = focusedCard && list.contains(active) ? focusedCard.dataset.cardId : void 0;
    const focusedControl = active?.matches?.(".pick") ? ".pick" : active?.matches?.(".tile-reveal") ? ".tile-reveal" : void 0;
    list.textContent = "";
    for (const c of gridCards2) {
      const key = tabKey(tid, c.id);
      list.appendChild(
        renderCard(c, {
          picked: selected.has(c.id),
          saved,
          // Never on a stub: a receipt IS a success, and a failure recorded under the
          // same content-derived id belongs to the live card, not the history row.
          failure: c.stale ? void 0 : failReason.get(key),
          onPick: () => togglePick(c.id),
          onReveal: revealDownloads
        })
      );
    }
    paintTray();
    if (focusedId != null) {
      const replacement = [...list.querySelectorAll(".tile[data-card-id]")].find((card) => card.dataset.cardId === focusedId);
      const target = focusedControl ? replacement?.querySelector(focusedControl) : replacement;
      target?.focus({ preventScroll: true });
    } else {
      restoreKeyCursor();
    }
    schedulePlayPositions();
    paintScrollPill();
  }
  function revealDownloads() {
    chrome.downloads?.showDefaultFolder?.();
  }
  function paintScrollPill() {
    const list = byId("list");
    const more = list.scrollHeight - list.clientHeight - list.scrollTop > 8;
    byId("scroll-more").hidden = !more;
  }
  function setupNav(navId, attr, adopt) {
    const nav = byId(navId);
    nav.addEventListener("click", (e) => {
      const btn = e.target.closest(`[data-${attr}]`);
      if (btn == null || !nav.contains(btn)) return;
      adopt(btn.dataset[attr]);
      pressOnly(nav, btn);
      void render();
    });
  }
  function applyAppearance() {
    const app = byId("app");
    app.dataset.cols = String(settings.columns);
    app.dataset.corners = settings.panelCorners;
    app.dataset.backdrop = settings.panelBackdrop;
    const root = document.documentElement;
    root.dataset.accent = settings.accent;
    root.dataset.tint = settings.panelTint;
  }
  function setupViews() {
    byId("app").dataset.view = view;
    applyAppearance();
    setupNav("views", "view", (value) => {
      view = value ?? "now";
      if (view !== "now") nowPlayback?.clear();
      byId("app").dataset.view = view;
      closeResolutionPicker();
      closeSettingsSheet();
    });
    setupNav("filters", "filter", (value) => {
      mediaFilter = value ?? "all";
    });
  }
  function setupSelectAll() {
    byId("select-all").addEventListener("click", () => {
      const { targets, allPicked } = pickableState();
      for (const c of targets) {
        if (allPicked) selected.delete(c.id);
        else selected.add(c.id);
      }
      invalidateRenderCache();
      void render();
    });
  }
  function setupMediaControls() {
    const search = byId("media-search");
    let searchTimer;
    const commitQuery = () => {
      clearTimeout(searchTimer);
      mediaQuery = normalizeMediaQuery(search.value);
      void render();
    };
    const clearQuery = () => {
      search.value = "";
      commitQuery();
      search.focus();
    };
    search.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(commitQuery, 120);
    });
    search.addEventListener("search", commitQuery);
    search.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && search.value) {
        event.preventDefault();
        event.stopPropagation();
        clearQuery();
      }
    });
    byId("media-search-clear").addEventListener("click", clearQuery);
    byId("grid-reset").addEventListener("click", () => {
      mediaFilter = "all";
      const button = byId("filters").querySelector('[data-filter="all"]');
      pressOnly(byId("filters"), button);
      clearQuery();
    });
    byId("media-sort").addEventListener("change", async (event) => {
      const order = event.target.value;
      if (order === "resolution") {
        mediaSort = order;
        void render();
      } else if (order === "newest" || order === "oldest") {
        mediaSort = "";
        await applySetting({ listOrder: order });
      }
    });
  }
  function runKeyAction(action, cursor) {
    const cursorCard2 = cursor?.dataset.cardId != null ? cardsById.get(cursor.dataset.cardId) : void 0;
    switch (action) {
      case "togglePick":
        if (cursor == null || cursorCard2?.target == null) return;
        paintCardPicked(cursor, togglePick(cursorCard2.id));
        return;
      case "downloadCard":
        if (cursorCard2?.target == null || offscreenBusyHere()) return;
        void downloadCard(cursorCard2.id, cursorCard2.target);
        return;
      case "selectAll":
        byId("select-all").click();
        return;
      case "downloadPicks":
        if (!byId("tray").hidden) byId("bulk-dl").click();
        return;
      case "viewNow":
      case "viewLibrary":
      case "viewSaved": {
        const target = { viewNow: "now", viewLibrary: "library", viewSaved: "saved" }[action];
        byId("views").querySelector(`[data-view="${target}"]`)?.click();
        return;
      }
      case "cycleFilter": {
        if (byId("view-grid").hidden) return;
        const segments = [...byId("filters").querySelectorAll("[data-filter]")];
        const at = segments.findIndex((button) => button.getAttribute("aria-pressed") === "true");
        segments[(at + 1) % segments.length]?.click();
        return;
      }
      case "openSettings":
        toggleSettingsSheet();
        return;
    }
  }
  function finishPanelBoot(state) {
    document.documentElement.dataset.boot = state;
    const app = document.getElementById("app");
    if (!app) return;
    app.removeAttribute("inert");
    app.removeAttribute("aria-hidden");
    app.removeAttribute("aria-busy");
  }
  function showFatal(e) {
    finishPanelBoot("error");
    const el = document.getElementById("fatal");
    if (el) {
      el.hidden = false;
      const v = chrome.runtime?.getManifest?.().version;
      el.textContent = fmt("fatalStartup", { message: e?.message ?? String(e) }) + (v ? fmt("fatalStartupVersion", { version: v }) : "");
    }
    diagError("panel init failed", e);
    void addDiagEvents(diagLogDrain()).catch(() => {
    });
  }
  setDiagContext("panel");
  document.addEventListener("DOMContentLoaded", () => void init());
  async function waitForPrivacyConsent() {
    const status = await chrome.runtime.sendMessage({ type: "FACESCRAP_CONSENT_STATUS" });
    if (status?.enabled === true) return;
    setLang(await resolveLang(true));
    localize();
    const consent = byId("consent");
    const accept = byId("consent-accept");
    const error = byId("consent-error");
    consent.hidden = false;
    document.documentElement.dataset.boot = "consent";
    await new Promise((resolve) => {
      accept.addEventListener("click", async () => {
        accept.disabled = true;
        error.hidden = true;
        try {
          const response = await chrome.runtime.sendMessage({ type: "FACESCRAP_CONSENT_ACCEPT" });
          if (response?.enabled !== true) throw new Error("Detection not enabled");
          consent.hidden = true;
          document.documentElement.dataset.boot = "pending";
          resolve();
        } catch {
          error.textContent = t("consentError");
          error.hidden = false;
          accept.disabled = false;
        }
      });
    });
  }
  async function init() {
    try {
      await waitForPrivacyConsent();
      ownPanelTabId = (await chrome.tabs.getCurrent())?.id;
      await resolveActiveTab();
      setupPanelTheme({ theme: () => settings.theme, trackedTab: () => tabId });
      settings = await loadSettings();
      await applyEffectiveTheme();
      setLang(await resolveLang(settings.followBrowserLang));
      localize();
      const caps = await getCaps();
      offscreenAvailable = caps?.offscreen ?? true;
      byId("degraded").hidden = offscreenAvailable;
      setupViews();
      nowPlayback = setupNowPlayback();
      setupSelectAll();
      setupMediaControls();
      setupPanelKeys({
        // Read per keypress, not captured: the master switch and the bindings are both live
        // settings, so flipping either takes effect without re-registering anything.
        enabled: () => settings.keysEnabled,
        keymap: () => settings.keymap,
        settingsOpen: isSettingsOpen,
        run: runKeyAction
      });
      setupMarquee((card) => {
        const id = card.dataset.cardId;
        const model = id != null ? cardsById.get(id) : void 0;
        if (model?.target == null || selected.has(model.id)) return;
        paintCardPicked(card, togglePick(model.id));
      });
      setupSettingsSheet({
        settings: () => settings,
        currentView: () => view,
        apply: (patch) => void applySetting(patch),
        chooseLang: (choice) => void chooseLang(choice)
      });
      applyPanelBackground(await loadPanelBackground());
      reflectPanelBackground();
      setupResolutionPicker();
      setupPlayPositioning();
      new MutationObserver(repaintTintSwatches).observe(document.documentElement, {
        attributeFilter: ["data-theme"]
      });
      byId("density").addEventListener("click", () => {
        const at = COLUMN_CHOICES.indexOf(settings.columns);
        void applySetting({ columns: COLUMN_CHOICES[(at + 1) % COLUMN_CHOICES.length] });
      });
      byId("open-folder").addEventListener("click", revealDownloads);
      byId("now-empty-lib").addEventListener("click", () => {
        byId("views").querySelector('[data-view="library"]')?.click();
      });
      const clearPicks = () => {
        if (selected.size === 0) return;
        selected.clear();
        invalidateRenderCache();
        void render();
      };
      byId("clear-picks").addEventListener("click", clearPicks);
      byId("list").addEventListener("click", (event) => {
        if (event.target === event.currentTarget) clearPicks();
      });
      byId("list").addEventListener("scroll", paintScrollPill, { passive: true });
      window.addEventListener("resize", paintScrollPill);
      document.addEventListener("keydown", (e) => {
        if (e.key !== "k" && e.key !== "K") return;
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        focusSettingsSearch();
      });
      const version = chrome.runtime?.getManifest?.().version;
      const versionEl = document.getElementById("version");
      if (versionEl && version) versionEl.textContent = `v${version}`;
      byId("bulk-dl").addEventListener("click", () => void runBulk());
      byId("clear").addEventListener("click", async () => {
        if (settings.confirmClear && !window.confirm(t("confirmClearPrompt"))) return;
        selected.clear();
        if (tabId !== void 0) {
          pruneTabState(tabId);
          try {
            await chrome.runtime.sendMessage({ type: "FACESCRAP_CLEAR_TAB", tabId });
          } catch (e) {
            console.error("[FaceScrap]", e);
          }
        }
        invalidateRenderCache();
        await render();
      });
      chrome.storage.session.onChanged.addListener((changes) => {
        const wipedTabs = new Set();
        for (const [key, ch] of Object.entries(changes)) {
          const captureRemoval = ch.newValue === void 0 ? /^(?:media|playing)_(\d+)$/.exec(key) : null;
          const bindChange = /^bind_(\d+)$/.exec(key);
          const bindRecord = ch.newValue;
          const bindingReset = bindChange != null && (ch.newValue === void 0 || bindRecord?.state === null);
          const match = captureRemoval ?? (bindingReset ? bindChange : null);
          if (match != null) wipedTabs.add(Number(match[1]));
        }
        for (const wiped of wipedTabs) {
          purgeTabBindings(wiped);
          pruneTabState(wiped);
          void loadBindings(wiped);
        }
        if ("caps" in changes) {
          void getCaps().then((caps2) => {
            offscreenAvailable = caps2?.offscreen ?? true;
            byId("degraded").hidden = offscreenAvailable;
            void render();
          });
        }
        if (tabId === void 0) return;
        const tid = tabId;
        if (`media_${tid}` in changes || `playing_${tid}` in changes || `recent_${tid}` in changes || `saved_${tid}` in changes) {
          void render();
        }
      });
      if (tabId !== void 0) await loadBindings(tabId);
      chrome.tabs.onRemoved.addListener((id) => {
        if (tabId === id) nowPlayback?.clear();
        purgeTabBindings(id);
        pruneTabState(id);
      });
      chrome.storage.local.onChanged.addListener((changes) => {
        const next = changes[LANG_KEY]?.newValue;
        if ((next === "en" || next === "es") && next !== getLang()) {
          setLang(next);
          localize();
          void render();
        }
        if ("settings" in changes) {
          ++settingsReadRevision;
          const echo = changes.settings?.newValue;
          if (echo != null && JSON.stringify(normalizeSettings(echo)) === JSON.stringify(settings)) return;
          void (async () => {
            await reloadPanelSettings();
            await applyEffectiveTheme();
            reflectSettings(settings);
            applyAppearance();
            await render();
          })();
        }
      });
      let activationRevision = 0;
      const followActivatedTab = async (info) => {
        if (windowId !== void 0 && info.windowId !== windowId) return;
        if (info.tabId === ownPanelTabId) return;
        const revision = ++activationRevision;
        const activatedTab = await chrome.tabs.get(info.tabId).catch(() => void 0);
        if (revision !== activationRevision) return;
        if (activatedTab?.url === ownPanelUrl || activatedTab?.pendingUrl === ownPanelUrl) return;
        flushBindingsNow();
        setTrackedTab(info.tabId);
        await applyEffectiveTheme();
        if (revision !== activationRevision || tabId !== info.tabId) return;
        selected.clear();
        invalidateRenderCache();
        await loadBindings(info.tabId);
        if (revision !== activationRevision || tabId !== info.tabId) return;
        void render();
      };
      chrome.tabs.onActivated.addListener((info) => {
        void followActivatedTab(info).catch((error) => {
          console.error("[FaceScrap] active-tab update failed", error);
        });
      });
      if (windowId !== void 0) {
        const [currentTab] = await chrome.tabs.query({ active: true, windowId });
        if (currentTab?.id !== void 0 && currentTab.id !== tabId) {
          await followActivatedTab({ tabId: currentTab.id, windowId });
        }
      }
      let tickN = 0;
      window.setInterval(() => {
        tickN++;
        if (view === "now" || anyLiveCards && tickN % 4 === 0) void render();
      }, 500);
      window.addEventListener("pagehide", flushBindingsNow);
      await render();
      finishPanelBoot("ready");
    } catch (e) {
      showFatal(e);
    }
  }
})();
