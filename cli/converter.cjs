"use strict";

const fs=require("node:fs");
const path=require("node:path");
const exec=require("node:util").promisify(require("node:child_process").execFile);
const {readFile}=require("./io.cjs");
const {projectMetadataLimit}=require("../web/project.js");

function converter(executable) {
  const bundled=path.join(__dirname,"bin",process.platform+"-"+process.arch,process.platform==="win32" ? "xdfkit.exe" : "xdfkit");
  return executable || process.env.MAPBENCH_XDFKIT || (fs.existsSync(bundled) ? bundled : "xdfkit");
}

async function packJSON(file,xdfkit) {
  if (/\.json$/i.test(file)) {
    return JSON.parse(await readFile(file,projectMetadataLimit));
  }
  const {stdout}=await exec(converter(xdfkit),["-f","json",path.resolve(file)],{maxBuffer:projectMetadataLimit,windowsHide:true});
  return JSON.parse(stdout);
}

function decodeXML(bytes) {
  const encoding=bytes[0]===0xff && bytes[1]===0xfe ? "utf-16le" :
    bytes[0]===0xfe && bytes[1]===0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(encoding,{fatal:true}).decode(bytes);
}

module.exports={converter,packJSON,decodeXML};
