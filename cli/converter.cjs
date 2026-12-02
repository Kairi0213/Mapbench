"use strict";

const fs=require("node:fs");
const path=require("node:path");

function converter(executable) {
  const bundled=path.join(__dirname,"bin",process.platform+"-"+process.arch,process.platform==="win32" ? "xdfkit.exe" : "xdfkit");
  return executable || process.env.MAPBENCH_XDFKIT || (fs.existsSync(bundled) ? bundled : "xdfkit");
}

module.exports={converter};
