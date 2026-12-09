"use strict";
(() => {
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
  var MAX_ITEMS_PER_MESSAGE = 500;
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
  function classifyNetworkRequest(url, now, source = "video") {
    if (url.length > MAX_MEDIA_URL_LEN || !isFbcdn(url)) return null;
    const isDash = DASH_BYTE_RANGE_RE.test(url);
    return makeItem(widenDashUrl(url), "video", source, "network", now, isDash);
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

  // src/shared/playing-clock.ts
  var MAX_PLAYING_MESSAGE_DELAY_MS = 3e4;
  var MAX_PLAYING_FUTURE_SKEW_MS = 1e3;
  function playingTimestampIsFutureEpoch(storedAt, receivedAt) {
    return Number.isFinite(storedAt) && Number.isFinite(receivedAt) && storedAt > receivedAt + MAX_PLAYING_FUTURE_SKEW_MS;
  }
  function normalizePlayingDetectedAt(raw, receivedAt) {
    if (raw === void 0) return receivedAt;
    if (typeof raw !== "number" || !Number.isFinite(raw)) return void 0;
    if (playingTimestampIsFutureEpoch(raw, receivedAt)) return void 0;
    if (receivedAt - raw > MAX_PLAYING_MESSAGE_DELAY_MS) return void 0;
    return raw;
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
  function ensureCaptureHeadroom() {
    return withHeadroomLock(async () => {
      let current = "";
      try {
        current = await readKey(CONTROL_HEADROOM_KEY, "");
      } catch (err) {
        console.warn("[FaceScrap] control headroom read failed; re-establishing reserve", err);
      }
      if (typeof current === "string" && current.length >= CONTROL_HEADROOM_MIN_BYTES) return true;
      try {
        await chrome.storage.session.set({ [CONTROL_HEADROOM_KEY]: CONTROL_HEADROOM });
        return true;
      } catch {
        try {
          await chrome.storage.session.set({ [CONTROL_HEADROOM_KEY]: CONTROL_HEADROOM_MIN });
          return true;
        } catch (err) {
          console.error("[FaceScrap] control headroom initialization failed", err);
          return false;
        }
      }
    });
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
  var savedKey = (tabId) => `saved_${tabId}`;
  var SAVED_MAX = 2e3;
  var SAVED_BYTE_BUDGET = 262144;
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
  function shedThumbs(key, entries) {
    let bytes = key.length + JSON.stringify(entries).length;
    for (const e of entries) {
      if (bytes <= SAVED_BYTE_BUDGET) return;
      if (e.thumbUrl == null) continue;
      bytes -= `"thumbUrl":${JSON.stringify(e.thumbUrl)},`.length;
      delete e.thumbUrl;
    }
  }
  function addSaved(tabId, entry) {
    let failure;
    return enqueueSaved(
      async () => {
        const key = savedKey(tabId);
        const cur = await readSaved(key);
        const e = sanitizeEntry(entry);
        const kept = cur.find((x) => x.id === e.id);
        if (kept) Object.assign(kept, e, { savedAt: kept.savedAt });
        else cur.push(e);
        if (cur.length > SAVED_MAX) cur.splice(0, cur.length - SAVED_MAX);
        shedThumbs(key, cur);
        try {
          await chrome.storage.session.set(dataValues({ [key]: cur }));
        } catch (err) {
          if (!isStorageQuotaError(err)) {
            await chrome.storage.session.set(dataValues({ [key]: cur }));
            return;
          }
          try {
            await writeCaptureState({ [key]: cur }, { retryTransient: false });
            return;
          } catch (recoveryError) {
            if (!isStorageQuotaError(recoveryError)) throw recoveryError;
          }
          cur.splice(0, Math.ceil(cur.length / 2));
          if (!cur.some((x) => x.id === e.id)) cur.push(kept ?? e);
          await writeCaptureState({ [key]: cur }, { retryTransient: false });
        }
      },
      (err) => {
        failure = err;
        console.error("[FaceScrap] saved write failed", err);
      }
    ).then(() => {
      if (failure !== void 0) throw failure;
    });
  }
  function dropSaved(tabId) {
    return enqueueSaved(
      () => chrome.storage.session.remove(savedKey(tabId)),
      (err) => console.error("[FaceScrap] storage clear failed", err)
    );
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
  function sanitizeKeymapPatch(raw) {
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return void 0;
    const record = raw;
    const patch = {};
    for (const action of KEY_ACTIONS) {
      const value = record[action];
      if (typeof value !== "string") continue;
      const key = value.toLowerCase();
      if (key === "" || isAssignableKey(key)) patch[action] = key;
    }
    return Object.keys(patch).length > 0 ? patch : void 0;
  }
  function sanitizeSettingsPatch(raw) {
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return void 0;
    const normalized = normalizeSettings(raw);
    const patch = {};
    const record = raw;
    for (const field of SETTINGS_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(record, field)) continue;
      if (field === "keymap") patch.keymap = sanitizeKeymapPatch(record.keymap);
      else patch[field] = normalized[field];
    }
    if (patch.keymap === void 0) delete patch.keymap;
    return patch;
  }
  function extensionPageUrl(url, runtime) {
    if (typeof url !== "string") return false;
    const root = runtime.getURL("");
    const origin = root.endsWith("/") ? root.slice(0, -1) : root;
    return url === origin || url.startsWith(root);
  }
  function authorizedSettingsSender(sender, runtime) {
    if (sender.id !== runtime.id) return false;
    const origin = sender.origin;
    return extensionPageUrl(sender.url, runtime) || extensionPageUrl(origin, runtime);
  }
  function createSettingsMessageHandler(writePatch = settingsPatchWriter, runtime = chrome.runtime) {
    return (message, sender, sendResponse) => {
      const candidate = message;
      if (candidate?.type !== "FACESCRAP_UPDATE_SETTINGS") return false;
      if (!authorizedSettingsSender(sender, runtime)) {
        sendResponse({ ok: false, error: "Unauthorized request." });
        return true;
      }
      const patch = sanitizeSettingsPatch(candidate.patch);
      if (patch == null) {
        sendResponse({ ok: false, error: "Invalid settings update." });
        return true;
      }
      void (async () => {
        try {
          await writePatch(patch);
          sendResponse({ ok: true });
        } catch (error) {
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      })();
      return true;
    };
  }

  // src/shared/theme.ts
  function facebookThemeKey(tabId) {
    return `facebook_theme_${tabId}`;
  }
  function normalizeFacebookThemeRef(raw) {
    if (raw == null || typeof raw !== "object") return void 0;
    const candidate = raw;
    if (candidate.theme !== "light" && candidate.theme !== "dark") return void 0;
    if (typeof candidate.at !== "number" || !Number.isFinite(candidate.at) || candidate.at < 0) return void 0;
    return { theme: candidate.theme, at: candidate.at };
  }
  function facebookThemeRefAtReceipt(raw, receivedAt) {
    if (!Number.isFinite(receivedAt) || receivedAt < 0) return void 0;
    const candidate = normalizeFacebookThemeRef(raw);
    return candidate == null ? void 0 : { theme: candidate.theme, at: receivedAt };
  }

  // src/shared/storage.ts
  var keyFor = (tabId) => `media_${tabId}`;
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
  function boundPlayingMark(mark) {
    if (mark.length <= 256) return mark;
    const i = mark.lastIndexOf("#");
    if (i < 0) return mark.slice(0, 256);
    return mark.slice(0, Math.min(i, 200)) + mark.slice(i).slice(-56);
  }
  var playingKey = (tabId) => `playing_${tabId}`;
  async function getPlaying(tabId) {
    return readKey(playingKey(tabId), null);
  }
  var recentKey = (tabId) => `recent_${tabId}`;
  async function getRecent(tabId) {
    const key = recentKey(tabId);
    const raw = (await chrome.storage.session.get(key))[key];
    return raw && Array.isArray(raw.tracks) ? raw : null;
  }
  var RECENT_STEADY_MAX = 24;
  var RECENT_BURST_MAX = 96;
  var RECENT_BURST_MS = 4e3;
  var RECENT_BOUNDARY_MS = 12e3;
  var RECENT_PER_BOUNDARY_GROUP_MAX = 8;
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
  function retainRecentTracks(tracks, at, ref) {
    if (tracks.length <= RECENT_STEADY_MAX) return tracks;
    const boundary = boundaryRecentGroups(tracks, ref);
    const chosen = new Set();
    for (const group of boundary.keys()) {
      const indices = [];
      tracks.forEach((track, index) => {
        if (recentGroupKey(track) === group) indices.push(index);
      });
      for (const index of indices.slice(-RECENT_PER_BOUNDARY_GROUP_MAX)) chosen.add(index);
    }
    for (let index = tracks.length - 1; index >= 0 && chosen.size < RECENT_BURST_MAX; index--) {
      if (at - tracks[index].at <= RECENT_BURST_MS) chosen.add(index);
    }
    for (let index = tracks.length - 1; index >= 0 && chosen.size < RECENT_STEADY_MAX; index--) {
      chosen.add(index);
    }
    return tracks.filter((_track, index) => chosen.has(index));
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
  var playingPinKey = (tabId) => `playing_pin_${tabId}`;
  function sanitizePlayingMediaPin(value) {
    if (value == null || typeof value !== "object") return null;
    const pin = value;
    if (typeof pin.identity !== "string" || pin.identity.length === 0 || pin.identity.length > 8192) return null;
    if (!Array.isArray(pin.groups)) return null;
    if (typeof pin.playingAt !== "number" || !Number.isFinite(pin.playingAt) || pin.playingAt < 0) return null;
    const groups = [...new Set(pin.groups.filter((group) => typeof group === "string" && group.length <= 512))].slice(0, PLAYING_PIN_GROUP_MAX);
    return groups.length > 0 ? { identity: pin.identity, groups, playingAt: pin.playingAt } : null;
  }
  async function getPlayingMediaPin(tabId) {
    return sanitizePlayingMediaPin(await readKey(playingPinKey(tabId), null));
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
  async function partitionMediaForRetention(tabId, items, overrides = {}) {
    const [storedRef, storedRecent, storedPin] = await Promise.all([
      overrides.ref === void 0 ? getPlaying(tabId) : Promise.resolve(null),
      overrides.recent === void 0 ? getRecent(tabId) : Promise.resolve(null),
      overrides.pin === void 0 ? getPlayingMediaPin(tabId) : Promise.resolve(null)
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
  async function getFacebookTheme(tabId) {
    return normalizeFacebookThemeRef(await readKey(facebookThemeKey(tabId), null)) ?? null;
  }
  function setFacebookTheme(tabId, raw) {
    const next = normalizeFacebookThemeRef(raw);
    if (next == null) return Promise.resolve(false);
    let completed = false;
    return enqueueCaptureState(
      tabId,
      async () => {
        const current = await getFacebookTheme(tabId);
        const resetClockEpoch = current != null && playingTimestampIsFutureEpoch(current.at, Date.now());
        if (current != null && current.at > next.at && !resetClockEpoch) {
          completed = true;
          return;
        }
        if (current?.theme === next.theme && current.at === next.at) {
          completed = true;
          return;
        }
        await writeCaptureState({ [facebookThemeKey(tabId)]: next });
        completed = true;
      },
      logWriteError("Facebook theme")
    ).then(() => completed);
  }
  var withMediaGlobalLock = createChainLock();
  var withRetentionSnapshotLock = createChainLock();
  function setPlayingMediaPin(tabId, identity, groups, playingAt, receivedAt) {
    if (receivedAt !== void 0 && (!Number.isFinite(receivedAt) || playingTimestampIsFutureEpoch(playingAt, receivedAt))) {
      return Promise.resolve(false);
    }
    const pin = sanitizePlayingMediaPin({ identity, groups: [...groups], playingAt });
    if (pin == null) return Promise.resolve(false);
    let completed = false;
    return enqueueCaptureState(
      tabId,
      async () => {
        if (receivedAt !== void 0 && playingTimestampIsFutureEpoch(pin.playingAt, Date.now())) return;
        await withRetentionSnapshotLock(async () => {
          if (playingRetentionIdentity(await getPlaying(tabId)) !== pin.identity) {
            completed = true;
            return;
          }
          const current = await getPlayingMediaPin(tabId);
          if (current != null && current.playingAt > pin.playingAt) {
            completed = true;
            return;
          }
          if (current?.identity === pin.identity && current.playingAt === pin.playingAt && current.groups.length === pin.groups.length && current.groups.every((group, index) => group === pin.groups[index])) {
            completed = true;
            return;
          }
          await writeCaptureState({ [playingPinKey(tabId)]: pin }, { retryTransient: false });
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
      const tabId = Number(match[1]);
      if (!Number.isSafeInteger(tabId)) continue;
      itemsByKey.set(key, value);
      tabByKey.set(key, tabId);
    }
    itemsByKey.set(currentKey, currentItems);
    tabByKey.set(currentKey, currentTabId);
    const candidates = [];
    for (const [key, tabItems] of itemsByKey) {
      const tabId = tabByKey.get(key);
      if (tabId == null || tabItems.length <= 1) continue;
      const rawRecent = snapshot[recentKey(tabId)];
      const overrides = {
        ref: snapshot[playingKey(tabId)] ?? null,
        recent: rawRecent && Array.isArray(rawRecent.tracks) ? rawRecent : null,
        pin: sanitizePlayingMediaPin(snapshot[playingPinKey(tabId)] ?? null)
      };
      const { ordinary } = await partitionMediaForRetention(tabId, tabItems, overrides);
      const ordinaryItems = new Set(ordinary);
      const removable = tabItems.filter(
        (item) => ordinaryItems.has(item) && !(tabId === currentTabId && incomingIds.has(item.id))
      );
      const alreadyKept = tabItems.length - removable.length;
      removable.sort((a, b) => {
        const aAt = Number.isFinite(a.addedAt) ? a.addedAt : 0;
        const bAt = Number.isFinite(b.addedAt) ? b.addedAt : 0;
        return aAt - bAt;
      });
      const removableCount = alreadyKept > 0 ? removable.length : Math.max(0, removable.length - 1);
      for (const item of removable.slice(0, removableCount)) candidates.push({ key, tabId, item });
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
  function addMedia(tabId, items) {
    let count = 0;
    let failure;
    return enqueueCaptureState(
      tabId,
      async () => {
        await withMediaGlobalLock(async () => {
          const key = keyFor(tabId);
          const stored = await readKey(key, []);
          const [merged, changed] = mergeMedia(stored, items);
          if (changed && merged.length > maxItemsCache) {
            const { ordinary, reserved } = await partitionMediaForRetention(tabId, merged);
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
              () => reclaimGlobalMediaQuota(tabId, merged, incomingIds)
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
  async function getMedia(tabId) {
    const stored = await readKey(keyFor(tabId), []);
    const [normalized, changed] = mergeMedia(stored, []);
    if (changed && isServiceWorkerContext) {
      void addMedia(tabId, []).catch((error) => console.error("[FaceScrap] media id migration failed", error));
    }
    return normalized;
  }
  function playingSlideIdentity(ref) {
    const identity = `${ref.mark ?? ""}|${ref.vid ?? ""}`;
    return identity === "|" ? "" : identity;
  }
  function setPlaying(tabId, ref, receivedAt) {
    let completed = false;
    return enqueueCaptureState(
      tabId,
      async () => {
        await withRetentionSnapshotLock(async () => {
          const key = playingKey(tabId);
          const current = await getPlaying(tabId);
          const resetClockEpoch = current != null && receivedAt !== void 0 && playingTimestampIsFutureEpoch(current.at, receivedAt);
          if (current != null && current.at > ref.at && !resetClockEpoch) {
            completed = true;
            return;
          }
          const identity = playingSlideIdentity(ref);
          const stamped = current != null && identity !== "" && identity === playingSlideIdentity(current) ? { ...ref, at: current.at } : ref;
          if (!resetClockEpoch) {
            await writeCaptureState({ [key]: stamped });
            completed = true;
            return;
          }
          const storedRecent = await getRecent(tabId);
          const repairedRecent = storedRecent == null ? null : {
            tracks: storedRecent.tracks.filter(
              (track) => track != null && typeof track.url === "string" && typeof track.at === "number" && !playingTimestampIsFutureEpoch(track.at, receivedAt)
            )
          };
          const values = {
            [key]: ref,
            [playingPinKey(tabId)]: null
          };
          if (repairedRecent != null) values[recentKey(tabId)] = repairedRecent;
          await writeCaptureState(values);
          completed = true;
        });
      },
      logWriteError("playing")
    ).then(() => completed);
  }
  function setRecent(tabId, url, at, receivedAt) {
    if (url.length > MAX_MEDIA_URL_LEN || !isFbcdn(url) || !Number.isFinite(at) || at < 0 || receivedAt !== void 0 && (!Number.isFinite(receivedAt) || playingTimestampIsFutureEpoch(at, receivedAt))) {
      return Promise.resolve(false);
    }
    let completed = false;
    return enqueueCaptureState(
      tabId,
      async () => {
        if (receivedAt !== void 0 && playingTimestampIsFutureEpoch(at, Date.now())) return;
        await withRetentionSnapshotLock(async () => {
          const key = recentKey(tabId);
          const cur = [...(await getRecent(tabId))?.tracks ?? []];
          if (!cur.some((track) => track.url === url && track.at === at)) cur.push({ url, at });
          const ref = await getPlaying(tabId);
          const retained = retainRecentTracks(cur, at, ref);
          const compact = retained.slice(-RECENT_STEADY_MAX);
          const value = { tracks: retained };
          const compactValue = { tracks: compact };
          await writeCaptureState({ [key]: value }, { compactValues: { [key]: compactValue } });
          completed = true;
        });
      },
      logWriteError("recent")
    ).then(() => completed);
  }
  var BIND_VERSION = 1;
  var BIND_MAX_ENTRIES = 300;
  var BIND_MAX_BYTES = 96 * 1024;
  var BIND_TEXT_MAX = 8 * 1024;
  var bindKey = (tabId) => `bind_${tabId}`;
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
  async function readBindRecord(tabId) {
    return parseBindRecord(await readKey(bindKey(tabId), null));
  }
  function sameBindState(left, right) {
    return left != null && JSON.stringify(left) === JSON.stringify(right);
  }
  function persistBindings(tabId, request) {
    const state = sanitizeBindState(request.state);
    if (!isCounter(request.generation) || !isCounter(request.baseRevision) || state == null) {
      return Promise.reject(new TypeError("Invalid binding persistence request."));
    }
    let result;
    let failure;
    return enqueueCaptureState(
      tabId,
      async () => {
        const current = await readBindRecord(tabId);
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
        await writeCaptureState({ [bindKey(tabId)]: next });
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
  async function getBind(tabId) {
    return (await readBindRecord(tabId)).state;
  }
  function clearTab(tabId, { preserveFacebookTheme = false } = {}) {
    let failure;
    return enqueueCaptureState(
      tabId,
      async () => {
        forgetNetworkCaptureMemory(tabId);
        forgetVideoGroupMemory(tabId);
        const current = await readBindRecord(tabId);
        const tombstone = {
          version: BIND_VERSION,
          generation: current.generation + 1,
          revision: 0,
          state: null
        };
        await writeCaptureState({ [bindKey(tabId)]: tombstone });
        const captureKeys = [keyFor(tabId), playingKey(tabId), recentKey(tabId), playingPinKey(tabId)];
        if (!preserveFacebookTheme) captureKeys.push(facebookThemeKey(tabId));
        await withMediaGlobalLock(() => chrome.storage.session.remove(captureKeys));
      },
      (error) => {
        failure = error;
      }
    ).then(() => {
      if (failure !== void 0) throw failure;
    });
  }
  function purgeTab(tabId) {
    const removeBindRecord = () => {
      let failure;
      return enqueueCaptureState(
        tabId,
        () => chrome.storage.session.remove(bindKey(tabId)),
        (error) => {
          failure = error;
        }
      ).then(() => {
        if (failure !== void 0) throw failure;
      });
    };
    return Promise.all([
      clearTab(tabId).then(removeBindRecord),
      dropSaved(tabId)
    ]).then(() => void 0);
  }
  var CAPS_KEY = "caps";
  async function setCaps(caps) {
    await writeCaptureState({ [CAPS_KEY]: caps });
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
  function addDiagCounters(delta) {
    return enqueueDiag(
      async () => {
        const clean = sanitizeDiagCounters(delta);
        if (Object.keys(clean).length === 0) return;
        const stored = sanitizeDiagCounters((await chrome.storage.local.get(DIAG_KEY))[DIAG_KEY]);
        for (const [reason, n] of Object.entries(clean)) {
          const key = reason;
          stored[key] = (stored[key] ?? 0) + n;
        }
        await chrome.storage.local.set({ [DIAG_KEY]: stored });
      },
      (err) => console.error("[FaceScrap] diag write failed", err)
    );
  }
  async function getDiagCounters() {
    try {
      return sanitizeDiagCounters((await chrome.storage.local.get(DIAG_KEY))[DIAG_KEY]);
    } catch {
      return {};
    }
  }
  function resetDiagCounters() {
    return enqueueDiag(
      () => chrome.storage.local.remove(DIAG_KEY),
      (err) => console.error("[FaceScrap] diag clear failed", err)
    );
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
  function resetDiagLog() {
    return enqueueLog(
      () => chrome.storage.local.remove(LOG_KEY),
      (err) => console.error("[FaceScrap] diag log clear failed", err)
    );
  }

  // src/shared/now-playing.ts
  var PLAYING_GRACE_MS = 5 * 60 * 1e3;
  var TRACK_MATCH_WINDOW_MS = 12e4;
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
  var CAPTURE_WAIT_MS = 4e3;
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
  function playingEvidence(tid, items, ref, recent, now, coverBind, markBind) {
    const active = activeMediaIds(ref?.ids);
    const historicalOwners = historicalAliasOwners(items);
    const tracks = ref?.hasVideo && recent ? recent.tracks.filter(
      (t) => !playingTimestampIsFutureEpoch(t.at, now) && now - t.at < TRACK_MATCH_WINDOW_MS
    ) : [];
    const trackSigs = tracks.map((t) => ({
      assets: fbAssetKeys(t.url),
      mid: mediaId(t.url),
      tk: trackKey(t.url)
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
        if (coverBind.get(`${tid}:${id}`) === g) return true;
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
      const mg = markBind.get(`${tid}:${fullMark}`);
      if (mg != null) domLive.add(mg);
    }
    const storyPortion = durableStoryCardKey(ref?.mark);
    const boundGroup = ref?.hasVideo === true && storyPortion != null ? markBind.get(`${tid}:${storyPortion}`) : void 0;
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
  function playingVideoGroup(tid, items, ref, recent, now, bindings) {
    const keyed = (rows, durableOnly = false) => new Map(
      rows.filter(([k]) => !durableOnly || !isProvisionalStoryMark(k)).map(([k, v]) => [`${tid}:${k}`, v])
    );
    const evidence = playingEvidence(
      tid,
      items,
      ref,
      recent,
      now,
      keyed(bindings?.coverBind ?? []),
      keyed(bindings?.markBind ?? [], true)
    );
    if (evidence.domLive.size > 0) {
      if (evidence.domLive.size === 1) return [...evidence.domLive][0];
      diagBump("playingAmbiguous");
      return void 0;
    }
    if (evidence.captureWait) {
      diagBump("playingCaptureWait");
      return void 0;
    }
    if (evidence.bestFetch == null) {
      diagBump("playingNoTrackMatch");
      return void 0;
    }
    if (!evidence.relayable(evidence.bestFetch)) {
      diagBump("playingUnanchored");
      return void 0;
    }
    return evidence.bestFetch;
  }
  var buttonMemory = new Map();
  function rememberedVideoGroup(tid, sig, found, now) {
    if (found != null) {
      buttonMemory.set(tid, { group: found, sig, at: now });
      return found;
    }
    if (sig === "") return void 0;
    const held = buttonMemory.get(tid);
    if (held == null || held.sig !== sig || now - held.at > PLAYING_GRACE_MS) return void 0;
    return held.group;
  }
  function forgetVideoGroupMemory(tid) {
    buttonMemory.delete(tid);
  }

  // src/shared/messages.ts
  var MUX_HARD_CAP_MS = 30 * 6e4;
  var SETTLE_CAP_MS = 5 * 6e4;
  var DASH_UI_HARD_CAP_MS = MUX_HARD_CAP_MS + SETTLE_CAP_MS + 5 * 6e4;
  var MUX_PORT = "facescrap-mux";

  // src/shared/capabilities.ts
  function hasSidePanel() {
    return typeof chrome !== "undefined" && "sidePanel" in chrome && typeof chrome.sidePanel?.setPanelBehavior === "function";
  }
  function hasOffscreen() {
    return typeof chrome !== "undefined" && "offscreen" in chrome && typeof chrome.offscreen?.createDocument === "function" && typeof chrome.runtime?.getContexts === "function" && typeof chrome.runtime?.ContextType?.OFFSCREEN_DOCUMENT === "string";
  }

  // src/shared/hook-attr.ts
  var HOOK_ALIVE_ATTR = "data-vp-init";

  // src/background/diag-observer.ts
  var DEFAULT_INTERVAL_MS = 5e3;
  var DEFAULT_MAX_TABS = 128;
  var DEFAULT_MAX_COUNT = 1e6;
  var DEFAULT_MAX_PENDING_EVENTS = 1e3;
  function addBounded(target, source, max) {
    addBoundedCounters(target, source, DIAG_REASONS, max);
  }
  function createDiagObserver(options) {
    const intervalMs = Math.max(100, options.intervalMs ?? DEFAULT_INTERVAL_MS);
    const maxTabs = Math.max(1, options.maxTabs ?? DEFAULT_MAX_TABS);
    const maxCount = Math.max(1, options.maxCountPerReason ?? DEFAULT_MAX_COUNT);
    const maxEvents = Math.max(1, options.maxPendingEvents ?? DEFAULT_MAX_PENDING_EVENTS);
    const schedule = options.schedule ?? ((task, delay) => setTimeout(task, delay));
    const cancel = options.cancel ?? ((handle) => clearTimeout(handle));
    const pending = new Map();
    const pendingEvents = createEventRing(maxEvents);
    let timer;
    let flushChain = Promise.resolve();
    const clearTimer = () => {
      if (timer === void 0) return;
      cancel(timer);
      timer = void 0;
    };
    const scheduleFlush = () => {
      if (timer !== void 0) return;
      timer = schedule(() => {
        timer = void 0;
        void api.flush().catch((error) => options.onError?.(error));
      }, intervalMs);
    };
    const queueEvents = (events) => {
      for (const event of events) pendingEvents.push(event);
    };
    const flushOnce = async () => {
      clearTimer();
      const aggregate = {};
      for (const counters2 of pending.values()) addBounded(aggregate, counters2, maxCount);
      pending.clear();
      addBounded(aggregate, sanitizeDiagCounters(options.workerCounters?.drain()), maxCount);
      queueEvents(sanitizeDiagEvents(options.workerEvents?.drain(), maxEvents));
      const events = pendingEvents.drain("worker", { where: "observer" });
      if (events.length > 0 && options.writeEvents != null) {
        try {
          await options.writeEvents(events);
        } catch (error) {
          pendingEvents.requeue(events);
          scheduleFlush();
          options.onError?.(error);
        }
      }
      if (Object.keys(aggregate).length > 0) {
        try {
          await options.write(aggregate);
        } catch (error) {
          const retry = pending.get(-1) ?? {};
          addBounded(retry, aggregate, maxCount);
          pending.set(-1, retry);
          scheduleFlush();
          throw error;
        }
      }
      if (pending.size > 0 || pendingEvents.length > 0) scheduleFlush();
    };
    const api = {
      report(tabId, counters2, events) {
        if (!Number.isInteger(tabId) || tabId < 0) return false;
        const clean = sanitizeDiagCounters(counters2);
        const cleanEvents = sanitizeDiagEvents(events, maxEvents).map((event) => ({
          ...event,
          ctx: event.ctx === "hook" ? "hook" : "content",
          data: { ...event.data, tab: tabId }
        }));
        if (Object.keys(clean).length === 0 && cleanEvents.length === 0) return false;
        queueEvents(cleanEvents);
        if (Object.keys(clean).length > 0) {
          let tabCounters = pending.get(tabId);
          if (!tabCounters) {
            if (pending.size >= maxTabs) {
              scheduleFlush();
              return cleanEvents.length > 0;
            }
            tabCounters = {};
            pending.set(tabId, tabCounters);
          }
          addBounded(tabCounters, clean, maxCount);
        }
        scheduleFlush();
        return true;
      },
      removeTab(tabId) {
        pending.delete(tabId);
        if (pending.size === 0 && pendingEvents.length === 0) clearTimer();
      },
      flush() {
        flushChain = flushChain.then(flushOnce, flushOnce);
        return flushChain;
      }
    };
    return api;
  }

  // src/background/tab-lifecycle.ts
  var ClosedTabError = class extends Error {
    constructor() {
      super("Invalid or closed sender tab.");
      this.name = "ClosedTabError";
    }
  };
  var StaleTabEpochError = class extends Error {
    constructor() {
      super("Capture belongs to an earlier tab navigation generation.");
      this.name = "StaleTabEpochError";
    }
  };
  var StaleDocumentError = class extends Error {
    constructor() {
      super("Capture belongs to a stale tab document.");
      this.name = "StaleDocumentError";
    }
  };
  var NavigationPendingError = class extends Error {
    constructor() {
      super("The tab is committing a new document.");
      this.name = "NavigationPendingError";
    }
  };
  function createTabLifecycle(ready, maxDeadTabs = 4096) {
    const deadTabs = new Set();
    const contexts = new Map();
    const boundedMax = Math.max(1, Math.floor(maxDeadTabs));
    function markDeadInternal(tabId) {
      deadTabs.add(tabId);
      contexts.delete(tabId);
      while (deadTabs.size > boundedMax) {
        const oldest = deadTabs.values().next().value;
        if (oldest == null) break;
        deadTabs.delete(oldest);
      }
    }
    function canVerifyLiveness() {
      return typeof chrome !== "undefined" && typeof chrome.tabs?.get === "function";
    }
    async function verifiedStillOpen(tabId) {
      try {
        await chrome.tabs.get(tabId);
        return true;
      } catch {
        return false;
      }
    }
    const contextFor = (tabId) => {
      let context2 = contexts.get(tabId);
      if (context2 == null) {
        context2 = { epoch: 0, navigationPending: false, staleDocuments: [] };
        contexts.set(tabId, context2);
      }
      return context2;
    };
    const claimDocument = (context2, documentId) => {
      if (documentId == null) return true;
      if (context2.navigationPending) throw new NavigationPendingError();
      if (context2.documentId === documentId) return true;
      if (context2.documentId != null || context2.staleDocuments.includes(documentId)) return false;
      context2.documentId = documentId;
      return true;
    };
    const retireDocument = (context2) => {
      if (context2.documentId == null) return;
      context2.staleDocuments.push(context2.documentId);
      if (context2.staleDocuments.length > 8) context2.staleDocuments.shift();
      context2.documentId = void 0;
    };
    return {
      isDead(tabId) {
        return deadTabs.has(tabId);
      },
      markDead(tabId) {
        markDeadInternal(tabId);
      },
      invalidate(tabId, replaceDocument) {
        if (deadTabs.has(tabId)) return;
        const context2 = contextFor(tabId);
        context2.epoch++;
        if (replaceDocument) retireDocument(context2);
      },
      beginNavigation(tabId, cancelAcceptedWork) {
        if (deadTabs.has(tabId)) return;
        const context2 = contextFor(tabId);
        if (!context2.navigationPending) context2.previousDocumentId = context2.documentId;
        if (cancelAcceptedWork) context2.epoch++;
        retireDocument(context2);
        context2.navigationPending = true;
      },
      commitDocument(tabId, documentId) {
        if (deadTabs.has(tabId)) return;
        const context2 = contextFor(tabId);
        context2.navigationPending = false;
        context2.previousDocumentId = void 0;
        if (documentId == null) return;
        context2.staleDocuments = context2.staleDocuments.filter((id) => id !== documentId);
        context2.documentId = documentId;
      },
      abortNavigation(tabId) {
        if (deadTabs.has(tabId)) return;
        const context2 = contextFor(tabId);
        context2.navigationPending = false;
        if (context2.previousDocumentId != null) {
          context2.staleDocuments = context2.staleDocuments.filter((id) => id !== context2.previousDocumentId);
          context2.documentId = context2.previousDocumentId;
        }
        context2.previousDocumentId = void 0;
      },
      acceptDocument(tabId, documentId) {
        if (deadTabs.has(tabId)) return false;
        try {
          return claimDocument(contextFor(tabId), documentId);
        } catch {
          return false;
        }
      },
      async runIfLive(tabId, task, documentId, { verifyTab = true, cancelOnNavigation = true } = {}) {
        if (deadTabs.has(tabId)) throw new ClosedTabError();
        if (verifyTab && documentId == null && canVerifyLiveness() && !await verifiedStillOpen(tabId)) {
          markDeadInternal(tabId);
          throw new ClosedTabError();
        }
        const context2 = contextFor(tabId);
        if (!claimDocument(context2, documentId)) throw new StaleDocumentError();
        const epoch = context2.epoch;
        await ready;
        if (deadTabs.has(tabId)) throw new ClosedTabError();
        const current = contexts.get(tabId);
        if (current !== context2 || cancelOnNavigation && current.epoch !== epoch) throw new StaleTabEpochError();
        return task();
      }
    };
  }

  // src/background/binding-handler.ts
  function validCounter(value) {
    return Number.isSafeInteger(value) && value >= 0;
  }
  function createBindingMessageHandler(tabLifecycle2, persist = persistBindings) {
    return (message, sender, sendResponse) => {
      const raw = message;
      if (raw?.type !== "FACESCRAP_PERSIST_BINDINGS") return void 0;
      if (sender.tab && !authorizedSettingsSender(sender, chrome.runtime)) {
        sendResponse({ ok: false, retryable: false, error: "Unauthorized request." });
        return true;
      }
      if (!validCounter(raw.tabId) || !validCounter(raw.generation) || !validCounter(raw.baseRevision) || sanitizeBindState(raw.state) == null || tabLifecycle2.isDead(raw.tabId)) {
        sendResponse({ ok: false, retryable: false, error: "Invalid or closed binding request." });
        return true;
      }
      const request = {
        generation: raw.generation,
        baseRevision: raw.baseRevision,
        state: raw.state
      };
      tabLifecycle2.runIfLive(raw.tabId, () => persist(raw.tabId, request)).then(
        (result) => {
          if (result.ok) {
            sendResponse(result);
          } else {
            sendResponse({
              ok: false,
              retryable: true,
              error: "Binding revision conflict.",
              conflict: result.record
            });
          }
        },
        (error) => {
          sendResponse({
            ok: false,
            retryable: !(error instanceof ClosedTabError),
            error: error instanceof Error ? error.message : String(error)
          });
        }
      );
      return true;
    };
  }

  // src/shared/download-settlement.ts
  function dashDownloadKey(identity) {
    return JSON.stringify([
      identity.tabId,
      identity.receiptId,
      identity.videoUrl,
      identity.audioUrl,
      identity.filename,
      identity.saveAs
    ]);
  }
  var DownloadInterruptedError = class extends Error {
    constructor(reason) {
      super(reason ? `Download interrupted: ${reason}` : "Download interrupted.");
      this.name = "DownloadInterruptedError";
    }
  };
  function terminalError(state, reason) {
    if (state === "complete") return null;
    if (state === "interrupted") return new DownloadInterruptedError(reason);
    return void 0;
  }
  var REGISTRATION_RACE_RETRIES = 3;
  var REGISTRATION_RACE_DELAY_MS = 150;
  function waitForDownloadSettlement(api, downloadId, options = {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer;
      let raceTimer;
      let paused = false;
      let pauseVersion = 0;
      let timeoutRemaining = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : void 0;
      let timeoutStarted = 0;
      let lastBytes = -1;
      let idleMs = 0;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        api.onChanged.removeListener(onChanged);
        api.onErased?.removeListener(onErased);
        if (timer !== void 0) clearTimeout(timer);
        if (raceTimer !== void 0) clearTimeout(raceTimer);
        if (stallTimer !== void 0) clearInterval(stallTimer);
        if (error == null) resolve();
        else reject(error);
      };
      const inspect = (item, updatePause = true) => {
        const result = terminalError(item?.state, item?.error);
        if (result === void 0) {
          if (item != null && updatePause) setPaused(item.paused === true);
          return false;
        }
        finish(result);
        return true;
      };
      let stallTimer;
      const startStallWatch = () => {
        const stallMs = options.stallMs;
        if (settled || paused || stallTimer !== void 0 || stallMs == null || !Number.isFinite(stallMs) || stallMs <= 0) return;
        const tickMs = Math.max(250, Math.min(stallMs / 3, 3e4));
        stallTimer = setInterval(() => {
          const version = pauseVersion;
          void api.search({ id: downloadId }).then(
            (items) => {
              if (settled) return;
              const item = items[0];
              if (item === void 0) return;
              if (inspect(item, version === pauseVersion) || paused || version !== pauseVersion) return;
              if (item.bytesReceived !== lastBytes) {
                lastBytes = item.bytesReceived;
                idleMs = 0;
                return;
              }
              idleMs += tickMs;
              if (idleMs >= stallMs) {
                finish(new Error("The download stopped making progress."));
                if (options.cancelOnStall && item.state === "in_progress") void api.cancel(downloadId).catch(() => {});
              }
            },
            () => {
            }
            // a failed sample is not evidence of a stall
          );
        }, tickMs);
      };
      const armTimeout = () => {
        if (settled || paused || timer !== void 0 || timeoutRemaining === void 0) return;
        timeoutStarted = Date.now();
        timer = setTimeout(() => {
          timer = void 0;
          timeoutRemaining = 0;
          const version = pauseVersion;
          void api.search({ id: downloadId }).then(
            async (items) => {
              if (inspect(items[0], version === pauseVersion) || settled || paused || version !== pauseVersion) return;
              const shouldCancel = options.cancelOnTimeout && items[0]?.state === "in_progress";
              finish(new Error("Download settlement timed out."));
              if (shouldCancel) await api.cancel(downloadId).catch(() => {});
            },
            () => {
              if (!settled && !paused && version === pauseVersion) finish(new Error("Download settlement timed out."));
            }
          );
        }, timeoutRemaining);
      };
      const setPaused = (value) => {
        if (settled || value === paused) return;
        paused = value;
        pauseVersion++;
        lastBytes = -1;
        idleMs = 0;
        if (paused) {
          if (stallTimer !== void 0) {
            clearInterval(stallTimer);
            stallTimer = void 0;
          }
          if (timer !== void 0) {
            timeoutRemaining = Math.max(0, timeoutRemaining - Math.max(0, Date.now() - timeoutStarted));
            clearTimeout(timer);
            timer = void 0;
          }
        } else {
          startStallWatch();
          armTimeout();
        }
      };
      const onChanged = (delta) => {
        if (delta.id !== downloadId) return;
        const result = terminalError(delta.state?.current, delta.error?.current);
        if (result !== void 0) {
          finish(result);
          return;
        }
        if (typeof delta.paused?.current === "boolean") setPaused(delta.paused.current);
      };
      const onErased = (id) => {
        if (id === downloadId) finish(new Error("The download was removed from the browser history before completion could be confirmed."));
      };
      api.onChanged.addListener(onChanged);
      api.onErased?.addListener(onErased);
      startStallWatch();
      let raceAttempt = 0;
      const closeRegistrationRace = () => {
        const version = pauseVersion;
        void api.search({ id: downloadId }).then(
          (items) => {
            if (settled) return;
            if (items[0] !== void 0) {
              inspect(items[0], version === pauseVersion);
              return;
            }
            retryOrFailRace();
          },
          () => {
            if (!settled) retryOrFailRace();
          }
        );
      };
      const retryOrFailRace = () => {
        if (raceAttempt >= REGISTRATION_RACE_RETRIES) {
          finish(new Error("Could not confirm the download state."));
          return;
        }
        raceAttempt += 1;
        raceTimer = setTimeout(closeRegistrationRace, REGISTRATION_RACE_DELAY_MS);
      };
      closeRegistrationRace();
      armTimeout();
    });
  }

  // src/shared/success-deduper.ts
  function createSuccessDeduper(windowMs, now) {
    const inFlight = new Map();
    const completed = new Map();
    return {
      get inFlightCount() {
        return inFlight.size;
      },
      run(key, task) {
        const pending = inFlight.get(key);
        if (pending != null) return pending;
        const current = now();
        const completedAt = completed.get(key);
        if (completedAt != null && current >= completedAt && current - completedAt < windowMs) {
          return Promise.resolve();
        }
        if (completedAt != null && current < completedAt) completed.delete(key);
        const work = task().then(() => {
          const at = now();
          completed.set(key, at);
          for (const [candidate, time] of completed) {
            if (at < time || at - time > windowMs) completed.delete(candidate);
          }
        }).finally(() => {
          inFlight.delete(key);
        });
        inFlight.set(key, work);
        return work;
      }
    };
  }
  function isRecentlyCompleted(snapshot, key, nowMs, windowMs) {
    const at = snapshot[key];
    return at != null && nowMs >= at && nowMs - at < windowMs;
  }
  function withCompletion(snapshot, key, nowMs, windowMs) {
    const next = { [key]: nowMs };
    for (const [k, at] of Object.entries(snapshot)) {
      if (k !== key && nowMs >= at && nowMs - at < windowMs) next[k] = at;
    }
    return next;
  }

  // src/shared/track-fetch.ts
  var STALL_MS = 6e4;
  var ATTEMPTS = 3;
  var RETRY_DELAY_MS = 1e3;
  var WORST_CASE_SILENCE_MS = STALL_MS * ATTEMPTS + RETRY_DELAY_MS * (ATTEMPTS * (ATTEMPTS - 1)) / 2;
  var MAX_DASH_TRACK_BYTES = 512 * 1024 * 1024;
  var MAX_DASH_INPUT_BYTES = 640 * 1024 * 1024;
  var SEAL_BYTES = 16 * 1024 * 1024;

  // src/background/dash-download.ts
  var creatingOffscreen = null;
  var offscreenClosing = null;
  var cancelPendingOffscreenIdleClose = null;
  var offscreenIsOurs = false;
  async function ensureOffscreen() {
    if (!hasOffscreen()) throw new Error("This browser can't merge audio and video (no offscreen API).");
    const closing = offscreenClosing;
    if (closing) await closing;
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT]
    });
    if (contexts.some((context) => context.documentUrl === chrome.runtime.getURL("offscreen/offscreen.html"))) {
      offscreenIsOurs = true;
      return;
    }
    if (contexts.length > 0) {
      offscreenClosing = chrome.offscreen.closeDocument().catch(() => {
      });
      await offscreenClosing;
      offscreenClosing = null;
    }
    if (!creatingOffscreen) {
      creatingOffscreen = chrome.offscreen.createDocument({
        url: "offscreen/offscreen.html",
        reasons: [chrome.offscreen.Reason.BLOBS],
        justification: "Remux split DASH video+audio tracks into one MP4."
      }).then(() => {
        offscreenIsOurs = true;
      }).finally(() => {
        creatingOffscreen = null;
      });
    }
    await creatingOffscreen;
  }
  function startKeepalive() {
    const id = setInterval(() => void chrome.runtime.getPlatformInfo().catch(() => {
    }), 2e4);
    return () => clearInterval(id);
  }
  var OFFSCREEN_IDLE_MS = 6e4;
  var DIRECT_STALL_MS = 3 * 6e4;
  var MUX_IDLE_MS = WORST_CASE_SILENCE_MS + 3e4;
  var DEDUP_WINDOW_MS = MUX_HARD_CAP_MS + 3e4;
  var dashDeduper = createSuccessDeduper(DEDUP_WINDOW_MS, () => performance.now());
  var DASH_DEDUP_STORAGE_KEY = "dash_dedup_completed_v1";
  async function readDashDedupSnapshot() {
    try {
      const raw = (await chrome.storage.session.get(DASH_DEDUP_STORAGE_KEY))[DASH_DEDUP_STORAGE_KEY];
      return raw != null && typeof raw === "object" ? raw : {};
    } catch {
      return {};
    }
  }
  function dashCompletedAcrossRestart(key) {
    return readDashDedupSnapshot().then((snapshot) => isRecentlyCompleted(snapshot, key, Date.now(), DEDUP_WINDOW_MS));
  }
  async function recordDashCompletionAcrossRestart(key) {
    const next = withCompletion(await readDashDedupSnapshot(), key, Date.now(), DEDUP_WINDOW_MS);
    try {
      await chrome.storage.session.set({ [DASH_DEDUP_STORAGE_KEY]: next });
    } catch (err) {
      console.error("[FaceScrap] dash dedup mirror write failed", err);
    }
  }
  var activeBeat = null;
  var activeDashDownloads = new Map();
  function reportMuxProgress(progress) {
    void privacyConsent.ready.then(() => {
      if (privacyConsent.enabled) return chrome.runtime.sendMessage({ type: "FACESCRAP_MUX_PROGRESS", ...progress });
    }).catch(() => {});
  }
  var dashChain = createChainLock();
  async function downloadDash(request) {
    const key = dashDownloadKey(request);
    if (request.job) {
      const existing = activeDashDownloads.get(key);
      if (existing && !existing.signal.aborted) {
        existing.jobs.add(request.job);
        if (existing.id != null && !request.job.signal.aborted) await request.job.register(existing.id, { deduped: true });
        await existing.promise;
        return false;
      }
      const transfer = { jobs: new Set([request.job]), signal: request.job.signal };
      activeDashDownloads.set(key, transfer);
      transfer.promise = dashChain(async () => {
        transfer.signal.throwIfAborted();
        await runDownloadDash(request.videoUrl, request.audioUrl, request.filename, request.saveAs, {
          signal: transfer.signal,
          register: async (id, metadata) => {
            await request.job.register(id, metadata);
            transfer.id = id;
            await Promise.all([...transfer.jobs].filter((job) => job !== request.job && !job.signal.aborted).map((job) => job.register(id, { deduped: true }).catch((error) => {
              diagError("Download journal registration failed", error, { tab: request.tabId });
            })));
          },
          report: (progress) => {
            for (const job of transfer.jobs) {
              if (!job.signal.aborted) job.progress(progress);
            }
          }
        });
      }).finally(() => {
        if (activeDashDownloads.get(key) === transfer) activeDashDownloads.delete(key);
      });
      await transfer.promise;
      return true;
    }
    if (await dashCompletedAcrossRestart(key)) return false;
    let downloaded = false;
    await dashDeduper.run(
      key,
      () => (
        // The completion mirror write is folded into the SAME chained job (not
        // appended after it) so it is serialized against every other queued job's
        // read-modify-write of the one shared storage key — two jobs completing
        // close together could otherwise race and silently lose one's record.
        dashChain(async () => {
          chrome.runtime.sendMessage({ type: "FACESCRAP_DASH_JOB_STARTED", key }).catch(() => {
          });
          await runDownloadDash(request.videoUrl, request.audioUrl, request.filename, request.saveAs);
          downloaded = true;
          await recordDashCompletionAcrossRestart(key);
        })
      )
    );
    return downloaded;
  }
  async function runDownloadDash(videoUrl, audioUrl, filename, saveAs, job) {
    if (!isMp4RemuxUrl(videoUrl, "video") || !isMp4RemuxUrl(audioUrl, "audio")) {
      throw new Error("Both tracks must use an MP4 container to merge them.");
    }
    cancelPendingOffscreenIdleClose?.();
    const stopKeepalive = startKeepalive();
    let keepaliveStopped = false;
    const stopOnce = () => {
      if (keepaliveStopped) return;
      keepaliveStopped = true;
      stopKeepalive();
    };
    let idleCloseScheduled = false;
    const scheduleIdleClose = () => {
      if (idleCloseScheduled) return;
      idleCloseScheduled = true;
      const timer = setTimeout(() => {
        cancelPendingOffscreenIdleClose = null;
        if (offscreenIsOurs && dashDeduper.inFlightCount === 0 && activeDashDownloads.size === 0) {
          offscreenClosing = chrome.runtime.sendMessage({ type: "FACESCRAP_OFFSCREEN_IDLE" }).then(async (status) => {
            if (status?.idle && dashDeduper.inFlightCount === 0 && activeDashDownloads.size === 0) {
              offscreenIsOurs = false;
              await chrome.offscreen.closeDocument();
            }
          }).catch(() => {}).finally(() => {
            offscreenClosing = null;
          });
        }
        stopOnce();
      }, OFFSCREEN_IDLE_MS);
      cancelPendingOffscreenIdleClose = () => {
        clearTimeout(timer);
        cancelPendingOffscreenIdleClose = null;
        stopOnce();
      };
    };
    try {
      await ensureOffscreen();
      job?.signal.throwIfAborted();
      let res;
      const port = chrome.runtime.connect({ name: MUX_PORT });
      let onAbort;
      try {
        const response = new Promise((resolve, reject) => {
          onAbort = () => {
            reject(job.signal.reason);
            port.disconnect();
          };
          port.onDisconnect.addListener(() => reject(job?.signal.reason ?? new Error(chrome.runtime.lastError?.message || "The merge connection closed.")));
          port.onMessage.addListener((message) => {
            if (message?.type === "FACESCRAP_MUX_RESULT") resolve(message);
            else if (message?.type === "FACESCRAP_MUX_PROGRESS") {
              activeBeat?.();
              job?.report({ phase: message.phase, bytes: message.bytes });
            }
          });
          port.postMessage({ type: "FACESCRAP_MUX", videoUrl, audioUrl });
        });
        const guarded = withHeartbeat(response, MUX_IDLE_MS, MUX_HARD_CAP_MS, "The merge timed out.");
        activeBeat = guarded.beat;
        job?.signal.addEventListener("abort", onAbort, { once: true });
        res = await guarded.promise;
        if (res?.events != null) void addDiagEvents(res.events).catch(() => {
        });
      } finally {
        activeBeat = null;
        job?.signal.removeEventListener("abort", onAbort);
        port.disconnect();
      }
      if (res?.ok !== true || !res.blobUrl) {
        throw new Error((res?.ok === false ? res.error : void 0) || "Could not merge audio and video.");
      }
      const blobUrl = res.blobUrl;
      let downloadId;
      try {
        job?.signal.throwIfAborted();
        downloadId = await chrome.downloads.download({ url: blobUrl, filename, saveAs, conflictAction: "uniquify" });
      } catch (e) {
        chrome.runtime.sendMessage({ type: "FACESCRAP_REVOKE", blobUrl }).catch(() => {
        });
        throw e;
      }
      try {
        await registerDownload(job, downloadId, { blobUrl });
        if (job) await chrome.runtime.sendMessage({ type: "FACESCRAP_RETAIN_BLOB", blobUrl }).catch(() => {});
        await waitForDownloadSettlement(chrome.downloads, downloadId, {
          timeoutMs: SETTLE_CAP_MS,
          cancelOnTimeout: true
        });
      } finally {
        chrome.runtime.sendMessage({ type: "FACESCRAP_REVOKE", blobUrl }).catch(() => {
        });
      }
      scheduleIdleClose();
    } catch (e) {
      scheduleIdleClose();
      throw e;
    }
  }
  async function downloadDirect(url, filename, saveAs, job) {
    const stopKeepalive = startKeepalive();
    try {
      job?.signal.throwIfAborted();
      const downloadId = await chrome.downloads.download({
        url,
        filename,
        conflictAction: "uniquify",
        saveAs
      });
      if (job) await registerDownload(job, downloadId);
      await waitForDownloadSettlement(chrome.downloads, downloadId, { stallMs: DIRECT_STALL_MS, cancelOnStall: true });
    } finally {
      stopKeepalive();
    }
  }
  async function registerDownload(job, downloadId, metadata) {
    if (!job) return;
    try {
      await job.register(downloadId, metadata);
    } catch (error) {
      await chrome.downloads.cancel(downloadId).catch(() => {});
      throw error;
    }
  }

  // src/background/download-handler.ts
  function sanitizeDownloadFilename(raw) {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > 240 || /[\\:*?"<>|\x00-\x1f]/.test(raw)) return void 0;
    const parts = raw.split("/");
    return parts.some((part) => !part || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(part)) ? void 0 : raw;
  }
  function sanitizeDownloadReceipt(raw) {
    if (raw == null || typeof raw !== "object") return void 0;
    const receipt = raw;
    if (typeof receipt.id !== "string" || receipt.id.length === 0 || receipt.id.length > SAVED_ID_MAX || typeof receipt.kind !== "string" || !MEDIA_KINDS.has(receipt.kind) || typeof receipt.source !== "string" || !MEDIA_SOURCES.has(receipt.source)) {
      return void 0;
    }
    const clean = {
      id: receipt.id,
      kind: receipt.kind,
      source: receipt.source,
      // The durable receipt is minted only after Chrome confirms `complete`.
      savedAt: Date.now()
    };
    if (typeof receipt.thumbUrl === "string" && receipt.thumbUrl.length <= SAVED_THUMB_MAX && isFbcdn(receipt.thumbUrl)) {
      clean.thumbUrl = receipt.thumbUrl;
    }
    if (typeof receipt.resLabel === "string") clean.resLabel = receipt.resLabel.slice(0, SAVED_LABEL_MAX);
    if (typeof receipt.durationSec === "number" && Number.isFinite(receipt.durationSec)) {
      clean.durationSec = receipt.durationSec;
    }
    return clean;
  }
  function createDownloadHandler(deps) {
    const persistCompletedDownload = async (tabId, receipt) => {
      if (deps.isDead(tabId)) return;
      try {
        await addSaved(tabId, { ...receipt, savedAt: Date.now() });
      } catch (err) {
        diagError("Saved receipt write failed after a successful download", err, { tab: tabId, id: receipt.id });
      }
    };
    const settle = (mode, tabId, startedAt, sendResponse) => ({
      // `downloaded === false` means the request was collapsed into one that had
      // already completed. It still succeeded from the caller's point of view, but
      // nothing was written, and saying so is the difference between "saved" and
      // "you already have this".
      done: (downloaded = true) => {
        diagLog("downloadDone", { mode, tab: tabId, ms: Date.now() - startedAt, deduped: !downloaded });
        sendResponse(downloaded ? { ok: true } : { ok: true, deduped: true });
      },
      failed: (error) => {
        diagLog("downloadFailed", { mode, tab: tabId, ms: Date.now() - startedAt, error: errorText(error) }, "error");
        sendResponse({ ok: false, error: String(error?.message ?? error) });
      }
    });
    async function run(mode, tabId, receipt, requestId, sendResponse, task) {
      let job;
      try {
        if (deps.startJob) {
          job = await deps.startJob(tabId, null, receipt, requestId, sendResponse);
          if (!job) return;
        }
        const reply = job ? (result) => void job.finish(result).catch((error) => diagError("Download settlement write failed", error, { tab: tabId })) : sendResponse;
        const outcome = settle(mode, tabId, Date.now(), reply);
        try {
          const downloaded = await task(job);
          if (downloaded && !job) await persistCompletedDownload(tabId, receipt);
          outcome.done(downloaded);
        } catch (error) {
          outcome.failed(error);
        }
      } catch (error) {
        sendResponse({ ok: false, error: String(error?.message ?? error) });
      }
    }
    const handle = (message, sender, sendResponse) => {
      const m = message;
      if (m?.type === "FACESCRAP_DOWNLOAD_DASH") {
        if (sender.tab && !authorizedSettingsSender(sender, chrome.runtime)) {
          sendResponse({ ok: false, error: "Unauthorized request." });
          return true;
        }
        const { tabId, videoUrl, audioUrl, filename: rawFilename, saveAs, receipt: rawReceipt } = message;
        const filename = sanitizeDownloadFilename(rawFilename);
        const receipt = sanitizeDownloadReceipt(rawReceipt);
        if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0 || deps.isDead(tabId) || typeof videoUrl !== "string" || typeof audioUrl !== "string" || filename == null || receipt == null || !isFbcdn(videoUrl) || !isFbcdn(audioUrl)) {
          sendResponse({ ok: false, error: "Invalid download request." });
          return true;
        }
        if (!hasOffscreen()) {
          sendResponse({
            ok: false,
            error: "This browser can't merge audio and video (no offscreen API). Download the direct version."
          });
          return true;
        }
        diagLog("downloadStart", {
          mode: "dash",
          tab: tabId,
          file: filename,
          video: redactUrl(videoUrl),
          audio: redactUrl(audioUrl)
        });
        void run("dash", tabId, receipt, m.requestId, sendResponse, (job) =>
          downloadDash({ tabId, receiptId: receipt.id, videoUrl, audioUrl, filename, saveAs: saveAs === true, job }));
        return true;
      }
      if (m?.type === "FACESCRAP_DOWNLOAD_DIRECT") {
        if (sender.tab && !authorizedSettingsSender(sender, chrome.runtime)) {
          sendResponse({ ok: false, error: "Unauthorized request." });
          return true;
        }
        const request = message;
        const filename = sanitizeDownloadFilename(request.filename);
        const receipt = sanitizeDownloadReceipt(request.receipt);
        if (!Number.isInteger(request.tabId) || (request.tabId ?? -1) < 0 || deps.isDead(request.tabId) || typeof request.url !== "string" || !isFbcdn(request.url) || filename == null || receipt == null) {
          sendResponse({ ok: false, error: "Invalid download request." });
          return true;
        }
        const tabId = request.tabId;
        diagLog("downloadStart", { mode: "direct", tab: tabId, file: filename, url: redactUrl(request.url) });
        void run("direct", tabId, receipt, m.requestId, sendResponse, async (job) => {
          await downloadDirect(request.url, filename, request.saveAs === true, job);
          return true;
        });
        return true;
      }
      return false;
    };
    return { handle, persistCompletedDownload };
  }

  // src/background/download-jobs.ts
  function createDownloadJobs(deps) {
    const key = "download_jobs_v1";
    const validId = (value) => typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value);
    const serial = createChainLock();
    const active = new Map();
    const read = async () => await deps.read(key) ?? {};
    const write = (jobs) => deps.write({ [key]: jobs });
    const unavailable = { ok: false, error: "This download job is unavailable." };
    const stopped = { ok: false, error: "The download stopped before it reached the browser. Try again." };
    async function complete(record, result) {
      if (record.blobUrl) deps.releaseBlob?.(record.blobUrl);
      if (result.ok) {
        if (record.deduped || result.deduped) result = { ok: true, deduped: true };
        else if (record.receipt) await deps.persistReceipt(record.tabId, record.receipt);
      }
      return { tabId: record.tabId, ownerTabId: record.ownerTabId, result, endedAt: Date.now() };
    }
    async function finish(id, result) {
      try {
        await serial(async () => {
          const jobs = await read();
          if (!jobs[id] || jobs[id].result) return;
          jobs[id] = await complete(jobs[id], result);
          await write(jobs);
        });
      } finally {
        active.delete(id);
      }
    }
    async function reconcile(downloadId, result) {
      await serial(async () => {
        const jobs = await read();
        let changed = false;
        for (const [id, record] of Object.entries(jobs)) {
          if (record.result || active.has(id) || downloadId != null && record.downloadId !== downloadId) continue;
          let outcome = result;
          if (outcome == null) {
            if (record.downloadId == null) outcome = stopped;
            else {
              const [item] = await deps.search({ id: record.downloadId });
              if (item?.state === "in_progress") continue;
              outcome = item?.state === "complete" ? { ok: true } : { ok: false, error: item?.error || "The browser download did not complete." };
            }
          }
          jobs[id] = await complete(record, outcome);
          changed = true;
        }
        if (changed) await write(jobs);
      });
    }
    return {
      async start(tabId, ownerTabId, receipt, requestId, acknowledge) {
        const id = validId(requestId) ? requestId : crypto.randomUUID();
        const controller = new AbortController();
        const started = await serial(async () => {
          if (deps.isDead?.(tabId)) throw new Error("The source tab was closed.");
          const jobs = await read();
          if (jobs[id]) {
            if (jobs[id].tabId !== tabId || jobs[id].ownerTabId !== ownerTabId) throw new Error(unavailable.error);
            return false;
          }
          const finished = Object.keys(jobs).filter((entry) => jobs[entry].result).sort((a, b) => jobs[b].endedAt - jobs[a].endedAt);
          const expired = Date.now() - 2 * 60 * 60e3;
          finished.forEach((entry, index) => {
            if (index >= 96 || jobs[entry].endedAt < expired) delete jobs[entry];
          });
          if (Object.keys(jobs).length >= 192) throw new Error("Too many downloads are pending.");
          jobs[id] = { tabId, ownerTabId, receipt };
          active.set(id, { tabId, controller });
          try {
            await write(jobs);
          } catch (error) {
            active.delete(id);
            throw error;
          }
          return true;
        });
        acknowledge({ ok: true, jobId: id });
        if (!started) return;
        return {
          id,
          signal: controller.signal,
          async register(downloadId, metadata) {
            await serial(async () => {
              const jobs = await read();
              jobs[id] = { ...jobs[id], downloadId, ...metadata };
              await write(jobs);
            });
            active.get(id).registered = true;
          },
          progress(progress) {
            active.get(id).progress = progress;
            deps.reportProgress?.({ ...progress, key: id, tabId });
          },
          finish: (result) => finish(id, result)
        };
      },
      async status(id, ownerTabId) {
        if (!validId(id)) return unavailable;
        const record = (await read())[id];
        if (!record || record.ownerTabId !== ownerTabId) return unavailable;
        if (record.result) return record.result;
        const current = active.get(id);
        if (current) return { pending: true, progress: current.progress };
        await reconcile();
        return (await read())[id]?.result ?? { pending: true };
      },
      cancelTab(tabId) {
        for (const current of active.values()) {
          if (current.tabId === tabId && !current.registered) current.controller.abort(new Error("The source tab was closed."));
        }
      },
      recover: () => reconcile(),
      onTerminal(downloadId, state, error) {
        return reconcile(downloadId, state === "complete" ? { ok: true } : { ok: false, error: error || "The browser download did not complete." });
      }
    };
  }

  // src/background/content-script-recovery.ts
  function createContentScriptRecoveryCoordinator(dependencies) {
    async function ensurePageHook(tabId, documentId) {
      let probe;
      try {
        probe = await dependencies.hasPageHook(tabId, documentId);
      } catch {
        probe = { hooked: false };
      }
      if (probe.hooked) return;
      try {
        await dependencies.installPageHook(tabId, probe.documentId ?? documentId);
      } catch (error) {
        dependencies.onError?.(tabId, error);
      }
    }
    return {
      async recover(file = "content.js") {
        const tabs = await dependencies.queryFacebookTabs();
        let checked = 0;
        let injected = 0;
        for (const tab of tabs) {
          if (typeof tab.id !== "number") continue;
          const tabId = tab.id;
          checked++;
          let documentId;
          try {
            if (!await dependencies.ping(tabId)) {
              documentId = await dependencies.inject(tabId, file);
              injected++;
            }
          } catch (error) {
            dependencies.onError?.(tabId, error);
            continue;
          }
          await ensurePageHook(tabId, documentId);
        }
        return { checked, injected };
      }
    };
  }

  // src/shared/video-options.ts
  function playingItems(ref, items) {
    const active = activeMediaIds(ref?.ids);
    const owners = historicalAliasOwners(items);
    return items.filter((item) => isExactPlayingItem(item, ref, active, owners));
  }
  function videoGroupOf(video, items) {
    const key = videoGroupKey(video);
    return items.filter((i) => i.kind === "video" && videoGroupKey(i) === key);
  }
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
  function optionForLabel(options, label, defaultQuality) {
    if (label != null) {
      const match = options.find((i) => resolutionOf(i).label === label);
      if (match) return match;
    }
    return defaultTarget(options, defaultQuality);
  }

  // src/shared/download-naming.ts
  var videoCardId = (gkey) => `v:${gkey}`;
  var itemCardId = (itemId) => `i:${itemId}`;
  function downloadFilename(item, settings) {
    const stamp = new Date(item.addedAt).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const id = item.id.replace(/[^a-z0-9]/gi, "").slice(-8) || "file";
    let base = (settings.filenameTemplate || DEFAULT_SETTINGS.filenameTemplate).replace(/\{source\}/g, item.source).replace(/\{date\}/g, stamp).replace(/\{id\}/g, id).replace(/[^a-z0-9._-]+/gi, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 120).replace(/[-.]+$/, "") || "facescrap";
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = "_" + base;
    const extension = item.kind === "video" && item.audioUrl != null ? "mp4" : fileExtensionFor(item);
    const name = `${base}.${extension}`;
    return settings.subfolder ? `FaceScrap/${name}` : name;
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

  // src/background/playing-download.ts
  function playingAnchorMatches(anchor, ref) {
    if (anchor == null || typeof anchor !== "object" || !ref) return false;
    if (anchor.kind !== "video" && anchor.kind !== "image") return false;
    if (typeof anchor.url !== "string" || anchor.url.length > MAX_MEDIA_URL_LEN || typeof anchor.mark !== "string" || anchor.mark.length > 1024 || typeof anchor.vid !== "string" || anchor.vid.length > 20) return false;
    if ((anchor.kind === "video") !== (ref.hasVideo === true)) return false;
    if (anchor.url !== "" && !anchor.url.startsWith("blob:")) {
      return isFbcdn(anchor.url) && !isStaticFbAsset(anchor.url) && Array.isArray(ref.ids) && ref.ids.includes(mediaId(anchor.url));
    }
    // MSE players expose a blob/no URL. The content selector and overlay share
    // the same element/stream mark factory, so a poster is not required.
    return anchor.kind === "video" && anchor.mark !== "" && anchor.mark === ref.mark && (anchor.vid === "" || anchor.vid === ref.vid);
  }
  function createPlayingDownloadHandler(deps) {
    return (message, sender, sendResponse, internal = false) => {
      const m = message;
      if (m?.type !== "FACESCRAP_PLAYING_DOWNLOAD_OPTIONS" && m?.type !== "FACESCRAP_REQUEST_PLAYING_DOWNLOAD") {
        return void 0;
      }
      const senderTab = sender.tab;
      if (senderTab?.id == null || !Number.isInteger(senderTab.id) || !deps.isFacebookUrl(senderTab.url) || deps.isDead(senderTab.id)) {
        sendResponse({ ok: false, error: "Unauthorized request." });
        return true;
      }
      const tid = senderTab.id;
      const wantsDownload = m.type === "FACESCRAP_REQUEST_PLAYING_DOWNLOAD";
      const requestedLabel = wantsDownload ? message.label : void 0;
      async function execute(receipt, task) {
        const job = await deps.startJob?.(tid, tid, receipt, m.requestId, internal ? () => {} : sendResponse);
        if (deps.startJob && !job) return;
        let result;
        try {
          const wrote = await task(job);
          if (wrote && !job) await deps.persistReceipt(tid, receipt);
          result = wrote ? { ok: true } : { ok: true, deduped: true };
        } catch (error) {
          result = { ok: false, error: String(error?.message ?? error) };
        }
        if (job) await job.finish(result);
        if (!job || internal) sendResponse(result);
      }
      const answerOptions = (media) => {
        diagBump(media != null ? "buttonOffered" : "buttonHidden");
        sendResponse({ ok: true, media, anchor: m.anchor });
      };
      void (async () => {
        try {
          const settings = await loadSettings();
          if (!settings.inPageButton && !wantsDownload) {
            sendResponse({ ok: true, media: void 0 });
            return;
          }
          const [items, ref, bind, recent] = await Promise.all([
            getMedia(tid),
            getPlaying(tid),
            // The panel's learned bindings and the tracks fbcdn actually streamed.
            // Both read, neither written: together they are what identifies an MSE
            // video, whose only id in the ref is its cover — see playingVideoGroup.
            getBind(tid),
            getRecent(tid)
          ]);
          if (m.anchor != null && !playingAnchorMatches(m.anchor, ref)) {
            sendResponse({ ok: false, error: "The visible media changed. Try again." });
            return;
          }
          const playing = playingItems(ref, items);
          const at = Date.now();
          const liveGroup = rememberedVideoGroup(
            tid,
            playingIdentity(ref),
            playingVideoGroup(tid, items, ref, recent, at, bind),
            at
          );
          const context2 = {
            stripAudio: !hasOffscreen() || settings.directDownload,
            groupCover: (key) => bind?.groupCover?.find(([group]) => group === key)?.[1]
          };
          const video = playing.find((i) => i.kind === "video") ?? (liveGroup != null ? items.find((i) => i.kind === "video" && videoGroupKey(i) === liveGroup) : void 0);
          const image = video || settings.videosOnly ? void 0 : playing.find((i) => i.kind === "image" && isDownloadable(i));
          if (video) {
            const group = videoGroupOf(video, items);
            const { options, gkey, thumbUrl, durationSec } = videoOptions(group, context2);
            if (options.length === 0 || belowMinResolution(group, settings.minResolution)) {
              if (wantsDownload) sendResponse({ ok: false, error: "Nothing downloadable is playing." });
              else answerOptions(void 0);
              return;
            }
            if (!wantsDownload) {
              answerOptions({ kind: "video", labels: options.map((i) => resolutionOf(i).label) });
              return;
            }
            const target = requestedLabel != null ? options.find((i) => resolutionOf(i).label === requestedLabel) : optionForLabel(options, requestedLabel, settings.defaultQuality);
            if (!target) {
              sendResponse({ ok: false, error: "Nothing downloadable is playing." });
              return;
            }
            const cardId = videoCardId(gkey);
            const receipt = savedEntryForItem(cardId, target, { thumbUrl, durationSec });
            const filename = downloadFilename(target, settings);
            const saveAs = settings.defaultQuality === "ask";
            await execute(receipt, async (job) => {
              if (target.audioUrl != null) {
                return downloadDash({
                  tabId: tid,
                  receiptId: receipt.id,
                  videoUrl: target.url,
                  audioUrl: target.audioUrl,
                  filename,
                  saveAs,
                  job
                });
              }
              await downloadDirect(target.url, filename, saveAs, job);
              return true;
            });
            return;
          }
          if (image) {
            if (!wantsDownload) {
              answerOptions({ kind: "image", labels: [] });
              return;
            }
            const cardId = itemCardId(image.id);
            const receipt = savedEntryForItem(cardId, image);
            await execute(receipt, async (job) => {
              await downloadDirect(image.url, downloadFilename(image, settings), settings.defaultQuality === "ask", job);
              return true;
            });
            return;
          }
          if (wantsDownload) sendResponse({ ok: false, error: "Nothing downloadable is playing." });
          else answerOptions(void 0);
        } catch (error) {
          sendResponse({ ok: false, error: String(error?.message ?? error) });
        }
      })();
      return true;
    };
  }

  // src/background/shortcut-download.ts
  var DOWNLOAD_PLAYING_COMMAND = "download-playing";
  function createShortcutHandler(deps) {
    return (command) => {
      if (command !== DOWNLOAD_PLAYING_COMMAND) return;
      void (async () => {
        const tab = await deps.activeTab();
        if (tab?.id == null) return;
        const tabId = tab.id;
        deps.run({ type: "FACESCRAP_REQUEST_PLAYING_DOWNLOAD" }, { tab }, (response) => {
          const answer = response;
          const ok = answer?.ok === true;
          if (!ok) deps.onError?.(answer?.error);
          deps.report(tabId, { type: "FACESCRAP_SHORTCUT_RESULT", ok });
        }, true);
      })();
    };
  }

  // src/background/playing-handler.ts
  async function persistNowPlayingMessage(tabId, message, receivedAt = Date.now()) {
    const detectedAt = normalizePlayingDetectedAt(message.detectedAt, receivedAt);
    if (detectedAt == null) {
      return { ok: false, retryable: false, error: "Invalid or expired playing observation." };
    }
    const ids = Array.isArray(message.ids) ? message.ids.slice(0, 24).map((value) => String(value).slice(0, MEDIA_ID_MAX_LEN)) : [];
    const coverUrls = Array.isArray(message.covers) ? message.covers.filter((cover) => typeof cover === "string" && cover.length <= MAX_MEDIA_URL_LEN && isFbcdn(cover)).slice(0, 3) : void 0;
    try {
      const ok = await setPlaying(tabId, {
        ids,
        hasVideo: Boolean(message.hasVideo),
        vid: isNumericMediaId(message.vid) ? message.vid : void 0,
        coverUrls,
        mark: typeof message.mark === "string" && message.mark.length > 0 ? boundPlayingMark(message.mark) : void 0,
        at: detectedAt
      }, receivedAt);
      return ok ? { ok: true } : { ok: false, retryable: true, error: "Playing state storage failed." };
    } catch (err) {
      return {
        ok: false,
        retryable: true,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  // src/background/recent-observer.ts
  var ALT_CONFIRM_REFRESH_MS = 60 * 1e3;
  function createRecentObserver(write, options = {}) {
    const now = options.now ?? Date.now;
    const isDead = options.isDead ?? (() => false);
    const stateByTab = new Map();
    function stateFor(tabId) {
      let state = stateByTab.get(tabId);
      if (state == null) {
        state = { epoch: 0, nextGeneration: 0, activeByGeneration: new Map(), altConfirmed: false };
        stateByTab.set(tabId, state);
      }
      return state;
    }
    function activeCount(state, generation) {
      return state.activeByGeneration.get(generation) ?? 0;
    }
    function schedule(tabId, state, epoch, observation) {
      state.activeByGeneration.set(observation.generation, activeCount(state, observation.generation) + 1);
      return (async () => {
        let ok = false;
        try {
          ok = await write(tabId, observation.url, observation.at, observation.documentId);
        } catch (err) {
          options.onError?.(err);
        }
        const remaining = activeCount(state, observation.generation) - 1;
        if (remaining > 0) state.activeByGeneration.set(observation.generation, remaining);
        else state.activeByGeneration.delete(observation.generation);
        if (state.epoch !== epoch || isDead(tabId)) return ok;
        const latest = state.latest;
        if (latest == null) return ok;
        if (!ok) {
          if (latest.generation === observation.generation && activeCount(state, latest.generation) === 0) {
            state.latest = void 0;
          }
          return false;
        }
        if (latest.generation !== observation.generation && activeCount(state, latest.generation) === 0) {
          void schedule(tabId, state, epoch, latest);
        }
        return true;
      })();
    }
    return {
      bump(tabId, url, documentId) {
        if (isDead(tabId)) return void 0;
        const widened = widenDashUrl(url);
        const state = stateFor(tabId);
        const nowTs = now();
        const priorUrl = state.latest?.url;
        if (priorUrl === widened) return void 0;
        if (state.altConfirmed && widened === state.altPartner && state.latest != null && nowTs - state.latest.at < ALT_CONFIRM_REFRESH_MS) {
          return void 0;
        }
        state.altConfirmed = priorUrl != null && widened === state.altPartner;
        state.altPartner = priorUrl;
        const observation = {
          generation: ++state.nextGeneration,
          url: widened,
          at: nowTs,
          documentId
        };
        state.latest = observation;
        return schedule(tabId, state, state.epoch, observation);
      },
      reset(tabId) {
        const state = stateFor(tabId);
        state.epoch++;
        state.latest = void 0;
        state.altPartner = void 0;
        state.altConfirmed = false;
      },
      dispose(tabId) {
        stateByTab.delete(tabId);
      }
    };
  }

  // src/background/privacy-consent.ts
  function createPrivacyConsentController(api = chrome) {
    const key = "privacyConsent";
    const scripts = [
      { id: "facescrap-content", matches: ["https://*.facebook.com/*"], js: ["content.js"], runAt: "document_start", world: "ISOLATED", persistAcrossSessions: true },
      { id: "facescrap-hook", matches: ["https://*.facebook.com/*"], js: ["page-hook.js"], runAt: "document_start", world: "MAIN", persistAcrossSessions: true }
    ];
    const ids = scripts.map((script) => script.id);
    let enabled = false;
    let accepting = null;
    let cleared = false;
    async function disable(clear) {
      enabled = false;
      const results = await Promise.allSettled([
        (async () => {
          const registered = await api.scripting.getRegisteredContentScripts({ ids });
          if (registered.length) await api.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
        })(),
        api.declarativeNetRequest.updateEnabledRulesets({ disableRulesetIds: ["fbcdn_referer"] }),
        ...(clear ? [api.storage.session.clear(), api.storage.local.remove(["diag_log", "diag_counters"])] : [])
      ]);
      if (results.some((result) => result.status === "rejected")) throw new Error("Could not disable detection safely.");
      if (clear) cleared = true;
    }
    async function activate() {
      const registered = await api.scripting.getRegisteredContentScripts({ ids });
      const existing = new Set(registered.map((script) => script.id));
      const updates = scripts.filter((script) => existing.has(script.id));
      const missing = scripts.filter((script) => !existing.has(script.id));
      if (updates.length) await api.scripting.updateContentScripts(updates);
      if (missing.length) await api.scripting.registerContentScripts(missing);
      await api.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: ["fbcdn_referer"] });
      enabled = true;
      return true;
    }
    const ready = Promise.resolve().then(async () => {
      const stored = (await api.storage.local.get(key))[key];
      if (stored?.version !== 1 || !Number.isSafeInteger(stored.acceptedAt) || stored.acceptedAt <= 0) {
        await disable(true);
        return false;
      }
      return await activate();
    }).catch(async () => {
      await disable(true).catch(() => {});
      return false;
    });
    return {
      ready,
      get enabled() { return enabled; },
      accept() {
        if (accepting) return accepting;
        accepting = (async () => {
          await ready;
          if (enabled) return true;
          if (!cleared) await disable(true);
          await api.storage.local.set({ [key]: { version: 1, acceptedAt: Date.now() } });
          try {
            return await activate();
          } catch (error) {
            await disable(false).catch(() => {});
            throw error;
          }
        })().finally(() => { accepting = null; });
        return accepting;
      }
    };
  }

  // src/background/service-worker.ts
  var privacyConsent = createPrivacyConsentController();
  if (hasSidePanel()) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((e) => console.error("[FaceScrap] setPanelBehavior", e));
    chrome.action.setPopup({ popup: "" }).catch(() => {
    });
  } else {
    chrome.action.setPopup({ popup: "sidepanel/sidepanel.html" }).catch((e) => console.error("[FaceScrap] setPopup", e));
  }
  var captureStorageReady = privacyConsent.ready.then(() => ensureCaptureHeadroom()).then((ok) => {
    if (!ok) console.error("[FaceScrap] capture storage started without guaranteed control headroom");
  });
  void captureStorageReady.then(() => setCaps({ sidePanel: hasSidePanel(), offscreen: hasOffscreen() })).catch(() => {
  });
  setDiagContext("worker");
  var diagObserver = createDiagObserver({
    write: (counters2) => privacyConsent.enabled ? addDiagCounters(counters2) : Promise.resolve(),
    writeEvents: (events) => privacyConsent.enabled ? addDiagEvents(events) : Promise.resolve(),
    workerCounters: { drain: diagDrain },
    workerEvents: { drain: diagLogDrain },
    onError: (error) => console.error("[FaceScrap] diagnostic flush failed", error)
  });
  var workerScope = globalThis;
  workerScope.addEventListener?.("error", (e) => {
    if (!privacyConsent.enabled) return;
    diagLog("workerError", { message: errorText(e.message), src: redactUrl(e.filename), line: e.lineno ?? 0 }, "error");
    void diagObserver.flush().catch(() => {
    });
  });
  workerScope.addEventListener?.("unhandledrejection", (e) => {
    if (!privacyConsent.enabled) return;
    diagLog("workerRejection", { reason: errorText(e.reason) }, "error");
    void diagObserver.flush().catch(() => {
    });
  });
  globalThis.faceScrapDiag = {
    async dump() {
      await diagObserver.flush();
      const counters2 = await getDiagCounters();
      console.table(counters2);
      return counters2;
    },
    /** The event trace, newest last, as lines. `limit` keeps a console paste short. */
    async log(limit = 200) {
      await diagObserver.flush();
      const events = await getDiagEvents();
      const text = events.slice(-Math.max(1, limit)).map(formatDiagEvent).join("\n");
      console.log(text || "(nothing recorded yet)");
      return text;
    },
    /** The same bundle the panel's export button writes, as an object. */
    async report() {
      await diagObserver.flush();
      return { counters: await getDiagCounters(), events: await getDiagEvents() };
    },
    /** Clear persisted diagnostics for a fresh troubleshooting run. */
    reset: async () => {
      await resetDiagCounters();
      await resetDiagLog();
    }
  };
  var FB_URL = /^https:\/\/([^/]+\.)?facebook\.com(?:[/?#]|$)/i;
  var tabSurface = new Map();
  function hookTarget(tabId, documentId) {
    return documentId != null ? { tabId, documentIds: [documentId] } : { tabId, frameIds: [0] };
  }
  var contentScriptRecovery = createContentScriptRecoveryCoordinator({
    queryFacebookTabs: () => privacyConsent.enabled ? chrome.tabs.query({ url: ["https://*.facebook.com/*"] }) : Promise.resolve([]),
    ping: async (tabId) => {
      try {
        const response = await chrome.tabs.sendMessage(
          tabId,
          { type: "FACESCRAP_CONTENT_PING" },
          { frameId: 0 }
        );
        return response?.ok === true;
      } catch {
        return false;
      }
    },
    // frameIds: [0] mirrors the declarative entries, which carry no all_frames — and this
    // is the one step with no document to aim at yet. The result reports which one it hit,
    // and every step after this is pinned to that.
    inject: async (tabId, file) => {
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        files: [file]
      });
      return frame?.documentId;
    },
    // Both worlds share the DOM, so the hook's own <html> stamp reads fine from the
    // cheaper ISOLATED world. Handed in as an argument, never closed over: executeScript
    // serializes this function, so it arrives in the page without its module scope.
    hasPageHook: async (tabId, documentId) => {
      const [frame] = await chrome.scripting.executeScript({
        target: hookTarget(tabId, documentId),
        func: (attr) => document.documentElement.hasAttribute(attr),
        args: [HOOK_ALIVE_ATTR]
      });
      return { hooked: frame?.result === true, documentId: frame?.documentId };
    },
    // Inject the packaged hook directly into the probed document's MAIN world. This
    // keeps extension URLs out of the page DOM and rejects if the document navigates.
    installPageHook: async (tabId, documentId) => {
      await chrome.scripting.executeScript({
        target: hookTarget(tabId, documentId),
        files: ["page-hook.js"],
        world: "MAIN"
      });
    },
    // diagError, not console.warn: a sweep that half-failed is only ever diagnosed later,
    // from a tab that captures nothing, and the console of a worker that has since been
    // reaped is gone. This writes live AND into the exported trace.
    onError: (tabId, error) => diagError("content recovery failed", error, { tab: tabId })
  });
  var contentRecoveryFlight = null;
  async function recoverConsentedContent(file = "content.js") {
    await privacyConsent.ready;
    if (!privacyConsent.enabled) return;
    await captureStorageReady;
    if (!contentRecoveryFlight) {
      contentRecoveryFlight = contentScriptRecovery.recover(file).finally(() => { contentRecoveryFlight = null; });
    }
    return contentRecoveryFlight;
  }
  chrome.runtime.onInstalled.addListener((details) => {
    const file = details.reason === "update" ? "content-recovery.js" : "content.js";
    void recoverConsentedContent(file).catch((error) => {
      if (privacyConsent.enabled) diagError("content recovery failed", error);
    });
  });
  function surfaceOf(url) {
    if (url == null || !FB_URL.test(url)) return "video";
    try {
      const parsed = new URL(url);
      return mediaSourceFromLocation(parsed.pathname, parsed.search);
    } catch {
      return "video";
    }
  }
  function gateTab(tabId, url) {
    const onFb = url != null && FB_URL.test(url);
    if (privacyConsent.enabled) tabSurface.set(tabId, surfaceOf(url));
    if (onFb) chrome.action.enable(tabId).catch(() => {
    });
    else chrome.action.disable(tabId).catch(() => {
    });
    chrome.action.setTitle({ tabId, title: onFb ? "FaceScrap" : "FaceScrap \u2014 only works on Facebook" }).catch(() => {
    });
    if (hasSidePanel()) {
      chrome.sidePanel.setOptions(onFb ? { tabId, path: "sidepanel/sidepanel.html", enabled: true } : { tabId, enabled: false }).catch(() => {
      });
    }
  }
  function gateAllTabs() {
    return chrome.tabs.query({}).then((tabs) => {
      for (const t of tabs) if (typeof t.id === "number") gateTab(t.id, t.url);
    }).catch(() => {
    });
  }
  chrome.action.disable().catch(() => {
  });
  if (hasSidePanel()) chrome.sidePanel.setOptions({ enabled: false }).catch(() => {
  });
  gateAllTabs();
  // The call above runs before consent loads, so it cannot fill tabSurface; refill once it has.
  var surfacesReady = privacyConsent.ready.then(() => privacyConsent.enabled ? gateAllTabs() : void 0).catch(() => {
  });
  chrome.runtime.onStartup.addListener(gateAllTabs);
  chrome.runtime.onInstalled.addListener(gateAllTabs);
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    privacyConsent.ready.then(() => chrome.tabs.get(tabId)).then((tab) => gateTab(tabId, tab.url)).catch(() => {
    });
  });
  var tabLifecycle = createTabLifecycle(captureStorageReady);
  var handleBindingMessage = createBindingMessageHandler(tabLifecycle);
  var handleSettingsMessage = createSettingsMessageHandler();
  var downloadJobs = createDownloadJobs({
    read: async (key) => (await chrome.storage.session.get(key))[key],
    write: writeCaptureState,
    search: (query) => chrome.downloads.search(query),
    releaseBlob: (blobUrl) => void chrome.runtime.sendMessage({ type: "FACESCRAP_REVOKE", blobUrl }).catch(() => {}),
    isDead: (tabId) => tabLifecycle.isDead(tabId),
    persistReceipt: async (tabId, receipt) => {
      if (tabLifecycle.isDead(tabId) || !await chrome.tabs.get(tabId).catch(() => null) || tabLifecycle.isDead(tabId)) return;
      await addSaved(tabId, { ...receipt, savedAt: Date.now() });
    },
    reportProgress: reportMuxProgress
  });
  function restoreDownloads(task) {
    void privacyConsent.ready.then(() => privacyConsent.enabled && task()).catch((error) => diagError("Download settlement recovery failed", error));
  }
  chrome.downloads.onChanged.addListener((delta) => {
    const state = delta.state?.current;
    if (state === "complete" || state === "interrupted") restoreDownloads(() => downloadJobs.onTerminal(delta.id, state, delta.error?.current));
  });
  chrome.downloads.onErased?.addListener((id) => restoreDownloads(() => downloadJobs.onTerminal(id, "erased", "The download was removed from browser history.")));
  restoreDownloads(downloadJobs.recover);
  var downloads = createDownloadHandler({ isDead: (tabId) => tabLifecycle.isDead(tabId), startJob: downloadJobs.start });
  var handlePlayingDownload = createPlayingDownloadHandler({
    isDead: (tabId) => tabLifecycle.isDead(tabId),
    isFacebookUrl: (url) => FB_URL.test(url ?? ""),
    startJob: downloadJobs.start
  });
  chrome.commands?.onCommand?.addListener?.(
    createShortcutHandler({
      // tabs.query rejects when there is no last-focused window — every window minimised, or the
      // shortcut arriving as the last one closes.
      activeTab: async () => {
        await privacyConsent.ready;
        return privacyConsent.enabled ? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []))[0] : void 0;
      },
      run: handlePlayingDownload,
      report: (tabId, message) => void chrome.tabs.sendMessage(tabId, message).catch(() => {
      }),
      onError: (error) => console.warn("[FaceScrap] shortcut download failed", error)
    })
  );
  function chromeDocumentIdentity(raw) {
    return typeof raw === "string" && raw.length > 0 && raw.length <= 128 ? `chrome:${raw}` : void 0;
  }
  function contentDocumentIdentity(sender, token) {
    if (sender.frameId != null && sender.frameId !== 0) return void 0;
    if (sender.documentLifecycle != null && sender.documentLifecycle !== "active" && sender.documentLifecycle !== "prerender") {
      return void 0;
    }
    const browserIdentity = chromeDocumentIdentity(sender.documentId);
    if (browserIdentity != null) return browserIdentity;
    return typeof token === "string" && token.length >= 8 && token.length <= 128 ? `content:${token}` : void 0;
  }
  function isExpectedLifecycleStop(error) {
    return error instanceof ClosedTabError || error instanceof StaleDocumentError || error instanceof StaleTabEpochError;
  }
  var INVALID_SENDER = { ok: false, retryable: false, error: "Invalid or closed sender tab." };
  function lifecycleAck(err) {
    if (err instanceof StaleTabEpochError) return { ok: true };
    return {
      ok: false,
      retryable: err instanceof NavigationPendingError || !(err instanceof ClosedTabError || err instanceof StaleDocumentError),
      error: err instanceof Error ? err.message : String(err)
    };
  }
  var recentObserver = createRecentObserver(async (tabId, url, at, documentId) => {
    try {
      return await tabLifecycle.runIfLive(tabId, () => setRecent(tabId, url, at, Date.now()), documentId);
    } catch (err) {
      if (isExpectedLifecycleStop(err) || err instanceof NavigationPendingError) return false;
      throw err;
    }
  }, {
    isDead: (tabId) => tabLifecycle.isDead(tabId),
    onError: (err) => diagError("recent observation failed", err)
  });
  function bumpRecent(tabId, url, documentId) {
    void recentObserver.bump(tabId, url, documentId);
  }
  // MSE players (reels, stories, highlights) fetch DASH tracks by XHR, one request per
  // segment. Remember widened tracks already captured so each track is written once.
  var networkTracksSeen = new Set();
  var NETWORK_TRACKS_SEEN_MAX = 600;
  function firstNetworkTrack(tabId, url) {
    const key = `${tabId}|${url}`;
    if (networkTracksSeen.has(key)) return false;
    networkTracksSeen.add(key);
    if (networkTracksSeen.size > NETWORK_TRACKS_SEEN_MAX) networkTracksSeen.delete(networkTracksSeen.values().next().value);
    return true;
  }
  // Separate DASH video and audio tracks of one video share its vid/xpv key: join them so
  // a capture seen only on the network still downloads with sound. Paired synchronously in
  // memory: both tracks arrive together, before either reaches storage.
  // shortcut: a worker restart between the two requests loses the pair; upgrade by pairing in addMedia.
  var networkDashGroups = new Map();
  var NETWORK_DASH_GROUPS_MAX = 200;
  function forgetNetworkCaptureMemory(tabId) {
    const prefix = `${tabId}|`;
    for (const key of networkTracksSeen) if (key.startsWith(prefix)) networkTracksSeen.delete(key);
    for (const key of networkDashGroups.keys()) if (key.startsWith(prefix)) networkDashGroups.delete(key);
  }
  function pairNetworkDash(tabId, item) {
    if (!item.dash || item.kind !== "video" && item.kind !== "audio" || !isMp4RemuxUrl(item.url, item.kind)) return [item];
    const group = videoGroupKey(item);
    if (group === item.id) return [item];
    const key = `${tabId}|${group}`;
    const entry = networkDashGroups.get(key) ?? { audioUrl: void 0, videos: [] };
    networkDashGroups.delete(key);
    networkDashGroups.set(key, entry);
    if (networkDashGroups.size > NETWORK_DASH_GROUPS_MAX) networkDashGroups.delete(networkDashGroups.keys().next().value);
    if (item.kind === "audio") {
      entry.audioUrl = item.url;
      return [item, ...entry.videos.map((v) => ({ ...v, audioUrl: item.url }))];
    }
    if (entry.videos.length < 16 && !entry.videos.some((v) => v.id === item.id)) entry.videos.push(item);
    return [entry.audioUrl != null && item.audioUrl == null ? { ...item, audioUrl: entry.audioUrl } : item];
  }
  chrome.webRequest.onBeforeRequest.addListener(
    function beforeRequest(details) {
      if (!privacyConsent.enabled) {
        void privacyConsent.ready?.then(() => surfacesReady).then(() => {
          if (privacyConsent.enabled) beforeRequest(details);
        }).catch(() => {});
        return;
      }
      if (details.tabId < 0 || details.frameId !== 0) return;
      const url = details.url;
      const isDashSegment = DASH_BYTE_RANGE_RE.test(url);
      if (isDashSegment || /\.mp4(\?|$)/i.test(url)) {
        bumpRecent(details.tabId, url, chromeDocumentIdentity(details.documentId));
      }
      const capturable = details.type === "media" || details.type === "xmlhttprequest" && isDashSegment;
      if (capturable && !tabLifecycle.isDead(details.tabId)) {
        const item = classifyNetworkRequest(url, Date.now(), tabSurface.get(details.tabId) ?? "video");
        if (item) {
          void tabLifecycle.runIfLive(details.tabId, () => {
            if (details.type !== "media" && !firstNetworkTrack(details.tabId, item.url)) return;
            diagBump("captureNetwork");
            diagLog("net", { tab: details.tabId, url: redactUrl(url), kind: item.kind, source: item.source });
            return addMedia(details.tabId, pairNetworkDash(details.tabId, item));
          }, chromeDocumentIdentity(details.documentId)).then((n) => n != null && setBadge(details.tabId, n)).catch((err) => {
            if (!isExpectedLifecycleStop(err) && !(err instanceof NavigationPendingError)) {
              diagError("network capture write failed", err, { tab: details.tabId });
            }
          });
        }
      }
    },
    { urls: ["https://*.fbcdn.net/*"], types: ["media", "xmlhttprequest"] }
  );
  function isViewerContinuation(url) {
    if (!FB_URL.test(url)) return false;
    try {
      return /^\/(?:reel\/|stories\/|watch(?:\/|$)|videos\/)/.test(new URL(url).pathname);
    } catch {
      return false;
    }
  }
  chrome.webNavigation.onBeforeNavigate.addListener(
    function beforeNavigate(details) {
      if (details.tabId < 0 || details.frameId !== 0) return;
      if (!privacyConsent.enabled) {
        void privacyConsent.ready?.then(() => {
          if (privacyConsent.enabled) beforeNavigate(details);
        }).catch(() => {});
        return;
      }
      if (tabLifecycle.isDead(details.tabId)) return;
      tabSurface.set(details.tabId, surfaceOf(details.url));
      recentObserver.reset(details.tabId);
      tabLifecycle.beginNavigation(details.tabId, !isViewerContinuation(details.url));
    }
  );
  chrome.webNavigation.onCommitted.addListener(function committedNavigation(details) {
    if (details.tabId < 0 || details.frameId !== 0) return;
    if (!privacyConsent.enabled) {
      void privacyConsent.ready?.then(() => {
        if (privacyConsent.enabled) committedNavigation(details);
      }).catch(() => {});
      return;
    }
    if (tabLifecycle.isDead(details.tabId)) return;
    tabSurface.set(details.tabId, surfaceOf(details.url));
    tabLifecycle.commitDocument(details.tabId, chromeDocumentIdentity(details.documentId));
    const continuation = isViewerContinuation(details.url);
    if (FB_URL.test(details.url)) diagLog("navCommit", { tab: details.tabId, url: redactUrl(details.url), kept: continuation });
    if (continuation) return;
    // Chrome's navigation event already identifies an open tab. Reserve this
    // document's cleanup before a new content message can enqueue its capture.
    // A later attempted navigation cannot undo cleanup of this committed page.
    void tabLifecycle.runIfLive(details.tabId, () => clearTab(details.tabId), chromeDocumentIdentity(details.documentId), { verifyTab: false, cancelOnNavigation: false }).then(() => chrome.action.setBadgeText({ tabId: details.tabId, text: "" })).catch((error) => {
      if (!isExpectedLifecycleStop(error)) diagError("navigation clear failed", error, { tab: details.tabId });
    });
  });
  chrome.webNavigation.onErrorOccurred.addListener(function failedNavigation(details) {
    if (details.tabId < 0 || details.frameId !== 0) return;
    if (!privacyConsent.enabled) {
      void privacyConsent.ready?.then(() => {
        if (privacyConsent.enabled) failedNavigation(details);
      }).catch(() => {});
      return;
    }
    if (!tabLifecycle.isDead(details.tabId)) tabLifecycle.abortNavigation(details.tabId);
  });
  function handleConsentedMessage(msg, sender, sendResponse) {
    if (msg?.type === "FACESCRAP_DOWNLOAD_JOB_STATUS") {
      const panel = authorizedSettingsSender(sender, chrome.runtime);
      const owner = panel ? null : sender.tab?.id;
      if (!panel && (!Number.isInteger(owner) || !FB_URL.test(sender.tab?.url ?? ""))) {
        sendResponse({ ok: false, error: "Unauthorized request." });
      } else {
        downloadJobs.status(msg.jobId, owner).then(sendResponse, (error) => sendResponse({ ok: false, error: String(error?.message ?? error) }));
      }
      return true;
    }
    if (handleBindingMessage(msg, sender, sendResponse)) return true;
    if (handleSettingsMessage(msg, sender, sendResponse)) return true;
    if (handlePlayingDownload(msg, sender, sendResponse)) return true;
    if (downloads.handle(msg, sender, sendResponse)) return true;
    const tabId = sender.tab?.id;
    const m = msg;
    if (m?.type === "FACEBOOK_THEME") {
      const documentId = contentDocumentIdentity(sender, m.documentToken);
      const signal = facebookThemeRefAtReceipt(m, Date.now());
      if (typeof tabId !== "number" || tabLifecycle.isDead(tabId) || documentId == null || signal == null) {
        sendResponse(INVALID_SENDER);
        return true;
      }
      tabLifecycle.runIfLive(tabId, () => setFacebookTheme(tabId, signal), documentId).then(
        (stored) => sendResponse(
          stored ? { ok: true } : { ok: false, retryable: true, error: "Facebook theme storage failed." }
        ),
        (err) => sendResponse(lifecycleAck(err))
      );
      return true;
    }
    if (m?.type === "MEDIA_FOUND") {
      const documentId = contentDocumentIdentity(sender, m.documentToken);
      if (typeof tabId !== "number" || tabLifecycle.isDead(tabId) || documentId == null || !Array.isArray(m.items)) {
        sendResponse(INVALID_SENDER);
        return true;
      }
      tabLifecycle.runIfLive(tabId, () => addMedia(tabId, sanitizeIncomingItems(m.items, MAX_MEDIA_BATCH_BYTES)), documentId).then(
        (n) => {
          void setBadge(tabId, n);
          sendResponse({ ok: true });
        },
        (err) => sendResponse(lifecycleAck(err))
      );
      return true;
    }
    if (m?.type === "NOW_PLAYING") {
      const documentId = contentDocumentIdentity(sender, m.documentToken);
      if (typeof tabId !== "number" || tabLifecycle.isDead(tabId) || documentId == null) {
        sendResponse(INVALID_SENDER);
        return true;
      }
      tabLifecycle.runIfLive(tabId, () => persistNowPlayingMessage(tabId, m, Date.now()), documentId).then(
        (ack) => sendResponse(ack),
        (err) => sendResponse(lifecycleAck(err))
      );
      return true;
    }
    if (m?.type === "DIAG_REPORT") {
      const documentId = contentDocumentIdentity(sender, m.documentToken);
      if (typeof tabId === "number" && documentId != null && tabLifecycle.acceptDocument(tabId, documentId)) {
        diagObserver.report(tabId, m.counters, m.events);
      }
      return void 0;
    }
    if (m?.type === "FACESCRAP_PIN_PLAYING_MEDIA") {
      if (sender.tab && !authorizedSettingsSender(sender, chrome.runtime)) {
        sendResponse({ ok: false, error: "Unauthorized request." });
        return true;
      }
      if (!Number.isInteger(m.tabId) || m.tabId < 0 || tabLifecycle.isDead(m.tabId) || typeof m.identity !== "string" || !Array.isArray(m.groups) || typeof m.playingAt !== "number" || !Number.isFinite(m.playingAt)) {
        sendResponse({ ok: false, error: "Invalid playing pin." });
        return true;
      }
      const receivedAt = Date.now();
      tabLifecycle.runIfLive(m.tabId, () => setPlayingMediaPin(m.tabId, m.identity, m.groups, m.playingAt, receivedAt)).then(
        (ok) => sendResponse({ ok, error: ok ? void 0 : "Playing pin storage failed." }),
        (err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) })
      );
      return true;
    }
    if (m?.type === "FACESCRAP_CLEAR_TAB") {
      if (sender.tab && !authorizedSettingsSender(sender, chrome.runtime)) {
        sendResponse({ ok: false, error: "Unauthorized request." });
        return true;
      }
      const wanted = msg.tabId;
      if (typeof wanted !== "number") {
        sendResponse({ ok: false, error: "Invalid clear request." });
        return true;
      }
      recentObserver.reset(wanted);
      tabLifecycle.invalidate(wanted, false);
      tabLifecycle.runIfLive(wanted, () => clearTab(wanted, { preserveFacebookTheme: true })).then(
        () => {
          void setBadge(wanted, 0);
          sendResponse({ ok: true });
        },
        (e) => sendResponse({ ok: false, error: String(e?.message ?? e) })
      );
      return true;
    }
    return void 0;
  }
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === "FACESCRAP_CONSENT_STATUS" || msg?.type === "FACESCRAP_CONSENT_ACCEPT") {
      if (!authorizedSettingsSender(sender, chrome.runtime)) {
        sendResponse({ enabled: false, error: "Unauthorized request." });
        return true;
      }
      const accepting = msg.type === "FACESCRAP_CONSENT_ACCEPT";
      void (accepting ? privacyConsent.accept() : privacyConsent.ready).then(async () => {
        if (accepting && privacyConsent.enabled) {
          await gateAllTabs();
          await recoverConsentedContent().catch((error) => diagError("content recovery failed", error));
        }
        sendResponse({ enabled: privacyConsent.enabled });
      }).catch(() => sendResponse({ enabled: false, error: "Detection could not be enabled. Please retry." }));
      return true;
    }
    if (privacyConsent.enabled) return handleConsentedMessage(msg, sender, sendResponse);
    void privacyConsent.ready.then(() => {
      if (!privacyConsent.enabled) {
        sendResponse({ ok: false, retryable: false, error: "Activate detection in FaceScrap before continuing." });
      } else if (handleConsentedMessage(msg, sender, sendResponse) !== true) sendResponse();
    }).catch(() => sendResponse({ ok: false, retryable: false, error: "Detection is unavailable." }));
    return true;
  });
  var badgeColorReady = chrome.action.setBadgeBackgroundColor({ color: "#1877F2" }).catch((err) => {
    console.error("[FaceScrap] setBadgeBackgroundColor failed", err);
  });
  async function setBadge(tabId, n) {
    await badgeColorReady;
    const text = n > 99 ? "99+" : n > 0 ? String(n) : "";
    await chrome.action.setBadgeText({ tabId, text });
  }
  chrome.tabs.onRemoved.addListener((tabId) => {
    // A removal event may be the event that wakes this worker. Block writes
    // immediately, then wait for the stored consent decision before cleanup.
    tabLifecycle.markDead(tabId);
    downloadJobs.cancelTab(tabId);
    void privacyConsent.ready.then(async () => {
      if (!privacyConsent.enabled) return;
      diagObserver.removeTab(tabId);
      recentObserver.dispose(tabId);
      tabSurface.delete(tabId);
      await purgeTab(tabId);
    }).catch((error) => {
      if (!isExpectedLifecycleStop(error)) diagError("tab purge failed", error, { tab: tabId });
    });
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (!changeInfo.url && changeInfo.status !== "complete") return;
    void privacyConsent.ready.then(async () => {
      if (tabLifecycle.isDead(tabId)) return;
      const url = changeInfo.status === "complete" ? (await chrome.tabs.get(tabId)).url : changeInfo.url;
      gateTab(tabId, url);
      if (changeInfo.status === "complete" && privacyConsent.enabled && !FB_URL.test(url ?? "")) {
        recentObserver.reset(tabId);
        tabLifecycle.invalidate(tabId, true);
        void tabLifecycle.runIfLive(tabId, () => clearTab(tabId)).catch((error) => {
          if (!isExpectedLifecycleStop(error)) diagError("off-site clear failed", error, { tab: tabId });
        });
      }
    }).catch(() => {
    });
  });
})();
