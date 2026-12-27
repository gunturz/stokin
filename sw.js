const CACHE = 'stokin-pwa-v3.8';
const files = ['./','./index.html','./config.js','./style.css','./app.js','./manifest.webmanifest',
 ...['icon-192.png','icon-512.png','icon-maskable-192.png','icon-maskable-512.png','icon-apple-180.png','icon.svg','shop.svg'].map(f=>'./icons/'+f)];
self.addEventListener('install', e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(files)).then(()=>self.skipWaiting())));
self.addEventListener('activate', e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys
 .filter(k=>k.startsWith('stokin-pwa-') && k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
const assets = files.map(f=>new URL(f,self.location).href);
self.addEventListener('fetch', e=>{
 const url = new URL(e.request.url);
 if(e.request.method!=='GET' || url.origin!==location.origin) return;
 url.search='';
 if(!assets.includes(url.href)) return;
 e.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(url.href)) || fetch(e.request)));
});
