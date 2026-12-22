/* MicroRuta Tarija · aplicación principal
   Datos: lineas.js (plano municipal 2007) + archivos opcionales que corrigen y completan:
   calibracion.json · lineas_snap.json · recorridos.json · info.json · lugares.json */
var CFG=window.CONFIG||{};
var LAT0=-21.5355, KLAT=110760, KLNG=103600;
var AJUSTE=/[?&]ajuste=1/.test(location.search);
var CAL=[1,0,0,1,0,0];   /* matriz afín [a,b,c,d,e,f] en metros: X'=aX+bY+e ; Y'=cX+dY+f */
var TR=null;             /* {id:[matriz total por trazo]}: corrección propia de cada trazo */
var SNAP=null;           /* {id:[trazo]} pegado a las calles */
var REAL=null;           /* {id:[trazo]} recorridos grabados con GPS: reemplazan al plano */
var INFO={};             /* {id:{tarifa,primero,ultimo,frecuencia,nota}} */
var LUGARES_SITIO=[];    /* [{n,ll}] lugares curados (lugares.json) */
var VISTA='snap';        /* 'snap' = lo mejor disponible · 'cal' = solo alineado (herramientas) */
var HIST=[];
var ESTADO={cal:false,snap:false,real:false,info:false,lugares:false};
var ESPERA=5, V_MICRO=250, V_PIE=72;   /* min de espera · m/min en micro (15 km/h) · m/min a pie (4,3 km/h, parecido a Google Maps) */
var MAXW=900;                          /* máxima caminata a una línea (m) */
var CENTRO=[-21.5339,-64.7343];
var BASE_LUGARES=[
  {n:'Plaza Luis de Fuentes y Vargas', ll:[-21.53392,-64.73426]},
  {n:'Aeropuerto Oriel Lea Plaza', ll:[-21.555736,-64.701325]}
];
var panelActual='';

/* ===== utilidades ===== */
function el(id){return document.getElementById(id);}
function esc(t){return String(t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function aviso(t){var x=el('toast');x.textContent=t;x.style.display='block';clearTimeout(aviso.t);aviso.t=setTimeout(function(){x.style.display='none';},3400);}
function esperar(ms){return new Promise(function(r){setTimeout(r,ms);});}
function leer(k,def){try{var s=localStorage.getItem(k);return s?JSON.parse(s):def;}catch(e){return def;}}
function guardar(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true;}catch(e){return false;}}
function txt(c){var h=c.replace('#',''),r=parseInt(h.substr(0,2),16),g=parseInt(h.substr(2,2),16),b=parseInt(h.substr(4,2),16);return (r*299+g*587+b*114)/1000>150?'#14201A':'#fff';}
function nombre(l){return 'Línea '+l.id;}
function buscarLinea(id){for(var i=0;i<LINEAS.length;i++)if(LINEAS[i].id===id)return LINEAS[i];return null;}
function min(m){m=Math.max(1,Math.round(m));return m>=60?Math.floor(m/60)+' h '+(m%60?(m%60)+' min':''):m+' min';}
function ligar(sel,fn){el('body').querySelectorAll(sel).forEach(function(n){n.onclick=function(ev){fn(n,ev);};});}
var PALETA=['#E4572E','#17BEBB','#7B2CBF','#2A9D8F','#F4A261','#264653','#D81159','#3A86FF'];
function colorDe(id){var h=0;for(var i=0;i<id.length;i++)h=(h*31+id.charCodeAt(i))>>>0;return PALETA[h%PALETA.length];}
function agregarLinea(id,color){
  var l={id:id,color:color||colorDe(id),tr:[],base:[],cal:[],g:[]};
  LINEAS.push(l);return l;
}
LINEAS.forEach(function(l){l.base=l.tr.map(function(t){return t.slice();});});

/* ===== geometría en metros (plano local) ===== */
function xy(p){return [(p[1]+64.73)*KLNG,(p[0]-LAT0)*KLAT];}
function prep(tr){var P=tr.map(xy),cum=[0];for(var i=1;i<P.length;i++)cum.push(cum[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));return {P:P,cum:cum};}
function llDe(x,y){return [y/KLAT+LAT0,x/KLNG-64.73];}
/* mejor proyección de un punto sobre el trazo */
function mejorProy(g,q){
  var best={d:1e12,s:0,i:0,t:0};
  for(var i=0;i<g.P.length-1;i++){
    var a=g.P[i],b=g.P[i+1],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1e-9;
    var t=Math.max(0,Math.min(1,((q[0]-a[0])*dx+(q[1]-a[1])*dy)/L2));
    var d=Math.hypot(q[0]-(a[0]+t*dx),q[1]-(a[1]+t*dy));
    if(d<best.d)best={d:d,s:g.cum[i]+t*Math.sqrt(L2),i:i,t:t};
  }
  return best;
}
/* hasta `max` proyecciones distintas (>300 m entre sí): sirve para trazos de ida y vuelta */
function proyec(g,q,max){
  var c=[];
  for(var i=0;i<g.P.length-1;i++){
    var a=g.P[i],b=g.P[i+1],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1e-9;
    var t=Math.max(0,Math.min(1,((q[0]-a[0])*dx+(q[1]-a[1])*dy)/L2));
    c.push({d:Math.hypot(q[0]-(a[0]+t*dx),q[1]-(a[1]+t*dy)),s:g.cum[i]+t*Math.sqrt(L2),i:i,t:t});
  }
  c.sort(function(x,y){return x.d-y.d;});
  var out=[];
  for(var k=0;k<c.length&&out.length<(max||3);k++){
    if(c[k].d>c[0].d+80)break;
    if(out.every(function(o){return Math.abs(o.s-c[k].s)>300;}))out.push(c[k]);
  }
  return out;
}
function puntoEn(tr,r){var a=tr[r.i],b=tr[r.i+1];return [a[0]+(b[0]-a[0])*r.t,a[1]+(b[1]-a[1])*r.t];}
function subtrazo(tr,A,B){
  var first=A.s<=B.s?A:B,last=A.s<=B.s?B:A,out=[puntoEn(tr,first)];
  for(var i=first.i+1;i<=last.i;i++)out.push(tr[i]);
  out.push(puntoEn(tr,last));
  return out;
}
/* puntos cada ~40 m a lo largo de un trazo (para buscar trasbordos) */
function muestrear(l,k){
  l.ms=l.ms||[];
  if(l.ms[k])return l.ms[k];
  var g=l.g[k],out=[];
  for(var i=0;i<g.P.length-1;i++){
    var a=g.P[i],b=g.P[i+1],L=g.cum[i+1]-g.cum[i],n=Math.max(1,Math.ceil(L/40));
    for(var j=0;j<n;j++){var t=j/n;out.push({x:a[0]+(b[0]-a[0])*t,y:a[1]+(b[1]-a[1])*t,s:g.cum[i]+L*t,i:i,t:t});}
  }
  return (l.ms[k]=out);
}

/* ===== datos: calibración, calles, recorridos GPS ===== */
function aplicarCal(){
  LINEAS.forEach(function(l){
    l.cal=l.base.map(function(t,k){
      var M=(TR&&TR[l.id]&&TR[l.id][k])||CAL;
      return t.map(function(p){
        var q=xy(p),X=M[0]*q[0]+M[1]*q[1]+M[4],Y=M[2]*q[0]+M[3]*q[1]+M[5];
        return llDe(X,Y);
      });
    });
    usarTrazos(l);
  });
}
function usarTrazos(l){
  var r=(VISTA!=='cal'&&REAL&&REAL[l.id]&&REAL[l.id].length)?REAL[l.id]:null;
  var s=(!r&&VISTA==='snap'&&SNAP&&SNAP[l.id]&&SNAP[l.id].length===l.cal.length)?SNAP[l.id]:null;
  l.tr=r||s||l.cal;l.real=!!r;l.ms=[];
  l.g=l.tr.map(prep);
}
function leerJSON(url){
  return fetch(url+(url.indexOf('?')<0?'?v='+Date.now():''),{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});
}
function cargarArchivos(){
  return Promise.all([leerJSON('calibracion.json'),leerJSON('lineas_snap.json'),leerJSON('recorridos.json'),leerJSON('info.json'),leerJSON('lugares.json')]).then(function(r){
    if(r[0]&&r[0].cal&&r[0].cal.length===6){CAL=r[0].cal;TR=r[0].tr||null;ESTADO.cal=true;}
    if(r[1]){SNAP=r[1];ESTADO.snap=true;}
    if(r[2]&&typeof r[2]==='object'){
      REAL={};var nuevas=r[2]._nuevas||{};
      Object.keys(r[2]).forEach(function(id){
        if(id.charAt(0)==='_')return;
        var trs=r[2][id];if(!trs||!trs.length)return;
        REAL[id]=trs;
        if(!buscarLinea(id))agregarLinea(id,(nuevas[id]||{}).color);
      });
      if(Object.keys(REAL).length)ESTADO.real=true;else REAL=null;
    }
    if(r[3]&&typeof r[3]==='object'&&Object.keys(r[3]).length){INFO=r[3];ESTADO.info=true;}
    if(r[4]&&r[4].length){LUGARES_SITIO=r[4];ESTADO.lugares=true;}
    if(AJUSTE){ /* mientras se ajusta manda lo guardado en este navegador */
      var c=leer('mr_cal3',null);if(c&&c.cal){CAL=c.cal;TR=c.tr||null;}
      var sn=leer('mr_snap2',null);if(sn)SNAP=sn;
      var rr=leer('mr_real2',null);if(rr){REAL=rr;Object.keys(rr).forEach(function(id){if(!buscarLinea(id))agregarLinea(id);});}
    }
    if(!SNAP&&!REAL)VISTA='cal';
  });
}

/* ===== mapa ===== */
var map=L.map('map',{zoomControl:false}).setView(CENTRO,13);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,crossOrigin:true,attribution:'© OpenStreetMap'}).addTo(map);
var capaL=L.layerGroup().addTo(map), capaX=L.layerGroup().addTo(map);
var yoLL=null, yo=null;

function ajustarGps(){var r=el('sheet').getBoundingClientRect();el('gps').style.bottom=(window.innerHeight-r.top+16)+'px';}
/* encuadra el mapa en la parte visible (arriba del panel, con su altura real) */
function encuadrar(bounds){
  var sh=el('sheet').classList.contains('min')?90:el('sheet').offsetHeight;
  map.fitBounds(bounds,{paddingTopLeft:[40,90],paddingBottomRight:[40,sh+30],maxZoom:17});
}
function setSheet(min){el('sheet').classList.toggle('min',min);setTimeout(ajustarGps,280);}

/* ===== dibujo de líneas ===== */
var activaId=null;
function peso(){var z=map.getZoom();var w=z<=12?2.5:z<=14?3.5:z<=16?5:7;return AJUSTE?Math.max(2,w*.5):w;}
function dibujar(activa){
  activaId=activa||null;capaL.clearLayers();
  var act=activa?(typeof activa==='string'?[activa]:activa):null;
  if(activa==='__ruta')return; /* la ruta elegida se dibuja aparte */
  var w=peso();
  [0,1].forEach(function(pasada){
    LINEAS.forEach(function(l){
      if(act&&act.indexOf(l.id)<0)return; /* solo se muestra lo que vas a usar */
      var sel=true;
      l.tr.forEach(function(t){
        if(pasada===0){
          L.polyline(t,{color:'#fff',weight:sel?w+3:w+1,opacity:sel?(AJUSTE?.6:.9):.3,lineJoin:'round',lineCap:'round',interactive:false}).addTo(capaL);
        }else{
          var p=L.polyline(t,{color:l.color,weight:sel?w:w*.6,opacity:sel?.95:.35,lineJoin:'round',lineCap:'round',dashArray:null,interactive:!AJUSTE,bubblingMouseEvents:false}).addTo(capaL);
          if(!AJUSTE)p.on('click',function(){verLinea(l.id);});
        }
      });
    });
  });
}
map.on('zoomend',function(){dibujar(activaId);});

/* ===== panel: lista de líneas ===== */
var instalador=null;
function esIOS(){return /iphone|ipad|ipod/i.test(navigator.userAgent)&&!window.MSStream;}
function yaInstalada(){return window.matchMedia&&matchMedia('(display-mode: standalone)').matches||navigator.standalone;}
function panelLineas(){
  panelActual='lineas';capaX.clearLayers();dibujar(null);
  var h='<h2>Líneas de micros</h2>';
  h+='<div class="quick"><button data-q="lug">⭐ Mis lugares</button><button data-q="rec">🔴 Grabar recorrido</button>'+
     (instalador?'<button data-q="inst">📲 Instalar app</button>':(esIOS()&&!yaInstalada()?'<button data-q="ios">📲 Instalar app</button>':''))+'</div>';
  h+='<div class="chips">';
  LINEAS.forEach(function(l){h+='<button class="chip" style="background:'+l.color+';color:'+txt(l.color)+'" data-id="'+l.id+'">'+l.id+'</button>';});
  h+='</div>';
  LINEAS.forEach(function(l){
    var det=l.tr.length?(l.real?'Recorrido verificado con GPS':'Recorrido del plano de 2007'):'Sin recorrido todavía';
    h+='<div class="row" data-id="'+l.id+'"><div class="badge" style="background:'+l.color+';color:'+txt(l.color)+'">'+l.id+'</div><div><b>'+nombre(l)+'</b><small>'+det+(INFO[l.id]&&INFO[l.id].tarifa?' · '+esc(INFO[l.id].tarifa):'')+'</small></div></div>';
  });
  if(AJUSTE)h+='<button class="back" id="aj">Herramientas del administrador</button>';
  var ad=CFG.anuncio===false?null:(CFG.anuncio||{titulo:'Tu negocio aquí',texto:'Espacio publicitario para comercios de Tarija'});
  if(ad)h+='<div class="ad"><b>'+esc(ad.titulo)+'</b><br>'+esc(ad.texto)+'</div>';
  h+='<p class="nota">Recorridos del plano municipal de líneas de transporte (mayo de 2007), alineados con el mapa; las líneas marcadas con GPS fueron grabadas en un micro real. Pueden haber cambiado: ayúdanos con «Grabar recorrido».</p>';
  if(AJUSTE||(!ESTADO.cal&&!ESTADO.snap))h+='<p class="nota">Datos cargados: alineado '+(ESTADO.cal?'✓':'✗')+' · calles '+(ESTADO.snap?'✓':'✗')+' · GPS '+(ESTADO.real?'✓':'—')+' · info '+(ESTADO.info?'✓':'—')+'</p>';
  el('body').innerHTML=h;
  ligar('[data-id]',function(n){verLinea(n.getAttribute('data-id'));});
  ligar('[data-q]',function(n){
    var q=n.getAttribute('data-q');
    if(q==='lug')panelLugares();
    else if(q==='rec'){if(window.panelGrabar)panelGrabar();else aviso('Cargando…');}
    else if(q==='inst')instalador.prompt();
    else if(q==='ios')aviso('En Safari toca Compartir y luego «Agregar a pantalla de inicio».');
  });
  if(el('aj'))el('aj').onclick=function(){if(window.panelAjuste)panelAjuste();};
  setSheet(false);
}
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();instalador=e;if(panelActual==='lineas')panelLineas();});
window.addEventListener('appinstalled',function(){instalador=null;aviso('¡App instalada!');if(panelActual==='lineas')panelLineas();});

function verLinea(id){
  var l=buscarLinea(id);if(!l)return;
  panelActual='linea';capaX.clearLayers();dibujar(id);
  var all=[];l.tr.forEach(function(t){all=all.concat(t);});
  var km=0;l.g.forEach(function(g){km+=g.cum[g.cum.length-1]/1000;});
  var i=INFO[id]||{};
  var h='<h2>'+nombre(l)+'</h2><div class="times"><div><strong>'+l.tr.length+'</strong>'+(l.real?'recorridos GPS':'trazos en el plano')+'</div><div><strong>~'+(l.tr.length?(km/l.tr.length).toFixed(1):'0')+' km</strong>por trazo</div></div>';
  var filas=[['Tarifa',i.tarifa],['Primer micro',i.primero],['Último micro',i.ultimo],['Frecuencia',i.frecuencia]].filter(function(f){return f[1];});
  if(filas.length){h+='<div class="info">'+filas.map(function(f){return '<div><small>'+f[0]+'</small><b>'+esc(f[1])+'</b></div>';}).join('')+'</div>';}
  if(i.nota)h+='<p class="nota">'+esc(i.nota)+'</p>';
  h+='<p class="nota">'+(l.real?'Recorrido grabado con GPS en un micro real.':'Recorrido del plano de 2007: el plano dibuja la ida y la vuelta pero no indica el sentido, y la ruta puede haber cambiado.')+'</p>';
  h+='<div class="cal2"><button id="rep">⚠ Reportar un error</button><button id="gra">🔴 Grabar esta línea</button></div>';
  h+='<button class="back" id="volver">← Todas las líneas</button>';
  el('body').innerHTML=h;el('volver').onclick=panelLineas;
  el('rep').onclick=function(){reportar('Error en la Línea '+id+' (MicroRuta Tarija): ');};
  el('gra').onclick=function(){if(window.panelGrabar)panelGrabar(id);};
  setSheet(false);
  if(all.length)encuadrar(L.latLngBounds(all));
}

/* ===== compartir y reportar ===== */
function urlApp(){return location.origin+location.pathname.replace(/index\.html$/,'');}
function compartir(texto){
  if(navigator.share){navigator.share({title:'MicroRuta Tarija',text:texto,url:urlApp()}).catch(function(){});}
  else if(navigator.clipboard){navigator.clipboard.writeText(texto+'\n'+urlApp()).then(function(){aviso('Texto copiado: pégalo donde quieras.');});}
  else aviso('Tu navegador no permite compartir.');
}
function reportar(msg){
  var c=CFG.whatsapp?String(CFG.whatsapp).replace(/\D/g,''):'';
  if(c){window.open('https://wa.me/'+c+'?text='+encodeURIComponent(msg),'_blank');}
  else if(CFG.correo){location.href='mailto:'+CFG.correo+'?subject='+encodeURIComponent('MicroRuta Tarija')+'&body='+encodeURIComponent(msg);}
  else compartir(msg);
}

/* ===== lugares: míos, recientes y curados ===== */
function misLugares(){return leer('mr_lugares',[]);}
function recientes(){return leer('mr_recientes',[]);}
function guardarLugar(n,ll){
  var a=misLugares().filter(function(x){return x.n!==n;});
  a.unshift({n:n,ll:[+ll[0].toFixed(6),+ll[1].toFixed(6)]});
  guardar('mr_lugares',a.slice(0,40));
}
function agregarReciente(n,ll){
  if(!n||n==='el punto elegido'||n==='Punto elegido en el mapa')return;
  var a=recientes().filter(function(x){return x.n!==n;});
  a.unshift({n:n,ll:[+ll[0].toFixed(6),+ll[1].toFixed(6)]});
  guardar('mr_recientes',a.slice(0,6));
}
function panelLugares(){
  panelActual='lugares';capaX.clearLayers();dibujar(null);
  var a=misLugares();
  var h='<h2>⭐ Mis lugares</h2>';
  if(!a.length)h+='<p class="nota">Aún no guardaste lugares. Busca un destino y toca «Guardar lugar», o guarda donde estás ahora.</p>';
  a.forEach(function(x,i){h+='<div class="row" data-g="'+i+'"><div class="badge" style="background:#FFF4D6">⭐</div><div style="flex:1"><b>'+esc(x.n)+'</b><small>Toca para ver cómo llegar</small></div><button class="x" data-del="'+i+'" aria-label="Borrar">✕</button></div>';});
  h+='<div class="cal2" style="margin-top:8px"><button id="aqui">＋ Guardar donde estoy</button><span></span></div>';
  h+='<button class="back" id="volver">← Líneas</button>';
  el('body').innerHTML=h;el('volver').onclick=panelLineas;
  ligar('[data-g]',function(n,ev){
    if(ev.target.getAttribute('data-del')!==null)return;
    var x=a[parseInt(n.getAttribute('data-g'),10)];q.value=x.n;irA(x.ll,x.n);
  });
  ligar('[data-del]',function(n,ev){ev.stopPropagation();var b=misLugares();b.splice(parseInt(n.getAttribute('data-del'),10),1);guardar('mr_lugares',b);panelLugares();});
  el('aqui').onclick=function(){
    ubicar(function(){
      var nom=prompt('¿Cómo se llama este lugar? (por ejemplo Casa o Trabajo)');
      if(nom&&nom.trim()){guardarLugar(nom.trim(),[yoLL.lat,yoLL.lng]);panelLugares();}
    });
  };
  setSheet(false);
}

/* ===== calle más cercana a un punto (para decir "baja cerca de…") ===== */
var cacheCalles=leer('mr_calles',{}),colaCalles=[],corriendoCalles=false;
function claveCalle(ll){return ll[0].toFixed(4)+','+ll[1].toFixed(4);}
function calleCerca(ll,cb){
  var k=claveCalle(ll);
  if(cacheCalles[k]){cb(cacheCalles[k]);return;}
  if(!navigator.onLine)return;
  colaCalles.push({ll:ll,k:k,cb:cb});
  if(!corriendoCalles)procesarCalles();
}
function procesarCalles(){
  var t=colaCalles.shift();
  if(!t){corriendoCalles=false;return;}
  corriendoCalles=true;
  fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=es&lat='+t.ll[0]+'&lon='+t.ll[1])
    .then(function(r){return r.json();}).then(function(js){
      var a=js.address||{},n=a.road||a.pedestrian||a.footway||a.neighbourhood||a.suburb||'';
      if(n){cacheCalles[t.k]=n;var ks=Object.keys(cacheCalles);if(ks.length>300)delete cacheCalles[ks[0]];guardar('mr_calles',cacheCalles);t.cb(n);}
    }).catch(function(){}).then(function(){setTimeout(procesarCalles,1100);});
}

/* ===== caminata real por las calles ===== */
var RODEO=1.3; /* sin internet: por las calles se camina ~30 % más que en línea recta */
var VIAJE=null; /* {auto:{t,km}, pie:{t,m}} del viaje completo, para comparar */
function tiempoViaje(op){return op.legs.reduce(function(s,g){return s+Math.abs(g.a.s-g.b.s);},0)/V_MICRO;}
function recalcular(op){
  op.t=(op.walkA+op.walkB+op.walkT)/V_PIE+ESPERA*op.legs.length+tiempoViaje(op);
  op.rank=op.t+(op.tipo==='trasbordo'?4:0);
  return op;
}
function estimar(op){op.walkA*=RODEO;op.walkB*=RODEO;op.walkT*=RODEO;op.real=false;return recalcular(op);}
function pedirJSON(url){
  var ctl=window.AbortController?new AbortController():null,to=setTimeout(function(){if(ctl)ctl.abort();},8000);
  return fetch(url,ctl?{signal:ctl.signal}:{}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(j){clearTimeout(to);return j;});
}
function lonlat(p){return p[1].toFixed(6)+','+p[0].toFixed(6);}
/* una sola consulta con todos los puntos: distancias a pie entre origen, paradas y destino */
function medirCaminatas(ops,o,d){
  var pts=[o,d];
  function idx(p){pts.push(p);return pts.length-1;}
  var ref=ops.map(function(op){
    var i=op.legs.map(function(g){var tr=g.l.tr[g.k];return [idx(puntoEn(tr,g.a)),idx(puntoEn(tr,g.b))];});
    return i;
  });
  /* dos fuentes: rutas a pie y calles para autos. A pie se puede ir por cualquier calle en los dos
     sentidos, así que vale el camino más corto (el servidor a pie a veces da rodeos grandes) */
  var cs=pts.map(lonlat).join(';');
  return Promise.all([
    pedirJSON('https://routing.openstreetmap.de/routed-foot/table/v1/foot/'+cs+'?annotations=distance'),
    pedirJSON('https://router.project-osrm.org/table/v1/driving/'+cs+'?annotations=distance')
  ]).then(function(rs){
    var T0=rs.filter(function(js){return js&&js.code==='Ok'&&js.distances;}).map(function(js){return js.distances;});
    if(!T0.length)return false;
    var D=pts.map(function(p,i){return pts.map(function(z,j){
      var v=[];T0.forEach(function(M){if(M[i][j]!==null)v.push(M[i][j]);if(M[j][i]!==null)v.push(M[j][i]);});
      if(!v.length)return null;
      var a1=xy(p),b1=xy(z);
      return Math.max(Math.min.apply(null,v),Math.hypot(a1[0]-b1[0],a1[1]-b1[1]));
    });});
    ops.forEach(function(op,n){
      var r=ref[n],A=D[0][r[0][0]],B=D[r[r.length-1][1]][1],T=r.length>1?D[r[0][1]][r[1][0]]:0;
      if(A===null||B===null||T===null)return;
      op.walkA=A;op.walkB=B;op.walkT=T;op.real=true;recalcular(op);
    });
    if(D[0][1]!==null)VIAJE.pie={m:D[0][1],t:D[0][1]/V_PIE};
    return true;
  });
}
function medirAuto(o,d){
  return pedirJSON('https://router.project-osrm.org/route/v1/driving/'+lonlat(o)+';'+lonlat(d)+'?overview=false').then(function(js){
    var r=js&&js.code==='Ok'&&js.routes&&js.routes[0];
    if(r)VIAJE.auto={t:r.duration/60,km:r.distance/1000};
  });
}

/* ===== recomendación: directo o combinando dos líneas ===== */
var DEST=null, ORIGEN=null, eligiendo=null, OPS=null;
var destPin=L.divIcon({className:'',html:'<div class="destpin"></div>',iconSize:[22,22],iconAnchor:[11,22]});
var orgPin=L.divIcon({className:'',html:'<div class="orgpin"></div>',iconSize:[18,18]});

function calcular(qo,qd){
  var cands=[];
  LINEAS.forEach(function(l){l.g.forEach(function(g,k){
    if(g.P.length<2)return;
    var A=proyec(g,qo,3),B=proyec(g,qd,3);
    if(A.length&&B.length)cands.push({l:l,k:k,g:g,A:A,B:B});
  });});
  var dir={};
  cands.forEach(function(c){
    if(c.A[0].d>MAXW||c.B[0].d>MAXW)return;
    c.A.forEach(function(a){c.B.forEach(function(b){
      var ride=Math.abs(a.s-b.s);if(ride<80)return;
      var t=(a.d+b.d)/V_PIE+ESPERA+ride/V_MICRO,cur=dir[c.l.id];
      if(!cur||t<cur.t)dir[c.l.id]={tipo:'directo',t:t,rank:t,legs:[{l:c.l,k:c.k,a:a,b:b}],walkA:a.d,walkB:b.d,walkT:0};
    });});
  });
  var directos=Object.keys(dir).map(function(k){return dir[k];}).sort(function(x,y){return x.t-y.t;});
  /* trasbordos: línea A desde el origen, línea B hasta el destino */
  var ta=cands.filter(function(c){return c.A[0].d<=700;}).sort(function(x,y){return x.A[0].d-y.A[0].d;}).slice(0,8);
  var tb=cands.filter(function(c){return c.B[0].d<=700;}).sort(function(x,y){return x.B[0].d-y.B[0].d;}).slice(0,8);
  var tra={};
  ta.forEach(function(ca){tb.forEach(function(cb){
    if(ca.l.id===cb.l.id)return;
    var a=ca.A[0],b=cb.B[0],best=null;
    muestrear(ca.l,ca.k).forEach(function(p){
      var q=mejorProy(cb.g,[p.x,p.y]);if(q.d>150)return;
      var rA=Math.abs(a.s-p.s),rB=Math.abs(q.s-b.s);if(rA<150||rB<150)return;
      var t=(a.d+b.d+q.d)/V_PIE+2*ESPERA+(rA+rB)/V_MICRO;
      if(!best||t<best.t)best={t:t,p:p,q:q};
    });
    if(!best)return;
    var key=ca.l.id+'>'+cb.l.id;
    if(tra[key]&&tra[key].t<=best.t)return;
    tra[key]={tipo:'trasbordo',t:best.t,rank:best.t+4,
      legs:[{l:ca.l,k:ca.k,a:a,b:{s:best.p.s,i:best.p.i,t:best.p.t}},{l:cb.l,k:cb.k,a:{s:best.q.s,i:best.q.i,t:best.q.t},b:b}],
      walkA:a.d,walkB:b.d,walkT:best.q.d};
  });});
  var trasb=Object.keys(tra).map(function(k){return tra[k];}).sort(function(x,y){return x.rank-y.rank;});
  var mejorDir=directos.length?directos[0].t:1e9;
  trasb=trasb.filter(function(o){return o.rank<mejorDir;}).slice(0,2);
  return directos.slice(0,5).concat(trasb).sort(function(x,y){return x.rank-y.rank;}).map(estimar).sort(function(x,y){return x.rank-y.rank;});
}

function irA(ll,nom){
  DEST={ll:ll,n:nom};agregarReciente(nom,ll);
  capaX.clearLayers();dibujar(null);
  L.marker(L.latLng(ll[0],ll[1]),{icon:destPin}).addTo(capaX);
  obtenerOrigen().then(function(o){if(!o){pedirOrigen();return;}mostrarResultado(o);});
}
function obtenerOrigen(){
  if(ORIGEN)return Promise.resolve(ORIGEN.ll);
  if(yoLL)return Promise.resolve([yoLL.lat,yoLL.lng]);
  return new Promise(function(res){
    if(!navigator.geolocation){res(null);return;}
    navigator.geolocation.getCurrentPosition(function(p){fijarYo(p);res([p.coords.latitude,p.coords.longitude]);},function(){res(null);},{enableHighAccuracy:true,timeout:9000,maximumAge:30000});
  });
}
function pedirOrigen(){
  panelActual='origen';eligiendo='origen';
  var h='<h2>¿Desde dónde sales?</h2><div class="msg">No pude saber dónde estás. Toca el mapa en el punto donde empiezas tu viaje, o elige una opción.</div>'+
    '<div class="cal2"><button id="gps2">📍 Usar mi ubicación</button><button id="plaza">Salgo de la plaza</button></div>'+
    '<button class="back" id="volver">← Líneas</button>';
  el('body').innerHTML=h;
  el('volver').onclick=function(){eligiendo=null;DEST=null;panelLineas();};
  el('gps2').onclick=function(){ubicar(function(){eligiendo=null;ORIGEN=null;mostrarResultado([yoLL.lat,yoLL.lng]);});};
  el('plaza').onclick=function(){eligiendo=null;ORIGEN={ll:BASE_LUGARES[0].ll,tipo:'mapa',n:'la plaza'};mostrarResultado(ORIGEN.ll);};
  setSheet(false);aviso('Toca el mapa para marcar dónde sales.');
}
function fueraDeZona(ll){return Math.hypot((ll[1]-CENTRO[1])*KLNG,(ll[0]-CENTRO[0])*KLAT)>25000;}
function mostrarResultado(o){
  capaX.clearLayers();dibujar(null);
  L.marker(L.latLng(DEST.ll[0],DEST.ll[1]),{icon:destPin}).addTo(capaX);
  if(ORIGEN)L.marker(L.latLng(o[0],o[1]),{icon:orgPin,interactive:false}).addTo(capaX);
  if(fueraDeZona(o)||fueraDeZona(DEST.ll)){sinOpciones('Ese punto queda fuera de la zona que cubre el plano (ciudad de Tarija y alrededores).',o);return;}
  var ops=calcular(xy(o),xy(DEST.ll)),destino=DEST;
  VIAJE={};
  if(!ops.length){sinOpciones('En los recorridos que tenemos no hay una línea a menos de 900 m de tu origen y de ese destino, ni combinando dos líneas.',o);return;}
  OPS=ops.slice(0,4);mostrarOpcion(0,o);
  if(!navigator.onLine)return;
  Promise.all([medirCaminatas(ops,o,destino.ll),medirAuto(o,destino.ll)]).then(function(){
    /* si mientras tanto cambió el destino o el panel, no tocar nada */
    if(DEST!==destino||OPS===null||panelActual!=='opcion')return;
    ops.sort(function(x,y){return x.rank-y.rank;});
    OPS=ops.slice(0,4);mostrarOpcion(0,o);
  });
}
function sinOpciones(msg,o){
  panelActual='sin';
  var h='<h2>Sin línea cercana</h2><p class="nota" style="font-size:14px">'+msg+'</p>'+
    '<div class="cal2"><button id="cori">Cambiar origen</button><button id="rpt">⚠ Avisar</button></div><button class="back" id="volver">← Todas las líneas</button>';
  el('body').innerHTML=h;el('volver').onclick=panelLineas;
  el('cori').onclick=cambiarOrigen;
  el('rpt').onclick=function(){reportar('Sin línea (MicroRuta Tarija): de '+o[0].toFixed(5)+','+o[1].toFixed(5)+' a '+DEST.ll[0].toFixed(5)+','+DEST.ll[1].toFixed(5));};
  setSheet(false);
}
function cambiarOrigen(){eligiendo='origen';aviso('Toca el mapa para marcar dónde sales.');setSheet(true);}

function pasoTxt(clase,ll,previo){
  return '<b class="calle" data-geo="'+ll[0].toFixed(5)+','+ll[1].toFixed(5)+'">'+previo+'</b>';
}
function mostrarOpcion(i,o){
  var op=OPS[i];panelActual='opcion';
  capaX.clearLayers();
  L.marker(L.latLng(DEST.ll[0],DEST.ll[1]),{icon:destPin}).addTo(capaX);
  if(ORIGEN)L.marker(L.latLng(o[0],o[1]),{icon:orgPin,interactive:false}).addTo(capaX);
  dibujar('__ruta');
  var pts=[o,DEST.ll],paradas=[];
  op.legs.forEach(function(leg){
    var tr=leg.l.tr[leg.k],sub=subtrazo(tr,leg.a,leg.b);
    L.polyline(sub,{color:'#fff',weight:11,opacity:.9,interactive:false}).addTo(capaX);
    L.polyline(sub,{color:leg.l.color,weight:7,opacity:1,interactive:false}).addTo(capaX);
    var pa=puntoEn(tr,leg.a),pb=puntoEn(tr,leg.b);
    leg.pa=pa;leg.pb=pb;pts.push(pa,pb);
    [pa,pb].forEach(function(p){L.marker(p,{icon:L.divIcon({className:'',html:'<div class="stopdot" style="--c:'+leg.l.color+'"></div>',iconSize:[14,14]}),interactive:false}).addTo(capaX);});
  });
  if(op.tipo==='trasbordo')L.polyline([op.legs[0].pb,op.legs[1].pa],{color:'#14201A',weight:3,dashArray:'4 6',interactive:false}).addTo(capaX);
  var camina=(op.walkA+op.walkB+op.walkT)/V_PIE,viaje=op.legs.reduce(function(s,g){return s+Math.abs(g.a.s-g.b.s);},0)/V_MICRO,esp=ESPERA*op.legs.length;
  var km=op.legs.reduce(function(s,g){return s+Math.abs(g.a.s-g.b.s);},0)/1000;
  var h='<h2>'+(DEST.n==='el punto elegido'?'Para ir al punto elegido':'Para ir a '+esc(DEST.n))+'</h2>';
  h+='<button class="seguir" id="seg">▶ Seguir ruta</button>';
  h+='<div class="total"><b>'+min(op.t)+'</b><span>en total'+(op.tipo==='trasbordo'?' · combinando 2 líneas':' · directo')+'</span></div>';
  h+='<div class="times"><div><strong>~'+min(viaje)+'</strong>en micro</div><div><strong>~'+min(camina)+'</strong>caminando</div><div><strong>~'+min(esp)+'</strong>de espera</div></div>';
  /* comparativa: micro (la opción elegida) contra ir a pie y en auto */
  var pie=VIAJE&&VIAJE.pie,aprox=!pie,auto=VIAJE&&VIAJE.auto;
  if(aprox){var dm0=Math.hypot(xy(o)[0]-xy(DEST.ll)[0],xy(o)[1]-xy(DEST.ll)[1])*RODEO;pie={m:dm0,t:dm0/V_PIE};}
  var dist=function(m){return m>=1000?(m/1000).toFixed(1)+' km':Math.round(m)+' m';};
  var aPieMicro=op.walkA+op.walkB+op.walkT;
  h+='<table class="comp"><caption>Comparación</caption><tr><th></th><th>Caminas</th><th>Vas sentado</th><th>Tiempo</th></tr>';
  h+='<tr class="yo"><th>En micro</th><td>'+dist(aPieMicro)+'</td><td>'+dist(km*1000)+'</td><td>'+min(op.t)+'</td></tr>';
  h+='<tr><th>A pie</th><td>'+(aprox?'~':'')+dist(pie.m)+'</td><td>—</td><td>'+min(pie.t)+'</td></tr>';
  if(auto)h+='<tr><th>Auto o taxi</th><td>—</td><td>'+dist(auto.km*1000)+'</td><td>'+min(auto.t)+'</td></tr>';
  h+='</table>';
  h+='<p class="nota"><a href="https://www.google.com/maps/dir/?api=1&origin='+o[0].toFixed(6)+','+o[1].toFixed(6)+'&destination='+DEST.ll[0].toFixed(6)+','+DEST.ll[1].toFixed(6)+'&travelmode=walking" target="_blank" rel="noopener">Ver el camino a pie en Google Maps</a></p>';
  var ahorro=pie.m-aPieMicro,dif=Math.round(pie.t-op.t);
  h+='<div class="msg">'+(dif>0?'Con el micro caminas '+dist(Math.max(0,ahorro))+' menos y llegas '+min(dif)+' antes.':dif<0?'A pie llegas '+min(-dif)+' antes que en micro.':'A pie tardas casi lo mismo que en micro.')+'</div>';
  if(auto)h+='<p class="nota">El tiempo en auto no incluye el tráfico.</p>';
  if(!op.real)h+='<p class="nota">Caminata aproximada (sin datos de calles por ahora).</p>';
  var nlin=function(l){return '<span class="mini" style="background:'+l.color+';color:'+txt(l.color)+'">'+esc(l.id)+'</span>';};
  var L1=op.legs[0],L2=op.legs[1];
  h+='<div class="step"><i></i><p>Camina <b>'+Math.round(op.walkA)+' m</b> hasta '+pasoTxt('s',L1.pa,'donde pasa la línea')+(ORIGEN||yoLL?'':' <small>(activa tu GPS para salir desde donde estás)</small>')+'</p></div>';
  h+='<div class="step"><i style="background:'+L1.l.color+'"></i><p>Sube a la '+nlin(L1.l)+' <b>'+nombre(L1.l)+'</b></p></div>';
  if(op.tipo==='trasbordo'){
    h+='<div class="step"><i style="background:'+L1.l.color+'"></i><p>Baja cerca de '+pasoTxt('b',L1.pb,'ese punto del mapa')+'</p></div>';
    h+='<div class="step"><i></i><p>'+(op.walkT>40?'Camina <b>'+Math.round(op.walkT)+' m</b> hasta':'Espera en')+' la '+nlin(L2.l)+' <b>'+nombre(L2.l)+'</b></p></div>';
    h+='<div class="step"><i style="background:'+L2.l.color+'"></i><p>Sube a la '+nlin(L2.l)+' <b>'+nombre(L2.l)+'</b></p></div>';
    h+='<div class="step"><i style="background:'+L2.l.color+'"></i><p>Baja cerca de '+pasoTxt('b',L2.pb,esc(DEST.n))+'</p></div>';
  }else{
    h+='<div class="step"><i style="background:'+L1.l.color+'"></i><p>Baja cerca de '+pasoTxt('b',L1.pb,esc(DEST.n))+'</p></div>';
  }
  h+='<div class="step"><i></i><p>Camina <b>'+Math.round(op.walkB)+' m</b> hasta tu destino</p></div>';
  var tarifas=op.legs.map(function(g){return (INFO[g.l.id]||{}).tarifa;}).filter(Boolean);
  if(tarifas.length)h+='<p class="nota">Tarifa: '+tarifas.map(esc).join(' + ')+'</p>';
  if(OPS.length>1){
    h+='<div class="otras">';
    OPS.forEach(function(t,j){if(j===i)return;
      h+='<div class="row" data-j="'+j+'"><div class="badges">'+t.legs.map(function(g){return '<div class="badge" style="background:'+g.l.color+';color:'+txt(g.l.color)+'">'+esc(g.l.id)+'</div>';}).join('')+'</div><div><b>'+(t.tipo==='trasbordo'?'Combinando 2 líneas':'Otra opción: '+nombre(t.legs[0].l))+'</b><small>~'+min(t.t)+' en total · '+Math.round((t.walkA+t.walkB+t.walkT)/V_PIE)+' min caminando</small></div></div>';
    });
    h+='</div>';
  }
  h+='<div class="cal2"><button id="cmp">↗ Compartir</button><button id="sav">⭐ Guardar lugar</button><button id="cori">📍 Cambiar origen</button><button id="volver">← Líneas</button></div>';
  h+='<p class="nota">Estimación con los recorridos que tenemos: sin horarios oficiales. Micro a ~15 km/h, espera de ~'+ESPERA+' min por línea. Recorrido en micro: '+km.toFixed(1)+' km.</p>';
  el('body').innerHTML=h;
  ligar('[data-j]',function(n){mostrarOpcion(parseInt(n.getAttribute('data-j'),10),o);});
  el('volver').onclick=function(){eligiendo=null;DEST=null;panelLineas();};
  el('cori').onclick=cambiarOrigen;
  el('seg').onclick=function(){if(window.iniciarSeguir)iniciarSeguir(op,o);else aviso('Cargando…');};
  el('cmp').onclick=function(){compartir(resumen(op,o));};
  el('sav').onclick=function(){
    var nom=DEST.n==='el punto elegido'?'':DEST.n;
    nom=prompt('Nombre para guardar este lugar:',nom||'');
    if(nom&&nom.trim()){guardarLugar(nom.trim(),DEST.ll);aviso('Guardado en Mis lugares.');}
  };
  el('body').querySelectorAll('[data-geo]').forEach(function(n){
    var c=n.getAttribute('data-geo').split(',').map(Number);
    calleCerca(c,function(nom){n.textContent=nom;});
  });
  setSheet(false);
  encuadrar(L.latLngBounds(pts));
}
function resumen(op,o){
  var t='Para ir a '+DEST.n+' en micro: ';
  t+=op.legs.map(function(g){return 'Línea '+g.l.id;}).join(' y luego ');
  t+=' (~'+Math.round(op.t)+' min en total).';
  return t;
}

/* ===== buscador ===== */
var q=el('q'),sg=el('sugg'),tbusca=null;
function todosLugares(){return misLugares().map(function(x){return {n:x.n,ll:x.ll,ic:'⭐'};}).concat(BASE_LUGARES.map(function(x){return {n:x.n,ll:x.ll,ic:'📍'};})).concat(LUGARES_SITIO.map(function(x){return {n:x.n,ll:x.ll,ic:'📍'};}));}
function pintarSugg(items,extra){
  var h=items.map(function(d,i){return '<button data-i="'+i+'"><span class="ic">'+(d.ic||'📍')+'</span>'+esc(d.n)+'</button>';}).join('');
  if(extra)h+='<button disabled style="color:#5E6B64;font-weight:500">'+extra+'</button>';
  sg.innerHTML=h;sg.style.display=h?'block':'none';
  sg.querySelectorAll('button[data-i]').forEach(function(b){b.onclick=function(){
    var d=items[parseInt(b.getAttribute('data-i'),10)];
    q.value=d.n;sg.style.display='none';q.blur();irA(d.ll,d.n);
  };});
}
function sinTildes(s){return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
function listar(){
  var t=sinTildes(q.value.trim());
  el('clear').style.display=q.value.trim()?'block':'none';
  var base=todosLugares(),items;
  if(!t){
    items=base.filter(function(x){return x.ic==='⭐';}).concat(recientes().map(function(x){return {n:x.n,ll:x.ll,ic:'🕘'};})).concat(base.filter(function(x){return x.ic!=='⭐';}));
  }else items=base.filter(function(d){return sinTildes(d.n).indexOf(t)>-1;});
  var seen={};items=items.filter(function(x){if(seen[x.n])return false;seen[x.n]=1;return true;}).slice(0,8);
  pintarSugg(items,t.length>2?(navigator.onLine?'Buscando más lugares…':'Sin internet: solo lugares guardados'):'También puedes tocar el mapa para elegir un destino');
  clearTimeout(tbusca);
  if(t.length>2&&navigator.onLine)tbusca=setTimeout(function(){buscarOSM(q.value.trim(),items);},500);
}
function buscarOSM(t,base){
  var url='https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=es&viewbox=-64.80,-21.48,-64.66,-21.60&bounded=1&q='+encodeURIComponent(t+' Tarija');
  fetch(url).then(function(r){return r.json();}).then(function(js){
    if(q.value.trim()!==t)return;
    var ex=js.map(function(x){return {n:x.display_name.split(',').slice(0,2).join(',').trim(),ll:[parseFloat(x.lat),parseFloat(x.lon)],ic:'🔎'};});
    pintarSugg(base.concat(ex),ex.length||base.length?'':'Sin resultados. Toca el mapa para elegir el destino.');
  }).catch(function(){pintarSugg(base,'No se pudo buscar más lugares. Toca el mapa para elegir el destino.');});
}
q.addEventListener('focus',listar);q.addEventListener('input',listar);
el('clear').onclick=function(){q.value='';sg.style.display='none';el('clear').style.display='none';DEST=null;eligiendo=null;panelLineas();};
map.on('click',function(e){
  if(AJUSTE&&window.clickAjuste){clickAjuste(e);return;}
  if(window.REC&&REC.on)return;
  if(window.SEG&&SEG)return;
  if(sg.style.display==='block'){sg.style.display='none';q.blur();return;}
  var ll=[e.latlng.lat,e.latlng.lng];
  if(eligiendo==='origen'){
    eligiendo=null;ORIGEN={ll:ll,tipo:'mapa'};
    if(DEST)mostrarResultado(ll);return;
  }
  q.value='Punto elegido en el mapa';irA(ll,'el punto elegido');
});

/* ===== GPS ===== */
function fijarYo(p){
  yoLL=L.latLng(p.coords.latitude,p.coords.longitude);
  if(yo)yo.setLatLng(yoLL);else yo=L.marker(yoLL,{icon:L.divIcon({className:'',html:'<div class="me"></div>',iconSize:[18,18]}),interactive:false}).addTo(map);
}
function ubicar(despues){
  if(!navigator.geolocation){aviso('Tu navegador no permite usar el GPS.');return;}
  var b=el('gps');b.classList.add('busy');
  navigator.geolocation.getCurrentPosition(function(p){
    b.classList.remove('busy');fijarYo(p);ORIGEN=null;
    if(typeof despues==='function')despues();else{map.setView(yoLL,16);aviso('Ubicación encontrada');}
  },function(e){
    b.classList.remove('busy');
    aviso(e.code===1?'Permite el acceso a tu ubicación en el navegador.':'No pudimos obtener tu ubicación. Revisa tu GPS e intenta otra vez.');
  },{enableHighAccuracy:true,timeout:12000,maximumAge:15000});
}
el('gps').onclick=function(){
  if(window.SEG&&SEG){SEG.centrar=true;if(SEG.pos)map.setView(SEG.pos,17);return;}
  ubicar();
};
el('handle').onclick=function(){setSheet(!el('sheet').classList.contains('min'));};
window.addEventListener('resize',ajustarGps);

/* ===== estado de conexión y modo sin internet ===== */
function estadoRed(){el('net').style.display=navigator.onLine?'none':'block';document.body.classList.toggle('off',!navigator.onLine);}
window.addEventListener('online',estadoRed);window.addEventListener('offline',estadoRed);
if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost')){
  navigator.serviceWorker.register('sw.js').catch(function(){});
}

/* ===== arranque ===== */
function cargarScript(src){return new Promise(function(res){var s=document.createElement('script');s.src=src;s.onload=res;s.onerror=res;document.body.appendChild(s);});}
estadoRed();
Promise.all([cargarArchivos(),cargarScript('grabar.js'),cargarScript('seguir.js')]).then(function(){
  aplicarCal();
  if(AJUSTE)return cargarScript('ajuste.js').then(function(){panelAjuste();});
  panelLineas();
  encuadrar(L.latLngBounds([[-21.575,-64.775],[-21.50,-64.68]]));
}).then(function(){setTimeout(ajustarGps,120);});
