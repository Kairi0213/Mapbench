#!/usr/bin/env node
"use strict";

const path=require("node:path");
const fs=require("node:fs");
const {spawnSync}=require("node:child_process");

const platforms={darwin:"darwin",linux:"linux",win32:"windows"};
const architectures={x64:"amd64",arm64:"arm64"};
const [platform=process.platform,arch=process.arch]=process.argv.slice(2);
if (!Object.hasOwn(platforms,platform) || !Object.hasOwn(architectures,arch)) {
  console.error("Usage: node cli/build-converter.cjs [darwin|linux|win32] [x64|arm64]");
  process.exitCode=2;
} else {
  const output=path.join(process.env.MAPBENCH_CONVERTER_DIR || path.join(__dirname,"bin"),platform+"-"+arch);
  fs.mkdirSync(output,{recursive:true});
  const result=spawnSync(process.env.GO_BIN || "go",["build","-trimpath","-ldflags","-s -w",
    "-o",path.resolve(output,platform==="win32" ? "xdfkit.exe" : "xdfkit"),"./cmd/xdfkit"],{
    cwd:path.join(__dirname,"../vendor/xdfkit"),
    env:{...process.env,GOOS:platforms[platform],GOARCH:architectures[arch],CGO_ENABLED:"0"},stdio:"inherit"
  });
  if (result.error) console.error(result.error.message);
  process.exitCode=result.status ?? 1;
}
