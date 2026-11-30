"use strict";

const rrChildren=(node,tag)=>Array.from(node?.children || []).filter(child=>child.localName.toLowerCase()===tag);
const rrText=(node,tag)=>rrChildren(node,tag)[0]?.textContent.trim() || "";

function rrConversion(expression) {
  const compact=expression.replace(/\s+/g,"").toLowerCase();
  const tokens=compact.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[x()+*/-]/g) || [];
  if (tokens.join("")!==compact || !tokens.length || tokens.length>128) throw Error("Unsupported scaling formula.");
  let pos=0;
  function operand() {
    const token=tokens[pos++];
    if (token==="x") return [1,0];
    if (token==="+" || token==="-") {
      const [a,b]=operand();
      return token==="-" ? [-a,-b] : [a,b];
    }
    if (token==="(") {
      const value=sum();
      if (tokens[pos++]!==")") throw Error("Unbalanced scaling formula.");
      return value;
    }
    if (!token || !Number.isFinite(Number(token))) throw Error("Unsupported scaling formula.");
    return [0,Number(token)];
  }
  function product() {
    let [a,b]=operand();
    while (tokens[pos]==="*" || tokens[pos]==="/") {
      const op=tokens[pos++];
      const [c,d]=operand();
      if ((op==="*" && a && c) || (op==="/" && (c || !d))) throw Error("Nonlinear scaling formula.");
      [a,b]=op==="*" ? [a*d+b*c,b*d] : [a/d,b/d];
    }
    return [a,b];
  }
  function sum() {
    let [a,b]=product();
    while (tokens[pos]==="+" || tokens[pos]==="-") {
      const sign=tokens[pos++]==="+" ? 1 : -1;
      const [c,d]=product();
      a+=sign*c;
      b+=sign*d;
    }
    return [a,b];
  }
  const [factor,offset]=sum();
  if (pos!==tokens.length || !Number.isFinite(factor) || !Number.isFinite(offset)) throw Error("Unsupported scaling formula.");
  return {factor,offset};
}
function rrAddress(value) {
  return address("0x"+String(value || "").trim().replace(/^0x/i,""));
}
function rrIdentity(rom) {
  const node=rrChildren(rom,"romid")[0];
  const id=rrText(node,"internalidstring");
  const start=rrAddress(rrText(node,"internalidaddress"));
  const size=Number(rrText(node,"filesize"));
  const hexID=/^0x(?:[0-9a-f]{2})+$/i.test(id);
  const bytes=hexID ? id.slice(2).match(/../g).map(value=>parseInt(value,16)) :
    Array.from(new TextEncoder().encode(id));
  if (id && !Number.isSafeInteger(start)) throw Error("The RomRaider definition has an invalid ROM ID address.");
  return {size,bytes,start,id:rrText(node,"xmlid")};
}
function matchesRomRaider(identity,rom) {
  return (!identity.size || identity.size===rom.length) &&
    (!identity.bytes.length || (identity.start>=0 && identity.start+identity.bytes.length<=rom.length &&
      identity.bytes.every((byte,index)=>rom[identity.start+index]===byte)));
}
function readRomRaider(text,bytes) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("RomRaider XML must be self-contained without DTD or entity declarations.");
  const doc=new DOMParser().parseFromString(text,"application/xml");
  if (doc.querySelector("parsererror")) throw Error("The RomRaider XML could not be parsed.");
  const root=doc.documentElement;
  const roms=root.localName.toLowerCase()==="rom" ? [root] : rrChildren(root,"rom");
  if (!roms.length) throw Error("No RomRaider ROM definitions found.");
  const ids=roms.map(rrIdentity);
  let index;
  if (bytes) {
    const matching=ids.flatMap((id,i)=>id.bytes.length && matchesRomRaider(id,bytes) ? [i] : []);
    if (matching.length===1) index=matching[0];
    else if (!matching.length && roms.length===1 && !ids[0].bytes.length && matchesRomRaider(ids[0],bytes)) index=0;
    else throw Error(matching.length ? "More than one RomRaider definition matches the binary." :
      "The loaded binary does not match a ROM ID and size in this XML.");
  } else {
    if (roms.length!==1) throw Error("Open the matching binary first to select a ROM from this XML.");
    index=0;
  }
  const identity=ids[index], chain=[], seen=new Set();
  for (let i=index;i!==-1;) {
    if (seen.has(i)) throw Error("The RomRaider definition has a circular base reference.");
    seen.add(i);
    chain.unshift(roms[i]);
    const parent=roms[i].getAttribute("base") || rrText(roms[i],"base");
    i=parent ? ids.findIndex(id=>id.id===parent) : -1;
    if (parent && i===-1) throw Error("The RomRaider base definition is missing from this XML: "+parent);
  }

  const definitions=new Map();
  for (const rom of chain) {
    for (const table of rrChildren(rom,"table")) {
      const name=table.getAttribute("name");
      if (!name) continue;
      const versions=definitions.get(name) || [];
      versions.unshift(table);
      definitions.set(name,versions);
    }
  }
  function attr(nodes,key,fallback="") {
    return nodes.map(node=>node.getAttribute(key)).find(value=>value!==null && value!=="") ?? fallback;
  }
  const attrScale=(nodes)=>nodes.flatMap(node=>rrChildren(node,"scaling"));
  function encoding(nodes,inherited) {
    const type=attr(nodes,"storagetype").toLowerCase();
    const part=/^(u?int)(8|16|32)$/.exec(type);
    if (type && !part && type!=="float" && type!=="float32") throw Error("Unsupported storage type "+type+".");
    const endian=attr(nodes,"endian",inherited?.endian || "big").toLowerCase();
    if (endian!=="big" && endian!=="little") throw Error("Unsupported byte order.");
    return {bits:part ? Number(part[2]) : type ? 32 : inherited?.bits || 8,endian,
      ...(part?.[1]==="int" || (!type && inherited?.signed) ? {signed:true} : {}),
      ...(type.startsWith("float") || (!type && inherited?.float) ? {float:true} : {})};
  }
  function value(nodes) {
    const scales=attrScale(nodes);
    const own=nodes.find(node=>rrChildren(node,"scaling").length);
    const choices=own ? rrChildren(own,"scaling") : scales;
    if (!choices.length && attr(nodes,"scalingbase")) throw Error("External scaling reference.");
    const selected=choices.find(node=>node.getAttribute("category")==="Default") || choices[0];
    const expression=selected?.getAttribute("expression") || "x";
    const format=selected?.getAttribute("format") || "0";
    const precision=Math.min(12,format.split(".")[1]?.match(/[0#]+/)?.[0].length || 0);
    return {units:selected?.getAttribute("units") || "",precision,conversion:rrConversion(expression)};
  }
  function dimensions(nodes,key,fallback) {
    return Number(attr(nodes,key,String(fallback)));
  }
  function axis(versions,key,count,parentCodec,flip) {
    if (!versions.length) return undefined;
    const info=value(versions);
    info.description=attr(versions,"name");
    const reverse=flip !== (attr(versions,"flipx",attr(versions,"flipy"))==="true");
    const fixed=versions.map(node=>rrChildren(node,"data")).find(items=>items.length);
    if (fixed || attr(versions,"type").toLowerCase().startsWith("static")) {
      const values=(fixed || []).map(node=>Number(node.textContent.trim()));
      if (values.length!==count || !values.every(Number.isFinite)) throw Error("Invalid fixed "+key+" axis.");
      if (reverse) values.reverse();
      return {source:"editable",values,value:info};
    }
    const start=rrAddress(attr(versions,"storageaddress"));
    if (!Number.isSafeInteger(start) || start<0 || start>0xffffffff) throw Error("Invalid "+key+" axis address.");
    const data=encoding(versions,parentCodec);
    if (start+count*data.bits/8>0x100000000 || (identity.size && start+count*data.bits/8>identity.size)) {
      throw Error(key.toUpperCase()+" axis exceeds the declared binary size.");
    }
    return {source:"image",stored:reverse ? "backwards" : "absolute",address:"0x"+hex(start),data,value:info};
  }
  const categories=new Map(), objects=[], warnings=[];
  for (const [name,nodes] of definitions) {
    try {
      const start=rrAddress(attr(nodes,"storageaddress"));
      if (!Number.isSafeInteger(start) || start<0 || start>0xffffffff) throw Error("Missing or invalid table address.");
      const type=attr(nodes,"type").toUpperCase();
      if (!["1D","2D","3D"].includes(type) || Number(attr(nodes,"skipcells","0"))) throw Error("Unsupported table layout.");
      const axisNodes=key=>nodes.flatMap(node=>rrChildren(node,"table").filter(axis=>
        (axis.getAttribute("type") || "").toLowerCase().endsWith(key+" axis")));
      let xNodes=axisNodes("x"), yNodes=axisNodes("y");
      if (type==="2D" && !xNodes.length && yNodes.length) {xNodes=yNodes;yNodes=[];}
      const rows=type==="3D" ? dimensions(nodes,"sizey",dimensions(yNodes,"sizey",1)) : 1;
      const cols=dimensions(nodes,"sizex",dimensions(xNodes,"sizex",dimensions(nodes,"sizey",dimensions(xNodes,"sizey",1))));
      if (!Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) || cols<1 || rows<1 || cols>1024 || cols*rows>50000) {
        throw Error("Invalid table dimensions.");
      }
      const data=encoding(nodes,{endian:rrChildren(chain.at(-1),"romid")[0]?.querySelector("memmodel")?.getAttribute("endian") || "big"});
      if (start+rows*cols*data.bits/8>0x100000000 || (identity.size && start+rows*cols*data.bits/8>identity.size)) {
        throw Error("Table exceeds the declared binary size.");
      }
      const inverse=type==="3D" && attr(nodes,"swapxy")==="true";
      const flipX=attr(nodes,"flipx")==="true", flipY=attr(nodes,"flipy")==="true";
      const x=axis(xNodes,"x",cols,data,inverse || type!=="3D" ? flipX || (type!=="3D" && flipY) : flipY);
      const y=axis(yNodes,"y",rows,data,inverse ? flipY : flipX);
      const scaling=value(nodes);
      const category=attr(nodes,"category","Maps");
      if (!categories.has(category)) categories.set(category,categories.size+2);
      objects.push({id:"",description:name,comment:nodes.map(node=>rrText(node,"description")).find(Boolean) || "",
        address:"0x"+hex(start),rows,cols,inverse,axisOrder:"display",shape:type==="3D" ? "2d" : cols>1 ? "1d" : "value",
        categories:[categories.get(category)],data,value:scaling,x,y});
    } catch (error) {warnings.push(name+": "+error.message);}
  }
  if (!objects.length) throw Error("No supported RomRaider tables could be imported. "+(warnings[0] || ""));
  return {objects,categories:Array.from(categories,([name,id])=>({id,name})),binaryBase:"0x0",identity,warnings};
}
