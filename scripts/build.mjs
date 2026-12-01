import { mkdirSync, readFileSync, writeFileSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

mkdirSync('dist/server',{recursive:true});
mkdirSync('dist/.openai',{recursive:true});
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
const assets = {};
const publicDirectory = join(process.cwd(),'public');
for (const entry of readdirSync(publicDirectory,{recursive:true,withFileTypes:true})) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath,entry.name);
  assets[file.slice(publicDirectory.length).replaceAll('\\','/')] = readFileSync(file).toString('base64');
}
const modules = ['auth.js','seed.js','api.js','site.js'].map(file => readFileSync(file,'utf8')
  .replace(/^import .*\r?\n/gm,'').replace(/^export /gm,''));
const handler = `
const assets = ${JSON.stringify(assets)};
export default {
  fetch(request,env) {
    return serve(request,env,path => Object.hasOwn(assets,path) ? Uint8Array.from(atob(assets[path]),letter => letter.charCodeAt(0)) : null);
  }
};`;
writeFileSync('dist/server/index.js',modules.join('\n') + handler);
console.log('Worker: dist/server/index.js');
