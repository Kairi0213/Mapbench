"use strict";

function plotIndices(count, limit) {
  const size=Math.min(count,limit);
  return Array.from({length:size},(_,i)=>size===1 ? 0 : Math.round(i*(count-1)/(size-1)));
}

function plotScale(values) {
  const first=values[0], last=values[values.length-1];
  if (values.length===1) {
    const label=Number.isFinite(first) ? first : 1;
    return {first:label,last:label,positions:[0.5]};
  }
  const ascending=finiteOrder(values,first,last);
  return {first:ascending ? first : 1,last:ascending ? last : values.length,
    positions:values.map((value,i)=>ascending ? (value-first)/(last-first) : i/(values.length-1))};
}

function finiteOrder(values, first, last) {
  if (!values.every(Number.isFinite) || first===last || !Number.isFinite(last-first)) return false;
  return values.every((value,i)=>i===0 || (last>first ? value>=values[i-1] : value<=values[i-1]));
}

function normalHeight(value,low,high) {
  const span=high-low;
  if (!span) return 0.5;
  return Number.isFinite(span) ? (value-low)/span : (value/2-low/2)/(high/2-low/2);
}

function renderMapPlot(win,map,values,xs,ys,low,high) {
  const canvas=element("canvas","map-plot");
  canvas.setAttribute("aria-label",win.view==="2D" ? "Two-dimensional map plot" : "Rotatable three-dimensional map plot");
  const scene=win.orbit || (win.orbit={yaw:-0.72,pitch:0.55});
  const {cols,rows}=map;
  const xScale=plotScale(Array.from({length:cols},(_,i)=>xs[i]));
  const yScale=plotScale(Array.from({length:rows},(_,i)=>ys[i]));
  const read=(r,c)=>values[r*cols+c];
  const precision=map.value?.precision;

  function draw() {
    const width=canvas.clientWidth, height=canvas.clientHeight;
    if (width < 80 || height < 70) return;
    const pixelRatio=window.devicePixelRatio || 1;
    canvas.width=Math.round(width*pixelRatio);
    canvas.height=Math.round(height*pixelRatio);
    const ctx=canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(pixelRatio,pixelRatio);
    const style=getComputedStyle(canvas);
    const ink=style.getPropertyValue("--ink").trim();
    const muted=style.getPropertyValue("--muted").trim();
    const line=style.getPropertyValue("--line").trim();
    const accent=style.getPropertyValue("--accent").trim();
    ctx.font="11px ui-monospace, monospace";
    const axes=mapAxes(map);
    const axisName=(axis,fallback)=>axis?.value?.units || axis?.value?.description || fallback;
    if (win.view==="2D") {
      const vertical=cols===1 && rows>1;
      const axis=vertical ? yScale : xScale;
      const count=vertical ? rows : cols;
      const left=Math.min(112,Math.max(46,ctx.measureText(format(low,precision)).width+14,
        ctx.measureText(format(high,precision)).width+14));
      const top=14, bottom=height-36, right=width-15;
      const plotX=n=>left+n*(right-left);
      const plotY=n=>bottom-n*(bottom-top);
      ctx.textAlign="right";
      ctx.textBaseline="middle";
      for (let i=0;i<=4;i++) {
        const y=plotY(i/4);
        ctx.fillStyle=muted;
        ctx.fillText(format(low*(1-i/4)+high*(i/4),precision),left-5,y);
        ctx.beginPath();
        ctx.moveTo(left,y);
        ctx.lineTo(right,y);
        ctx.strokeStyle=line;
        ctx.stroke();
      }
      const traces=plotIndices(vertical ? 1 : rows,24);
      for (const [index,row] of traces.entries()) {
        const hue=28+(index*137.5)%335;
        const color=traces.length===1 ? accent : `hsl(${hue} 62% ${document.documentElement.dataset.theme==="light" ? 35 : 70}%)`;
        ctx.beginPath();
        let connected=false;
        for (const i of plotIndices(count,1200)) {
          const value=vertical ? read(i,0) : read(row,i);
          if (!Number.isFinite(value)) {connected=false;continue;}
          const x=plotX(axis.positions[i]), y=plotY(normalHeight(value,low,high));
          if (count===1) {ctx.moveTo(x+3,y);ctx.arc(x,y,3,0,Math.PI*2);}
          else if (connected) ctx.lineTo(x,y);
          else ctx.moveTo(x,y);
          connected=true;
        }
        ctx.lineWidth=traces.length===1 ? 2 : 1.1;
        ctx.strokeStyle=color;
        ctx.stroke();
      }
      ctx.fillStyle=ink;
      ctx.textAlign="left";
      ctx.fillText(format(axis.first,2),left,bottom+13);
      ctx.textAlign="right";
      ctx.fillText(format(axis.last,2),right,bottom+13);
      ctx.textAlign="center";
      ctx.fillText(axisName(vertical ? axes.y : axes.x,vertical ? "Row" : "Column"),(left+right)/2,bottom+27);
      return;
    }

    const scale=Math.min(width*0.59,height*0.70);
    const cosYaw=Math.cos(scene.yaw), sinYaw=Math.sin(scene.yaw);
    const cosPitch=Math.cos(scene.pitch), sinPitch=Math.sin(scene.pitch);
    function project(x,y,z) {
      const a=x*cosYaw-y*sinYaw, b=x*sinYaw+y*cosYaw;
      return {x:width/2+a*scale,y:height*0.60+(b*sinPitch-z*cosPitch)*scale,depth:b*cosPitch+z*sinPitch};
    }
    function polygon(points,fill,stroke) {
      ctx.beginPath();
      points.forEach((p,i)=>i===0 ? ctx.moveTo(p.x,p.y) : ctx.lineTo(p.x,p.y));
      if (fill) {ctx.closePath();ctx.fillStyle=fill;ctx.fill();}
      ctx.strokeStyle=stroke;
      ctx.stroke();
    }
    const origin=project(-0.5,-0.5,0);
    for (const endpoint of [project(0.5,-0.5,0),project(-0.5,0.5,0),project(-0.5,-0.5,0.72)]) {
      polygon([origin,endpoint],null,line);
    }
    const meshRows=plotIndices(rows,35), meshCols=plotIndices(cols,35);
    function point(row,col) {
      const value=read(row,col);
      if (!Number.isFinite(value)) return null;
      const result=project(xScale.positions[col]-0.5,yScale.positions[row]-0.5,normalHeight(value,low,high)*0.72);
      return {...result,value};
    }
    if (rows===1 || cols===1) {
      const curve=(rows===1 ? plotIndices(cols,300).map(c=>point(0,c)) : plotIndices(rows,300).map(r=>point(r,0)));
      for (let i=1;i<curve.length;i++) {
        if (curve[i-1] && curve[i]) polygon([curve[i-1],curve[i]],null,accent);
      }
      for (const p of curve) if (p) {ctx.fillStyle=accent;ctx.fillRect(p.x-2,p.y-2,4,4);}
    } else {
      const faces=[];
      for (let r=1;r<meshRows.length;r++) {
        for (let c=1;c<meshCols.length;c++) {
          const points=[point(meshRows[r-1],meshCols[c-1]),point(meshRows[r-1],meshCols[c]),
            point(meshRows[r],meshCols[c]),point(meshRows[r],meshCols[c-1])];
          if (points.some(p=>!p)) continue;
          faces.push({points,depth:points.reduce((d,p)=>d+p.depth,0)/4,
            value:points.reduce((v,p)=>v+p.value/4,0)});
        }
      }
      faces.sort((a,b)=>a.depth-b.depth);
      for (const {points,value} of faces) polygon(points,heatColor(value,low,high),"#af9a7b");
    }
    ctx.fillStyle=muted;
    ctx.textAlign="center";
    ctx.fillText("Drag or use arrow keys to rotate",width/2,17);
    const labels=[[project(0.5,-0.5,0),axisName(axes.x,"X")],
      [project(-0.5,0.5,0),axisName(axes.y,"Y")],
      [project(-0.5,-0.5,0.72),map.value?.units || "Value"]];
    ctx.fillStyle=ink;
    for (const [position,label] of labels) {
      ctx.fillText(label,Math.min(width-35,Math.max(35,position.x)),Math.min(height-6,Math.max(30,position.y+13)),70);
    }
  }

  if (win.view==="3D") {
    canvas.tabIndex=0;
    canvas.classList.add("orbit-plot");
    const rotate=(dx,dy)=>{
      scene.yaw+=dx;
      scene.pitch=Math.max(0.12,Math.min(1.38,scene.pitch+dy));
      draw();
    };
    canvas.onpointerdown=event=>canvas.setPointerCapture(event.pointerId);
    canvas.onpointermove=event=>{
      if (canvas.hasPointerCapture(event.pointerId)) rotate(event.movementX*0.012,event.movementY*0.012);
    };
    canvas.onkeydown=event=>{
      const move={ArrowLeft:[-0.12,0],ArrowRight:[0.12,0],ArrowUp:[0,-0.12],ArrowDown:[0,0.12]}[event.key];
      if (move) {event.preventDefault();rotate(...move);}
    };
  }
  win.content.replaceChildren(canvas);
  win.plotRedraw=draw;
  if (typeof ResizeObserver !== "undefined") {
    win.plotObserver=new ResizeObserver(draw);
    win.plotObserver.observe(canvas);
  }
  draw();
}
