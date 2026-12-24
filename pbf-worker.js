/* NEON NAV v65 — verified staged PBF + map tile pipeline.
 * The selected File is streamed inside a same-origin module worker. No full-file
 * ArrayBuffer copy is made on the main thread. Prefer the documented low-level
 * readOsmPbf() block reader plus blocksToJsonEntities() conversion; use the
 * JSON TransformStream pipeline only when a compatible module build requires it.
 */
let parserPromise = null;
let activeTaskId = 0;
let activeLabel = "PBF";
const pendingChunkAcks = new Map();
function waitForChunkAck(taskId, chunkIndex) {
  return new Promise(resolve => pendingChunkAcks.set(`${taskId}:${chunkIndex}`, resolve));
}
function acknowledgeChunk(taskId, chunkIndex) {
  const key = `${taskId}:${chunkIndex}`, resolve = pendingChunkAcks.get(key);
  if (resolve) { pendingChunkAcks.delete(key); resolve(); }
}
async function loadParser() {
  if (typeof DecompressionStream !== "function") throw new Error("このブラウザはDecompressionStreamに対応していません。最新版のChrome / Edge / Firefoxで開いてください。");
  if (typeof ReadableStream !== "function") throw new Error("このブラウザはWeb Streamsに対応していません。最新版のChrome / Edge / Firefoxで開いてください。");
  if (parserPromise) return parserPromise;
  parserPromise = (async () => {
    // Prefer the documented primitive-block pipeline. It makes block progress
    // observable and avoids treating TransformStream wrappers as iterators.
    const pairs = [
      {
        json: "https://cdn.jsdelivr.net/npm/@osmix/json@0.0.18/+esm",
        pbf: "https://cdn.jsdelivr.net/npm/@osmix/pbf@0.0.10/+esm"
      },
      {
        json: "https://esm.sh/@osmix/json@0.0.18?bundle",
        pbf: "https://esm.sh/@osmix/pbf@0.0.10?bundle"
      }
    ];
    const errors = [];
    for (const pair of pairs) {
      try {
        const [json, pbf] = await Promise.all([import(pair.json), import(pair.pbf)]);
        // Prefer the explicit, documented block pipeline. `readOsmPbf()` returns
        // {header, blocks}; `blocksToJsonEntities(block)` converts each primitive
        // block into node/way/relation entities. This avoids version-dependent
        // TransformStream wrappers being mistaken for an async iterable.
        if (typeof pbf.readOsmPbf === "function" && typeof json.blocksToJsonEntities === "function") {
          return {
            mode: "blocks",
            readOsmPbf: pbf.readOsmPbf,
            blocksToJsonEntities: json.blocksToJsonEntities,
            source: `${pair.pbf} + ${pair.json} (readOsmPbf → blocksToJsonEntities)`
          };
        }
        // High-level streaming API remains a fallback for compatible builds.
        if (typeof json.osmPbfToJson === "function" && typeof pbf.toAsyncGenerator === "function") {
          return {
            mode: "json-stream",
            osmPbfToJson: json.osmPbfToJson,
            toAsyncGenerator: pbf.toAsyncGenerator,
            source: `${pair.json} + ${pair.pbf} (osmPbfToJson)`
          };
        }
        errors.push(`${pair.pbf}: readOsmPbf / blocksToJsonEntities / streaming exports were not found`);
      } catch (error) {
        errors.push(`${pair.pbf}: ${error?.message || String(error)}`);
      }
    }
    throw new Error("PBF解析ライブラリを取得できません。CDN接続・CORS・ブラウザのWeb Streams / DecompressionStream対応を確認してください。" + errors.join(" / "));
  })().catch(error => { parserPromise = null; throw error; });
  return parserPromise;
}

async function* asAsyncIterable(value) {
  const stream = await value;
  if (!stream) throw new Error("PBF解析器からデータが返りませんでした。");
  if (typeof stream[Symbol.asyncIterator] === "function") {
    for await (const item of stream) yield item;
    return;
  }
  if (typeof stream.getReader === "function") {
    const reader = stream.getReader();
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        yield result.value;
      }
    } finally { try { reader.releaseLock(); } catch (_) {} }
    return;
  }
  // TransformStream exposes its readable side; the previous code only checked
  // getReader() on the wrapper and therefore rejected a valid transform stream.
  if (stream.readable && typeof stream.readable.getReader === "function") {
    yield* asAsyncIterable(stream.readable);
    return;
  }
  if (typeof stream[Symbol.iterator] === "function") {
    for (const item of stream) yield item;
    return;
  }
  throw new Error("PBF解析器がAsyncIterable / ReadableStream / TransformStreamを返しませんでした（API互換性エラー）。");
}

function isIterable(value) {
  return value != null && typeof value[Symbol.iterator] === "function";
}
function typeOf(entity) {
  const raw = String(entity?.type || entity?.kind || entity?.entityType || "").toLowerCase();
  const explicit = raw.replace(/^osm[_-]?/, "").replace(/^osm/, "");
  if (explicit === "node" || explicit === "way" || explicit === "relation") return explicit;
  // Some package builds expose typed arrays / iterable references rather than
  // ordinary arrays. Test for the iterable contract, not Array.isArray only.
  if (entity && Number.isFinite(Number(entity.lat)) && Number.isFinite(Number(entity.lon))) return "node";
  if (entity && (isIterable(entity.refs) || isIterable(entity.nodes) || isIterable(entity.nodeIds) || isIterable(entity.node_ids))) return "way";
  if (entity && isIterable(entity.members)) return "relation";
  return explicit;
}
function finiteCoord(entity) {
  const lat = Number(entity?.lat), lon = Number(entity?.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
function idOf(value) {
  if (value && typeof value === "object") return Number(value.id ?? value.ref ?? value.node);
  return Number(value);
}
function refsOf(entity) {
  const raw = entity?.refs ?? entity?.nodes ?? entity?.nodeIds ?? entity?.node_ids;
  if (!raw || typeof raw[Symbol.iterator] !== "function") return [];
  return Array.from(raw, idOf).filter(Number.isSafeInteger);
}
function tagsOf(entity) {
  const tags = entity?.tags;
  if (!tags) return {};
  if (tags instanceof Map) return Object.fromEntries(tags);
  if (Array.isArray(tags)) return Object.fromEntries(tags.filter(item => Array.isArray(item) && item.length >= 2));
  if (typeof tags === "object") return tags;
  return {};
}
function isRoadWay(entity) {
  const tags = tagsOf(entity);
  return typeof tags.highway === "string" || tags.route === "ferry";
}
async function checkPbfHeader(file) {
  if (!file || typeof file.slice !== "function" || !Number.isFinite(file.size)) throw new Error("PBFファイルを読み取れません。");
  if (file.size < 16) throw new Error("ファイルが小さすぎます。.osm.pbf形式ではない可能性があります。");
  const first = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const headerLength = new DataView(first.buffer, first.byteOffset, 4).getUint32(0, false);
  if (!headerLength || headerLength > 65536 || 4 + headerLength >= file.size) throw new Error("PBFヘッダーが不正です。.osm.pbf形式のファイルを選択してください。");
  const headerBytes = new Uint8Array(await file.slice(4, 4 + headerLength).arrayBuffer());
  const headerText = new TextDecoder("ascii").decode(headerBytes);
  if (!headerText.includes("OSMHeader")) throw new Error("このファイルは標準OSM PBFのヘッダーではありません。ZIP/GZIP/XMLや別形式ではなく .osm.pbf を選択してください。");
  return { headerLength };
}
async function* entitiesFor(file, parser, buffer, onHeader = null) {
  if (parser.mode === "json-stream") {
    if (typeof file.stream !== "function") throw new Error("このブラウザはFile.stream()に対応していません。Chrome/Edge/Firefoxの最新版を使用してください。");
    const jsonStream = parser.osmPbfToJson(file.stream());
    const generator = parser.toAsyncGenerator(jsonStream);
    for await (const item of asAsyncIterable(generator)) {
      // The first item is the PBF header; OSM entities always have an id.
      if (item && typeof item === "object" && "id" in item) yield item;
      else if (item && typeof item === "object" && onHeader && onHeader(item) === false) return;
    }
    return;
  }
  if (parser.mode === "blocks") {
    if (typeof file.stream !== "function") throw new Error("このブラウザはFile.stream()に対応していません。Chrome/Edge/Firefoxの最新版を使用してください。");
    const parsed = await parser.readOsmPbf(file.stream());
    if (!parsed || !parsed.blocks) throw new Error("PBFブロックストリームを開始できませんでした。ライブラリAPIの互換性を確認してください。");
    if (onHeader && parsed.header && onHeader(parsed.header) === false) {
      try { await parsed.blocks.return?.(); } catch (_) {}
      return;
    }
    let blockIndex = 0;
    for await (const block of asAsyncIterable(parsed.blocks)) {
      blockIndex++;
      const entities = parser.blocksToJsonEntities(block);
      yield* asAsyncIterable(entities);
      if (blockIndex % 64 === 0) self.postMessage({ taskId: activeTaskId, phase: "pbf-blocks", blocks: blockIndex, displayName: activeLabel });
    }
    return;
  }
  if (parser.mode === "stream") {
    if (typeof file.stream !== "function") throw new Error("このブラウザはFile.stream()に対応していません。Chrome/Edge/Firefoxの最新版を使用してください。");
    yield* asAsyncIterable(parser.parse(file.stream()));
    return;
  }
  if (parser.mode === "buffer") {
    if (!buffer) throw new Error("旧形式解析の準備がありません。");
    yield* asAsyncIterable(parser.parse(buffer));
    return;
  }
  throw new Error("未対応のPBF解析方式です。");
}

function headerBoundsOf(header) {
  const box = header?.bbox || header?.bounds || header?.headerBBox || header?.header_bbox || null;
  if (!box || typeof box !== "object") return null;
  let left = Number(box.left ?? box.minLon ?? box.min_lon ?? box.west);
  let right = Number(box.right ?? box.maxLon ?? box.max_lon ?? box.east);
  let top = Number(box.top ?? box.maxLat ?? box.max_lat ?? box.north);
  let bottom = Number(box.bottom ?? box.minLat ?? box.min_lat ?? box.south);
  if (![left, right, top, bottom].every(Number.isFinite)) return null;
  // OSM PBF HeaderBBox coordinates are nanodegrees; some wrappers expose degrees.
  if (Math.max(Math.abs(left), Math.abs(right), Math.abs(top), Math.abs(bottom)) > 1000) {
    left /= 1e9; right /= 1e9; top /= 1e9; bottom /= 1e9;
  }
  if (Math.abs(left) > 180 || Math.abs(right) > 180 || Math.abs(top) > 90 || Math.abs(bottom) > 90 || left > right || bottom > top) return null;
  return [left, bottom, right, top];
}
function boundsOverlap(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 4 || b.length !== 4) return true;
  // A dateline-wrapping request uses the full [-180, 180] longitude range.
  return a[2] >= b[0] && a[0] <= b[2] && a[3] >= b[1] && a[1] <= b[3];
}

// A country-sized PBF can have millions of unrelated map nodes inside the
// rectangular start/goal bbox. Keep only nodes near the direct route corridor.
// This is a memory filter, not an OSM road filter; way geometry is still checked
// against these retained coordinates as ways stream in.
function makeCorridorPredicate(corridor) {
  const start = corridor?.start, end = corridor?.end;
  const width = Number(corridor?.widthMeters);
  if (!Array.isArray(start) || !Array.isArray(end) || start.length < 2 || end.length < 2 ||
      ![...start, ...end, width].every(Number.isFinite) || width <= 0) return () => true;
  const lat1 = Number(start[0]), lon1 = Number(start[1]);
  const lat2 = Number(end[0]), rawLon2 = Number(end[1]);
  const deltaLon = ((rawLon2 - lon1 + 540) % 360) - 180;
  const lon2 = lon1 + deltaLon;
  const midLat = (lat1 + lat2) / 2;
  const metersPerLat = 111132.92;
  const metersPerLon = Math.max(5000, 111412.84 * Math.cos(midLat * Math.PI / 180));
  const x1 = lon1 * metersPerLon, y1 = lat1 * metersPerLat;
  const x2 = lon2 * metersPerLon, y2 = lat2 * metersPerLat;
  const dx = x2 - x1, dy = y2 - y1, length2 = dx * dx + dy * dy;
  const width2 = width * width;
  return (lat, lon) => {
    const unwrappedLon = lon1 + (((Number(lon) - lon1 + 540) % 360) - 180);
    const x = unwrappedLon * metersPerLon, y = Number(lat) * metersPerLat;
    const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length2)) : 0;
    const px = x1 + t * dx, py = y1 + t * dy;
    const ex = x - px, ey = y - py;
    return ex * ex + ey * ey <= width2;
  };
}

function boundsAdd(bounds, lat, lon) {
  if (lat < bounds[1]) bounds[1] = lat;
  if (lon < bounds[0]) bounds[0] = lon;
  if (lat > bounds[3]) bounds[3] = lat;
  if (lon > bounds[2]) bounds[2] = lon;
}
// Store corridor node coordinates in temporary IndexedDB instead of a giant
// in-memory Map. There is no fixed 1.2M-node parser cap; actual browser storage
// quota is the remaining physical limit. A Bloom filter keeps the way pass fast.
const STAGE_DB_PREFIX = "neon-nav-pbf-stage-v65-";
function openNodeStageDb(name) {
  if (!self.indexedDB) throw new Error("このブラウザのWorkerからIndexedDBを利用できません。HTTPSの公開ページで開いてください。");
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("nodes")) db.createObjectStore("nodes", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("一時道路ノードDBを開けません"));
    request.onblocked = () => reject(new Error("一時道路ノードDBが別タブでロックされています。ほかのNEON NAVタブを閉じて再試行してください。"));
  });
}
function clearNodeStage(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("nodes", "readwrite");
    tx.objectStore("nodes").clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("一時道路ノードDBを初期化できません"));
    tx.onabort = () => reject(tx.error || new Error("一時道路ノードDBの初期化が中断されました"));
  });
}
function writeNodeStageBatch(db, rows) {
  if (!rows.length) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("nodes", "readwrite");
    const store = tx.objectStore("nodes");
    for (const row of rows) store.put(row);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("一時道路ノードの保存に失敗しました"));
    tx.onabort = () => reject(tx.error || new Error("一時道路ノードの保存が中断されました"));
  });
}
function readNodeStageBatch(db, ids) {
  if (!ids.length) return Promise.resolve(new Map());
  return new Promise((resolve, reject) => {
    const found = new Map();
    const tx = db.transaction("nodes", "readonly");
    const store = tx.objectStore("nodes");
    for (const id of ids) {
      const request = store.get(id);
      request.onsuccess = () => {
        const row = request.result;
        if (row) found.set(id, [row.lat, row.lon]);
      };
      request.onerror = () => { try { tx.abort(); } catch (_) {} };
    }
    tx.oncomplete = () => resolve(found);
    tx.onerror = () => reject(tx.error || new Error("道路ノードの一時データを読み出せません"));
    tx.onabort = () => reject(tx.error || new Error("道路ノードの読み出しが中断されました"));
  });
}
function deleteNodeStageDb(db, name) {
  try { db?.close(); } catch (_) {}
  if (!self.indexedDB || !name) return Promise.resolve();
  return new Promise(resolve => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
}
function mixHash32(value) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}
class NodeBloomFilter {
  constructor() {
    const deviceMemory = Math.max(1, Math.min(16, Number(self.navigator?.deviceMemory) || 4));
    const bytes = deviceMemory >= 8 ? 32 * 1024 * 1024 : deviceMemory >= 4 ? 16 * 1024 * 1024 : 8 * 1024 * 1024;
    this.bits = new Uint8Array(bytes);
    this.mask = bytes * 8 - 1;
  }
  indexes(id) {
    const n = Number(id), low = n >>> 0, high = Math.floor(n / 4294967296) >>> 0;
    const h1 = mixHash32(low ^ Math.imul(high, 0x9e3779b1));
    const h2 = mixHash32(high ^ Math.imul(low, 0x85ebca6b)) | 1;
    return [0, 1, 2, 3, 4].map(i => (h1 + Math.imul(i, h2)) & this.mask);
  }
  add(id) { for (const index of this.indexes(id)) this.bits[index >>> 3] |= 1 << (index & 7); }
  has(id) { return this.indexes(id).every(index => (this.bits[index >>> 3] & (1 << (index & 7))) !== 0); }
}

self.onmessage = async event => {
  const data = event.data || {};
  if (data.type === "chunk-ack") { acknowledgeChunk(data.taskId, data.chunkIndex); return; }
  const { taskId, file, fileName, displayName, bbox, corridor } = data;
  const label = displayName || fileName || "PBF";
  const stageName = `${STAGE_DB_PREFIX}${Date.now()}-${taskId}`;
  let stageDb = null;
  activeTaskId = taskId;
  activeLabel = label;
  try {
    self.postMessage({ taskId, phase: "header", fileName, displayName: label, parserVersion: 65, parserMode: "single-pass-streaming" });
    await checkPbfHeader(file);
    const parser = await loadParser();
    let buffer = null;
    if (parser.mode === "buffer") {
      const compatibilityLimit = 160 * 1024 * 1024;
      if (file.size > compatibilityLimit) throw new Error(`旧PBF解析器しか利用できず、このファイルは大きすぎます（${(file.size / 1048576).toFixed(0)} MB）。ストリーミング対応のCDN接続を確認してください。`);
      buffer = await file.arrayBuffer();
    }
    const minLon = Number(bbox?.[0]), minLat = Number(bbox?.[1]), maxLon = Number(bbox?.[2]), maxLat = Number(bbox?.[3]);
    if (![minLon, minLat, maxLon, maxLat].every(Number.isFinite)) throw new Error("検索範囲の座標が不正です。");

    stageDb = await openNodeStageDb(stageName);
    await clearNodeStage(stageDb);
    const bloom = new NodeBloomFilter();
    const isInCorridor = makeCorridorPredicate(corridor);
    const pbfBounds = [Infinity, Infinity, -Infinity, -Infinity];
    let nodeSeen = 0, corridorNodeCount = 0, headerBounds = null, skippedByHeader = false;
    let nodeBatch = [], phase = "nodes", lateNodeCount = 0;
    let waySeen = 0, roadWaySeen = 0, outCount = 0, missingRefs = 0, selectedRefCount = 0;
    let wayBatch = [], candidateIds = new Set();
    let out = [], chunkIndex = 0;
    const keepTags = ["highway", "route", "access", "vehicle", "motor_vehicle", "motorcar", "foot", "pedestrian", "bicycle", "oneway", "oneway:vehicle", "junction", "oneway:foot", "name", "ref", "maxspeed", "duration", "operator", "ferry"];
    const chunkSize = 240, ackWindow = 2, pending = [];

    const flushNodeBatch = async () => {
      if (!nodeBatch.length) return;
      const batch = nodeBatch; nodeBatch = [];
      try { await writeNodeStageBatch(stageDb, batch); }
      catch (error) {
        if (error?.name === "QuotaExceededError" || /quota|storage|容量/i.test(String(error?.message || error)))
          throw new Error("PBF_STAGE_STORAGE_FULL: ブラウザの保存領域が不足しました。ノードを一時保存できません。");
        throw error;
      }
    };
    const outputChunk = async () => {
      if (!out.length) return;
      const current = out; out = [];
      const ack = waitForChunkAck(taskId, chunkIndex);
      self.postMessage({ taskId, phase: "ways-chunk", fileName, displayName: label, chunkIndex, ways: current, wayCount: outCount, parserVersion: 65, progressive: true });
      pending.push(ack); chunkIndex++;
      // Two chunks may be in flight: the main thread builds one graph batch
      // while this worker decodes/prepares the next one. Memory stays bounded.
      if (pending.length >= ackWindow) await pending.shift();
    };
    const flushWayBatch = async () => {
      if (!wayBatch.length) return;
      await flushNodeBatch();
      const batch = wayBatch; wayBatch = [];
      const ids = [...candidateIds]; candidateIds = new Set();
      const coords = await readNodeStageBatch(stageDb, ids);
      for (const way of batch) {
        let hasCoordinate = false;
        for (const id of way.refs) if (coords.has(id)) { hasCoordinate = true; break; }
        if (!hasCoordinate) continue;
        const geometry = way.refs.map(id => {
          const point = coords.get(id);
          if (!point) missingRefs++; else selectedRefCount++;
          return point ? { lat: point[0], lon: point[1] } : null;
        });
        out.push({ type: "way", id: way.id, nodes: way.refs, geometry, tags: way.tags });
        outCount++;
        if (out.length >= chunkSize) await outputChunk();
      }
    };
    const addWay = async entity => {
      waySeen++;
      if (!isRoadWay(entity)) return;
      roadWaySeen++;
      const refs = refsOf(entity);
      if (refs.length < 2) return;
      const selectedRefs = refs.filter(id => bloom.has(id));
      if (!selectedRefs.length) return;
      const rawTags = tagsOf(entity), tags = {};
      for (const key of keepTags) if (typeof rawTags[key] === "string") tags[key] = rawTags[key];
      const id = Number(entity.id);
      if (!Number.isSafeInteger(id)) return;
      wayBatch.push({ id, refs, tags });
      for (const ref of selectedRefs) candidateIds.add(ref);
      if (wayBatch.length >= 192 || candidateIds.size >= 45000) await flushWayBatch();
      if (waySeen % 50000 === 0) self.postMessage({ taskId, phase: "ways", seen: waySeen, kept: outCount, displayName: label, lateNodeCount, parserVersion: 65 });
    };

    // First pass: node coordinates are staged as small batches. Candidate ways
    // are resolved and emitted immediately after they appear in the stream.
    // This overlaps PBF decoding with main-thread graph construction.
    for await (const entity of entitiesFor(file, parser, buffer, header => {
      headerBounds = headerBoundsOf(header);
      if (headerBounds && !boundsOverlap([minLon, minLat, maxLon, maxLat], headerBounds)) {
        skippedByHeader = true;
        self.postMessage({ taskId, phase: "header-skip", fileName, displayName: label, pbfBbox: headerBounds, parserVersion: 65 });
        return false;
      }
      return true;
    })) {
      const kind = typeOf(entity);
      if (kind === "node" && finiteCoord(entity)) {
        if (phase === "ways") lateNodeCount++;
        const lat = Number(entity.lat), lon = Number(entity.lon), id = Number(entity.id);
        nodeSeen++; boundsAdd(pbfBounds, lat, lon);
        if (Number.isSafeInteger(id) && lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat && isInCorridor(lat, lon)) {
          nodeBatch.push({ id, lat, lon }); bloom.add(id); corridorNodeCount++;
          if (nodeBatch.length >= 9000) await flushNodeBatch();
        }
        if (nodeSeen % 250000 === 0) {
          await flushNodeBatch();
          self.postMessage({ taskId, phase: "nodes-in-bbox", seen: nodeSeen, inside: corridorNodeCount, corridorWidthMeters: Number(corridor?.widthMeters) || null, displayName: label, storageBacked: true, parserVersion: 65 });
        }
        continue;
      }
      if (kind !== "way") continue;
      if (phase === "nodes") {
        await flushNodeBatch(); phase = "ways";
        self.postMessage({ taskId, phase: "first-way", fileName, displayName: label, nodeSeen, corridorNodeCount, parserVersion: 65 });
      }
      await addWay(entity);
    }
    await flushNodeBatch();
    await flushWayBatch();
    if (skippedByHeader) {
      await deleteNodeStageDb(stageDb, stageName); stageDb = null;
      self.postMessage({ taskId, phase: "done", fileName, displayName: label, ways: [], wayCount: 0, nodeCount: 0, pbfBbox: headerBounds, skippedByHeader: true, diagnostics: { parserVersion: 65, passes: 0 } });
      return;
    }
    if (!nodeSeen) throw new Error("PBF内にノード座標がありません。OSMの .osm.pbf か確認してください。");
    const pbfBbox = headerBounds || (pbfBounds.every(Number.isFinite) ? pbfBounds : null);
    if (!corridorNodeCount) {
      await deleteNodeStageDb(stageDb, stageName); stageDb = null;
      self.postMessage({ taskId, phase: "done", fileName, displayName: label, ways: [], wayCount: 0, nodeCount: 0, diagnostics: { nodeSeen, pbfBbox, corridorNodeCount: 0, parser: parser.source, parserVersion: 65, passes: 1 } });
      return;
    }

    let passes = 1;
    if (lateNodeCount > 0) {
      // Compatibility pass only for extracts whose node/way entities are
      // interleaved: complete the node index first, then revisit ways so that
      // ways referencing late nodes are added/corrected. Main-thread segment
      // deduplication prevents this pass from drawing duplicate graph edges.
      passes = 2;
      self.postMessage({ taskId, phase: "compat-rescan", lateNodeCount, displayName: label, parserVersion: 65 });
      waySeen = 0; roadWaySeen = 0; wayBatch = []; candidateIds = new Set();
      for await (const entity of entitiesFor(file, parser, buffer)) {
        if (typeOf(entity) === "way") await addWay(entity);
      }
      await flushWayBatch();
    }
    await outputChunk();
    await Promise.all(pending);
    await deleteNodeStageDb(stageDb, stageName); stageDb = null;
    self.postMessage({ taskId, phase: "done", fileName, displayName: label, ways: [], wayCount: outCount, chunkCount: chunkIndex, nodeCount: corridorNodeCount, diagnostics: { nodeSeen, waySeen, roadWaySeen, pbfBbox, corridorNodeCount, corridorWidthMeters: Number(corridor?.widthMeters) || null, selectedRefCount, missingRefs, parser: parser.source, passes, chunkCount: chunkIndex, parserVersion: 65, nodeStorage: "IndexedDB-staged", waysStreaming: true, lateNodeCount, ackWindow } });
  } catch (error) {
    await deleteNodeStageDb(stageDb, stageName);
    let message = error?.message || String(error);
    if (/PBF_STAGE_STORAGE_FULL/.test(message)) message = message.replace(/^PBF_STAGE_STORAGE_FULL:\s*/, "");
    if (/QuotaExceededError|quota/i.test(message) && !/保存領域/.test(message)) message = "ブラウザの保存領域が不足しました。IndexedDBの空き容量を確保して再試行してください。";
    if (/lzma|raw.{0,20}blob|unsupported compression|decompress/i.test(message)) message += "\nこの解析器は標準的なzlib圧縮OSM PBFに対応しています。raw/LZMA圧縮のPBFではなく、通常のGeofabrik .osm.pbfを使用してください。";
    for (const [key, resolve] of pendingChunkAcks) { if (key.startsWith(`${taskId}:`)) { pendingChunkAcks.delete(key); resolve(); } }
    self.postMessage({ taskId, phase: "error", fileName, displayName: label, error: message, hint: error?.stack ? String(error.stack).split("\n").slice(0, 3).join(" | ") : "", parserVersion: 65 });
  }
};

// Early handshake: the page verifies the actual Worker build before passing a File.
self.postMessage({ type: "worker-ready", parserVersion: 65, buildId: "neon-pbf-worker-20261224a" });
