"use strict";

const fs=require("node:fs/promises");
const {constants}=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");

async function readFile(file,limit) {
  const stat=await fs.stat(file);
  if (!stat.isFile() || stat.size>limit) throw Error("Input is not a regular file or exceeds its size limit: "+file);
  const bytes=await fs.readFile(file);
  if (bytes.length>limit) throw Error("Input exceeds its size limit: "+file);
  return bytes;
}

async function writeNew(destination,data) {
  const output=path.resolve(destination);
  const temporary=path.join(path.dirname(output),".mapbench-"+randomUUID());
  try {
    await fs.writeFile(temporary,data,{flag:"wx",mode:0o600});
    try { await fs.link(temporary,output); }
    catch (error) {
      // FAT/exFAT and some mounted filesystems do not support hard links.
      if (!["EPERM","ENOTSUP","EOPNOTSUPP","ENOSYS"].includes(error.code)) throw error;
      await fs.copyFile(temporary,output,constants.COPYFILE_EXCL);
    }
    return {path:output,bytes:data.length};
  } finally { await fs.unlink(temporary).catch(()=>{}); }
}

async function writeIndex(destination,data) {
  const temporary=path.join(path.dirname(destination),".index-"+randomUUID());
  try {
    await fs.writeFile(temporary,data,{flag:"wx",mode:0o600});
    await fs.rename(temporary,destination);
  } finally { await fs.unlink(temporary).catch(()=>{}); }
}

module.exports={readFile,writeNew,writeIndex};
