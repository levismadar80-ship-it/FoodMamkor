import fs from "node:fs";import {execSync} from "node:child_process";
const J=f=>JSON.parse(fs.readFileSync("lib/"+f));const A=J("server-constants.json"),B=J("server-form-constants.json");
for(const f of execSync("grep -rlE 'server-(form-)?constants.json' app components lib hooks e2e __tests__").toString().trim().split("\n")){const s=fs.readFileSync(f,"utf8");
for(const m of s.matchAll(/import (\w+)[^\n]*server-(form-)?constants\.json/g)){const o=m[2]?B:A;
for(const u of s.matchAll(new RegExp("\\b"+m[1]+"((?:\\.\\w+)+)","g"))){let v=o,p=[];for(const k of u[1].slice(1).split(".")){p.push(k);if(typeof v!=="object"||Array.isArray(v)||v===null)break;v=v[k];if(v===undefined){let w=(m[2]?A:B),ok=true;for(const q of p){w=w?.[q]}console.log(f,m[0].slice(0,60),p.join("."),w===undefined?"NOWHERE":"in the other file");break}}}}}
