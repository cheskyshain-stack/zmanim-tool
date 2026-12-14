// Retire the former public screen cache. Account-protected content stays in memory.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('shul-view-tv-shell-'))await caches.delete(name);
  await new Promise(resolve=>{
    try{const request=indexedDB.deleteDatabase('shul-view-public-cache');request.onsuccess=request.onerror=request.onblocked=resolve;}catch{resolve();}
  });
  await self.clients.claim();
  await self.registration.unregister();
  for(const client of await self.clients.matchAll({type:'window'}))if(['/tv/','/tv/index.html'].includes(new URL(client.url).pathname))await client.navigate(client.url);
})()));
