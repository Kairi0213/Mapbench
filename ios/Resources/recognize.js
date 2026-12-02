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

// A curve may be nearly flat, or change quickly at one end. Compare total
// variation with its range instead of using the grid's neighbor average.
function curveQuality(read,start,count) {
  let previous=read(start), min=previous, max=previous, travel=0;
  for (let i=1;i<count;i++) {
    const value=read(start+i*2);
    min=Math.min(min,value);
    max=Math.max(max,value);
    travel+=Math.abs(value-previous);
    previous=value;
  }
  if (min===max) return min===0 || min===0xFFFF ? -1 : 0.6;
  return travel<=3*(max-min) ? (max-min)/travel : -1;
}

async function recognizeTables(bytes,maps,base,shouldContinue=()=>true) {
  const known=knownTableRanges(maps,base,bytes.length);
  const possible=[];
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const dimension=count=>count>=4 && count<=32;
  const curveLength=count=>count>=2 && count<=64;
  const axisId=word=>word>=0xC000 && word<0xF000;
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
      possible.push({start,end,occupiedStart:start,rows,cols,x,y,data,score:smooth+(tagged ? 0.12 : 0)+alignment+(rows+cols)/500});
    }
    function considerCurve(header,rows,cols,x,y,start,tagged=false) {
      const count=Math.max(rows,cols);
      const end=start+count*width;
      if (end>bytes.length || intersectsKnown(known,header,end)) return;
      const axis=rows===1 ? x : y;
      if (!orderedAxis(read,axis,count,width)) return;
      const quality=curveQuality(read,start,count);
      if (quality<0 || (count<4 && quality<1)) return;
      possible.push({start,end,occupiedStart:header,rows,cols,x,y,data,
        score:0.76+quality*0.16+Math.min(count,24)/100+(tagged ? 0.02 : 0.05)});
    }
    let rangeIndex=0;
    for (let offset=0;offset+2*width<=bytes.length;offset++) {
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

      const first=read(offset);
      // Bosch dimension pairs store X length, Y length, X points, Y
      // points, then values. Even a singleton axis occupies one word.
      if (width===2 && offset%2===0) {
        const second=read(offset+width);
        const firstAxis=offset+2*width;
        if ((first===1 && curveLength(second)) || (second===1 && curveLength(first))) {
          const secondAxis=firstAxis+first*width;
          considerCurve(offset,second,first,firstAxis,secondAxis,secondAxis+second*width);
        }
        // Some earlier files use an axis ID and count before each axis.
        // A following axis header means this is the lead-in to a grid.
        if (axisId(first) && curveLength(second)) {
          const start=firstAxis+second*width;
          const nextCount=start+2*width<=bytes.length && axisId(read(start)) ? read(start+width) : 0;
          const followingAxis=curveLength(nextCount) && start+(2+nextCount)*width<=bytes.length &&
            orderedAxis(read,start+2*width,nextCount,width);
          if (!followingAxis) considerCurve(offset,1,second,firstAxis,null,start,true);
        }
      }
      const rows=first;
      if (!dimension(rows) || offset+25*width>bytes.length) continue;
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
    if (best.some(map=>candidate.occupiedStart<map.end && candidate.end>map.occupiedStart)) continue;
    best.push(candidate);
    if (best.length===120) break;
  }
  const asAddress=offset=>"0x"+(base+offset).toString(16).toUpperCase();
  const axis=(offset,data)=>offset===null ? undefined : ({source:"image",address:asAddress(offset),data,
    value:{precision:0,conversion:{factor:1,offset:0}}});
  return best.sort((a,b)=>a.start-b.start).map(({start,rows,cols,data,x,y})=>({
    candidate:true,description:"Unknown table at "+asAddress(start),address:asAddress(start),
    shape:rows===1 || cols===1 ? "1d" : "2d",
    cols,rows,data,x:axis(x,data),y:axis(y,data),axisOrder:"display",
    value:{precision:0,conversion:{factor:1,offset:0}}
  }));
}

if (typeof module!=="undefined") module.exports={recognizeTables};
