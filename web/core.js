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

const byteViews=new WeakMap();
function readRaw(bytes, offset, codec, method=codec?.method) {
  if (!bytes || !codec || !Number.isSafeInteger(offset) || offset < 0 ||
      offset + codec.width > bytes.length) return NaN;
  let view=byteViews.get(bytes);
  if (!view) {
    view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    byteViews.set(bytes,view);
  }
  return view["get" + method](offset, codec.little);
}

function readBits(bytes, offset, codec) {
  return readRaw(bytes,offset,codec,"Uint"+(codec.width*8));
}

function scaled(raw, conversion) {
  if (!conversion) return raw;
  return conversion.offset + conversion.factor * (conversion.reciprocal ? 1 / raw : raw);
}

function unscale(value,conversion) {
  const {factor, offset, reciprocal} = conversion || {factor:1,offset:0};
  const raw = reciprocal ? factor / (value - offset) : (value - offset) / factor;
  if (factor === 0 || (reciprocal && raw === 0) || !Number.isFinite(raw)) {
    throw Error("This value cannot be represented by the map.");
  }
  return raw;
}
function encode(value, data, conversion) {
  const codec = storage(data);
  if (!codec) throw Error("Unsupported data encoding.");
  const raw=unscale(value,conversion);
  const bytes = new Uint8Array(codec.width);
  const view = new DataView(bytes.buffer);
  const stored = data.float ? Math.fround(raw) : Math.round(raw);
  view["set" + codec.method](0, stored, codec.little);
  if (!Number.isFinite(stored) || (conversion?.reciprocal && stored === 0) ||
      readRaw(bytes, 0, codec) !== stored) throw Error("Value exceeds the range of this map’s data type.");
  return bytes;
}

function rawAxisPoints(axis,count,bytes,base) {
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
  return raw;
}

function axisPoints(axis, count, bytes, base = 0) {
  if (!axis || axis.source === "ordinal") return Array.from({length:count}, (_,i) => i+1);
  if (axis.source === "editable") return axis.values || [];
  if (axis.source !== "image" || !bytes) return [];
  return rawAxisPoints(axis,count,bytes,base).map(value=>scaled(value,axis.value?.conversion));
}

function encodeAxisEdit(axis,count,index,value,bytes,base) {
  const codec=storage(axis.data);
  const start=address(axis.address)-base;
  if (!codec || !bytes || !Number.isSafeInteger(start) || start<0 || start+count*codec.width>bytes.length) {
    throw Error("The axis is outside the loaded binary.");
  }
  const conversion=axis.value?.conversion;
  const write=(i,data)=>({offset:start+i*codec.width,bytes:data});
  if (axis.stored!=="add" && axis.stored!=="subtract") {
    const i=axis.stored==="backwards" ? count-1-index : index;
    return [write(i,encode(value,axis.data,conversion))];
  }
  const raw=unscale(value,conversion);
  const target=axis.data.float ? Math.fround(raw) : Math.round(raw);
  if (conversion?.reciprocal && target===0) throw Error("Zero is invalid for reciprocal scaling.");
  const values=rawAxisPoints(axis,count,bytes,base);
  const encodeDelta=delta=>encode(delta,axis.data);
  if (axis.stored==="add") {
    const edits=[write(index,encodeDelta(target-(values[index-1] ?? 0)))];
    if (index+1<count) edits.push(write(index+1,encodeDelta(values[index+1]-target)));
    return edits;
  }
  const edits=[write(index,encodeDelta((values[index+1] ?? 2**axis.data.bits)-target))];
  if (index>0) edits.push(write(index-1,encodeDelta(target-values[index-1])));
  return edits;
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

function binaryAxisSpan(axis,count,base) {
  const layout=axis?.source==="image" ? storage(axis.data) : null;
  return layout ? {start:address(axis.address)-base,length:count*layout.width} : null;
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
    const span=binaryAxisSpan(axis,count,base);
    const diff=span ? compareBytes(primary,comparison,span.start,span.length) : null;
    if (diff === true) return true;
    if (diff === null) incomplete=true;
  }
  return incomplete ? null : false;
}

function resampleBrackets(before,after) {
  const count=before.length;
  const direction=count<2 || before[1]>before[0] ? 1 : -1;
  const monotonic=points=>points.every((value,i)=>Number.isFinite(value) &&
    (!i || direction*(value-points[i-1])>0));
  if (!count || !monotonic(before) || !monotonic(after)) {
    throw Error("Breakpoints must remain strictly ascending or strictly descending.");
  }
  return after.map((point,index)=>{
    const exact=left=>({left,right:left,weight:0});
    if (point===before[index]) return exact(index);
    if (direction*(point-before[0])<=0) return exact(0);
    if (direction*(point-before[count-1])>=0) return exact(count-1);
    let left=0,right=count-1;
    while (right-left>1) {
      const mid=Math.floor((left+right)/2);
      if (direction*(point-before[mid])>=0) left=mid;
      else right=mid;
    }
    if (point===before[left]) return exact(left);
    return {left,right,weight:(point-before[left])/(before[right]-before[left])};
  });
}
function fixedAxes(map) {
  if (!map || map.candidate) return [null,null];
  const {x,y}=mapAxes(map);
  return [x,y].map(axis=>axis?.source==="editable" && Array.isArray(axis.values) ? axis.values : null);
}

function sameFixedAxis(before,after) {
  return before===after || Boolean(before && after && before.length===after.length &&
    before.every((value,index)=>value===after[index]));
}

function summarizeChanges(original,edited,maps,base,fixedBaseline,rangeLimit=150) {
  const coverage=[], changedMaps=[], ranges=[], counts=new Map();
  const countBytes=(start,end)=>{
    let count=0;
    for (let offset=start;offset<end;offset++) if (original[offset]!==edited[offset]) count++;
    return count;
  };
  function section(span) {
    if (!span || !Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.length) ||
        span.length<=0 || !Number.isSafeInteger(span.start+span.length)) return 0;
    const start=Math.max(0,span.start), end=Math.min(edited.length,span.start+span.length);
    if (start>=end) return 0;
    const key=start+":"+end;
    if (!counts.has(key)) {
      coverage.push([start,end]);
      counts.set(key,countBytes(start,end));
    }
    return counts.get(key);
  }
  for (const [index,map] of maps.entries()) {
    if (!map || map.candidate) continue;
    const width=storage(map.data)?.width;
    const {x,y}=mapAxes(map);
    const cells=section(width && {start:address(map.address)-base,length:map.rows*map.cols*width});
    const xBytes=section(binaryAxisSpan(x,map.cols,base)), yBytes=section(binaryAxisSpan(y,map.rows,base));
    const [oldX,oldY]=fixedBaseline[index] || [null,null];
    const [newX,newY]=fixedAxes(map);
    const fixedX=!sameFixedAxis(oldX,newX), fixedY=!sameFixedAxis(oldY,newY);
    if (cells || xBytes || yBytes || fixedX || fixedY) {
      changedMaps.push({index,cells,xBytes,yBytes,fixedX,fixedY});
    }
  }
  let cursor=0, mapped=0, unmapped=0, rangeCount=0;
  function scanGap(end) {
    let start=-1;
    for (;cursor<end;cursor++) {
      if (original[cursor]!==edited[cursor]) {
        if (start<0) start=cursor;
      } else if (start>=0) {
        recordRange(start,cursor);
        start=-1;
      }
    }
    if (start>=0) recordRange(start,end);
  }
  function recordRange(start,end) {
    unmapped+=end-start;
    rangeCount++;
    if (ranges.length<rangeLimit) ranges.push({start,end});
  }
  coverage.sort((a,b)=>a[0]-b[0] || b[1]-a[1]);
  for (const [start,end] of coverage) {
    if (cursor<start) scanGap(start);
    if (cursor<end) {
      mapped+=countBytes(cursor,end);
      cursor=end;
    }
  }
  scanGap(edited.length);
  return {changedMaps,ranges,rangeCount,unmapped,total:mapped+unmapped};
}

if (typeof module !== "undefined") module.exports = {address,storage,readRaw,scaled,encode,axisPoints,mapAxes,mapCellOffset,compareBytes,compareMap,binaryAxisSpan,fixedAxes,summarizeChanges};
