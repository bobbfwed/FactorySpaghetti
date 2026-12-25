import {chromium} from 'playwright-core'; import {readFileSync} from 'node:fs';
const [out,cols,...files]=process.argv.slice(2); const b=await chromium.launch({channel:'chrome'}); const p=await b.newPage({viewport:{width:1800,height:100}});
await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px;background:#000;color:#fff;font:14px sans-serif">${files.map(f=>`<div><img style="width:100%;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}">${f.split('/').pop()}</div>`).join('')}`);
await p.screenshot({path:out,fullPage:true}); await b.close();
