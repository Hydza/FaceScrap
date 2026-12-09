"use strict";
(() => {
  // src/shared/async.ts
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

  // src/shared/messages.ts
  var MUX_HARD_CAP_MS = 30 * 6e4;
  var SETTLE_CAP_MS = 5 * 6e4;
  var DASH_UI_HARD_CAP_MS = MUX_HARD_CAP_MS + SETTLE_CAP_MS + 5 * 6e4;
  var MUX_PORT = "facescrap-mux";
  var MUX_PROGRESS_MS = 2e3;

  // src/shared/mp4-remux.ts
  var TEXT = new TextEncoder();
  var Cursor = class {
    constructor(bytes) {
      this.bytes = bytes;
      this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    bytes;
    view;
    offset = 0;
    u8() {
      return this.view.getUint8(this.offset++);
    }
    u16() {
      const v = this.view.getUint16(this.offset);
      this.offset += 2;
      return v;
    }
    u32() {
      const v = this.view.getUint32(this.offset);
      this.offset += 4;
      return v;
    }
    i32() {
      const v = this.view.getInt32(this.offset);
      this.offset += 4;
      return v;
    }
    u64() {
      const hi = this.u32();
      const lo = this.u32();
      return hi * 2 ** 32 + lo;
    }
    skip(n) {
      this.offset += n;
    }
  };
  function fourcc(bytes, at) {
    return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  }
  function children(bytes, from, to) {
    const out = [];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = from;
    while (at + 8 <= to) {
      let size = view.getUint32(at);
      const type = fourcc(bytes, at + 4);
      let bodyStart = at + 8;
      if (size === 1) {
        if (at + 16 > to) break;
        const hi = view.getUint32(at + 8);
        const lo = view.getUint32(at + 12);
        size = hi * 2 ** 32 + lo;
        bodyStart = at + 16;
      } else if (size === 0) {
        size = to - at;
      }
      if (size < bodyStart - at || at + size > to) break;
      out.push({ type, start: at, bodyStart, end: at + size });
      at += size;
    }
    return out;
  }
  function find(boxes, type) {
    return boxes.find((b) => b.type === type);
  }
  async function topLevelBoxes(blob) {
    const out = [];
    let at = 0;
    while (at + 8 <= blob.size) {
      const head = new Uint8Array(await blob.slice(at, Math.min(at + 16, blob.size)).arrayBuffer());
      if (head.byteLength < 8) break;
      const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
      let size = view.getUint32(0);
      const type = fourcc(head, 4);
      let bodyStart = at + 8;
      if (size === 1) {
        if (head.byteLength < 16) break;
        size = view.getUint32(8) * 2 ** 32 + view.getUint32(12);
        bodyStart = at + 16;
      } else if (size === 0) {
        size = blob.size - at;
      }
      if (size < bodyStart - at || at + size > blob.size) break;
      out.push({ type, start: at, bodyStart, end: at + size });
      at += size;
    }
    return out;
  }
  var MAX_SAMPLES_PER_TRACK = 15e5;
  function boundedEntries(declared, availableBytes, entryBytes) {
    const fits = Math.max(0, Math.floor(availableBytes / entryBytes));
    return Math.min(declared, fits);
  }
  function sampleRoom(have, declared) {
    if (declared > MAX_SAMPLES_PER_TRACK - have) {
      throw new Error(`This track declares more than ${MAX_SAMPLES_PER_TRACK} samples; refusing to expand it.`);
    }
    return declared;
  }
  function readSampleTable(moov, stbl) {
    const boxes = children(moov, stbl.bodyStart, stbl.end);
    const sttsBox = find(boxes, "stts");
    const stscBox = find(boxes, "stsc");
    const stcoBox = find(boxes, "stco") ?? find(boxes, "co64");
    const stszBox = find(boxes, "stsz") ?? find(boxes, "stz2");
    if (!sttsBox || !stscBox || !stcoBox || !stszBox) {
      throw new Error("This track has no complete sample table (stts/stsc/stco/stsz).");
    }
    const stts = new Cursor(moov.subarray(sttsBox.bodyStart, sttsBox.end));
    stts.skip(4);
    const durations = [];
    const sttsRuns = boundedEntries(stts.u32(), sttsBox.end - sttsBox.bodyStart - 8, 8);
    for (let i = 0; i < sttsRuns; i++) {
      const count = sampleRoom(durations.length, stts.u32());
      const delta = stts.u32();
      for (let k = 0; k < count; k++) durations.push(delta);
    }
    const sizes = [];
    if (stszBox.type === "stsz") {
      const c = new Cursor(moov.subarray(stszBox.bodyStart, stszBox.end));
      c.skip(4);
      const uniform = c.u32();
      const declared = sampleRoom(0, c.u32());
      const count = uniform !== 0 ? declared : boundedEntries(declared, stszBox.end - stszBox.bodyStart - 12, 4);
      if (count !== declared) throw new Error("This track has a truncated sample size table.");
      for (let i = 0; i < count; i++) sizes.push(uniform !== 0 ? uniform : c.u32());
    } else {
      const c = new Cursor(moov.subarray(stszBox.bodyStart, stszBox.end));
      c.skip(4);
      c.skip(3);
      const fieldSize = c.u8();
      if (fieldSize !== 4 && fieldSize !== 8 && fieldSize !== 16) {
        throw new Error(`Unsupported stz2 field size ${fieldSize}.`);
      }
      const bytes = stszBox.end - stszBox.bodyStart - 12;
      const count = sampleRoom(0, c.u32());
      if (count > boundedEntries(count, bytes, fieldSize / 8)) throw new Error("This track has a truncated compact sample size table.");
      for (let i = 0; i < count; i++) {
        if (fieldSize === 16) sizes.push(c.u16());
        else if (fieldSize === 8) sizes.push(c.u8());
        else {
          const pair = c.u8();
          sizes.push(pair >> 4);
          if (++i < count) sizes.push(pair & 15);
        }
      }
    }
    const cts = [];
    const cttsBox = find(boxes, "ctts");
    if (cttsBox) {
      const c = new Cursor(moov.subarray(cttsBox.bodyStart, cttsBox.end));
      const version = c.u8();
      c.skip(3);
      const runs = boundedEntries(c.u32(), cttsBox.end - cttsBox.bodyStart - 8, 8);
      for (let i = 0; i < runs; i++) {
        const count = sampleRoom(cts.length, c.u32());
        const offset = version === 1 ? c.i32() : c.u32();
        for (let k = 0; k < count; k++) cts.push(offset);
      }
    }
    if (durations.length !== sizes.length || cttsBox && cts.length !== sizes.length) {
      throw new Error("This track's sample timing tables do not match its sample sizes.");
    }
    const stssBox = find(boxes, "stss");
    let sync;
    if (stssBox) {
      const c = new Cursor(moov.subarray(stssBox.bodyStart, stssBox.end));
      c.skip(4);
      sync = new Set();
      const count = boundedEntries(c.u32(), stssBox.end - stssBox.bodyStart - 8, 4);
      for (let i = 0; i < count; i++) sync.add(c.u32() - 1);
    }
    const chunkOffsets = [];
    {
      const c = new Cursor(moov.subarray(stcoBox.bodyStart, stcoBox.end));
      c.skip(4);
      const width = stcoBox.type === "co64" ? 8 : 4;
      const count = boundedEntries(c.u32(), stcoBox.end - stcoBox.bodyStart - 8, width);
      for (let i = 0; i < count; i++) chunkOffsets.push(width === 8 ? c.u64() : c.u32());
    }
    const perChunk = new Array(chunkOffsets.length).fill(0);
    {
      const c = new Cursor(moov.subarray(stscBox.bodyStart, stscBox.end));
      c.skip(4);
      const runs = boundedEntries(c.u32(), stscBox.end - stscBox.bodyStart - 8, 12);
      const entries = [];
      for (let i = 0; i < runs; i++) {
        const firstChunk = c.u32();
        const samples2 = c.u32();
        c.skip(4);
        entries.push({ firstChunk, samples: samples2 });
      }
      for (let e = 0; e < entries.length; e++) {
        const from = entries[e].firstChunk - 1;
        const to = e + 1 < entries.length ? entries[e + 1].firstChunk - 1 : chunkOffsets.length;
        for (let ch = from; ch < to && ch < perChunk.length; ch++) perChunk[ch] = entries[e].samples;
      }
    }
    const samples = [];
    let index = 0;
    for (let ch = 0; ch < chunkOffsets.length; ch++) {
      let offset = chunkOffsets[ch];
      for (let k = 0; k < perChunk[ch]; k++, index++) {
        if (index >= sizes.length) break;
        samples.push({
          offset,
          size: sizes[index],
          duration: durations[index],
          cts: cts[index] ?? 0,
          sync: sync ? sync.has(index) : true
        });
        offset += sizes[index];
      }
    }
    if (samples.length !== sizes.length) throw new Error("This track's chunk table does not cover its samples.");
    return samples;
  }
  async function readFragmentedSamples(blob, moofs, trex) {
    const byTrack = new Map();
    for (const moof of moofs) {
      const bytes = new Uint8Array(await blob.slice(moof.start, moof.end).arrayBuffer());
      const base = moof.start;
      let implicitTrafBase = base;
      for (const traf of children(bytes, moof.bodyStart - base, bytes.byteLength).filter((b) => b.type === "traf")) {
        const trafChildren = children(bytes, traf.bodyStart, traf.end);
        const tfhdBox = find(trafChildren, "tfhd");
        if (!tfhdBox) continue;
        const tfhd = new Cursor(bytes.subarray(tfhdBox.bodyStart, tfhdBox.end));
        tfhd.skip(1);
        const tfhdFlags = tfhd.u8() << 16 | tfhd.u8() << 8 | tfhd.u8();
        const trackId = tfhd.u32();
        const defaults = trex.get(trackId) ?? { duration: 0, size: 0, flags: 0 };
        const baseOffset = tfhdFlags & 1 ? tfhd.u64() : tfhdFlags & 0x020000 ? base : implicitTrafBase;
        if (tfhdFlags & 2) tfhd.u32();
        const defaultDuration = tfhdFlags & 8 ? tfhd.u32() : defaults.duration;
        const defaultSize = tfhdFlags & 16 ? tfhd.u32() : defaults.size;
        const defaultFlags = tfhdFlags & 32 ? tfhd.u32() : defaults.flags;
        const samples = byTrack.get(trackId) ?? [];
        let runCursor = baseOffset;
        for (const trunBox of trafChildren.filter((b) => b.type === "trun")) {
          const trun = new Cursor(bytes.subarray(trunBox.bodyStart, trunBox.end));
          const version = trun.u8();
          const flags = trun.u8() << 16 | trun.u8() << 8 | trun.u8();
          const count = sampleRoom(samples.length, trun.u32());
          let at = flags & 1 ? baseOffset + trun.i32() : runCursor;
          const firstFlags = flags & 4 ? trun.u32() : void 0;
          for (let i = 0; i < count; i++) {
            const duration = flags & 256 ? trun.u32() : defaultDuration;
            const size = flags & 512 ? trun.u32() : defaultSize;
            const sampleFlags = flags & 1024 ? trun.u32() : i === 0 && firstFlags != null ? firstFlags : defaultFlags;
            const cts = flags & 2048 ? version === 1 ? trun.i32() : trun.u32() : 0;
            samples.push({
              offset: at,
              size,
              duration,
              cts,
              // Bit 16 of sample_flags is sample_is_non_sync_sample.
              sync: (sampleFlags >> 16 & 1) === 0
            });
            at += size;
          }
          runCursor = at;
        }
        implicitTrafBase = runCursor;
        byTrack.set(trackId, samples);
      }
    }
    return byTrack;
  }
  function readMovieTimescale(moov, mvhd) {
    if (mvhd.end <= mvhd.bodyStart) return 0;
    const c = new Cursor(moov.subarray(mvhd.bodyStart, mvhd.end));
    const version = c.u8();
    c.skip(3);
    const stamps = version === 1 ? 16 : 8;
    if (mvhd.end - mvhd.bodyStart < 4 + stamps + 4) return 0;
    c.skip(stamps);
    return c.u32();
  }
  function readEditList(moov, trakChildren, movieTimescale) {
    const edts = find(trakChildren, "edts");
    if (!edts || movieTimescale <= 0) return void 0;
    const elstBox = find(children(moov, edts.bodyStart, edts.end), "elst");
    if (!elstBox) return void 0;
    if (elstBox.end - elstBox.bodyStart < 8) throw new Error("This track has a truncated edit list.");
    const c = new Cursor(moov.subarray(elstBox.bodyStart, elstBox.end));
    const version = c.u8();
    c.skip(3);
    const entryBytes = version === 1 ? 20 : 12;
    const count = boundedEntries(c.u32(), elstBox.end - elstBox.bodyStart - 8, entryBytes);
    const edits = [];
    for (let i = 0; i < count; i++) {
      const segment = version === 1 ? c.u64() : c.u32();
      let mediaTime;
      if (version === 1) {
        const hi = c.i32();
        const lo = c.u32();
        if (hi === -1 && lo === 4294967295) mediaTime = -1;
        else if (hi === 0 && lo <= 2147483647) mediaTime = lo;
        else throw new Error("This track's edit list uses a media time outside the 32-bit range this writer can preserve.");
      } else {
        mediaTime = c.i32();
      }
      edits.push({ durationSec: segment / movieTimescale, mediaTime, mediaRate: c.u32() });
    }
    return edits.length > 0 ? edits : void 0;
  }
  async function parseTracks(blob) {
    const top = await topLevelBoxes(blob);
    const moovBox = find(top, "moov");
    if (!moovBox) throw new Error("Not an MP4: no moov box.");
    const moov = new Uint8Array(await blob.slice(moovBox.start, moovBox.end).arrayBuffer());
    const moovChildren = children(moov, moovBox.bodyStart - moovBox.start, moov.byteLength);
    const traks = moovChildren.filter((b) => b.type === "trak");
    if (traks.length === 0) throw new Error("This MP4 has no track.");
    const mvhd = find(moovChildren, "mvhd");
    const movieTimescale = mvhd ? readMovieTimescale(moov, mvhd) : 0;
    const trex = new Map();
    const mvex = find(moovChildren, "mvex");
    if (mvex) {
      for (const box2 of children(moov, mvex.bodyStart, mvex.end).filter((b) => b.type === "trex")) {
        const c = new Cursor(moov.subarray(box2.bodyStart, box2.end));
        c.skip(4);
        const id = c.u32();
        c.u32();
        trex.set(id, { duration: c.u32(), size: c.u32(), flags: c.u32() });
      }
    }
    const moofs = top.filter((b) => b.type === "moof");
    const fragmentSamples = moofs.length > 0 ? await readFragmentedSamples(blob, moofs, trex) : void 0;
    const found = [];
    for (const trak of traks) {
      const trakChildren = children(moov, trak.bodyStart, trak.end);
      const tkhd = find(trakChildren, "tkhd");
      const mdia = find(trakChildren, "mdia");
      if (!mdia) continue;
      const mdiaChildren = children(moov, mdia.bodyStart, mdia.end);
      const mdhd = find(mdiaChildren, "mdhd");
      const hdlr = find(mdiaChildren, "hdlr");
      const minf = find(mdiaChildren, "minf");
      if (!mdhd || !hdlr || !minf) continue;
      if (hdlr.end - hdlr.bodyStart < 12) throw new Error("This track has a truncated handler box.");
      const handler = fourcc(moov, hdlr.bodyStart + 8);
      const kind = handler === "vide" ? "video" : handler === "soun" ? "audio" : void 0;
      if (!kind) continue;
      if (mdhd.end - mdhd.bodyStart < (moov[mdhd.bodyStart] === 1 ? 36 : 24)) throw new Error("This track has a truncated media header.");
      const mh = new Cursor(moov.subarray(mdhd.bodyStart, mdhd.end));
      const version = mh.u8();
      mh.skip(3);
      if (version === 1) {
        mh.skip(16);
      } else {
        mh.skip(8);
      }
      const timescale = mh.u32();
      if (version === 1) mh.u64();
      else mh.u32();
      const language = mh.u16();
      let width = 0;
      let height = 0;
      let trackId = 0;
      let matrix;
      if (tkhd) {
        if (tkhd.end - tkhd.bodyStart < (moov[tkhd.bodyStart] === 1 ? 96 : 84)) throw new Error("This track has a truncated track header.");
        const th = new Cursor(moov.subarray(tkhd.bodyStart, tkhd.end));
        const tv = th.u8();
        th.skip(3);
        th.skip(tv === 1 ? 16 : 8);
        trackId = th.u32();
        th.skip(4);
        th.skip(tv === 1 ? 8 : 4);
        th.skip(8 + 2 + 2 + 2 + 2);
        matrix = th.bytes.slice(th.offset, th.offset + 36);
        th.skip(36);
        width = th.u32();
        height = th.u32();
      }
      const minfChildren = children(moov, minf.bodyStart, minf.end);
      const stbl = find(minfChildren, "stbl");
      if (!stbl) continue;
      const stsdBox = find(children(moov, stbl.bodyStart, stbl.end), "stsd");
      if (!stsdBox) continue;
      if (stsdBox.end - stsdBox.bodyStart < 8) throw new Error("This track has a truncated sample description box.");
      const stsdCursor = new Cursor(moov.subarray(stsdBox.bodyStart, stsdBox.end));
      stsdCursor.skip(4);
      const stsdEntries = stsdCursor.u32();
      if (stsdEntries !== 1) {
        throw new Error(`This track declares ${stsdEntries} sample descriptions; this remuxer only handles one.`);
      }
      const fromStbl = readSampleTable(moov, stbl);
      const fragments = fragmentSamples?.get(trackId);
      sampleRoom(fromStbl.length, fragments?.length ?? 0);
      const samples = fragments == null ? fromStbl : fromStbl.length === 0 ? fragments : fromStbl.concat(fragments);
      if (samples.length === 0) {
        throw new Error(
          moofs.length > 0 ? `Fragmented track ${trackId} has no samples in any moof.` : "This track carries no samples."
        );
      }
      const edits = readEditList(moov, trakChildren, movieTimescale);
      if (fragments?.length && edits?.some((edit) => edit.durationSec === 0 && edit.mediaTime >= 0) && timescale > 0) {
        const codedEnd = codedPresentationEnd(samples);
        for (const edit of edits) {
          if (edit.durationSec === 0 && edit.mediaTime >= 0) edit.durationSec = Math.max(0, codedEnd - edit.mediaTime) / timescale;
        }
      }
      found.push({
        kind,
        timescale,
        language,
        stsd: moov.slice(stsdBox.start, stsdBox.end),
        width,
        height,
        matrix,
        edits,
        samples
      });
    }
    if (found.length === 0) throw new Error("This MP4 has no video or audio track.");
    const mediaData = top.filter((entry) => entry.type === "mdat");
    for (const track of found) {
      let range;
      for (const sample of track.samples) {
        const end = sample.offset + sample.size;
        if (!range || sample.offset < range.bodyStart || end > range.end) {
          let low = 0;
          let high = mediaData.length;
          while (low < high) {
            const middle = Math.floor((low + high) / 2);
            if (mediaData[middle].bodyStart <= sample.offset) low = middle + 1;
            else high = middle;
          }
          range = mediaData[low - 1];
        }
        if (!range || end > range.end) {
          throw new Error(
            `This ${track.kind} track is truncated or invalid: its sample table points outside the MP4 media data. An fbcdn URL may have expired mid-download \u2014 reload the Facebook page.`
          );
        }
      }
    }
    return found;
  }
  async function parseTrack(blob, kind) {
    const tracks = await parseTracks(blob);
    return tracks.find((track) => track.kind === kind) ?? tracks[0];
  }
  function u8(n) {
    return new Uint8Array([n & 255]);
  }
  function u16(n) {
    return new Uint8Array([n >> 8 & 255, n & 255]);
  }
  function u32(n) {
    return new Uint8Array([n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
  }
  function zeros(n) {
    return new Uint8Array(n);
  }
  function u32s(values) {
    const out = new Uint8Array(values.length * 4);
    const view = new DataView(out.buffer);
    for (let i = 0; i < values.length; i++) view.setUint32(i * 4, values[i] >>> 0, false);
    return out;
  }
  function concat(parts) {
    let total = 0;
    for (const p of parts) total += p.byteLength;
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.byteLength;
    }
    return out;
  }
  function box(type, ...parts) {
    const body = concat(parts);
    return concat([u32(body.byteLength + 8), TEXT.encode(type), body]);
  }
  function fullBox(type, version, flags, ...parts) {
    return box(type, u8(version), u8(flags >> 16 & 255), u8(flags >> 8 & 255), u8(flags & 255), ...parts);
  }
  function runLengths(values) {
    const runs = [];
    for (const v of values) {
      const last = runs[runs.length - 1];
      if (last && last[1] === v) last[0]++;
      else runs.push([1, v]);
    }
    const out = new Uint8Array(4 + runs.length * 8);
    const view = new DataView(out.buffer);
    view.setUint32(0, runs.length, false);
    for (let i = 0; i < runs.length; i++) {
      const [count, value] = runs[i];
      view.setUint32(4 + i * 8, count, false);
      view.setUint32(8 + i * 8, value >>> 0, false);
    }
    return out;
  }
  var MOVIE_TIMESCALE = 1e3;
  var CHUNK_SECONDS = 0.5;
  function codedPresentationEnd(samples) {
    let decodeTime = 0;
    let presentationEnd = 0;
    for (const sample of samples) {
      presentationEnd = Math.max(presentationEnd, decodeTime + sample.cts + sample.duration);
      decodeTime += sample.duration;
    }
    return presentationEnd;
  }
  function trackPresentationDuration(track) {
    if (track.timescale <= 0) throw new Error("This track has no usable media timescale.");
    let duration;
    if (track.edits?.length) {
      duration = track.edits.reduce((sum, edit) => sum + Math.round(edit.durationSec * MOVIE_TIMESCALE), 0);
    } else {
      // Composition offsets can leave the last presented frame after decode
      // time. Round up so the movie header covers that complete last sample.
      duration = Math.ceil(codedPresentationEnd(track.samples) / track.timescale * MOVIE_TIMESCALE);
    }
    if (!Number.isSafeInteger(duration) || duration < 0 || duration > 4294967295) {
      throw new Error("Track presentation duration exceeds the 32-bit MP4 layout this writer emits.");
    }
    return duration;
  }
  function planChunks(tracks, counts) {
    const chunks = [];
    const next = [0, 0];
    const clock = [0, 0];
    const advance = (which, untilSeconds) => {
      const track = tracks[which];
      let i = next[which];
      while (i < counts[which]) {
        const start = i;
        let srcStart = track.samples[i].offset;
        let srcEnd = srcStart;
        while (i < counts[which]) {
          const sample = track.samples[i];
          if (sample.offset !== srcEnd) break;
          if (i > start && clock[which] / track.timescale >= untilSeconds) break;
          srcEnd += sample.size;
          clock[which] += sample.duration;
          i++;
        }
        if (i === start) break;
        chunks.push({ track: which, srcStart, srcEnd, sampleCount: i - start, outOffset: 0 });
        if (clock[which] / track.timescale >= untilSeconds) break;
      }
      next[which] = i;
    };
    let slot = CHUNK_SECONDS;
    while (next[0] < counts[0] || next[1] < counts[1]) {
      const before = [next[0], next[1]];
      advance(0, slot);
      advance(1, slot);
      if (next[0] === before[0] && next[1] === before[1]) break;
      slot += CHUNK_SECONDS;
    }
    return chunks;
  }
  function trackBox(track, trackId, which, sampleCount, chunks, presentationDuration) {
    const samples = track.samples.slice(0, sampleCount);
    const mediaDuration = samples.reduce((sum, s) => sum + s.duration, 0);
    if (!Number.isSafeInteger(mediaDuration) || mediaDuration < 0 || mediaDuration > 4294967295) {
      throw new Error("Track media duration exceeds the 32-bit MP4 layout this writer emits.");
    }
    const tkhd = fullBox(
      "tkhd",
      0,
      3,
      // enabled | in movie
      u32(0),
      u32(0),
      u32(trackId),
      u32(0),
      u32(presentationDuration),
      zeros(8),
      u16(0),
      // layer
      u16(0),
      // alternate group
      u16(track.kind === "audio" ? 256 : 0),
      u16(0),
      // Preserve the source display transform, including rotation and scaling.
      track.matrix ?? concat([u32(65536), u32(0), u32(0), u32(0), u32(65536), u32(0), u32(0), u32(0), u32(1073741824)]),
      u32(track.width),
      u32(track.height)
    );
    const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(track.timescale), u32(mediaDuration), u16(track.language), u16(0));
    const hdlr = fullBox(
      "hdlr",
      0,
      0,
      u32(0),
      TEXT.encode(track.kind === "video" ? "vide" : "soun"),
      zeros(12),
      TEXT.encode(track.kind === "video" ? "VideoHandler\0" : "SoundHandler\0")
    );
    const stts = fullBox("stts", 0, 0, runLengths(samples.map((s) => s.duration)));
    const hasCts = samples.some((s) => s.cts !== 0);
    const ctts = hasCts ? fullBox("ctts", samples.some((s) => s.cts < 0) ? 1 : 0, 0, runLengths(samples.map((s) => s.cts))) : void 0;
    const syncIndexes = samples.flatMap((s, i) => s.sync ? [i + 1] : []);
    const stss = syncIndexes.length === samples.length ? void 0 : fullBox("stss", 0, 0, u32(syncIndexes.length), u32s(syncIndexes));
    const own = chunks.filter((c) => c.track === which);
    const stscRuns = [];
    own.forEach((chunk, index) => {
      const last = stscRuns[stscRuns.length - 1];
      if (!last || last[1] !== chunk.sampleCount) stscRuns.push([index + 1, chunk.sampleCount]);
    });
    const stsc = fullBox(
      "stsc",
      0,
      0,
      u32(stscRuns.length),
      u32s(stscRuns.flatMap(([first, per]) => [first, per, 1]))
    );
    const uniform = samples.every((s) => s.size === samples[0].size);
    const stsz = uniform ? fullBox("stsz", 0, 0, u32(samples[0].size), u32(samples.length)) : fullBox("stsz", 0, 0, u32(0), u32(samples.length), u32s(samples.map((s) => s.size)));
    const stco = fullBox("stco", 0, 0, u32(own.length), u32s(own.map((c) => c.outOffset)));
    const stbl = box("stbl", track.stsd, stts, ...ctts ? [ctts] : [], ...stss ? [stss] : [], stsc, stsz, stco);
    const dinf = box("dinf", box("dref", concat([u32(0), u32(1), fullBox("url ", 0, 1)])));
    const minf = box(
      "minf",
      track.kind === "video" ? fullBox("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0)) : fullBox("smhd", 0, 0, u16(0), u16(0)),
      dinf,
      stbl
    );
    const mdia = box("mdia", mdhd, hdlr, minf);
    const editEntries = [];
    for (const edit of track.edits ?? []) {
      const duration = Math.round(edit.durationSec * MOVIE_TIMESCALE);
      if (duration <= 0) continue;
      editEntries.push([u32(duration), u32(edit.mediaTime >>> 0), u32(edit.mediaRate)]);
    }
    const edts = editEntries.length > 0 ? box("edts", fullBox("elst", 0, 0, u32(editEntries.length), concat(editEntries.flat()))) : void 0;
    return box("trak", tkhd, ...edts ? [edts] : [], mdia);
  }
  async function remux(video, audio) {
    const [first, second] = await Promise.all([parseTrack(video, "video"), parseTrack(audio, "audio")]);
    const videoTrack = first.kind === "video" ? first : second;
    const audioTrack = first.kind === "video" ? second : first;
    if (videoTrack.kind !== "video" || audioTrack.kind !== "audio") {
      throw new Error("Expected one video track and one audio track; got two of the same kind.");
    }
    const blobs = first.kind === "video" ? [video, audio] : [audio, video];
    const tracks = [videoTrack, audioTrack];
    // Preserve complete coded tracks. Empty edits and codec priming describe
    // presentation time, which can differ from the sum of sample durations.
    const counts = tracks.map((track) => track.samples.length);
    const durations = tracks.map(trackPresentationDuration);
    const chunks = planChunks(tracks, counts);
    const mediaBytes = chunks.reduce((sum, c) => sum + (c.srcEnd - c.srcStart), 0);
    const movieDuration = Math.max(...durations);
    const ftyp = box("ftyp", TEXT.encode("isom"), u32(512), TEXT.encode("isomiso2avc1mp41"));
    const mvhd = fullBox(
      "mvhd",
      0,
      0,
      u32(0),
      u32(0),
      u32(MOVIE_TIMESCALE),
      u32(movieDuration),
      u32(65536),
      // rate 1.0
      u16(256),
      // volume 1.0
      u16(0),
      zeros(8),
      concat([u32(65536), u32(0), u32(0), u32(0), u32(65536), u32(0), u32(0), u32(0), u32(1073741824)]),
      zeros(24),
      // predefined
      u32(3)
      // next track id
    );
    const measure = () => box(
      "moov",
      mvhd,
      trackBox(videoTrack, 1, 0, counts[0], chunks, durations[0]),
      trackBox(audioTrack, 2, 1, counts[1], chunks, durations[1])
    ).byteLength;
    const mdatStart = ftyp.byteLength + measure() + 8;
    if (mdatStart + mediaBytes > 4294967295) {
      throw new Error("Merged output would exceed the 32-bit MP4 layout this writer emits.");
    }
    let at = mdatStart;
    for (const chunk of chunks) {
      chunk.outOffset = at;
      at += chunk.srcEnd - chunk.srcStart;
    }
    const moov = box(
      "moov",
      mvhd,
      trackBox(videoTrack, 1, 0, counts[0], chunks, durations[0]),
      trackBox(audioTrack, 2, 1, counts[1], chunks, durations[1])
    );
    if (ftyp.byteLength + moov.byteLength + 8 !== mdatStart) {
      throw new Error("Internal remux error: header length changed between passes.");
    }
    const parts = [ftyp, moov, concat([u32(mediaBytes + 8), TEXT.encode("mdat")])];
    for (const chunk of chunks) parts.push(blobs[chunk.track].slice(chunk.srcStart, chunk.srcEnd));
    return {
      blob: new Blob(parts, { type: "video/mp4" }),
      durationSec: movieDuration / MOVIE_TIMESCALE,
      kept: { video: counts[0], audio: counts[1] }
    };
  }

  // src/shared/media-id.ts
  var NUMERIC_MEDIA_ID_SOURCE = "\\d{5,20}";
  var NUMERIC_MEDIA_ID_RE = new RegExp(`^${NUMERIC_MEDIA_ID_SOURCE}$`);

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
  var DASH_BYTE_RANGE_PARAMS = ["bytestart", "byteend"];
  var DASH_BYTE_RANGE_RE = new RegExp(`[?&](?:${DASH_BYTE_RANGE_PARAMS.join("|")})=`);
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
  var MAX_MEDIA_ITEM_BYTES = 64 * 1024;
  var MAX_MEDIA_BATCH_BYTES = 512 * 1024;
  var MAX_CAPTURE_AGE_MS = 10 * 60 * 1e3;
  var MAX_CAPTURE_FUTURE_SKEW_MS = 2 * 60 * 1e3;
  var mediaItemWeightEncoder = new TextEncoder();

  // src/shared/track-fetch.ts
  var STALL_MS = 6e4;
  var ATTEMPTS = 3;
  var RETRY_DELAY_MS = 1e3;
  var WORST_CASE_SILENCE_MS = STALL_MS * ATTEMPTS + RETRY_DELAY_MS * (ATTEMPTS * (ATTEMPTS - 1)) / 2;
  var MAX_DASH_TRACK_BYTES = 512 * 1024 * 1024;
  var MAX_DASH_INPUT_BYTES = 640 * 1024 * 1024;
  var MAX_DASH_OUTPUT_BYTES = MAX_DASH_INPUT_BYTES;
  var HardHttpError = class extends Error {
  };
  var ByteLimitError = class extends Error {
  };
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var SEAL_BYTES = 16 * 1024 * 1024;
  function sealTail(held) {
    if (held.tail.length === 0) return;
    held.sealed.push(new Blob(held.tail));
    held.tail = [];
    held.tailBytes = 0;
  }
  function discardHeld(held, shared, onBytes) {
    if (shared) shared.used -= held.bytes;
    held.sealed = [];
    held.tail = [];
    held.tailBytes = 0;
    held.bytes = 0;
    held.total = null;
    onBytes(0);
  }
  function contentRange(res) {
    const raw = res.headers.get("Content-Range");
    const match = raw === null ? null : /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(raw);
    if (!match) return null;
    const start = Number(match[1]);
    const end = Number(match[2]);
    const total = match[3] === "*" ? null : Number(match[3]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || !Number.isSafeInteger(end - start + 1)) return null;
    if (total !== null && (!Number.isSafeInteger(total) || total <= end)) return null;
    return { start, end, total };
  }
  function contentLength(res) {
    const raw = res.headers.get("Content-Length");
    if (raw === null || !/^\d+$/.test(raw)) return null;
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  function overflow(kind, limit) {
    return new ByteLimitError(`DASH ${kind} exceeds the ${limit}-byte safety limit.`);
  }
  async function readAttempt(url, held, onBytes, doFetch, stallMs, maxBytes, shared, signal) {
    const ctrl = new AbortController();
    let stalled = false;
    let encoded = false;
    let timer;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        stalled = true;
        ctrl.abort();
      }, stallMs);
    };
    const abortFromCaller = () => ctrl.abort(signal?.reason);
    signal?.addEventListener("abort", abortFromCaller, { once: true });
    try {
      if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
      arm();
      const res = await doFetch(url, {
        credentials: "omit",
        redirect: "error",
        signal: ctrl.signal,
        headers: held.bytes > 0 ? { Range: `bytes=${held.bytes}-` } : void 0
      });
      if (!res.ok) {
        if (res.status === 416 && held.bytes > 0 && (held.total === null || held.total === held.bytes)) {
          const total = /^bytes\s+\*\/(\d+)$/i.exec(res.headers.get("Content-Range") ?? "");
          if (total && Number(total[1]) === held.bytes) {
            ctrl.abort();
            return;
          }
        }
        if (res.status === 408 || res.status === 429 || res.status >= 500) {
          throw new Error(`The server could not deliver the track (${res.status}).`);
        }
        throw new HardHttpError(
          `Couldn't fetch the track (${res.status}). The fbcdn URL may have expired \u2014 reload the Facebook page.`
        );
      }
      const encoding = res.headers.get("Content-Encoding");
      encoded = encoding !== null && encoding.toLowerCase() !== "identity";
      const range = res.status === 206 ? contentRange(res) : null;
      if (res.status === 206 && (range === null || encoded)) {
        ctrl.abort();
        discardHeld(held, shared, onBytes);
        throw new Error("The partial track response has no usable Content-Range.");
      }
      if (held.bytes > 0 || range !== null) {
        const start = range?.start ?? 0;
        if (start === 0) {
          if (held.bytes > 0) discardHeld(held, shared, onBytes);
          else held.total = null;
        } else if (start !== held.bytes) {
          ctrl.abort();
          discardHeld(held, shared, onBytes);
          throw new Error(`The server resumed at byte ${start} instead of the requested offset.`);
        }
      }
      const advertised = contentLength(res);
      const total = range !== null ? range.total : encoded ? null : advertised;
      if (range !== null && (total === null && held.total === null || held.total !== null && (total !== null && total !== held.total || range.end >= held.total))) {
        ctrl.abort();
        discardHeld(held, shared, onBytes);
        throw new Error("The partial track response has an inconsistent or unknown total length.");
      }
      held.total = range === null ? total : total ?? held.total;
      const expected = range !== null ? range.end - range.start + 1 : encoded ? null : advertised;
      if (range !== null && advertised !== null && advertised !== expected) {
        ctrl.abort();
        discardHeld(held, shared, onBytes);
        throw new Error("The track Content-Length does not match its Content-Range.");
      }
      const attemptStart = held.bytes;
      if (advertised !== null) {
        if (held.bytes + advertised > maxBytes) {
          ctrl.abort();
          throw overflow("track", maxBytes);
        }
        if (shared && shared.used + advertised > shared.limit) {
          ctrl.abort();
          throw overflow("combined", shared.limit);
        }
      }
      const append = (chunk) => {
        if (expected !== null && held.bytes - attemptStart + chunk.byteLength > expected) {
          ctrl.abort();
          discardHeld(held, shared, onBytes);
          throw new Error("The track response exceeds its declared byte length.");
        }
        if (held.bytes + chunk.byteLength > maxBytes) {
          ctrl.abort();
          throw overflow("track", maxBytes);
        }
        if (shared && shared.used + chunk.byteLength > shared.limit) {
          ctrl.abort();
          throw overflow("combined", shared.limit);
        }
        held.tail.push(chunk);
        held.tailBytes += chunk.byteLength;
        held.bytes += chunk.byteLength;
        if (shared) shared.used += chunk.byteLength;
        if (held.tailBytes >= SEAL_BYTES) sealTail(held);
        onBytes(held.bytes);
      };
      if (!res.body) {
        const whole = new Uint8Array(await res.arrayBuffer());
        append(whole);
      } else {
        const reader = res.body.getReader();
        for (; ; ) {
          const { done, value } = await reader.read();
          if (done) break;
          arm();
          append(value);
        }
      }
      if (expected !== null && held.bytes - attemptStart !== expected || held.total !== null && held.bytes !== held.total) {
        throw new Error("The track response is incomplete; retrying the remaining bytes.");
      }
    } catch (e) {
      // Headers may arrive while the body is still streaming. Stop failed attempts
      // before retrying or handing their failure back to the download queue.
      ctrl.abort();
      // Fetch decodes Content-Encoding, so those bytes cannot be used as Range offsets.
      if (encoded && held.bytes > 0) discardHeld(held, shared, onBytes);
      if (stalled) {
        throw new Error("The track download stalled and was aborted. The fbcdn URL may have expired \u2014 reload the Facebook page.");
      }
      if (e?.name === "AbortError" && signal?.aborted) {
        throw signal.reason ?? e;
      }
      throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }
  async function fetchTrackWithBudget(url, onBytes, opts, shared) {
    if (!isFbcdn(url)) throw new Error("Track URL not allowed.");
    const doFetch = opts.fetch ?? globalThis.fetch;
    const attempts = opts.attempts ?? ATTEMPTS;
    const retryDelayMs = opts.retryDelayMs ?? RETRY_DELAY_MS;
    const stallMs = opts.stallMs ?? STALL_MS;
    const maxBytes = opts.maxBytes ?? MAX_DASH_TRACK_BYTES;
    const held = { sealed: [], tail: [], tailBytes: 0, bytes: 0, total: null };
    for (let attempt = 1; ; attempt++) {
      try {
        await readAttempt(url, held, onBytes, doFetch, stallMs, maxBytes, shared, opts.signal);
        sealTail(held);
        return new Blob(held.sealed);
      } catch (e) {
        if (e instanceof HardHttpError || e instanceof ByteLimitError || opts.signal?.aborted || attempt >= attempts) {
          discardHeld(held, shared, onBytes);
          throw e;
        }
        await sleep(retryDelayMs * attempt);
      }
    }
  }
  async function fetchDashTracks(videoUrl, audioUrl, onVideoBytes, onAudioBytes, opts = {}) {
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort(opts.signal?.reason);
    opts.signal?.addEventListener("abort", abortFromCaller, { once: true });
    if (opts.signal?.aborted) abortFromCaller();
    const shared = { used: 0, limit: opts.maxTotalBytes ?? MAX_DASH_INPUT_BYTES };
    const abortSibling = async (promise) => {
      try {
        return await promise;
      } catch (error) {
        controller.abort(error);
        throw error;
      }
    };
    const childOpts = { ...opts, signal: controller.signal };
    try {
      return await Promise.all([
        abortSibling(fetchTrackWithBudget(videoUrl, onVideoBytes, childOpts, shared)),
        abortSibling(fetchTrackWithBudget(audioUrl, onAudioBytes, childOpts, shared))
      ]);
    } finally {
      opts.signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  // src/offscreen/offscreen.ts
  async function mergeDashMedia(videoUrl, audioUrl, options, report = () => {}) {
    const held = { video: 0, audio: 0 };
    const post = () => report({ phase: "fetch", bytes: held.video + held.audio });
    const [v, a] = await fetchDashTracks(
      videoUrl,
      audioUrl,
      (t) => {
        held.video = t;
        post();
      },
      (t) => {
        held.audio = t;
        post();
      },
      options
    );
    options.signal?.throwIfAborted();
    report({ phase: "remux", bytes: 0 });
    diagLog("muxFetched", { video: v.size, audio: a.size });
    const merged = await remux(v, a);
    options.signal?.throwIfAborted();
    diagLog("muxRemuxed", { bytes: merged.blob.size });
    const limit = options.maxTotalBytes ?? MAX_DASH_OUTPUT_BYTES;
    if (merged.blob.size > limit) {
      throw new Error(`Remux output exceeds the ${limit}-byte safety limit.`);
    }
    return merged.blob;
  }
  if (typeof DedicatedWorkerGlobalScope !== "undefined" && self instanceof DedicatedWorkerGlobalScope) {
    // A preview runs in its own worker so a seekable MP4 can be prepared without
    // holding up the panel or the separate download queue.
    self.addEventListener("message", async ({ data }) => {
      try {
        const blob = await mergeDashMedia(data.videoUrl, data.audioUrl, {
          signal: AbortSignal.timeout(6e4),
          maxTotalBytes: 128 * 1024 * 1024
        });
        self.postMessage({ blob });
      } catch {
        self.postMessage({ ok: false });
      }
    }, { once: true });
    return;
  }
  setDiagContext("offscreen");
  function progressPort(port) {
    let last = 0;
    let lastPhase;
    return (p) => {
      const now = performance.now();
      if (p.phase === lastPhase && now - last < MUX_PROGRESS_MS) return;
      last = now;
      lastPhase = p.phase;
      port.postMessage({ type: "FACESCRAP_MUX_PROGRESS", ...p });
    };
  }
  async function mux(videoUrl, audioUrl, report, signal) {
    return publishBlob(await mergeDashMedia(videoUrl, audioUrl, { signal }, report));
  }
  var BLOB_TTL_MS = 10 * 6e4;
  var pendingRevokes = new Map();
  function publishBlob(blob) {
    const url = URL.createObjectURL(blob);
    pendingRevokes.set(url, setTimeout(() => revokeBlob(url), BLOB_TTL_MS));
    return url;
  }
  function revokeBlob(url) {
    const timer = pendingRevokes.get(url);
    if (timer != null) clearTimeout(timer);
    pendingRevokes.delete(url);
    URL.revokeObjectURL(url);
  }
  var muxQueue = createChainLock();
  function enqueueMux(videoUrl, audioUrl, report, signal) {
    return muxQueue(async () => {
      signal.throwIfAborted();
      diagLogDrain();
      const startedAt = Date.now();
      diagLog("muxStart", { video: redactUrl(videoUrl), audio: redactUrl(audioUrl) });
      try {
        const blobUrl = await mux(videoUrl, audioUrl, report, signal);
        diagLog("muxDone", { ms: Date.now() - startedAt });
        return { ok: true, blobUrl, events: diagLogDrain() };
      } catch (error) {
        diagLog("muxFailed", { ms: Date.now() - startedAt, error: errorText(error) }, "error");
        return { ok: false, error: String(error?.message ?? error), events: diagLogDrain() };
      }
    });
  }
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== MUX_PORT || port.sender?.tab || port.sender?.id !== chrome.runtime.id) return;
    const controller = new AbortController();
    const report = progressPort(port);
    let started = false;
    port.onDisconnect.addListener(() => controller.abort());
    port.onMessage.addListener((message) => {
      if (started || message?.type !== "FACESCRAP_MUX") return;
      started = true;
      void enqueueMux(message.videoUrl, message.audioUrl, report, controller.signal).then((result) => {
        try {
          controller.signal.throwIfAborted();
          port.postMessage({ type: "FACESCRAP_MUX_RESULT", ...result });
        } catch {
          if (result.blobUrl) revokeBlob(result.blobUrl);
        }
      }).catch(() => {});
    });
  });
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.tab) return void 0;
    const m = msg;
    if (m?.type === "FACESCRAP_REVOKE" && typeof m.blobUrl === "string") {
      revokeBlob(m.blobUrl);
    }
    if (m?.type === "FACESCRAP_RETAIN_BLOB" && pendingRevokes.has(m.blobUrl)) {
      clearTimeout(pendingRevokes.get(m.blobUrl));
      pendingRevokes.set(m.blobUrl, null);
      sendResponse({ retained: true });
    }
    if (m?.type === "FACESCRAP_OFFSCREEN_IDLE") sendResponse({ idle: pendingRevokes.size === 0 });
    return void 0;
  });
})();
