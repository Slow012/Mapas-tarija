/* MicroRuta Tarija · modo sin internet.
   - La app y los datos: primero internet (para ver siempre lo último), y si no hay o tarda, lo guardado.
   - El mapa: lo que ya viste queda guardado en el celular.
   Si cambias archivos de la app, sube también este archivo con VERSION distinta. */
var VERSION='microruta-v6';
var TILES='microruta-mapa-v1';
var MAX_TILES=700;
var SHELL=['./','index.html','style.css','app.js','grabar.js','seguir.js','ajuste.js','lineas.js','config.js','manifest.webmanifest',
  'vendor/leaflet.js','vendor/leaflet.css','vendor/images/layers.png','vendor/images/layers-2x.png',
  'vendor/images/marker-icon.png','vendor/images/marker-icon-2x.png','vendor/images/marker-shadow.png',
  'icons/icon-192.png','icons/icon-512.png','icons/apple-touch-icon.png',
  'calibracion.json','lineas_snap.json','recorridos.json','info.json','lugares.json'];

function clave(u){var x=new URL(u,self.registration.scope);return x.origin+x.pathname;}

self.addEventListener('install',function(e){
  e.waitUntil(caches.open(VERSION).then(function(c){
    /* uno por uno: si falta un archivo opcional (por ejemplo info.json) no se cancela la instalación */
    return Promise.all(SHELL.map(function(f){
      return fetch(new Request(clave(f),{cache:'reload'})).then(function(r){if(r.ok)return c.put(clave(f),r);}).catch(function(){});
    }));
  }).then(function(){return self.skipWaiting();}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){return k!==VERSION&&k!==TILES;}).map(function(k){return caches.delete(k);}));
  }).then(function(){return self.clients.claim();}));
});

function redPrimero(req){
  var url=new URL(req.url),key=url.origin+url.pathname;
  var red=fetch(url.href,{cache:'no-cache'}).then(function(r){
    if(r.ok){var cp=r.clone();caches.open(VERSION).then(function(c){c.put(key,cp);});}
    return r;
  });
  var tope=new Promise(function(res){setTimeout(function(){res(null);},4000);});
  return Promise.race([red.catch(function(){return null;}),tope]).then(function(r){
    if(r&&r.ok)return r;
    return caches.match(key).then(function(c){
      if(c)return c;
      if(r)return r;
      return red.catch(function(){
        return req.mode==='navigate'?caches.match(clave('index.html')):Response.error();
      });
    });
  });
}
function mapaPrimero(req){
  return caches.open(TILES).then(function(c){
    return c.match(req).then(function(hit){
      if(hit)return hit;
      return fetch(req).then(function(r){
        if(r.ok||r.type==='opaque'){
          c.put(req,r.clone());
          c.keys().then(function(ks){if(ks.length>MAX_TILES)for(var i=0;i<ks.length-MAX_TILES;i++)c.delete(ks[i]);});
        }
        return r;
      });
    });
  });
}
self.addEventListener('fetch',function(e){
  var req=e.request;
  if(req.method!=='GET')return;
  var url=new URL(req.url);
  if(url.origin===self.location.origin)e.respondWith(redPrimero(req));
  else if(/(^|\.)tile\.openstreetmap\.org$/.test(url.hostname))e.respondWith(mapaPrimero(req));
});
