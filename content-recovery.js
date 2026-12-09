"use strict";
(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };

  // src/content/content-instance.ts
  function shouldStartContentInstance(existing, forceRecovery) {
    if (forceRecovery) {
      try {
        existing?.dispose?.();
      } catch {
      }
      if (existing != null) {
        try {
          existing.active = false;
        } catch {
        }
      }
      return true;
    }
    try {
      return existing?.alive?.() !== true;
    } catch {
      return true;
    }
  }
  var init_content_instance = __esm({
    "src/content/content-instance.ts"() {
      "use strict";
    }
  });

  // src/shared/diag.ts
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
  function addBoundedCounters(target, source, keys, max) {
    for (const key of keys) {
      const value = source[key];
      if (value === void 0 || value <= 0 || !Number.isSafeInteger(value)) continue;
      target[key] = Math.min(max, (target[key] ?? 0) + value);
    }
  }
  function createCounterCoalescer() {
    let pending = {};
    return {
      add(counters2) {
        addBoundedCounters(pending, counters2, Object.keys(counters2), Number.MAX_SAFE_INTEGER);
      },
      drain() {
        const drained = pending;
        pending = {};
        return drained;
      }
    };
  }
  var REASONS, DIAG_REASONS, counters;
  var init_diag = __esm({
    "src/shared/diag.ts"() {
      "use strict";
      REASONS = {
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
      DIAG_REASONS = Object.keys(REASONS);
      counters = new Map();
    }
  });

  // src/shared/diag-log.ts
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
  var CONTEXTS, DIAG_EVENT_MAX, MAX_DATA_KEYS, MAX_STRING, MAX_EV_NAME, context, ring;
  var init_diag_log = __esm({
    "src/shared/diag-log.ts"() {
      "use strict";
      CONTEXTS = {
        hook: true,
        content: true,
        worker: true,
        panel: true,
        offscreen: true
      };
      DIAG_EVENT_MAX = 400;
      MAX_DATA_KEYS = 12;
      MAX_STRING = 200;
      MAX_EV_NAME = 48;
      context = "content";
      ring = createEventRing(DIAG_EVENT_MAX);
    }
  });

  // src/content/content-diag.ts
  function setupDiagChannel(runtime) {
    setDiagContext("content");
    const reports = createCounterCoalescer();
    const queued = createEventRing(DIAG_EVENT_QUEUE_MAX);
    let flushTimer;
    const clearPending = () => {
      if (flushTimer !== void 0) {
        clearTimeout(flushTimer);
        flushTimer = void 0;
      }
      reports.drain();
      queued.clear();
      diagLogDrain();
    };
    const flush = () => {
      flushTimer = void 0;
      if (runtime.isDisposed()) {
        clearPending();
        return;
      }
      const counters2 = reports.drain();
      const events = [...queued.drain("content", { where: "hook" }), ...diagLogDrain()];
      if (Object.keys(counters2).length === 0 && events.length === 0) return;
      runtime.send({ type: "DIAG_REPORT", counters: counters2, events, documentToken: runtime.documentToken });
    };
    const armFlush = () => {
      if (flushTimer === void 0) flushTimer = window.setTimeout(flush, DIAG_REPORT_INTERVAL_MS);
    };
    diagLog("contentReady", { url: redactUrl(location.href) });
    armFlush();
    window.addEventListener("pagehide", flush, { signal: runtime.signal });
    runtime.onTeardown(clearPending);
    return {
      report: (counters2, events) => {
        const clean = sanitizeDiagCounters(counters2);
        const cleanEvents = sanitizeDiagEvents(events, DIAG_EVENT_MAX + 1);
        if (Object.keys(clean).length === 0 && cleanEvents.length === 0) return;
        if (Object.keys(clean).length > 0) reports.add(clean);
        for (const event of cleanEvents) queued.push(event);
        armFlush();
      },
      note: (ev, data, lvl) => {
        diagLog(ev, data, lvl);
        armFlush();
      }
    };
  }
  var DIAG_REPORT_INTERVAL_MS, DIAG_EVENT_QUEUE_MAX;
  var init_content_diag = __esm({
    "src/content/content-diag.ts"() {
      "use strict";
      init_diag();
      init_diag_log();
      DIAG_REPORT_INTERVAL_MS = 5e3;
      DIAG_EVENT_QUEUE_MAX = 300;
    }
  });

  // src/shared/media-id.ts
  function isNumericMediaId(value) {
    return typeof value === "string" && NUMERIC_MEDIA_ID_RE.test(value);
  }
  var NUMERIC_MEDIA_ID_SOURCE, NUMERIC_MEDIA_ID_RE;
  var init_media_id = __esm({
    "src/shared/media-id.ts"() {
      "use strict";
      NUMERIC_MEDIA_ID_SOURCE = "\\d{5,20}";
      NUMERIC_MEDIA_ID_RE = new RegExp(`^${NUMERIC_MEDIA_ID_SOURCE}$`);
    }
  });

  // src/shared/story-mark.ts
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
  function isStoryPath(pathname) {
    return STORY_PATH.test(pathname);
  }
  function storyCardMark(pathname, domId) {
    const match = pathname.match(STORY_PATH);
    if (!match) return "";
    if (isStoryDomId(domId)) return `u:${match[1]}/${domId}`;
    return match[2] != null ? `p:${match[1]}/${match[2]}` : "";
  }
  function durableStoryMarkPortion(mark) {
    if (typeof mark !== "string" || !mark.startsWith("u:")) return void 0;
    const separator = mark.indexOf("#");
    const story = separator >= 0 ? mark.slice(0, separator) : mark;
    const match = story.match(/^u:([^/#]+)\/([^/#]+)$/);
    if (match == null || !isStoryDomId(match[2])) return void 0;
    return story;
  }
  function isDurableStoryMark(mark) {
    return durableStoryMarkPortion(mark) != null;
  }
  var STORY_PATH, STORY_DOM_ID, DECODED_STORY_DOM_ID_PREFIXES;
  var init_story_mark = __esm({
    "src/shared/story-mark.ts"() {
      "use strict";
      init_media_id();
      STORY_PATH = /\/stories\/([^/?#]+)(?:\/([^/?#]+))?/;
      STORY_DOM_ID = /^Uz[A-Za-z0-9_-]{10,252}={0,2}$/;
      DECODED_STORY_DOM_ID_PREFIXES = ["S:_ISC:", "S3:"];
    }
  });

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
  function fbcdnBackgroundUrl(backgroundImage) {
    if (!backgroundImage || backgroundImage === "none") return void 0;
    const m = backgroundImage.match(/url\(["']?(https?:[^"')]+)["']?\)/);
    if (!m || !isFbcdn(m[1]) || isStaticFbAsset(m[1])) return void 0;
    return m[1];
  }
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
  function makeItem(url, kind, source, origin, now, dash = false) {
    return { id: mediaId(url), url, kind: mediaKindFromUrl(url, kind) ?? kind, source, origin, dash, addedAt: now };
  }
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
  function sanitizeIncomingItems(raw, maxTotalBytes = Number.POSITIVE_INFINITY, now = Date.now()) {
    if (!Array.isArray(raw)) return [];
    if (!(maxTotalBytes > 0)) return [];
    const out = [];
    let totalBytes = 0;
    for (const r of raw.slice(0, MAX_ITEMS_PER_MESSAGE)) {
      const clean = normalizeMediaCandidate(r, now, false);
      if (clean == null) continue;
      const itemBytes = mediaItemWeight(clean);
      if (itemBytes > MAX_MEDIA_ITEM_BYTES) continue;
      if (totalBytes + itemBytes > maxTotalBytes) break;
      totalBytes += itemBytes;
      out.push(clean);
    }
    return out;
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
    const byId = new Map();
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
      const prev = byId.get(it.id);
      if (!prev) {
        byId.set(it.id, it);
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
        byId.set(it.id, enriched);
        changed = true;
      }
    };
    for (const raw of existing) insert(raw, true, false);
    for (const raw of incoming) insert(raw, false, true);
    return [Array.from(byId.values()), changed];
  }
  var MIN_MEDIA_DIMENSION_PX, DASH_BYTE_RANGE_PARAMS, DASH_BYTE_RANGE_RE, HIGHLIGHT_SEGMENT_RE, HIGHLIGHT_SOURCE_PARAM_RE, IMAGE_EXTENSIONS, AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, IMAGE_EXTENSION_RE, AUDIO_EXTENSION_RE, VIDEO_EXTENSION_RE, KNOWN_MEDIA_EXTENSION_RE, AUDIO_ENCODE_TAG_RE, REPRESENTATION_FIELDS, MEDIA_ID_MAX_LEN, lastEfgUrl, lastEfgValue, MEDIA_KINDS, MEDIA_SOURCES, ORIGINS, MAX_ITEMS_PER_MESSAGE, MAX_MEDIA_URL_LEN, MAX_TRACK_IDS, MAX_MEDIA_ITEM_BYTES, MAX_MEDIA_BATCH_BYTES, MAX_STORY_IDS, MAX_MEDIA_DIMENSION, MAX_TIME, MAX_CAPTURE_AGE_MS, MAX_CAPTURE_FUTURE_SKEW_MS, mediaItemWeightEncoder, mediaItemWeightCache;
  var init_media = __esm({
    "src/shared/media.ts"() {
      "use strict";
      init_story_mark();
      init_media_id();
      MIN_MEDIA_DIMENSION_PX = 200;
      DASH_BYTE_RANGE_PARAMS = ["bytestart", "byteend"];
      DASH_BYTE_RANGE_RE = new RegExp(`[?&](?:${DASH_BYTE_RANGE_PARAMS.join("|")})=`);
      HIGHLIGHT_SEGMENT_RE = /(?:^|\/)highlights?(?:\/|$)/i;
      HIGHLIGHT_SOURCE_PARAM_RE = /(?:^|_)highlights?(?:_|$)/i;
      IMAGE_EXTENSIONS = "avif|gif|jpe?g|png|webp";
      AUDIO_EXTENSIONS = "aac|m4a|mp3|ogg|opus|wav";
      VIDEO_EXTENSIONS = "m4v|mov|mp4|webm";
      IMAGE_EXTENSION_RE = new RegExp(`\\.(?:${IMAGE_EXTENSIONS})$`, "i");
      AUDIO_EXTENSION_RE = new RegExp(`\\.(?:${AUDIO_EXTENSIONS})$`, "i");
      VIDEO_EXTENSION_RE = new RegExp(`\\.(?:${VIDEO_EXTENSIONS})$`, "i");
      KNOWN_MEDIA_EXTENSION_RE = new RegExp(
        `\\.(?:${IMAGE_EXTENSIONS}|${AUDIO_EXTENSIONS}|${VIDEO_EXTENSIONS})$`,
        "i"
      );
      AUDIO_ENCODE_TAG_RE = /(?:^|[._-])audio(?:$|[._-])/i;
      REPRESENTATION_FIELDS = [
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
      MEDIA_ID_MAX_LEN = 256;
      lastEfgValue = null;
      MEDIA_KINDS = new Set(["video", "image", "audio"]);
      MEDIA_SOURCES = new Set(["reel", "story", "highlight", "video", "page"]);
      ORIGINS = new Set(["network", "graphql", "dom"]);
      MAX_ITEMS_PER_MESSAGE = 500;
      MAX_MEDIA_URL_LEN = 8192;
      MAX_TRACK_IDS = 64;
      MAX_MEDIA_ITEM_BYTES = 64 * 1024;
      MAX_MEDIA_BATCH_BYTES = 512 * 1024;
      MAX_STORY_IDS = 8;
      MAX_MEDIA_DIMENSION = 1e5;
      MAX_TIME = 864e13;
      MAX_CAPTURE_AGE_MS = 10 * 60 * 1e3;
      MAX_CAPTURE_FUTURE_SKEW_MS = 2 * 60 * 1e3;
      mediaItemWeightEncoder = new TextEncoder();
      mediaItemWeightCache = new WeakMap();
    }
  });

  // src/shared/acked-batch.ts
  function positiveInteger(value, name) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new RangeError(`${name} must be a positive integer`);
    }
  }
  function positiveFinite(value, name) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`${name} must be a positive finite number`);
    }
  }
  function createAckedBatch(options) {
    positiveInteger(options.maxBatch, "maxBatch");
    positiveInteger(options.maxPending, "maxPending");
    if (options.maxBatchWeight != null) positiveFinite(options.maxBatchWeight, "maxBatchWeight");
    if (options.maxPendingWeight != null) positiveFinite(options.maxPendingWeight, "maxPendingWeight");
    if (options.rotateAfterFailures != null) positiveInteger(options.rotateAfterFailures, "rotateAfterFailures");
    const queue = [];
    let totalWeight = 0;
    let inFlightCount = 0;
    let retryBatchLimit;
    let activePump;
    const weigh = (item) => {
      const value = options.weight?.(item) ?? 1;
      if (!Number.isFinite(value) || value < 0) throw new RangeError("weight(item) must be a finite non-negative number");
      return value;
    };
    const removeAt = (index) => {
      const [removed] = queue.splice(index, 1);
      totalWeight -= removed.weight;
      return removed;
    };
    const hasRoom = (additionalWeight) => queue.length < options.maxPending && totalWeight + additionalWeight <= (options.maxPendingWeight ?? Number.POSITIVE_INFINITY);
    const makeRoom = (additionalWeight, result) => {
      if (additionalWeight > (options.maxPendingWeight ?? Number.POSITIVE_INFINITY)) return false;
      while (!hasRoom(additionalWeight)) {
        if (options.overflow !== "drop-oldest" || inFlightCount >= queue.length) return false;
        removeAt(inFlightCount);
        result.dropped++;
      }
      return true;
    };
    const enqueueMany = (items) => {
      const result = { added: 0, merged: 0, dropped: 0 };
      for (const incoming of items) {
        const incomingWeight = weigh(incoming);
        const incomingKey = options.key?.(incoming);
        if (options.key != null) {
          let match = -1;
          for (let index = inFlightCount; index < queue.length; index++) {
            if (Object.is(queue[index].key, incomingKey)) {
              match = index;
              break;
            }
          }
          if (match >= 0) {
            const matchedEntry = queue[match];
            const merged = options.merge?.(matchedEntry.item, incoming) ?? matchedEntry.item;
            const mergedWeight = weigh(merged);
            const delta = mergedWeight - matchedEntry.weight;
            const pendingWeightLimit = options.maxPendingWeight ?? Number.POSITIVE_INFINITY;
            const evictionIndexes = [];
            let projectedWeight = totalWeight + delta;
            if (projectedWeight > pendingWeightLimit && options.overflow === "drop-oldest") {
              for (let index = inFlightCount; index < queue.length && projectedWeight > pendingWeightLimit; index++) {
                if (index === match) continue;
                evictionIndexes.push(index);
                projectedWeight -= queue[index].weight;
              }
            }
            if (projectedWeight > pendingWeightLimit) {
              result.dropped++;
              continue;
            }
            for (let index = evictionIndexes.length - 1; index >= 0; index--) {
              removeAt(evictionIndexes[index]);
              result.dropped++;
            }
            totalWeight += delta;
            matchedEntry.item = merged;
            matchedEntry.weight = mergedWeight;
            result.merged++;
            continue;
          }
        }
        if (!makeRoom(incomingWeight, result)) {
          result.dropped++;
          continue;
        }
        queue.push({ item: incoming, weight: incomingWeight, failures: 0, key: incomingKey });
        totalWeight += incomingWeight;
        result.added++;
      }
      return result;
    };
    const batchCount = () => {
      const limit = Math.min(options.maxBatch, retryBatchLimit ?? options.maxBatch, queue.length);
      const weightLimit = options.maxBatchWeight ?? Number.POSITIVE_INFINITY;
      let count = 0;
      let batchWeight = 0;
      while (count < limit) {
        const nextWeight = queue[count].weight;
        if (count > 0 && batchWeight + nextWeight > weightLimit) break;
        batchWeight += nextWeight;
        count++;
      }
      return Math.max(1, count);
    };
    const api = {
      enqueue(item) {
        return enqueueMany([item]);
      },
      enqueueMany,
      pump(send) {
        if (activePump != null) return activePump;
        const drain = async () => {
          while (queue.length > 0) {
            inFlightCount = batchCount();
            const batch = queue.slice(0, inFlightCount).map((entry) => entry.item);
            let acknowledged = false;
            try {
              acknowledged = await send(batch);
            } catch {
            }
            if (!acknowledged) {
              if (options.splitOnFailure && inFlightCount > 1) {
                retryBatchLimit = Math.max(1, Math.floor(inFlightCount / 2));
              } else if (inFlightCount === 1 && options.rotateAfterFailures != null) {
                queue[0].failures++;
                if (queue[0].failures >= options.rotateAfterFailures && queue.length > 1) {
                  const failed = queue.shift();
                  failed.failures = 0;
                  const keyOf = options.key;
                  const supersededByQueued = keyOf != null && queue.some((entry) => Object.is(keyOf(entry.item), keyOf(failed.item)));
                  if (supersededByQueued) {
                    totalWeight -= failed.weight;
                  } else {
                    queue.push(failed);
                  }
                  retryBatchLimit = void 0;
                }
              }
              inFlightCount = 0;
              return false;
            }
            for (let index = 0; index < inFlightCount; index++) totalWeight -= queue[index].weight;
            queue.splice(0, inFlightCount);
            inFlightCount = 0;
            retryBatchLimit = void 0;
          }
          return true;
        };
        activePump = drain().finally(() => {
          activePump = void 0;
          inFlightCount = 0;
        });
        return activePump;
      },
      get pending() {
        return queue.length;
      },
      get pendingWeight() {
        return totalWeight;
      }
    };
    return api;
  }
  var init_acked_batch = __esm({
    "src/shared/acked-batch.ts"() {
      "use strict";
    }
  });

  // src/shared/async.ts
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
  function exponentialBackoffMs(attempt, baseMs, capMs) {
    const exponent = Math.min(Math.max(0, attempt), 5);
    return Math.min(capMs, baseMs * 2 ** exponent);
  }
  var init_async = __esm({
    "src/shared/async.ts"() {
      "use strict";
    }
  });

  // src/content/content-media-relay.ts
  function setupMediaRelay(runtime, prerendering) {
    let isPrerendering = prerendering;
    let retryTimer;
    let retryFailures = 0;
    const delivery = createAckedBatch({
      maxBatch: MEDIA_BATCH_MAX_ITEMS,
      maxPending: MEDIA_QUEUE_MAX_ITEMS,
      weight: mediaItemWeight,
      maxBatchWeight: MAX_MEDIA_BATCH_BYTES,
      maxPendingWeight: MEDIA_QUEUE_MAX_BYTES,
      splitOnFailure: true,
      rotateAfterFailures: 3,
      // Prefer the newest cards (including the one the user just opened) over old prefetches.
      overflow: "drop-oldest",
      key: (item) => item.id,
      merge: (queued, incoming) => mergeMedia([queued], [incoming])[0][0] ?? incoming
    });
    const deliver = async (items) => {
      if (runtime.isDisposed() || !runtime.alive()) {
        runtime.teardown();
        return false;
      }
      try {
        const response = await withTimeout(
          chrome.runtime.sendMessage({ type: "MEDIA_FOUND", items: [...items], documentToken: runtime.documentToken }),
          MEDIA_ACK_TIMEOUT_MS,
          "MEDIA_FOUND acknowledgement timed out."
        );
        if (response?.ok === true) return true;
        if (response?.retryable === false && !isPrerendering) runtime.teardown();
        return false;
      } catch {
        if (!runtime.alive()) runtime.teardown();
        return false;
      }
    };
    async function pump() {
      if (runtime.isDisposed() || retryTimer !== void 0) return;
      const before = delivery.pending;
      const drained = await delivery.pump(deliver);
      if (drained || runtime.isDisposed() || delivery.pending === 0) {
        retryFailures = 0;
        return;
      }
      if (retryTimer !== void 0) return;
      retryFailures = delivery.pending < before ? 0 : Math.min(retryFailures + 1, 16);
      const retryMs = exponentialBackoffMs(retryFailures - 1, MEDIA_RETRY_BASE_MS, MEDIA_RETRY_MAX_MS);
      retryTimer = window.setTimeout(() => {
        retryTimer = void 0;
        void pump();
      }, retryMs);
    }
    runtime.onTeardown(() => {
      if (retryTimer !== void 0) clearTimeout(retryTimer);
    });
    return {
      relay: (items) => {
        if (items.length === 0) return;
        const result = delivery.enqueueMany(items);
        if (result.dropped > 0) console.warn(`[FaceScrap] media relay queue dropped ${result.dropped} items`);
        void pump();
      },
      setPrerendering: (value) => {
        isPrerendering = value;
      },
      pumpNow: () => {
        if (retryTimer !== void 0) {
          clearTimeout(retryTimer);
          retryTimer = void 0;
        }
        retryFailures = 0;
        void pump();
      }
    };
  }
  var MEDIA_ACK_TIMEOUT_MS, MEDIA_RETRY_BASE_MS, MEDIA_RETRY_MAX_MS, MEDIA_BATCH_MAX_ITEMS, MEDIA_QUEUE_MAX_ITEMS, MEDIA_QUEUE_MAX_BYTES;
  var init_content_media_relay = __esm({
    "src/content/content-media-relay.ts"() {
      "use strict";
      init_acked_batch();
      init_async();
      init_media();
      MEDIA_ACK_TIMEOUT_MS = 5e3;
      MEDIA_RETRY_BASE_MS = 500;
      MEDIA_RETRY_MAX_MS = 1e4;
      MEDIA_BATCH_MAX_ITEMS = 64;
      MEDIA_QUEUE_MAX_ITEMS = 2e3;
      MEDIA_QUEUE_MAX_BYTES = 8 * 1024 * 1024;
    }
  });

  // src/content/content-dom-scan.ts
  function currentMediaSource() {
    return mediaSourceFromLocation(location.pathname, location.search);
  }
  function domCaptureSignature(item) {
    return `${item.kind}|${item.source}|${item.url}|${item.width ?? ""}x${item.height ?? ""}|${item.thumbUrl ?? ""}`;
  }
  function setupDomScan(runtime, deps) {
    const signatures = new Map();
    const loadedBuffer = [];
    const pendingMedia = new Set();
    const pendingSubtrees = new Set();
    let scanTimer;
    const changedOnly = (items) => {
      const changed = [];
      for (const item of items) {
        const signature = domCaptureSignature(item);
        if (signatures.get(item.id) === signature) continue;
        if (!signatures.has(item.id) && signatures.size >= MEDIA_QUEUE_MAX_ITEMS) {
          signatures.delete(signatures.keys().next().value);
        }
        signatures.set(item.id, signature);
        changed.push(item);
      }
      return changed;
    };
    const usableImage = (img, src) => (
      // isStaticFbAsset: rsrc.php sprites/emoji are fbcdn-hosted UI chrome, not media.
      Boolean(src) && isFbcdn(src) && !isStaticFbAsset(src) && img.naturalWidth >= MIN_MEDIA_DIMENSION_PX && img.naturalHeight >= MIN_MEDIA_DIMENSION_PX
    );
    const captureImage = (img, source, now) => {
      const src = img.currentSrc || img.src;
      if (!usableImage(img, src)) return;
      const item = makeItem(src, "image", source, "dom", now);
      item.width = img.naturalWidth;
      item.height = img.naturalHeight;
      return item;
    };
    const queueMediaTarget = (element) => {
      if (element?.localName === "img" || element?.localName === "video") {
        pendingMedia.add(element);
      } else if (element?.localName === "picture") {
        for (const img of element.querySelectorAll("img")) pendingMedia.add(img);
      }
    };
    const scan = () => {
      deps.scheduleTheme();
      const out = loadedBuffer.splice(0);
      const now = Date.now();
      const source = currentMediaSource();
      for (const subtree of pendingSubtrees) {
        if (!subtree.isConnected) continue;
        for (const media of subtree.querySelectorAll("img, video")) pendingMedia.add(media);
      }
      pendingSubtrees.clear();
      for (const media of pendingMedia) {
        if (!media.isConnected) continue;
        if (media.localName === "img") {
          const item = captureImage(media, source, now);
          if (item) out.push(item);
          continue;
        }
        const src = media.currentSrc || media.src;
        const poster = media.poster && isFbcdn(media.poster) ? media.poster : void 0;
        if (src && !src.startsWith("blob:") && isFbcdn(src)) {
          const item = makeItem(src, "video", source, "dom", now);
          if (poster) item.thumbUrl = poster;
          out.push(item);
        }
        if (poster) out.push(makeItem(poster, "image", source, "dom", now));
      }
      pendingMedia.clear();
      diagBump("captureDom", out.length);
      const relayed = changedOnly(out);
      if (out.length > 0) deps.note("domScan", { found: out.length, relayed: relayed.length });
      deps.reportDiag(diagDrain());
      deps.relay(relayed);
    };
    const throttledScan = () => {
      if (scanTimer !== void 0) return;
      scanTimer = window.setTimeout(() => {
        scanTimer = void 0;
        scan();
      }, SCAN_THROTTLE_MS);
    };
    const scanInitialMedia = () => {
      if (scanTimer !== void 0) clearTimeout(scanTimer);
      scanTimer = void 0;
      pendingSubtrees.clear();
      for (const media of document.querySelectorAll("img, video")) pendingMedia.add(media);
      scan();
    };
    document.addEventListener(
      "load",
      (event) => {
        const img = event.target;
        if (!(img instanceof HTMLImageElement)) return;
        const item = captureImage(img, currentMediaSource(), Date.now());
        if (!item) return;
        if (loadedBuffer.length >= MEDIA_QUEUE_MAX_ITEMS) loadedBuffer.shift();
        loadedBuffer.push(item);
        throttledScan();
        deps.onImageLoaded();
      },
      { capture: true, signal: runtime.signal }
    );
    const observer = new MutationObserver((records) => {
      // A feed can keep thousands of old nodes. Only inspect the affected media and added subtrees.
      for (const record of records) {
        const target = record.target;
        if (record.type === "attributes") {
          queueMediaTarget(target.localName === "source" ? target.parentElement : target);
          continue;
        }
        if (target.localName === "video" || target.localName === "picture") queueMediaTarget(target);
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.localName === "img" || node.localName === "video") pendingMedia.add(node);
          if (node.firstElementChild != null) pendingSubtrees.add(node);
        }
      }
      if (pendingMedia.size > 0 || pendingSubtrees.size > 0) throttledScan();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["src", "srcset", "poster"] });
    // Reused players can keep their previous currentSrc until source selection
    // finishes. Capture the selected resource even without another DOM mutation.
    document.addEventListener("loadedmetadata", (event) => {
      if (!(event.target instanceof HTMLVideoElement)) return;
      pendingMedia.add(event.target);
      throttledScan();
    }, { capture: true, signal: runtime.signal });
    // Recovery may start after DOMContentLoaded. Loads and mutations cover later media.
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", scanInitialMedia, { once: true, signal: runtime.signal });
    } else {
      scanInitialMedia();
    }
    runtime.onTeardown(() => {
      if (scanTimer !== void 0) clearTimeout(scanTimer);
      observer.disconnect();
      pendingMedia.clear();
      pendingSubtrees.clear();
      loadedBuffer.length = 0;
    });
  }
  var SCAN_THROTTLE_MS;
  var init_content_dom_scan = __esm({
    "src/content/content-dom-scan.ts"() {
      "use strict";
      init_diag();
      init_media();
      init_content_media_relay();
      SCAN_THROTTLE_MS = 1200;
    }
  });

  // src/content/content-ingress-limits.ts
  function createMediaIngressBudget(now) {
    return createTokenBudget({
      capacityItems: MEDIA_INGRESS_CAPACITY_ITEMS,
      capacityBytes: MEDIA_INGRESS_CAPACITY_BYTES,
      refillItemsPerMs: MEDIA_INGRESS_CAPACITY_ITEMS / MEDIA_INGRESS_REFILL_MS,
      refillBytesPerMs: MEDIA_INGRESS_CAPACITY_BYTES / MEDIA_INGRESS_REFILL_MS,
      now
    });
  }
  function createNavIngressBudget(now) {
    return createTokenBudget({
      capacityItems: 3,
      capacityBytes: 3,
      refillItemsPerMs: 1 / 2e3,
      refillBytesPerMs: 1 / 2e3,
      now
    });
  }
  function createDiagIngressBudget(now) {
    return createTokenBudget({
      capacityItems: 4,
      capacityBytes: 4,
      refillItemsPerMs: 1 / 2e3,
      refillBytesPerMs: 1 / 2e3,
      now
    });
  }
  function createTokenBudget(options) {
    let remainingItems = options.capacityItems;
    let remainingBytes = options.capacityBytes;
    let updatedAt = options.now ?? 0;
    const refill = (now) => {
      if (!Number.isFinite(now) || now <= updatedAt) return;
      const elapsed = now - updatedAt;
      updatedAt = now;
      remainingItems = Math.min(
        options.capacityItems,
        remainingItems + elapsed * options.refillItemsPerMs
      );
      remainingBytes = Math.min(
        options.capacityBytes,
        remainingBytes + elapsed * options.refillBytesPerMs
      );
    };
    return {
      tryTake(items, bytes, now) {
        if (!Number.isFinite(items) || !Number.isFinite(bytes) || items < 0 || bytes < 0 || items > options.capacityItems || bytes > options.capacityBytes) {
          return false;
        }
        refill(now);
        const itemTolerance = Number.EPSILON * Math.max(1, options.capacityItems) * 4;
        const byteTolerance = Number.EPSILON * Math.max(1, options.capacityBytes) * 4;
        if (items - remainingItems > itemTolerance || bytes - remainingBytes > byteTolerance) return false;
        remainingItems = Math.max(0, remainingItems - items);
        remainingBytes = Math.max(0, remainingBytes - bytes);
        return true;
      },
      get remainingItems() {
        return remainingItems;
      },
      get remainingBytes() {
        return remainingBytes;
      }
    };
  }
  var MEDIA_INGRESS_CAPACITY_ITEMS, MEDIA_INGRESS_CAPACITY_BYTES, MEDIA_INGRESS_REFILL_MS;
  var init_content_ingress_limits = __esm({
    "src/content/content-ingress-limits.ts"() {
      "use strict";
      MEDIA_INGRESS_CAPACITY_ITEMS = 5e3;
      MEDIA_INGRESS_CAPACITY_BYTES = 32 * 1024 * 1024;
      MEDIA_INGRESS_REFILL_MS = 2e4;
    }
  });

  // src/content/content-page-hook.ts
  function setupPageHookIngress(runtime, deps) {
    const mediaBudget = createMediaIngressBudget(performance.now());
    const navBudget = createNavIngressBudget(performance.now());
    const diagBudget = createDiagIngressBudget(performance.now());
    window.addEventListener(
      "message",
      (e) => {
        if (e.source !== window) return;
        const data = e.data;
        if (!data || data.__vpData !== true) return;
        if (data.diag !== void 0 || data.log !== void 0) {
          if (diagBudget.tryTake(1, 1, performance.now())) deps.reportDiag(data.diag, data.log);
          return;
        }
        if (data.nav === true) {
          if (navBudget.tryTake(1, 1, performance.now())) deps.onNavigation();
          return;
        }
        if (!Array.isArray(data.items) || data.items.length > MAX_ITEMS_PER_MESSAGE) return;
        const items = sanitizeIncomingItems(data.items, MEDIA_QUEUE_MAX_BYTES);
        if (items.length === 0) return;
        let bytes = 0;
        for (const item of items) bytes += mediaItemWeight(item);
        if (!mediaBudget.tryTake(items.length, bytes, performance.now())) {
          diagBump("mediaIngressRejected");
          return;
        }
        deps.relay(items);
      },
      { signal: runtime.signal }
    );
  }
  var init_content_page_hook = __esm({
    "src/content/content-page-hook.ts"() {
      "use strict";
      init_diag();
      init_media();
      init_content_ingress_limits();
      init_content_media_relay();
    }
  });

  // src/shared/acked-latest.ts
  function createAckedLatest() {
    let committedKey = "";
    let pending;
    return {
      offer(key, value) {
        if (key === committedKey) {
          if (pending != null && pending.key !== key) {
            pending = { key, value, inFlight: false };
            return true;
          }
          return false;
        }
        if (pending?.key !== key) pending = { key, value, inFlight: false };
        return true;
      },
      async pump(send) {
        const entry = pending;
        if (entry == null || entry.inFlight) return;
        entry.inFlight = true;
        let outcome = "retry";
        try {
          outcome = await send(entry.value);
        } catch {
        }
        if (pending !== entry) return;
        entry.inFlight = false;
        if (outcome === "accepted") {
          committedKey = entry.key;
          pending = void 0;
        } else if (outcome === "refresh") {
          pending = void 0;
        }
      },
      invalidateCommitted() {
        committedKey = "";
      }
    };
  }
  var init_acked_latest = __esm({
    "src/shared/acked-latest.ts"() {
      "use strict";
    }
  });

  // src/shared/playing-clock.ts
  function playingTimestampIsFutureEpoch(storedAt, receivedAt) {
    return Number.isFinite(storedAt) && Number.isFinite(receivedAt) && storedAt > receivedAt + MAX_PLAYING_FUTURE_SKEW_MS;
  }
  function nextPlayingDetectedAt(previous, wallNow) {
    if (!Number.isFinite(previous)) return wallNow;
    if (playingTimestampIsFutureEpoch(previous, wallNow)) return wallNow;
    return previous >= wallNow ? previous + PLAYING_TIME_EPSILON_MS : wallNow;
  }
  var MAX_PLAYING_FUTURE_SKEW_MS, PLAYING_TIME_EPSILON_MS;
  var init_playing_clock = __esm({
    "src/shared/playing-clock.ts"() {
      "use strict";
      MAX_PLAYING_FUTURE_SKEW_MS = 1e3;
      PLAYING_TIME_EPSILON_MS = 1e-3;
    }
  });

  // src/shared/centre-video.ts
  function discardPlaceholderCoverEvidence(ids, covers, coverIds, coverSharesCard = false) {
    if (coverSharesCard) return;
    for (const id of coverIds) ids.delete(id);
    covers.length = 0;
  }
  function coverSharesVideoCard(video, cover, contains) {
    const parent = video?.parentElement;
    if (parent == null || cover == null) return false;
    return contains(parent, cover);
  }
  function pickBestVideoIndex(candidates, gotCover) {
    let best;
    let bestScore = -1;
    candidates.forEach((c, i) => {
      if (c.ended) return;
      if (gotCover && (c.paused || !c.containsCentre)) return;
      if (c.vw < MIN_VISIBLE_PX || c.vh < MIN_VISIBLE_PX) return;
      const score = c.vw * c.vh + (c.paused ? 0 : 4e9) + (c.containsCentre ? 2e9 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return best;
  }
  var MIN_VISIBLE_PX;
  var init_centre_video = __esm({
    "src/shared/centre-video.ts"() {
      "use strict";
      MIN_VISIBLE_PX = 100;
    }
  });

  // src/shared/video-mark.ts
  function combineVideoMark(mark, rid) {
    return rid != null ? `${mark}:rid:${rid}` : mark;
  }
  function createVideoMarkFactory(epoch) {
    const marks = new WeakMap();
    let sequence = 0;
    return (key, src) => {
      if (src && !src.startsWith("blob:")) {
        marks.delete(key);
        return src.replace(/#/g, "").slice(0, 200);
      }
      const existing = marks.get(key);
      if (existing != null && (!src || !existing.src || existing.src === src)) {
        // Empty src while loading does not identify a different stream. Adopt
        // the first blob, but retain its URL through temporary empty states.
        if (src) existing.src = src;
        return existing.mark;
      }
      const mark = `vm:${epoch}:${++sequence}`;
      marks.set(key, { src: src || "", mark });
      return mark;
    };
  }
  var init_video_mark = __esm({
    "src/shared/video-mark.ts"() {
      "use strict";
    }
  });

  // src/content/detection-frame.ts
  function createFrameCoalescer(run, requestFrame, cancelFrame) {
    let pending;
    return {
      request() {
        if (pending !== void 0) return;
        pending = requestFrame(() => {
          pending = void 0;
          run();
        });
      },
      cancel() {
        if (pending === void 0) return;
        const handle = pending;
        pending = void 0;
        cancelFrame(handle);
      }
    };
  }
  function createWindowFrameCoalescer(run, usesAnimation) {
    return createFrameCoalescer(
      run,
      (callback) => usesAnimation ? window.requestAnimationFrame(callback) : window.setTimeout(callback, 0),
      (handle) => {
        if (usesAnimation && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(handle);
        else clearTimeout(handle);
      }
    );
  }
  var init_detection_frame = __esm({
    "src/content/detection-frame.ts"() {
      "use strict";
    }
  });

  // src/shared/appearance.ts
  var ACCENTS, DEFAULT_ACCENT, PANEL_TINTS, DEFAULT_TINT, BACKDROPS, CORNERS;
  var init_appearance = __esm({
    "src/shared/appearance.ts"() {
      "use strict";
      ACCENTS = [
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
      DEFAULT_ACCENT = "brand";
      PANEL_TINTS = [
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
      DEFAULT_TINT = "slate";
      BACKDROPS = ["solid", "frosted", "glass"];
      CORNERS = ["sharp", "soft", "round"];
    }
  });

  // src/shared/settings.ts
  function isAssignableKey(key) {
    return typeof key === "string" && key.length === 1 && key.trim().length === 1;
  }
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
  var KEY_ACTIONS, DEFAULT_KEYMAP, DEFAULT_SETTINGS, SETTINGS_KEY, QUALITY, ORDER, COLUMN_CHOICES, THEME, SETTINGS_FIELDS, isNonNegativeSafeInteger, settingsPatchWriter;
  var init_settings = __esm({
    "src/shared/settings.ts"() {
      "use strict";
      init_appearance();
      KEY_ACTIONS = [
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
      DEFAULT_KEYMAP = {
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
      DEFAULT_SETTINGS = {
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
      SETTINGS_KEY = "settings";
      QUALITY = ["highest", "lowest", "ask"];
      ORDER = ["newest", "oldest"];
      COLUMN_CHOICES = [1, 2, 3, 4];
      THEME = ["auto", "light", "dark"];
      SETTINGS_FIELDS = Object.keys(DEFAULT_SETTINGS);
      isNonNegativeSafeInteger = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
      settingsPatchWriter = createSettingsPatchWriter();
    }
  });

  // src/shared/i18n.ts
  function t(key) {
    return MESSAGES[currentLang][key];
  }
  var MESSAGES, currentLang;
  var init_i18n = __esm({
    "src/shared/i18n.ts"() {
      "use strict";
      MESSAGES = {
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
          nowEmptyTitle: "No media selected",
          nowEmptyBody: "Open a photo or play a video on this tab to see it here.",
          nowEmptyPromise: "Media detection stays in this browser. Files download only when you choose to save.",
          privacyLink: "Privacy policy",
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
          selectAll: "Select all",
          deselectAll: "Deselect all",
          selectItem: "Select",
          cardPhoto: "Photo",
          badgeOnDisk: "On disk",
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
          nowEmptyTitle: "Ningún medio seleccionado",
          nowEmptyBody: "Abre una foto o reproduce un vídeo en esta pestaña para verlo aquí.",
          nowEmptyPromise: "Las capturas se procesan en este navegador. Solo se descargan archivos cuando eliges guardar.",
          privacyLink: "Política de privacidad",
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
          selectAll: "Seleccionar todo",
          deselectAll: "Quitar selecci\xF3n",
          selectItem: "Seleccionar",
          cardPhoto: "Foto",
          badgeOnDisk: "En disco",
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
      currentLang = "en";
    }
  });

  // src/content/download-overlay.ts
  function visibleOverlayRect(el, win) {
    if (!el.isConnected) return void 0;
    const bounds = el.getBoundingClientRect();
    let left = Math.max(0, bounds.left);
    let top = Math.max(0, bounds.top);
    let right = Math.min(win.innerWidth, bounds.right);
    let bottom = Math.min(win.innerHeight, bounds.bottom);
    // A feed photo can extend above/below its cropped container. Its raw DOM
    // rectangle is not necessarily the part Facebook actually paints.
    for (let node = el; node; node = node.parentElement) {
      const style = win.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || style.opacity === "0") return void 0;
      if (node === el) continue;
      const clipX = /^(hidden|clip|scroll|auto)$/.test(style.overflowX);
      const clipY = /^(hidden|clip|scroll|auto)$/.test(style.overflowY);
      if (!clipX && !clipY) continue;
      const r = node.getBoundingClientRect();
      const sx = node.offsetWidth ? r.width / node.offsetWidth : 1;
      const sy = node.offsetHeight ? r.height / node.offsetHeight : 1;
      if (clipX) {
        left = Math.max(left, r.left + node.clientLeft * sx);
        right = Math.min(right, r.left + (node.clientLeft + node.clientWidth) * sx);
      }
      if (clipY) {
        top = Math.max(top, r.top + node.clientTop * sy);
        bottom = Math.min(bottom, r.top + (node.clientTop + node.clientHeight) * sy);
      }
    }
    if (right - left < FALLBACK_SIZE_PX + 2 * INSET_PX || bottom - top < FALLBACK_SIZE_PX + 2 * INSET_PX) return void 0;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  function overlayOwnsPoint(doc, media, x, y) {
    if (typeof doc.elementsFromPoint !== "function") return true;
    for (const el of doc.elementsFromPoint(x, y)) {
      if (el.id === HOST_ID) continue;
      // Transparent links wrapping a photo are valid; a sibling menu/control
      // inside the same post is not. Never grant ownership to the whole card.
      return el === media || media.contains(el) || el.contains(media);
    }
    return false;
  }
  function pickAnchorElement(doc, win) {
    const cx = win.innerWidth / 2;
    const cy = win.innerHeight / 2;
    const score = (el) => {
      const r = visibleOverlayRect(el, win);
      if (!r) return void 0;
      const covers = r.left <= cx && r.right >= cx && r.top <= cy && r.bottom >= cy;
      const exposed = covers && overlayOwnsPoint(doc, el, cx, cy);
      return (exposed ? 2e9 : covers ? 1e9 : 0) + r.width * r.height;
    };
    let best;
    let bestScore = 0;
    for (const el of doc.querySelectorAll("video")) {
      const s = score(el);
      if (s != null && s > bestScore) {
        best = el;
        bestScore = s;
      }
    }
    for (const el of doc.querySelectorAll("img")) {
      const r = el.getBoundingClientRect();
      if (r.width < MIN_IMAGE_PX || r.height < MIN_IMAGE_PX) continue;
      const url = el.currentSrc || el.src;
      if (!isFbcdn(url) || isStaticFbAsset(url)) continue;
      const s = score(el);
      if (s != null && s > bestScore) {
        best = el;
        bestScore = s;
      }
    }
    if (typeof doc.elementsFromPoint !== "function") return best;
    for (const el of doc.elementsFromPoint(cx, cy)) {
      const r = el.getBoundingClientRect();
      if (r.width < MIN_IMAGE_PX || r.height < MIN_IMAGE_PX) continue;
      if (fbcdnBackgroundUrl(win.getComputedStyle(el).backgroundImage) == null) continue;
      const s = score(el);
      if (s != null && s > bestScore) {
        best = el;
        bestScore = s;
      }
    }
    return best;
  }
  function createDownloadOverlay(ports) {
    const doc = ports.doc ?? document;
    const win = ports.win ?? window;
    let host;
    let root;
    let wrap;
    let trigger;
    let menu;
    let anchor;
    let labels = [];
    let download;
    let disposed = false;
    let frame;
    let geometryTimer;
    let holdUntil = 0;
    let generation = 0;
    let query;
    const queryTimers = new Set();
    function snapshot(el) {
      if (!el) return void 0;
      const kind = el.localName === "video" ? "video" : "image";
      const identity = ports.identifyMedia?.(el) ?? {
        kind,
        url: el.currentSrc || el.src || fbcdnBackgroundUrl(win.getComputedStyle(el).backgroundImage) || "",
        vid: reelVideoId(el) ?? "",
        mark: storyCardMark2(el)
      };
      return { el, kind, identity, stream: el.srcObject, key: [el.currentSrc, el.src, el.poster,
        kind === "image" && el.localName !== "img" ? win.getComputedStyle(el).backgroundImage : "",
        reelVideoId(el), storyCardMark2(el)].join("|") };
    }
    function sameMedia(a, b) {
      return a != null && b != null && a.el === b.el && a.key === b.key && a.stream === b.stream;
    }
    function sameIdentity(a, b) {
      return a != null && b != null && a.kind === b.kind && a.url === b.url && a.vid === b.vid && a.mark === b.mark;
    }
    function current() {
      return doc.hidden ? void 0 : snapshot(pickAnchorElement(doc, win));
    }
    function forgetAnchor() {
      anchor = void 0;
      download = void 0;
      holdUntil = 0;
      resizeObserver?.disconnect();
      show(false);
    }
    function build() {
      if (host || disposed) return;
      host = doc.createElement("div");
      host.id = HOST_ID;
      host.style.cssText = "all: initial; position: static;";
      root = host.attachShadow({ mode: "closed" });
      const style = doc.createElement("style");
      style.textContent = CSS;
      wrap = doc.createElement("div");
      wrap.className = "wrap";
      trigger = doc.createElement("button");
      trigger.className = "trigger";
      trigger.type = "button";
      trigger.setAttribute("aria-expanded", "false");
      menu = doc.createElement("div");
      menu.className = "menu";
      menu.setAttribute("role", "menu");
      wrap.append(trigger, menu);
      root.append(style, wrap);
      doc.documentElement.appendChild(host);
      trigger.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (download || !sameMedia(anchor, current()) || !place()) {
          trackGeometry();
          return;
        }
        if (labels.length === 0) void start(void 0);
        else toggleMenu();
      });
      for (const type of ["pointerdown", "mousedown", "click"]) {
        wrap.addEventListener(type, (e) => e.stopPropagation());
      }
      root.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeMenu();
      });
    }
    function toggleMenu() {
      if (!menu || !trigger) return;
      const open = menu.getAttribute("data-open") === "1";
      if (open) closeMenu();
      else {
        menu.setAttribute("data-open", "1");
        trigger.setAttribute("aria-expanded", "true");
        menu.querySelector("button")?.focus();
      }
    }
    function closeMenu() {
      menu?.removeAttribute("data-open");
      trigger?.setAttribute("aria-expanded", "false");
    }
    function renderMenu() {
      if (!menu) return;
      menu.textContent = "";
      for (const label of labels) {
        const item = doc.createElement("button");
        item.type = "button";
        item.setAttribute("role", "menuitem");
        item.textContent = label;
        item.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          void start(label);
        });
        menu.appendChild(item);
      }
      menu.setAttribute("aria-label", t("overlayPickQuality"));
    }
    function setTriggerState(glyph, key) {
      if (!trigger) return;
      trigger.textContent = "";
      const svg = doc.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      for (const d of GLYPHS[glyph]) {
        const path = doc.createElementNS(SVG_NS, "path");
        path.setAttribute("d", d);
        svg.appendChild(path);
      }
      trigger.appendChild(svg);
      const label = t(key);
      trigger.setAttribute("aria-label", label);
      trigger.title = label;
      trigger.toggleAttribute("data-busy", key === "overlayWorking");
    }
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
    async function start(label) {
      if (disposed || download || !ports.isAlive()) return;
      if (!sameMedia(anchor, current()) || !place()) {
        trackGeometry();
        return;
      }
      const request = { anchor };
      download = request;
      closeMenu();
      setTriggerState("idle", "overlayWorking");
      try {
        const send = (message) => ports.sendMessage(message);
        const accepted = await send({
          type: "FACESCRAP_REQUEST_PLAYING_DOWNLOAD",
          label,
          anchor: request.anchor.identity
        });
        const response = await waitForDownloadJob(send, accepted, () => !disposed && download === request && ports.isAlive());
        if (disposed || download !== request || !sameMedia(request.anchor, current())) return;
        setTriggerState(response?.ok ? "done" : "failed", response?.ok ? "overlayDone" : "overlayFailed");
      } catch (error) {
        ports.onError?.(error);
        if (!disposed && download === request && sameMedia(request.anchor, current())) setTriggerState("failed", "overlayFailed");
      } finally {
        if (download === request) {
          download = void 0;
          holdUntil = Date.now() + RESULT_HOLD_MS;
        }
      }
    }
    function place() {
      if (!wrap || !anchor || doc.hidden) return false;
      const rect = visibleOverlayRect(anchor.el, win);
      if (!rect) return false;
      const size = FALLBACK_SIZE_PX;
      const right = Math.floor(rect.right - INSET_PX);
      const top = Math.ceil(rect.top + INSET_PX);
      // Check the entire target, not only its centre: menus and fixed headers
      // must not end up under a high-z-index download button.
      for (const x of [right - size + 1, right - 1]) {
        for (const y of [top + 1, top + size - 1]) {
          if (!overlayOwnsPoint(doc, anchor.el, x, y)) return false;
        }
      }
      wrap.style.left = `${right}px`;
      wrap.style.top = `${top}px`;
      wrap.style.setProperty("--menu-width", `${rect.width - 2 * INSET_PX}px`);
      wrap.style.setProperty("--menu-height", `${Math.max(0, rect.bottom - top - size - 6 - INSET_PX)}px`);
      wrap.style.transform = "translateX(-100%)";
      return true;
    }
    function show(visible) {
      if (!wrap) return;
      if (visible) wrap.setAttribute("data-show", "1");
      else {
        wrap.removeAttribute("data-show");
        closeMenu();
      }
    }
    function trackGeometry() {
      if (disposed || !anchor) return;
      if (frame !== void 0) return;
      frame = win.requestAnimationFrame(() => {
        frame = void 0;
        if (!ports.isAlive()) {
          dispose();
          return;
        }
        const next = current();
        if (!anchor?.el.isConnected || !sameMedia(anchor, snapshot(anchor.el)) || next && !sameMedia(anchor, next)) {
          ++generation;
          forgetAnchor();
          return;
        }
        if (!next) {
          show(false);
          return;
        }
        show(place());
      });
    }
    const onScrollOrResize = () => trackGeometry();
    const resizeObserver = typeof win.ResizeObserver === "function" ? new win.ResizeObserver(trackGeometry) : void 0;
    const mutationObserver = typeof win.MutationObserver === "function" ? new win.MutationObserver(() => {
      if (disposed || !anchor || geometryTimer !== void 0) return;
      geometryTimer = win.setTimeout(() => {
        geometryTimer = void 0;
        trackGeometry();
      }, 80);
    }) : void 0;
    async function refresh(options) {
      if (disposed) return;
      if (!ports.isAlive()) {
        dispose();
        return;
      }
      if (options?.mediaChanged === true) {
        forgetAnchor();
      }
      const target = current();
      if (!target) {
        ++generation;
        forgetAnchor();
        return;
      }
      if (anchor && !sameMedia(anchor, target)) forgetAnchor();
      if (query && query.generation === generation && sameMedia(query.target, target) && !options?.mediaChanged) return query.promise;
      const request = { generation: ++generation, target };
      query = request;
      request.promise = loadOptions(request);
      return request.promise;
    }
    async function loadOptions(request) {
      let timer;
      let response;
      try {
        response = await Promise.race([
          ports.sendMessage({ type: "FACESCRAP_PLAYING_DOWNLOAD_OPTIONS", anchor: request.target.identity }),
          new Promise((_, reject) => {
            timer = win.setTimeout(() => reject(new Error("Download options timed out.")), OPTIONS_TIMEOUT_MS);
            queryTimers.add(timer);
          })
        ]);
      } catch (error) {
        if (disposed || request.generation !== generation) return;
        ports.onError?.(error);
        forgetAnchor();
        return;
      } finally {
        win.clearTimeout(timer);
        queryTimers.delete(timer);
        if (query === request) query = void 0;
      }
      if (disposed || request.generation !== generation) return;
      if (!sameMedia(request.target, current())) {
        forgetAnchor();
        return;
      }
      const media = response?.ok ? response.media : void 0;
      if (!media || media.kind !== request.target.kind || !sameIdentity(response.anchor, request.target.identity)) {
        forgetAnchor();
        return;
      }
      build();
      if (!sameMedia(anchor, request.target)) {
        resizeObserver?.disconnect();
        // Observe the crop as well as the media: lazy-loaded content can move
        // or resize either without a window resize/scroll event.
        for (let node = request.target.el; node; node = node.parentElement) resizeObserver?.observe(node);
      }
      anchor = request.target;
      const nextLabels = media.kind === "video" && Array.isArray(media.labels) ? media.labels : [];
      if (nextLabels.join("|") !== labels.join("|")) {
        labels = nextLabels;
        renderMenu();
      }
      if (!download && Date.now() >= holdUntil) setTriggerState("idle", "overlayDownload");
      show(place());
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      ++generation;
      if (frame !== void 0) win.cancelAnimationFrame(frame);
      if (geometryTimer !== void 0) win.clearTimeout(geometryTimer);
      for (const timer of queryTimers) win.clearTimeout(timer);
      queryTimers.clear();
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      win.removeEventListener("scroll", onScrollOrResize, true);
      win.removeEventListener("resize", onScrollOrResize);
      doc.removeEventListener("visibilitychange", onScrollOrResize);
      host?.remove();
      host = void 0;
      root = void 0;
      wrap = void 0;
      trigger = void 0;
      menu = void 0;
    }
    win.addEventListener("scroll", onScrollOrResize, true);
    win.addEventListener("resize", onScrollOrResize);
    doc.addEventListener("visibilitychange", onScrollOrResize);
    mutationObserver?.observe(doc.documentElement, { subtree: true, childList: true, attributes: true,
      attributeFilter: ["src", "srcset", "poster", "data-video-id", "data-id", "style", "class", "hidden"] });
    return {
      refresh,
      showResult: (ok) => {
        if (disposed || download || !wrap || !sameMedia(anchor, current())) return;
        setTriggerState(ok ? "done" : "failed", ok ? "overlayDone" : "overlayFailed");
        holdUntil = Date.now() + RESULT_HOLD_MS;
      },
      dispose
    };
  }
  var MIN_IMAGE_PX, INSET_PX, FALLBACK_SIZE_PX, RESULT_HOLD_MS, OPTIONS_TIMEOUT_MS, HOST_ID, GLYPHS, SVG_NS, CSS;
  var init_download_overlay = __esm({
    "src/content/download-overlay.ts"() {
      "use strict";
      init_i18n();
      init_media();
      MIN_IMAGE_PX = 180;
      INSET_PX = 12;
      FALLBACK_SIZE_PX = 32;
      RESULT_HOLD_MS = 2500;
      OPTIONS_TIMEOUT_MS = 5000;
      HOST_ID = "vp-actions-root";
      GLYPHS = {
    // Arrow (stem 4.0 wide, head 11.6) over its tray. 16.3% ink, 15.5 tall.
    idle: [
      "M10 4.4h4v5.2h3.8L12 15.4 6.2 9.6h3.8z",
      "M6.5 16.9h11a1.5 1.5 0 0 1 0 3H6.5a1.5 1.5 0 0 1 0-3z"
    ],
    // The two result glyphs are single strokes, so they need more thickness to
    // carry the same weight: 15.6% and 16.5% ink.
    done: ["M9.45 19.4 3.1 13.05l3.05-3.05 3.3 3.3 8.35-8.35 3.05 3.05z"],
    failed: [
      "M18.8 7.6 16.4 5.2 12 9.6 7.6 5.2 5.2 7.6 9.6 12 5.2 16.4 7.6 18.8 12 14.4 16.4 18.8 18.8 16.4 14.4 12z"
    ]
  };
      SVG_NS = "http://www.w3.org/2000/svg";
      CSS = `
:host { all: initial; }
.wrap {
  position: fixed;
  z-index: 2147483000;
  display: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  font: 700 12.5px/1.2 -apple-system, "Segoe UI", system-ui, sans-serif;
}
.wrap[data-show="1"] { display: flex; }
button {
  font: inherit;
  color: #fff;
  border: 0;
  border-radius: 999px;
  background: transparent;
  cursor: pointer;
}
.trigger {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.trigger svg {
  /* Match the visual weight of the surrounding viewer controls. */
  width: 80%;
  height: 80%;
  fill: #fff;
  stroke: none;
  /* Facebook's own glyphs carry a shadow; without one a white icon vanishes on a
     bright frame. */
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
}
.trigger { background: rgba(0, 0, 0, 0.6); }
.trigger:hover,
.trigger[aria-expanded="true"] { box-shadow: inset 0 0 0 999px rgba(255, 255, 255, 0.16); }
.trigger[data-busy] { opacity: 0.55; }
/* A set of options, not a list: a fixed two-column grid, so six resolutions read
   as a small palette instead of a column tall enough to cover the reel. GRID and
   not wrapped flex \u2014 flex sizes each chip to its own text, so "2560p" next to
   "720p" left ragged columns and a stray last chip. Every cell is one width now,
   and the backdrop takes the same colour as the controls so the two read as one
   set of chrome. */
.menu {
  display: none;
  grid-template-columns: repeat(2, 1fr);
  gap: 4px;
  box-sizing: border-box;
  width: min(176px, var(--menu-width, 176px));
  max-height: var(--menu-height, 240px);
  overflow-y: auto;
  padding: 5px;
  border-radius: 14px;
  background: rgba(0, 0, 0, 0.75);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.menu[data-open="1"] { display: grid; }
.menu button {
  min-height: 28px;
  padding: 5px 4px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  text-align: center;
  white-space: nowrap;
}
/* An odd number of resolutions would leave a half-empty last row; the last chip
   takes the whole width instead of sitting in a ragged gap. */
.menu button:last-child:nth-child(odd) { grid-column: 1 / -1; }
.menu button:hover { background: rgba(255, 255, 255, 0.28); }
:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;
    }
  });

  // src/content/visible-media.ts
  function visibleMediaCandidate(signal, source, now) {
    if (signal.hasVideo) {
      const url2 = signal.videoUrl;
      if (url2 == null || url2.length > MAX_MEDIA_URL_LEN || url2.startsWith("blob:") || !isFbcdn(url2) || isStaticFbAsset(url2)) {
        return void 0;
      }
      const item2 = makeItem(url2, "video", source, "dom", now);
      const height2 = normalizeMediaDimension(signal.videoHeight);
      if (height2 != null) item2.height = height2;
      return item2;
    }
    const url = signal.imageUrl;
    if (url == null || url.length > MAX_MEDIA_URL_LEN || !isFbcdn(url) || isStaticFbAsset(url)) {
      return void 0;
    }
    const item = makeItem(url, "image", source, "dom", now);
    const width = normalizeMediaDimension(signal.imageWidth);
    const height = normalizeMediaDimension(signal.imageHeight);
    if (width != null) item.width = width;
    if (height != null) item.height = height;
    return item;
  }
  var init_visible_media = __esm({
    "src/content/visible-media.ts"() {
      "use strict";
      init_media();
    }
  });

  // src/content/content-playing.ts
  function fbcdnCoverUrl(el) {
    if (el instanceof HTMLImageElement) {
      const s = el.currentSrc || el.src;
      return s && isFbcdn(s) && !isStaticFbAsset(s) ? s : void 0;
    }
    if (el instanceof HTMLElement) return fbcdnBackgroundUrl(getComputedStyle(el).backgroundImage);
    return void 0;
  }
function playingMediaExposedAt(media, x, y) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.id === HOST_ID) continue;
    if (el === media || media.contains(el) || el.contains(media)) return true;
    const style = getComputedStyle(el);
    if (style.opacity === "0" || style.visibility === "hidden" || style.visibility === "collapse") continue;
    // Transparent sibling controls intercept pointer hits without hiding the
    // media. Other media and painted layers still block the visual selection.
    if (!(el instanceof HTMLElement) || /^(?:img|video|canvas|iframe|object|embed)$/.test(el.localName)) return false;
    const color = style.backgroundColor;
    const transparent = color === "transparent" || /^rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(color) || /\/\s*0(?:\.0+)?\s*\)$/.test(color);
    if (!transparent || style.backgroundImage && style.backgroundImage !== "none" || style.backdropFilter && style.backdropFilter !== "none") return false;
  }
  return false;
}
function exposedPlayingRect(el) {
    const r = visibleOverlayRect(el, window);
    if (!r) return void 0;
  // Reuse clipping, but visual exposure differs from the overlay's pointer
  // ownership: a transparent controls layer can cover the whole player.
    const points = [
      [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
      [r.left + r.width / 4, r.top + r.height / 4], [r.right - r.width / 4, r.top + r.height / 4],
      [r.left + r.width / 4, r.bottom - r.height / 4], [r.right - r.width / 4, r.bottom - r.height / 4]
    ];
  return points.some(([x, y]) => playingMediaExposedAt(el, x, y)) ? r : void 0;
  }
  function closestAttrValue(start, attr, ok) {
    let el = start;
    for (let d = 0; el != null && d < 12; d++, el = el.parentElement) {
      const v = el.getAttribute(attr);
      if (v != null && ok(v)) return v;
    }
    return void 0;
  }
  function storyCardDomId(anchor) {
    return closestAttrValue(anchor, "data-id", isStoryDomId);
  }
  function storyCardMark2(anchor) {
    if (!isStoryPath(location.pathname)) return "";
    const domId = anchor ? storyCardDomId(anchor) : void 0;
    return storyCardMark(location.pathname, domId);
  }
  function reelVideoId(video) {
    return closestAttrValue(video, "data-video-id", isNumericMediaId);
  }
  function urlVideoId() {
    const m = location.pathname.match(URL_VIDEO_ID_RE);
    if (m) return m[1];
    try {
      const v = new URLSearchParams(location.search).get("v");
      if (isNumericMediaId(v)) return v;
    } catch {
    }
    return void 0;
  }
  function setupPlayingDetection(runtime, usesAnimation, deps) {
    const delivery = createAckedLatest();
    const markVideoLoad = createVideoMarkFactory(runtime.documentToken);
    let lastDetectedAt = 0;
    let lastVisibleCaptureKey = "";
    let lastOverlaySlideKey = "";
    let emptySince;
    let emptyOverlayChecked = false;
    let scrollTimer;
    const deliver = async (message) => {
      if (runtime.isDisposed()) return "retry";
      if (!runtime.alive()) {
        runtime.teardown();
        return "retry";
      }
      try {
        const response = await withTimeout(
          chrome.runtime.sendMessage(message),
          PLAYING_ACK_TIMEOUT_MS,
          "NOW_PLAYING acknowledgement timed out."
        );
        if (response?.ok === true) return "accepted";
        return response?.ok === false && response.retryable === false ? "refresh" : "retry";
      } catch {
        if (!runtime.alive()) runtime.teardown();
        return "retry";
      }
    };
    const videoMark = (v) => {
      const src = v.currentSrc || v.src;
      const key = v.srcObject ?? v;
      return combineVideoMark(markVideoLoad(key, src), reelVideoId(v));
    };
    function centreMedia() {
      const ids = new Set();
      const covers = [];
      const coverIds = new Set();
      let mark = "";
      let hasVideo = false;
      let videoEl;
      let coverEl;
      let centreEl;
      const cx = Math.round(window.innerWidth / 2);
      const cy = Math.round(window.innerHeight / 2);
      const identify = (url) => url.length <= MAX_MEDIA_URL_LEN ? mediaId(url) : void 0;
      const adoptVideo = (el, overCover = false) => {
        hasVideo = true;
        videoEl = el;
        const src = el.currentSrc || el.src;
        mark = videoMark(el);
        if (overCover) {
          discardPlaceholderCoverEvidence(
            ids,
            covers,
            coverIds,
            coverSharesVideoCard(el, coverEl, (ancestor, node) => ancestor.contains(node))
          );
        }
        if (src && !src.startsWith("blob:") && isFbcdn(src)) {
          const id = identify(src);
          if (id != null) ids.add(id);
        }
        if (el.poster && isFbcdn(el.poster)) {
          const id = identify(el.poster);
          if (id != null) ids.add(id);
          if (overCover) covers.unshift(el.poster);
          else covers.push(el.poster);
        }
      };
      let gotVideo = false;
      let gotCover = false;
      for (const el of document.elementsFromPoint(cx, cy)) {
        centreEl ??= el;
        if (!gotVideo && el instanceof HTMLVideoElement) {
          const r = visibleOverlayRect(el, window);
        if (!r || r.width < 100 || r.height < 100 || !playingMediaExposedAt(el, cx, cy)) continue;
          if (gotCover && (el.paused || el.ended)) break;
          gotVideo = true;
          adoptVideo(el, gotCover);
          continue;
        }
      if (!gotCover) {
        const url = fbcdnCoverUrl(el);
        const r = url ? visibleOverlayRect(el, window) : void 0;
        if (r && r.width >= 160 && r.height >= 160 && playingMediaExposedAt(el, cx, cy)) {
            const id = url == null ? void 0 : identify(url);
            if (url && id != null) {
              ids.add(id);
              coverIds.add(id);
              covers.push(url);
              gotCover = true;
              coverEl = el;
            }
          }
        }
        if (gotVideo && gotCover) break;
      }
      if (!gotVideo) {
        const els = [];
        const candidates = [];
        for (const v of document.querySelectorAll("video")) {
          const r = exposedPlayingRect(v);
          if (!r) continue;
          els.push(v);
          candidates.push({
            vw: r.width,
            vh: r.height,
            paused: v.paused,
            ended: v.ended,
            containsCentre: cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom
          });
        }
        const best = pickBestVideoIndex(candidates, gotCover);
        if (best !== void 0) adoptVideo(els[best], gotCover);
      }
      return { ids: [...ids], hasVideo, covers: covers.slice(0, 3), mark, videoEl, coverEl, centreEl };
    }
    const overlay = createDownloadOverlay({
      sendMessage: (message) => chrome.runtime.sendMessage(message),
      isAlive: () => !runtime.isDisposed() && runtime.alive(),
      identifyMedia: (el) => {
        const video = el instanceof HTMLVideoElement;
        return {
          kind: video ? "video" : "image",
          url: video ? el.currentSrc || el.src || "" : fbcdnCoverUrl(el) ?? "",
          vid: video ? reelVideoId(el) ?? urlVideoId() ?? "" : "",
          mark: [storyCardMark2(el), video ? videoMark(el) : ""].filter(Boolean).join("#")
        };
      },
      onError: () => diagBump("overlayQueryFailed")
    });
    function detect() {
      if (runtime.isDisposed()) return;
      if (document.hidden) return;
      const { ids, hasVideo, covers, mark: videoMk, videoEl, coverEl, centreEl } = centreMedia();
      const now = Date.now();
      const visible = visibleMediaCandidate(
        {
          hasVideo: videoEl != null,
          videoUrl: videoEl?.currentSrc || videoEl?.src,
          videoHeight: videoEl?.videoHeight,
          imageUrl: covers[0],
          imageWidth: coverEl instanceof HTMLImageElement ? coverEl.naturalWidth : void 0,
          imageHeight: coverEl instanceof HTMLImageElement ? coverEl.naturalHeight : void 0
        },
        currentMediaSource(),
        now
      );
      const visibleKey = visible == null ? "" : `${visible.kind}|${visible.url}|${visible.width ?? ""}x${visible.height ?? ""}`;
      if (visibleKey !== lastVisibleCaptureKey) {
        lastVisibleCaptureKey = visibleKey;
        resetOverlayCadence();
        if (visible != null) deps.relay([visible]);
      }
      const detectedAt = nextPlayingDetectedAt(lastDetectedAt, now);
      lastDetectedAt = detectedAt;
      const mark = [storyCardMark2(videoEl ?? centreEl), videoMk].filter(Boolean).join("#");
      if (ids.length === 0 && !hasVideo) {
        const monotonicNow = performance.now();
        if (emptySince === void 0) {
          emptySince = monotonicNow;
        } else if (!emptyOverlayChecked && monotonicNow - emptySince >= OVERLAY_EMPTY_MS) {
          emptyOverlayChecked = true;
          void overlay.refresh({ mediaChanged: true });
        }
        if (monotonicNow - emptySince < EMPTY_DEBOUNCE_MS) return;
      } else {
        emptySince = void 0;
        emptyOverlayChecked = false;
      }
      const vid = (videoEl != null ? reelVideoId(videoEl) : void 0) ?? (hasVideo ? urlVideoId() : void 0);
      const key = `${hasVideo ? "v" : "-"}|${vid ?? ""}|${mark}|${ids.slice().sort().join(",")}`;
      const message = {
        type: "NOW_PLAYING",
        ids,
        hasVideo,
        vid,
        covers,
        mark,
        detectedAt,
        documentToken: runtime.documentToken
      };
      if (!delivery.offer(key, message)) return;
      const markKind = mark === "" ? "none" : isDurableStoryMark(mark) ? "durable" : "provisional";
      deps.note("playing", { vid: vid ?? "", ids: ids.length, hasVideo, covers: covers.length, mark: markKind });
      const slideKey = `${hasVideo ? "v" : "-"}|${vid ?? ""}|${mark}`;
      const mediaChanged = slideKey !== lastOverlaySlideKey;
      lastOverlaySlideKey = slideKey;
      if (mediaChanged) resetOverlayCadence();
      void delivery.pump(deliver).then(() => overlay.refresh({ mediaChanged }));
    }
    const frame = createWindowFrameCoalescer(detect, usesAnimation);
    const reassert = () => {
      if (runtime.isDisposed()) return;
      delivery.invalidateCommitted();
      resetOverlayCadence();
      detect();
    };
    for (const evt of ["play", "playing", "pause", "seeked", "loadeddata"]) {
      document.addEventListener(evt, detect, { capture: true, signal: runtime.signal });
    }
    document.addEventListener(
      "scroll",
      () => {
        if (scrollTimer !== void 0) clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(() => {
          scrollTimer = void 0;
          detect();
        }, SCROLL_SETTLE_MS);
      },
      { capture: true, signal: runtime.signal }
    );
    document.addEventListener(
      "scrollend",
      () => {
        if (scrollTimer !== void 0) {
          clearTimeout(scrollTimer);
          scrollTimer = void 0;
        }
        detect();
      },
      { capture: true, signal: runtime.signal }
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (!document.hidden) {
          reassert();
          deps.scheduleTheme();
        }
      },
      { signal: runtime.signal }
    );
    window.addEventListener("focus", reassert, { signal: runtime.signal });
    window.addEventListener(
      "pageshow",
      () => {
        reassert();
        deps.scheduleTheme();
      },
      { signal: runtime.signal }
    );
    const poller = window.setInterval(detect, POLL_MS);
    let overlayTimer;
    const OVERLAY_STEADY_TICKS = 4;
    const OVERLAY_MAX_STRIDE = 7;
    let overlayStride = 1;
    let overlayTicks = 0;
    let overlaySteady = 0;
    function resetOverlayCadence() {
      overlayStride = 1;
      overlayTicks = 0;
      overlaySteady = 0;
    }
    function overlayTick() {
      if (document.hidden) return;
      if (++overlayTicks < overlayStride) return;
      overlayTicks = 0;
      if (++overlaySteady >= OVERLAY_STEADY_TICKS && overlayStride < OVERLAY_MAX_STRIDE) {
        overlayStride++;
        overlaySteady = 0;
      }
      void overlay.refresh();
    }
    const setOverlayPolling = (on) => {
      if (runtime.isDisposed() || on === (overlayTimer !== void 0)) return;
      if (on) {
        resetOverlayCadence();
        void overlay.refresh();
        overlayTimer = window.setInterval(overlayTick, OVERLAY_REFRESH_MS);
        return;
      }
      clearInterval(overlayTimer);
      overlayTimer = void 0;
      void overlay.refresh();
    };
    void loadSettings().then((settings) => setOverlayPolling(settings.inPageButton));
    const onShortcutResult = (message) => {
      const m = message;
      if (m?.type !== "FACESCRAP_SHORTCUT_RESULT") return;
      overlay.showResult(m.ok === true);
    };
    try {
      chrome.runtime.onMessage.addListener(onShortcutResult);
    } catch {
    }
    const onSettingsChanged = (changes, area) => {
      if (area !== "local" || !("settings" in changes)) return;
      void loadSettings().then((settings) => setOverlayPolling(settings.inPageButton));
    };
    try {
      chrome.storage.onChanged.addListener(onSettingsChanged);
    } catch {
    }
    runtime.onTeardown(() => {
      clearInterval(poller);
      if (overlayTimer !== void 0) clearInterval(overlayTimer);
      if (scrollTimer !== void 0) clearTimeout(scrollTimer);
      try {
        chrome.storage.onChanged.removeListener(onSettingsChanged);
        chrome.runtime.onMessage.removeListener(onShortcutResult);
      } catch {
      }
      frame.cancel();
      overlay.dispose();
    });
    return { requestDetect: () => frame.request(), detect, reassert };
  }
  var PLAYING_ACK_TIMEOUT_MS, POLL_MS, OVERLAY_REFRESH_MS, SCROLL_SETTLE_MS, OVERLAY_EMPTY_MS, EMPTY_DEBOUNCE_MS, URL_VIDEO_ID_RE;
  var init_content_playing = __esm({
    "src/content/content-playing.ts"() {
      "use strict";
      init_async();
      init_acked_latest();
      init_diag();
      init_media();
      init_playing_clock();
      init_story_mark();
      init_centre_video();
      init_video_mark();
      init_detection_frame();
      init_settings();
      init_download_overlay();
      init_content_dom_scan();
      init_visible_media();
      PLAYING_ACK_TIMEOUT_MS = 5e3;
      POLL_MS = 300;
      OVERLAY_REFRESH_MS = 750;
      SCROLL_SETTLE_MS = 200;
      OVERLAY_EMPTY_MS = 300;
      EMPTY_DEBOUNCE_MS = 1200;
      URL_VIDEO_ID_RE = new RegExp(`\\/(?:reel|videos?)\\/(${NUMERIC_MEDIA_ID_SOURCE})(?=[/?#]|$)`);
    }
  });

  // src/content/content-runtime.ts
  function mintDocumentToken() {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return Array.from(
      crypto.getRandomValues(new Uint32Array(4)),
      (part) => part.toString(16).padStart(8, "0")
    ).join("-");
  }
  function createContentRuntime(publish) {
    const chromeRuntime = (() => {
      try {
        return chrome.runtime;
      } catch {
        return void 0;
      }
    })();
    const listeners = new AbortController();
    const disposals = [];
    let disposed = false;
    const instance = {
      active: true,
      alive: () => {
        try {
          return instance.active && Boolean(chromeRuntime?.id);
        } catch {
          return false;
        }
      },
      dispose: () => teardown()
    };
    publish(instance);
    const documentToken = mintDocumentToken();
    const handlePing = (message, _sender, sendResponse) => {
      const ping = message;
      if (ping?.type !== "FACESCRAP_CONTENT_PING") return;
      sendResponse({ ok: true, documentToken });
    };
    try {
      chromeRuntime?.onMessage.addListener(handlePing);
    } catch {
    }
    function teardown() {
      if (disposed) return;
      disposed = true;
      instance.active = false;
      try {
        chromeRuntime?.onMessage.removeListener(handlePing);
      } catch {
      }
      for (const dispose of disposals.reverse()) {
        try {
          dispose();
        } catch (error) {
          console.error("[FaceScrap] content teardown step failed", error);
        }
      }
      listeners.abort();
    }
    return {
      alive: () => instance.alive(),
      isDisposed: () => disposed,
      send: (message) => {
        if (disposed) return;
        if (!instance.alive()) {
          teardown();
          return;
        }
        try {
          void chrome.runtime.sendMessage(message).catch(() => {
          });
        } catch {
          teardown();
        }
      },
      documentToken,
      signal: listeners.signal,
      onTeardown: (dispose) => disposals.push(dispose),
      teardown
    };
  }
  var init_content_runtime = __esm({
    "src/content/content-runtime.ts"() {
      "use strict";
    }
  });

  // src/shared/theme.ts
  function parseChannel(raw) {
    const percent = raw.endsWith("%");
    const numeric = Number(percent ? raw.slice(0, -1) : raw);
    if (!Number.isFinite(numeric)) return void 0;
    const channel = percent ? numeric * 2.55 : numeric;
    return channel >= 0 && channel <= 255 ? channel : void 0;
  }
  function parseAlpha(raw) {
    if (raw == null) return 1;
    const percent = raw.endsWith("%");
    const numeric = Number(percent ? raw.slice(0, -1) : raw);
    if (!Number.isFinite(numeric)) return void 0;
    const alpha = percent ? numeric / 100 : numeric;
    return alpha >= 0 && alpha <= 1 ? alpha : void 0;
  }
  function parseCssColor(raw) {
    if (typeof raw !== "string") return void 0;
    const value = raw.trim().toLowerCase();
    if (value === "" || value === "transparent") return void 0;
    const match = value.match(/^rgba?\((.*)\)$/);
    if (match == null) return void 0;
    const body = match[1].trim();
    const slash = body.split("/");
    if (slash.length > 2) return void 0;
    const channels = (slash[0].includes(",") ? slash[0].split(",") : slash[0].split(/\s+/)).map((part) => part.trim()).filter(Boolean);
    let alphaRaw = slash.length === 2 ? slash[1].trim() : void 0;
    if (channels.length === 4 && alphaRaw == null) alphaRaw = channels.pop();
    if (channels.length !== 3) return void 0;
    const red = parseChannel(channels[0]);
    const green = parseChannel(channels[1]);
    const blue = parseChannel(channels[2]);
    const alpha = parseAlpha(alphaRaw);
    if (red == null || green == null || blue == null || alpha == null || alpha < 1) return void 0;
    return { red, green, blue, alpha };
  }
  function linearChannel(channel) {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }
  function inferCssTheme(raw) {
    const color = parseCssColor(raw);
    if (color == null) return void 0;
    const luminance = 0.2126 * linearChannel(color.red) + 0.7152 * linearChannel(color.green) + 0.0722 * linearChannel(color.blue);
    if (luminance <= 0.18) return "dark";
    if (luminance >= 0.7) return "light";
    return void 0;
  }
  function inferFacebookTheme(documentColors, mainSurfaceColor) {
    const documentThemes = documentColors.map(inferCssTheme).filter((theme) => theme != null);
    const distinctThemes = new Set(documentThemes);
    if (distinctThemes.size === 1) return documentThemes[0];
    return inferCssTheme(mainSurfaceColor);
  }
  var init_theme = __esm({
    "src/shared/theme.ts"() {
      "use strict";
    }
  });

  // src/content/content-theme.ts
  function computedBackground(element) {
    if (element == null || typeof getComputedStyle !== "function") return void 0;
    try {
      return getComputedStyle(element).backgroundColor;
    } catch {
      return void 0;
    }
  }
  function setupThemeSignal(runtime, usesAnimation) {
    const delivery = createAckedLatest();
    let retryTimer;
    let undecidedLooks = 0;
    let undecidedTimer;
    let observer;
    let mediaQuery;
    let mediaQueryListener;
    const scheduleRetry = () => {
      if (runtime.isDisposed() || retryTimer !== void 0) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = void 0;
        void delivery.pump(deliver);
      }, THEME_RETRY_MS);
    };
    const deliver = async (message) => {
      if (runtime.isDisposed() || !runtime.alive()) {
        if (!runtime.alive()) runtime.teardown();
        return "retry";
      }
      try {
        const response = await withTimeout(
          chrome.runtime.sendMessage(message),
          THEME_ACK_TIMEOUT_MS,
          "FACEBOOK_THEME acknowledgement timed out."
        );
        if (response?.ok === true) return "accepted";
        if (response?.ok === false && response.retryable === false) return "refresh";
        scheduleRetry();
        return "retry";
      } catch {
        if (!runtime.alive()) runtime.teardown();
        else scheduleRetry();
        return "retry";
      }
    };
    const detect = () => {
      if (runtime.isDisposed()) return;
      let mainSurface = null;
      try {
        mainSurface = document.querySelector('main, [role="main"]');
      } catch {
      }
      const theme = inferFacebookTheme(
        [computedBackground(document.documentElement), computedBackground(document.body)],
        computedBackground(mainSurface)
      );
      if (theme == null) {
        if (undecidedTimer !== void 0 || undecidedLooks >= UNDECIDED_LOOK_LIMIT) return;
        undecidedLooks++;
        undecidedTimer = window.setTimeout(() => {
          undecidedTimer = void 0;
          detect();
        }, THEME_RETRY_MS);
        return;
      }
      undecidedLooks = 0;
      const message = {
        type: "FACEBOOK_THEME",
        theme,
        at: Date.now(),
        documentToken: runtime.documentToken
      };
      if (!delivery.offer(theme, message)) return;
      void delivery.pump(deliver);
    };
    const frame = createWindowFrameCoalescer(detect, usesAnimation);
    const schedule = () => {
      if (runtime.isDisposed()) return;
      frame.request();
    };
    const observeRoots = () => {
      if (observer == null) return;
      try {
        observer.observe(document.documentElement, { attributes: true });
        if (document.body != null) observer.observe(document.body, { attributes: true });
      } catch {
      }
    };
    try {
      observer = new MutationObserver(schedule);
      observeRoots();
    } catch {
    }
    try {
      if (typeof window.matchMedia === "function") {
        mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
        mediaQueryListener = schedule;
        if (typeof mediaQuery.addEventListener === "function") {
          mediaQuery.addEventListener("change", mediaQueryListener);
        } else {
          mediaQuery.addListener(mediaQueryListener);
        }
      }
    } catch {
      mediaQuery = void 0;
      mediaQueryListener = void 0;
    }
    document.addEventListener("DOMContentLoaded", () => {
      observeRoots();
      schedule();
    }, { signal: runtime.signal });
    runtime.onTeardown(() => {
      frame.cancel();
      if (retryTimer !== void 0) clearTimeout(retryTimer);
      if (undecidedTimer !== void 0) clearTimeout(undecidedTimer);
      observer?.disconnect();
      if (mediaQuery != null && mediaQueryListener != null) {
        try {
          if (typeof mediaQuery.removeEventListener === "function") {
            mediaQuery.removeEventListener("change", mediaQueryListener);
          } else {
            mediaQuery.removeListener(mediaQueryListener);
          }
        } catch {
        }
      }
    });
    schedule();
    return schedule;
  }
  var THEME_ACK_TIMEOUT_MS, THEME_RETRY_MS, UNDECIDED_LOOK_LIMIT;
  var init_content_theme = __esm({
    "src/content/content-theme.ts"() {
      "use strict";
      init_async();
      init_acked_latest();
      init_theme();
      init_detection_frame();
      THEME_ACK_TIMEOUT_MS = 5e3;
      THEME_RETRY_MS = 1e3;
      UNDECIDED_LOOK_LIMIT = 8;
    }
  });

  // src/content/content.ts
  var content_exports = {};
  var contentBootstrap, forceContentRecovery, existingContentInstance, startContentInstance;
  var init_content = __esm({
    "src/content/content.ts"() {
      "use strict";
      init_content_instance();
      init_content_diag();
      init_content_dom_scan();
      init_content_media_relay();
      init_content_page_hook();
      init_content_playing();
      init_content_runtime();
      init_content_theme();
      contentBootstrap = globalThis;
      forceContentRecovery = contentBootstrap.__facescrapForceContentRecovery === true;
      delete contentBootstrap.__facescrapForceContentRecovery;
      existingContentInstance = contentBootstrap.__facescrapContentInstance;
      startContentInstance = shouldStartContentInstance(
        existingContentInstance,
        forceContentRecovery
      );
      if (startContentInstance) {
        const runtime = createContentRuntime((instance) => {
          contentBootstrap.__facescrapContentInstance = instance;
        });
        const usesAnimation = typeof window.requestAnimationFrame === "function";
        const isPrerendering = document.prerendering === true;
        const diag = setupDiagChannel(runtime);
        const scheduleTheme = setupThemeSignal(runtime, usesAnimation);
        const media = setupMediaRelay(runtime, isPrerendering);
        const playing = setupPlayingDetection(runtime, usesAnimation, {
          relay: media.relay,
          scheduleTheme,
          note: diag.note
        });
        setupDomScan(runtime, {
          relay: media.relay,
          scheduleTheme,
          reportDiag: diag.report,
          note: diag.note,
          onImageLoaded: playing.requestDetect
        });
        setupPageHookIngress(runtime, {
          relay: media.relay,
          reportDiag: diag.report,
          onNavigation: playing.detect
        });
        if (isPrerendering) {
          document.addEventListener(
            "prerenderingchange",
            () => {
              media.setPrerendering(false);
              media.pumpNow();
              playing.reassert();
              scheduleTheme();
            },
            { once: true, signal: runtime.signal }
          );
        }
      }
    }
  });

  // src/content/content-recovery.ts
  globalThis.__facescrapForceContentRecovery = true;
  void Promise.resolve().then(() => (init_content(), content_exports));
})();
