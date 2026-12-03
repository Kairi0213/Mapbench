"use strict";

const fs=require("node:fs/promises");
const {constants}=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {brands}=require("../brands.cjs");
const {writeIndex}=require("../../cli/io.cjs");

const escapeValue=value=>value.replaceAll("\\","\\\\").replaceAll("\n","\\n").replaceAll("\r","\\r").replaceAll("\t","\\t");
const escapeCommand=value=>escapeValue('"'+value.replaceAll("%","%%").replace(/[\\`"$]/g,"\\$&")+'"');

async function install(packagePath) {
  const root=await fs.realpath(packagePath);
  const local=process.env.XDG_DATA_HOME;
  const data=local && path.isAbsolute(local) ? local : path.join(os.homedir(),".local","share");
  const directory=path.join(data,"applications");
  const launcher=process.env.MAPBENCH_LAUNCHER;
  const edition=process.env.MAPBENCH_EDITION;
  if (!launcher || !path.isAbsolute(launcher) || !Object.hasOwn(brands,edition)) {
    throw Error("Run the downloaded executable with --install-desktop-shortcuts.");
  }
  await fs.access(launcher,constants.X_OK);
  const entries=[];
  const selected=edition==="suite" ? Object.entries(brands) : [[edition,brands[edition]]];
  for (const [kind,brand] of selected) {
    const icon=path.join(root,"resources","app","icons",kind+".png");
    await fs.access(icon,constants.R_OK);
    entries.push([path.join(directory,brand.id+".desktop"),[
      "[Desktop Entry]", "Type=Application", "Name="+brand.title, "Exec="+escapeCommand(launcher)+(edition==="suite" ? " --launch="+kind : ""),
      "Icon="+escapeValue(icon), "StartupWMClass="+brand.id, "Terminal=false", ""
    ].join("\n")]);
  }
  await fs.mkdir(directory,{recursive:true});
  for (const [file,contents] of entries) await writeIndex(file,contents);
  console.log("Installed "+entries.length+" app shortcut(s) in "+directory);
}

install(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1;});
