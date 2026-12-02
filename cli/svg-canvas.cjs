"use strict";

const escape=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[char]);

// The desktop 2D and 3D renderers use a small drawing subset. Record it as SVG.
function installCanvas(window) {
  const renders=new WeakMap();
  window.HTMLCanvasElement.prototype.getContext=function (type) {
    if (type!=="2d") return null;
    const canvas=this, shapes=[];
    let path=[];
    const drawing={
      fillStyle:"#111",strokeStyle:"#444",lineWidth:1,font:"11px monospace",textAlign:"left",
      beginPath(){path=[];},
      moveTo(x,y){path.push(`M${x} ${y}`);},
      lineTo(x,y){path.push(`L${x} ${y}`);},
      closePath(){path.push("Z");},
      scale(){},
      fill(){shapes.push(`<path d="${path.join(" ")}" fill="${escape(this.fillStyle || "#e0e0e0")}"/>`);},
      stroke(){shapes.push(`<path d="${path.join(" ")}" fill="none" stroke="${escape(this.strokeStyle || "#777")}" stroke-width="${this.lineWidth}"/>`);},
      fillRect(x,y,width,height){
        shapes.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${escape(this.fillStyle || "#222")}"/>`);
      },
      fillText(text,x,y){
        const anchor=this.textAlign==="center" ? "middle" : this.textAlign==="right" ? "end" : "start";
        shapes.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="monospace" font-size="11" fill="${escape(this.fillStyle || "#ddd")}">${escape(text)}</text>`);
      },
      measureText(text){return {width:String(text).length*6.6};}
    };
    renders.set(canvas,()=>`<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}"><rect width="100%" height="100%" fill="#14171d"/>${shapes.join("")}</svg>\n`);
    return drawing;
  };
  return canvas=>renders.get(canvas)?.();
}

module.exports={installCanvas};
