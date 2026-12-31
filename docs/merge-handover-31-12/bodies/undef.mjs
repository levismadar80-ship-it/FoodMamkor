// names used but never defined or imported; run from a frontend/ with the list of files as args
import {createRequire} from "node:module";import fs from "node:fs";
const r=createRequire(process.cwd()+"/x.js");const {Linter}=r("eslint");const react=r("eslint-plugin-react");const globals=r("globals");const babel=null;
let ts;try{ts=r("@typescript-eslint/parser")}catch{}
const l=new Linter();let n=0;
for(const f of fs.readFileSync(process.argv[2],"utf8").trim().split("\n")){const isTs=/tsx?$/.test(f);if(isTs&&!ts)continue;
const m=l.verify(fs.readFileSync(f,"utf8"),[{files:["**/*.{js,jsx,ts,tsx,mjs}"],linterOptions:{reportUnusedDisableDirectives:false},plugins:{react},languageOptions:{parser:ts,parserOptions:{ecmaFeatures:{jsx:true}},globals:{...globals.browser,...globals.node,...globals.vitest,...globals.serviceworker,React:true}},rules:{...(isTs?{}:{"no-undef":2,"no-dupe-keys":2}),"react/jsx-no-undef":[2,{allowGlobals:true}]}}],{filename:f});
for(const x of m)if(!/Definition for rule/.test(x.message)){console.log(f,x.line,x.message);n++}}
console.log("bad",n);
