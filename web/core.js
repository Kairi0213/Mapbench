"use strict";

function address(text) {
  if (typeof text === "number") return text;
  return /^0x[0-9a-f]+$/i.test(text) ? Number(text) : NaN;
}

function storage(data) {
  if (![8,16,32].includes(data?.bits)) return null;
  if (data.bits !== 8 && !["little","big"].includes(data.endian)) return null;
  if (data.float && data.bits !== 32) return null;
  return {width: data.bits / 8, little: data.endian === "little",
    method: data.float ? "Float32" : (data.signed ? "Int" : "Uint") + data.bits};
}

function readRaw(bytes, offset, codec, method=codec?.method) {
  if (!bytes || !codec || !Number.isSafeInteger(offset) || offset < 0 ||
      offset + codec.width > bytes.length) return NaN;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view["get" + method](offset, codec.little);
}

function readBits(bytes, offset, codec) {
  return readRaw(bytes,offset,codec,"Uint"+(codec.width*8));
}

function scaled(raw, conversion) {
  if (!conversion) return raw;
  return conversion.offset + conversion.factor * (conversion.reciprocal ? 1 / raw : raw);
}

function encode(value, data, conversion) {
  const codec = storage(data);
  const {factor, offset, reciprocal} = conversion || {factor:1,offset:0};
  const raw = reciprocal ? factor / (value - offset) : (value - offset) / factor;
  if (!codec || factor === 0 || (reciprocal && raw === 0) || !Number.isFinite(raw)) {
    throw Error("This value cannot be represented by the map.");
  }
  const bytes = new Uint8Array(codec.width);
  const view = new DataView(bytes.buffer);
  const stored = data.float ? Math.fround(raw) : Math.round(raw);
  view["set" + codec.method](0, stored, codec.little);
  if (!Number.isFinite(stored) || (reciprocal && stored === 0) ||
      readRaw(bytes, 0, codec) !== stored) throw Error("Value exceeds the range of this map’s data type.");
  return bytes;
}

function axisPoints(axis, count, bytes, base = 0) {
  if (!axis || axis.source === "ordinal") return Array.from({length:count}, (_,i) => i+1);
  if (axis.source === "editable") return axis.values || [];
  if (axis.source !== "image" || !bytes) return [];
  const codec = storage(axis.data);
  if (!codec) return [];
  const raw = Array.from({length:count}, (_,i) =>
    readRaw(bytes,address(axis.address)-base+i*codec.width,codec));
  switch (axis.stored) {
    case "add":
      for (let i=1; i<count; i++) raw[i] += raw[i-1];
      break;
    case "subtract":
      for (let i=count-1; i>=0; i--) raw[i] = (i===count-1 ? 2**axis.data.bits : raw[i+1])-raw[i];
      break;
    case "backwards":
      raw.reverse();
      break;
  }
  return raw.map(value => scaled(value,axis.value?.conversion));
}

function mapAxes(map) {
  const meaningful = axis => axis?.source === "image" || axis?.source === "editable";
  if (map.axisOrder !== "display" && map.inverse &&
      ((map.rows === 1 && map.cols > 1 && !meaningful(map.x) && meaningful(map.y)) ||
      (map.cols === 1 && map.rows > 1 && !meaningful(map.y) && meaningful(map.x)))) {
    return {x:map.y,y:map.x};
  }
  return {x:map.x,y:map.y};
}

function mapCellOffset(map, row, col, width) {
  const index = map.inverse ? col * map.rows + row : row * map.cols + col;
  return index * width;
}

function compareBytes(primary, comparison, offset, length) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length <= 0 ||
      offset+length > Math.min(primary.length,comparison.length)) return null;
  for (let i=offset; i<offset+length; i++) {
    if (primary[i] !== comparison[i]) return true;
  }
  return false;
}

function compareMap(map, primary, comparison, base) {
  const codec=storage(map.data);
  if (!codec) return null;
  const cells=compareBytes(primary,comparison,address(map.address)-base,map.cols*map.rows*codec.width);
  if (cells !== false) return cells;
  const axes=mapAxes(map);
  let incomplete=false;
  for (const [axis,count] of [[axes.x,map.cols],[axes.y,map.rows]]) {
    if (axis?.source !== "image") continue;
    const layout=storage(axis.data);
    const diff=layout ? compareBytes(primary,comparison,address(axis.address)-base,count*layout.width) : null;
    if (diff === true) return true;
    if (diff === null) incomplete=true;
  }
  return incomplete ? null : false;
}

if (typeof module !== "undefined") module.exports = {address,storage,readRaw,scaled,encode,axisPoints,mapAxes,mapCellOffset,compareBytes,compareMap};
