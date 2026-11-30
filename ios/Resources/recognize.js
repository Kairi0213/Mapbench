"use strict";

function knownTableRanges(maps,base,length) {
  const ranges=[];
  function add(start,size) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(size) || size<=0) return;
    const end=Math.min(length,start+size);
    if (end>Math.max(0,start)) ranges.push([Math.max(0,start),end]);
  }
  for (const map of maps) {
    if (!map || map.candidate) continue;
    const codec=storage(map.data);
    if (codec) add(address(map.address)-base,map.rows*map.cols*codec.width);
    const axes=mapAxes(map);
    for (const [axis,count] of [[axes.x,map.cols],[axes.y,map.rows]]) {
      const stored=axis?.source==="image" ? storage(axis.data) : null;
      if (stored) add(address(axis.address)-base,count*stored.width);
    }
  }
  ranges.sort((a,b)=>a[0]-b[0]);
  const merged=[];
  for (const entry of ranges) {
    const last=merged[merged.length-1];
    if (last && entry[0]<=last[1]) last[1]=Math.max(last[1],entry[1]);
    else merged.push(entry);
  }
  return merged;
}

function intersectsKnown(ranges,start,end) {
  let low=0, high=ranges.length;
  while (low<high) {
    const mid=(low+high)>>>1;
    if (ranges[mid][1]<=start) low=mid+1;
    else high=mid;
  }
  return low<ranges.length && ranges[low][0]<end;
}

function orderedAxis(read,start,count,width) {
  const first=read(start), last=read(start+(count-1)*width);
  if (first===last) return false;
  const direction=last>first ? 1 : -1;
  let previous=first, steps=0;
  for (let i=1;i<count;i++) {
    const value=read(start+i*width);
    const difference=(value-previous)*direction;
    if (difference<0) return false;
    if (difference>0) steps++;
    previous=value;
  }
  return steps>=Math.ceil((count-1)*0.6);
}

function tableSmoothness(read,start,rows,cols,width) {
  const values=new Uint32Array(rows*cols);
  let min=Infinity,max=-Infinity;
  for (let i=0;i<values.length;i++) {
    const value=read(start+i*width);
    values[i]=value;
    min=Math.min(min,value);
    max=Math.max(max,value);
  }
  if (max-min<2) return -1;
  const ordered=values.slice().sort();
  const trim=Math.floor(ordered.length/10);
  const span=ordered[ordered.length-1-trim]-ordered[trim] || max-min;
  let total=0, steps=0, variation=0;
  for (let i=0;i<values.length;i++) {
    const value=values[i];
    if (value!==min && value!==max) variation++;
    if (i%cols) {total+=Math.abs(value-values[i-1]);steps++;}
    if (i>=cols) {total+=Math.abs(value-values[i-cols]);steps++;}
  }
  if (variation<2) return -1;
  return 1-total/(steps*span);
}

async function recognizeTables(bytes,maps,base,shouldContinue=()=>true) {
  const known=knownTableRanges(maps,base,bytes.length);
  const possible=[];
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const dimension=count=>count>=4 && count<=32;
  const decoding=[
    {bits:8,width:1},
    {bits:16,width:2,endian:"little"},
    {bits:16,width:2,endian:"big"},
    {bits:32,width:4,endian:"little"},
    {bits:32,width:4,endian:"big"}
  ];

  for (const {bits,width,endian} of decoding) {
    const little=endian==="little";
    const read=width===1 ? offset=>bytes[offset] :
      width===2 ? offset=>view.getUint16(offset,little) : offset=>view.getUint32(offset,little);
    const data={bits,...(endian ? {endian} : {})};
    function consider(rows,cols,y,x,start,tagged) {
      const end=start+rows*cols*width;
      if (end>bytes.length || intersectsKnown(known,start,end)) return;
      if (!orderedAxis(read,y,rows,width) || !orderedAxis(read,x,cols,width)) return;
      const smooth=tableSmoothness(read,start,rows,cols,width);
      if (smooth<0.78) return;
      const alignment=start%width===0 ? 0.05 : 0;
      possible.push({start,end,rows,cols,x,y,data,score:smooth+(tagged ? 0.12 : 0)+alignment+(rows+cols)/500});
    }
    let rangeIndex=0;
    for (let offset=0;offset+25*width<=bytes.length;offset++) {
      if (offset%16384===0) {
        await new Promise(resolve=>setTimeout(resolve,0));
        if (!shouldContinue()) return null;
        if (possible.length>4000) {
          possible.sort((a,b)=>b.score-a.score);
          possible.length=2000;
        }
      }
      while (rangeIndex<known.length && known[rangeIndex][1]<=offset) rangeIndex++;
      if (rangeIndex<known.length && known[rangeIndex][0]<=offset) continue;

      const rows=read(offset);
      if (!dimension(rows)) continue;
      const y=offset+width, afterY=y+rows*width;
      if (afterY+width<=bytes.length) {
        const cols=read(afterY);
        if (dimension(cols)) consider(rows,cols,y,afterY+width,afterY+(cols+1)*width,false);
      }
      const cols=read(y);
      if (dimension(cols)) consider(rows,cols,y+width,y+(rows+1)*width,y+(rows+cols+1)*width,false);

      if (width===2 && offset>=width && read(offset-width)>=0x8000 &&
          afterY+2*width<=bytes.length && read(afterY)>=0x8000) {
        const taggedColumns=read(afterY+width);
        if (dimension(taggedColumns)) {
          consider(rows,taggedColumns,y,afterY+2*width,afterY+(taggedColumns+2)*width,true);
        }
      }
    }
  }

  const best=[];
  possible.sort((a,b)=>b.score-a.score || a.start-b.start);
  for (const candidate of possible) {
    if (best.some(map=>candidate.start<map.end && candidate.end>map.start)) continue;
    best.push(candidate);
    if (best.length===120) break;
  }
  const asAddress=offset=>"0x"+(base+offset).toString(16).toUpperCase();
  const axis=(offset,data)=>({source:"image",address:asAddress(offset),data,
    value:{precision:0,conversion:{factor:1,offset:0}}});
  return best.sort((a,b)=>a.start-b.start).map(({start,rows,cols,data,x,y})=>({
    candidate:true,description:"Unknown table at "+asAddress(start),address:asAddress(start),shape:"2d",
    cols,rows,data,x:axis(x,data),y:axis(y,data),axisOrder:"display",
    value:{precision:0,conversion:{factor:1,offset:0}}
  }));
}

if (typeof module!=="undefined") module.exports={recognizeTables};
