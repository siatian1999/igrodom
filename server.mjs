import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { serve, types } from './site.js';

const root = dirname(fileURLToPath(import.meta.url));
const data = join(root, 'data');
mkdirSync(data, {recursive:true});
const sqlite = new DatabaseSync(process.env.IGRODOM_DB || join(data,'igrodom.sqlite'));
sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (filename TEXT PRIMARY KEY)');
const migrations = join(root,'drizzle');
for (const filename of readdirSync(migrations).filter(file => file.endsWith('.sql')).sort()) {
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    if (!sqlite.prepare('SELECT filename FROM local_migrations WHERE filename=?').get(filename)) {
      sqlite.exec(readFileSync(join(migrations,filename),'utf8'));
      sqlite.prepare('INSERT INTO local_migrations VALUES (?)').run(filename);
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}
function statement(sql, values = []) {
  const prepared = sqlite.prepare(sql);
  return {
    bind: (...bound) => statement(sql,bound),
    first: () => prepared.get(...values) || null,
    all: () => ({results:prepared.all(...values)}),
    run: () => ({meta:{changes:Number(prepared.run(...values).changes)}}),
    forBatch: () => prepared.columns().length ? {results:prepared.all(...values)} : {meta:{changes:Number(prepared.run(...values).changes)}}
  };
}
const db = {
  prepare: statement,
  batch(statements) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = statements.map(item => item.forBatch());
      sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }
};
const adminExists = sqlite.prepare("SELECT 1 FROM users WHERE role='admin' LIMIT 1").get();
let setupCode = process.env.IGRODOM_SETUP_CODE;
if (!setupCode && !adminExists) {
  const setupFile = join(data,'setup-code.txt');
  if (!existsSync(setupFile)) writeFileSync(setupFile,randomBytes(18).toString('base64url'),{flag:'wx',mode:0o600});
  setupCode = readFileSync(setupFile,'utf8').trim();
}
const publicDir = join(root,'public');
const assetPaths = new Set(readdirSync(publicDir,{recursive:true,withFileTypes:true}).filter(item => item.isFile())
  .map(item => join(item.parentPath,item.name).slice(publicDir.length).replaceAll('\\','/'))
  .filter(path => Object.keys(types).some(extension => path.endsWith(extension))));
const port = Number(process.env.IGRODOM_PORT || 3000);
const address = '127.0.0.1';
const server = createServer(async (req,res) => {
  try {
    if (!req.url?.startsWith('/') || req.url.startsWith('//')) { res.writeHead(400).end(); return; }
    if (Number(req.headers['content-length'] || 0) > 25000) { res.writeHead(413).end(); return; }
    const request = new Request('http://' + address + ':' + server.address().port + req.url, {
      method:req.method, headers:req.headers,
      ...(!['GET','HEAD'].includes(req.method) ? {body:Readable.toWeb(req),duplex:'half'} : {})
    });
    const response = await serve(request,{DB:db,ADMIN_SETUP_CODE:setupCode},path =>
      assetPaths.has(path) ? readFileSync(join(publicDir,path.slice(1))) : null);
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch (error) {
    console.error(error);
    res.writeHead(500,{'content-type':'text/plain; charset=utf-8'}).end('Ошибка сервера.');
  }
});
server.listen(port,address,() => {
  const url = 'http://' + address + ':' + server.address().port;
  console.log('Игродом открыт: ' + url);
  if (!adminExists) {
    console.log('Создать первого администратора: ' + url + '/setup');
    if (!process.env.IGRODOM_SETUP_CODE) console.log('Код настройки: ' + setupCode);
  }
});
