/* Command Centre — offline shell. The Command Centre lives at studio.html; index.html (the website's front door) is
   kept too, because a home-screen icon made before Nov 2026 still opens index.html, which forwards to studio.html.
   Registered per page (scope studio.html / index.html), so the hub's push worker is untouched.
   · the page itself: network first (updates arrive the moment you're online), cached copy when offline or slow
   · React + fonts: cached after first use
   Everything else (inbox, Calendly, Drive…) is left alone. Bump V to drop old caches.
   v3 (Nov 29, 2026):
   · "slow" is now 15 s, not 4.5 s. The page is about 780 KB; on a slow moment the cached (older) copy was being served
     although the network was there, and a Command Centre on older code can save an older picture over newer work.
   · sweep: Command Centre windows are asked which version they run; a window that does not answer (older code) or answers
     with a lower version is reloaded, unless it says it is busy uploading. Runs when this worker takes over and whenever a
     page asks for it ({t:'rem-sweep'}). */
const V = 'cc-shell-v3';
const SHELL = [
  'studio.html',
  'index.html',
  'https://cdnjs.cloudflare.com/ajax/libs/react/18.2.0/umd/react.production.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.2.0/umd/react-dom.production.min.js'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, {cache: 'reload'})).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.indexOf('cc-shell-') === 0 && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()).then(() => sweep(7000)).catch(() => null));
});
const pongs = {};
function vcmp(a, b){
  const n = v => String(v || '').split(/[^0-9]+/).filter(Boolean).map(Number), x = n(a), y = n(b);
  for(let i = 0; i < Math.max(x.length, y.length); i++){ if((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1; }
  return 0;
}
let sweeping = false;
async function sweep(wait){
  if(sweeping) return; sweeping = true;
  try{
    const cs = (await self.clients.matchAll({type: 'window', includeUncontrolled: true})).filter(c => {
      try{ const p = new URL(c.url).pathname; return /\/studio\.html$/.test(p) && !/\/(beta|prev)\//.test(p); }catch(err){ return false; }
    });
    cs.forEach(c => { delete pongs[c.id]; try{ c.postMessage({t: 'rem-ping'}); }catch(err){} });
    await new Promise(r => setTimeout(r, wait || 3000));
    let top = '';
    cs.forEach(c => { const p = pongs[c.id]; if(p && vcmp(p.v, top) > 0) top = p.v; });
    for(const c of cs){
      const p = pongs[c.id];
      if(p && (p.busy || vcmp(p.v, top) >= 0)) continue;
      try{ await c.navigate(c.url); }catch(err){}
    }
  }catch(err){}
  sweeping = false;
}
self.addEventListener('message', e => {
  const m = e.data || {};
  if(m.t === 'rem-pong' && e.source && e.source.id) pongs[e.source.id] = m;
  if(m.t === 'rem-sweep') e.waitUntil(sweep(3000));
});
async function pageFirst(req, key){
  const c = await caches.open(V);
  try{
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
    const res = await fetch(req, {signal: ctl.signal}); clearTimeout(t);
    if(res && res.ok) c.put(key, res.clone());
    return res;
  }catch(err){
    const hit = await c.match(key);
    if(hit) return hit;
    throw err;
  }
}
async function cacheFirst(req){
  const c = await caches.open(V);
  const hit = await c.match(req);
  if(hit) return hit;
  const res = await fetch(req);
  if(res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
  return res;
}
self.addEventListener('fetch', e => {
  const req = e.request; if(req.method !== 'GET') return;
  let u; try{ u = new URL(req.url); }catch(err){ return; }
  if(u.origin === self.location.origin){
    const m = u.pathname.match(/\/(index|studio)\.html$/);
    if(m && !/\/(beta|prev)\//.test(u.pathname)) e.respondWith(pageFirst(req, m[1] + '.html'));
    return;
  }
  if(/(^|\.)cdnjs\.cloudflare\.com$|(^|\.)fonts\.googleapis\.com$|(^|\.)fonts\.gstatic\.com$/.test(u.hostname)) e.respondWith(cacheFirst(req));
});
