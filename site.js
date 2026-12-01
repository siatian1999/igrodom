import { api } from './api.js';

export const types = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.webp':'image/webp', '.svg':'image/svg+xml'
};
export const pages = new Set(['/','/admin','/account','/setup']);
const securityHeaders = {
  'x-content-type-options':'nosniff',
  'referrer-policy':'same-origin',
  'content-security-policy':"default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'"
};

export async function serve(request, env, getAsset) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/')) return api(request, env);
  if (!['GET','HEAD'].includes(request.method)) return new Response('Метод недоступен.',{status:405,headers:{allow:'GET, HEAD'}});
  const path = pages.has(pathname) ? '/index.html' : pathname;
  const asset = getAsset(path);
  if (asset == null) return new Response('Страница не найдена.',{status:404,headers:{'content-type':'text/plain; charset=utf-8'}});
  return new Response(request.method === 'HEAD' ? null : asset, {headers:{
    ...securityHeaders,
    'content-type':types[path.slice(path.lastIndexOf('.'))],
    'cache-control':path.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache'
  }});
}
