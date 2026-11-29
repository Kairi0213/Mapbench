"use strict";

const patchMagic=new TextEncoder().encode("MBPATCH1");
const namedPatchMagic=new TextEncoder().encode("MBPATCH2");
const digestSize=32;
const patchHeaderSize=52;
const patchSoftwarePattern=/^[A-Za-z0-9][A-Za-z0-9._ -]{0,62}[A-Za-z0-9]$/;
const patchLimit=128*1024*1024;
const patchRecordLimit=250000;

function findSoftwareNumbers(bytes) {
  const text=new TextDecoder("latin1").decode(bytes);
  const found=new Set();
  for (const match of text.matchAll(/\b(?:1037\d{6}|0087\d{3}[A-Z]\d{3}[A-Z][0-9A-Z]{4})\b/g)) found.add(match[0]);
  for (const match of text.matchAll(/\b(?:SW(?:[ \t]*(?:NO\.?|NUMBER|#))?|SOFTWARE[ \t]*(?:NO\.?|NUMBER))[ \t]*[:=#][ \t]*([A-Z0-9][A-Z0-9_.-]{3,30}[A-Z0-9])\b/gi)) {
    found.add(match[1]);
  }
  return [...found];
}

function bytesEqual(left,right) {
  return left.length===right.length && left.every((value,index)=>value===right[index]);
}
async function patchDigest(bytes) {
  if (!globalThis.crypto?.subtle) throw Error("This macOS WebKit session cannot verify patch fingerprints.");
  return new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes));
}
function softwareAt(bytes,id,offset) {
  if (offset<0 || offset+id.length>bytes.length) return false;
  function token(byte) {
    return (byte>=48 && byte<=57) || (byte>=65 && byte<=90) || (byte>=97 && byte<=122);
  }
  return !token(bytes[offset-1]) && !token(bytes[offset+id.length]) &&
    bytesEqual(bytes.subarray(offset,offset+id.length),id);
}
async function buildPatch(before,after,software,name="") {
  if (!patchSoftwarePattern.test(software)) throw Error("Enter the exact SW number using letters, digits, spaces, dots, dashes or underscores.");
  if (!before.length || before.length!==after.length || before.length>patchLimit) {
    throw Error("Patch source and result must have the same nonzero file size (up to 128 MiB).");
  }
  const id=new TextEncoder().encode(software);
  if (name.length>100 || /[\u0000-\u001f\u007f]/.test(name)) throw Error("Enter a patch name of up to 100 characters.");
  const nameBytes=new TextEncoder().encode(name);
  const headerSize=patchHeaderSize+(nameBytes.length ? 2 : 0);
  const anchors=[];
  let embedded=false;
  for (let offset=0; offset+id.length<=before.length; offset++) {
    if (before[offset]!==id[0] || !softwareAt(before,id,offset)) continue;
    embedded=true;
    if (!softwareAt(after,id,offset)) throw Error("The changes would alter the embedded SW number.");
    if (anchors.length<32) anchors.push(offset);
  }

  const ranges=[];
  let size=headerSize+id.length+nameBytes.length+anchors.length*4+digestSize, changed=0;
  for (let offset=0; offset<before.length;) {
    if (before[offset]===after[offset]) {offset++;continue;}
    const start=offset;
    do {offset++;} while (offset<before.length && before[offset]!==after[offset]);
    const length=offset-start;
    ranges.push({start,length});
    changed+=length;
    size+=8+length*2;
    if (ranges.length>patchRecordLimit || size>patchLimit) {
      throw Error("There are too many changes to store in one patch.");
    }
  }
  if (!ranges.length) throw Error("The two binary versions are identical.");
  const output=new Uint8Array(size);
  output.set(nameBytes.length ? namedPatchMagic : patchMagic);
  const view=new DataView(output.buffer);
  view.setUint32(8,before.length,true);
  view.setUint32(12,ranges.length,true);
  view.setUint16(16,id.length,true);
  view.setUint16(18,anchors.length,true);
  if (nameBytes.length) view.setUint16(patchHeaderSize,nameBytes.length,true);
  const fingerprint=await patchDigest(before);
  output.set(fingerprint,20);
  let cursor=headerSize;
  output.set(id,cursor);
  cursor+=id.length;
  output.set(nameBytes,cursor);
  cursor+=nameBytes.length;
  for (const offset of anchors) {view.setUint32(cursor,offset,true);cursor+=4;}
  for (const {start,length} of ranges) {
    view.setUint32(cursor,start,true);
    view.setUint32(cursor+4,length,true);
    cursor+=8;
    output.set(before.subarray(start,start+length),cursor);
    output.set(after.subarray(start,start+length),cursor+length);
    cursor+=length*2;
  }
  output.set(await patchDigest(output.subarray(0,cursor)),cursor);
  return {bytes:output,software,name,embedded,changed,records:ranges.length};
}

async function parsePatch(bytes) {
  const magic=bytes.subarray(0,patchMagic.length);
  const named=bytesEqual(magic,namedPatchMagic);
  const headerSize=patchHeaderSize+(named ? 2 : 0);
  if (bytes.length<headerSize+digestSize || bytes.length>patchLimit ||
      (!named && !bytesEqual(magic,patchMagic))) {
    throw Error("Choose a valid Mapbench .mbpatch file.");
  }
  const limit=bytes.length-digestSize, view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (!bytesEqual(await patchDigest(bytes.subarray(0,limit)),bytes.subarray(limit))) {
    throw Error("The patch checksum does not match. The file may be damaged.");
  }
  const sourceSize=view.getUint32(8,true), count=view.getUint32(12,true);
  const idLength=view.getUint16(16,true), anchorCount=view.getUint16(18,true);
  const nameLength=named ? view.getUint16(patchHeaderSize,true) : 0;
  let cursor=headerSize;
  if (!sourceSize || sourceSize>patchLimit || !count || count>patchRecordLimit ||
      idLength<2 || idLength>64 || anchorCount>32 || nameLength>400 || (named && !nameLength) ||
      cursor+idLength+nameLength+anchorCount*4>limit) {
    throw Error("The patch header is invalid.");
  }
  const id=bytes.subarray(cursor,cursor+idLength);
  const software=new TextDecoder().decode(id);
  if (!patchSoftwarePattern.test(software)) throw Error("The patch contains an invalid SW number.");
  cursor+=idLength;
  const name=new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(cursor,cursor+nameLength));
  if (name.length>100 || /[\u0000-\u001f\u007f]/.test(name)) throw Error("The patch name is invalid.");
  cursor+=nameLength;
  const anchors=[];
  for (let i=0;i<anchorCount;i++) {
    const offset=view.getUint32(cursor,true);
    if (offset+idLength>sourceSize || (i && offset<=anchors[i-1])) throw Error("The patch contains invalid SW number offsets.");
    anchors.push(offset);
    cursor+=4;
  }
  const ranges=[];
  let previousEnd=0, changed=0;
  for (let i=0;i<count;i++) {
    if (cursor+8>limit) throw Error("The patch is missing change records.");
    const start=view.getUint32(cursor,true), length=view.getUint32(cursor+4,true);
    cursor+=8;
    if (!length || start<previousEnd || start+length>sourceSize || cursor+2*length>limit) {
      throw Error("The patch contains an invalid byte range.");
    }
    const before=bytes.subarray(cursor,cursor+length);
    const after=bytes.subarray(cursor+length,cursor+2*length);
    for (const offset of anchors) {
      const overlapStart=Math.max(start,offset), overlapEnd=Math.min(start+length,offset+idLength);
      for (let position=overlapStart;position<overlapEnd;position++) {
        if (after[position-start]!==id[position-offset]) throw Error("The patch would change its own SW number.");
      }
    }
    if (bytesEqual(before,after)) throw Error("The patch contains an empty change.");
    ranges.push({start,before,after});
    previousEnd=start+length;
    changed+=length;
    cursor+=2*length;
  }
  if (cursor!==limit) throw Error("The patch has unexpected trailing data.");
  return {software,name,id,anchors,fingerprint:bytes.subarray(20,52),sourceSize,ranges,changed};
}

async function verifyPatch(patch,target,original=target) {
  if (target.length!==patch.sourceSize) throw Error("The binary size differs from the patch source.");
  if (patch.anchors.length) {
    if (!patch.anchors.every(offset=>softwareAt(target,patch.id,offset))) {
      throw Error("SW number mismatch. This patch requires "+patch.software+".");
    }
  } else if (!bytesEqual(await patchDigest(original),patch.fingerprint)) {
    throw Error("The SW number could not be verified in this file. This patch requires the exact source binary.");
  }
  for (const {start,before} of patch.ranges) {
    if (!bytesEqual(target.subarray(start,start+before.length),before)) {
      throw Error("Source bytes differ at file offset 0x"+start.toString(16).toUpperCase()+".");
    }
  }
}
