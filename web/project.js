"use strict";

// MBPROJ01, three little-endian lengths, UTF-8 metadata, stock image,
// optional working image, and a SHA-256 digest of the preceding bytes.
const projectMagic=new TextEncoder().encode("MBPROJ01");
const projectHeader=20, projectDigestSize=32;
const projectImageLimit=64*1024*1024, projectMetadataLimit=24*1024*1024;
const projectLimit=projectHeader+projectDigestSize+2*projectImageLimit+projectMetadataLimit;

function projectBytesEqual(a,b) {
  if (a.length!==b.length) return false;
  for (let i=0;i<a.length;i++) if (a[i]!==b[i]) return false;
  return true;
}
async function projectDigest(bytes) {
  if (!globalThis.crypto?.subtle) throw Error("This desktop runtime cannot verify project files.");
  return new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",bytes));
}
function validateProjectMetadata(metadata) {
  if (!metadata || metadata.format!=="mapbench-project-1" ||
      typeof metadata.binaryName!=="string" || typeof metadata.mapPackName!=="string" ||
      !Number.isInteger(metadata.binaryBase) || metadata.binaryBase<0 || metadata.binaryBase>0xffffffff ||
      !Array.isArray(metadata.objects) || !Array.isArray(metadata.categories) ||
      !metadata.objects.every(map=>map && typeof map==="object" && !Array.isArray(map) &&
        (!map.categories || Array.isArray(map.categories))) ||
      !metadata.categories.every(folder=>folder && Number.isInteger(folder.id) && typeof folder.name==="string") ||
      (metadata.fixedAxisOriginals!==undefined && !validProjectAxisOriginals(metadata.fixedAxisOriginals,metadata.objects.length))) {
    throw Error("The project contains invalid map definitions or metadata.");
  }
}
function validProjectAxisOriginals(records,mapCount) {
  return Array.isArray(records) && records.length<=mapCount && records.every(record=>
    Array.isArray(record) && record.length===2 && Number.isInteger(record[0]) &&
    record[0]>=0 && record[0]<mapCount && Array.isArray(record[1]) && record[1].length===2 &&
    record[1].every(axis=>axis===null || (Array.isArray(axis) && axis.every(value=>value===null || Number.isFinite(value)))));
}
async function encodeProject(metadata,original,working) {
  validateProjectMetadata(metadata);
  if (!original?.length || original.length!==working?.length || original.length>projectImageLimit ||
      metadata.binaryBase+original.length>0x100000000) {
    throw Error("Projects require a valid binary of up to 64 MiB within the selected Binary Base.");
  }
  const definitions=new TextEncoder().encode(JSON.stringify(metadata));
  if (definitions.length>projectMetadataLimit) throw Error("The map definitions are too large for a project file.");
  const workingLength=projectBytesEqual(original,working) ? 0 : working.length;
  const payloadLength=projectHeader+definitions.length+original.length+workingLength;
  const output=new Uint8Array(payloadLength+projectDigestSize);
  output.set(projectMagic,0);
  const header=new DataView(output.buffer);
  header.setUint32(8,definitions.length,true);
  header.setUint32(12,original.length,true);
  header.setUint32(16,workingLength,true);
  output.set(definitions,projectHeader);
  output.set(original,projectHeader+definitions.length);
  if (workingLength) output.set(working,projectHeader+definitions.length+original.length);
  output.set(await projectDigest(output.subarray(0,payloadLength)),payloadLength);
  return output;
}
async function decodeProject(bytes) {
  if (bytes.length<projectHeader+projectDigestSize || bytes.length>projectLimit ||
      !projectBytesEqual(bytes.subarray(0,projectMagic.length),projectMagic)) {
    throw Error("Choose a valid Mapbench .mbproject file.");
  }
  const header=new DataView(bytes.buffer,bytes.byteOffset,projectHeader);
  const metaLength=header.getUint32(8,true), stockLength=header.getUint32(12,true), editedLength=header.getUint32(16,true);
  const stockStart=projectHeader+metaLength, editedStart=stockStart+stockLength, payloadLength=editedStart+editedLength;
  if (!metaLength || metaLength>projectMetadataLimit || !stockLength || stockLength>projectImageLimit ||
      (editedLength && editedLength!==stockLength) || payloadLength+projectDigestSize!==bytes.length) {
    throw Error("The project file has invalid or incomplete sections.");
  }
  if (!projectBytesEqual(await projectDigest(bytes.subarray(0,payloadLength)),bytes.subarray(payloadLength))) {
    throw Error("The project checksum does not match. The file may be damaged.");
  }
  let metadata;
  try {
    metadata=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(projectHeader,stockStart)));
  } catch {throw Error("The project metadata could not be read.");}
  validateProjectMetadata(metadata);
  if (metadata.binaryBase+stockLength>0x100000000) throw Error("The project Binary Base is outside the address range.");
  const original=bytes.slice(stockStart,editedStart);
  const working=editedLength ? bytes.slice(editedStart,payloadLength) : original.slice();
  return {metadata,original,working};
}
