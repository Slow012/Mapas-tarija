/* Modo «Seguir ruta»: muestra solo el viaje elegido y avanza paso a paso con el GPS. */
var SEG=null;

function armarPasos(op,o,d){
  var pasos=[],desde=o;
  op.legs.forEach(function(leg){
    var tr=leg.l.tr[leg.k],pa=puntoEn(tr,leg.a),pb=puntoEn(tr,leg.b);
    var pts=subtrazo(tr,leg.a,leg.b);
    if(leg.a.s>leg.b.s)pts.reverse(); /* de donde subes a donde bajas */
    pasos.push({tipo:'pie',a:desde,b:pa,pts:[desde,pa],linea:leg.l});
    pasos.push({tipo:'micro',a:pa,b:pb,pts:pts,linea:leg.l,leg:leg});
    desde=pb;
  });
  pasos.push({tipo:'pie',a:desde,b:d,pts:[desde,d],linea:null});
  return pasos;
}
/* dibujo del camino a pie por las calles (si no hay internet queda la línea recta) */
function caminoPie(p){
  if(!navigator.onLine)return;
  var cs=lonlat(p.a)+';'+lonlat(p.b),q='?overview=full&geometries=geojson';
  Promise.all([
    pedirJSON('https://routing.openstreetmap.de/routed-foot/route/v1/foot/'+cs+q),
    pedirJSON('https://router.project-osrm.org/route/v1/driving/'+cs+q)
  ]).then(function(rs){
    var best=null;
    rs.forEach(function(js){var r=js&&js.code==='Ok'&&js.routes&&js.routes[0];if(r&&r.geometry&&(!best||r.distance<best.distance))best=r;});
    if(!best||!SEG||SEG.pasos.indexOf(p)<0)return;
    p.pts=[p.a].concat(best.geometry.coordinates.map(function(c){return [c[1],c[0]];}),[p.b]);
    dibujarSeguir();
  });
}
function dibujarSeguir(){
  capaX.clearLayers();
  SEG.pasos.forEach(function(p,i){
    if(i<SEG.i)return; /* lo ya recorrido desaparece */
    var actual=i===SEG.i,color=p.tipo==='micro'?p.linea.color:'#14201A';
    if(p.tipo==='micro'){
      L.polyline(p.pts,{color:'#14201A',weight:actual?13:7,opacity:actual?.85:.35,interactive:false}).addTo(capaX);
      L.polyline(p.pts,{color:color,weight:actual?8:4,opacity:actual?1:.6,interactive:false}).addTo(capaX);
    }else L.polyline(p.pts,{color:color,weight:actual?6:4,opacity:actual?1:.45,dashArray:'2 10',interactive:false}).addTo(capaX);
    if(actual)L.marker(p.b,{icon:L.divIcon({className:'',html:'<div class="meta"></div>',iconSize:[24,24]}),interactive:false}).addTo(capaX);
  });
  L.marker(SEG.pasos[SEG.pasos.length-1].b,{icon:destPin,interactive:false}).addTo(capaX);
}
function metros(m){return m>=1000?(m/1000).toFixed(1)+' km':Math.round(m/10)*10+' m';}
function textoPaso(){
  var p=SEG.pasos[SEG.i],ultimo=SEG.i===SEG.pasos.length-1;
  if(p.tipo==='micro')return 'Ve en la <b>'+nombre(p.linea)+'</b> hasta el punto marcado';
  if(ultimo)return 'Camina hasta tu destino';
  return 'Camina y sube a la <b>'+nombre(p.linea)+'</b>';
}
function panelSeguir(){
  panelActual='siguiendo';
  var p=SEG.pasos[SEG.i];
  var h='<div class="paso"><div class="badge" style="background:'+(p.tipo==='micro'?p.linea.color:'#DDE3DE')+';color:'+(p.tipo==='micro'?txt(p.linea.color):'#14201A')+'">'+(p.tipo==='micro'?esc(p.linea.id):'🚶')+'</div><div><small>Paso '+(SEG.i+1)+' de '+SEG.pasos.length+'</small><p>'+textoPaso()+'</p></div></div>';
  h+='<div class="falta" id="falta">Buscando tu posición…</div>';
  if(p.tipo==='micro')h+='<p class="nota">El plano no indica el sentido: pregunta al chofer si va hacia tu parada.</p>';
  h+='<div class="cal2"><button id="sig">'+(SEG.i===SEG.pasos.length-1?'✓ Llegué':'Siguiente paso ›')+'</button><button id="salir">✕ Salir</button></div>';
  if(SEG.i>0)h+='<button class="back" id="ant">‹ Paso anterior</button>';
  el('body').innerHTML=h;
  el('sig').onclick=function(){irPaso(SEG.i+1);};
  el('salir').onclick=terminarSeguir;
  if(el('ant'))el('ant').onclick=function(){irPaso(SEG.i-1);};
  setSheet(false);actualizarFalta();
}
function actualizarFalta(){
  if(!SEG||!SEG.pos)return;
  var p=SEG.pasos[SEG.i],n=el('falta');if(!n)return;
  var a=xy(SEG.pos),b=xy(p.b),recta=Math.hypot(a[0]-b[0],a[1]-b[1]),m=recta,cerca=false;
  if(p.tipo==='micro'){
    var g=p.leg.l.g[p.leg.k],pr=mejorProy(g,a);
    if(pr.d<120)m=Math.abs(pr.s-p.leg.b.s);
    cerca=m<300;
  }
  n.textContent=cerca?'🔔 Prepárate para bajar: faltan '+metros(m):'Faltan '+metros(m);
  n.classList.toggle('cerca',cerca);
  if(cerca&&!SEG.avisado){SEG.avisado=true;if(navigator.vibrate)navigator.vibrate([400,150,400]);}
}
function onPosSeguir(pos){
  if(!SEG)return;
  fijarYo(pos);
  SEG.pos=[pos.coords.latitude,pos.coords.longitude];
  if(SEG.centrar)map.setView(SEG.pos,Math.max(map.getZoom(),16),{animate:true});
  var p=SEG.pasos[SEG.i],a=xy(SEG.pos),b=xy(p.b),d=Math.hypot(a[0]-b[0],a[1]-b[1]);
  /* avanza solo si la señal es buena y llegaste */
  if(pos.coords.accuracy<=40&&d<(p.tipo==='micro'?60:30)&&SEG.i<SEG.pasos.length-1){irPaso(SEG.i+1);return;}
  actualizarFalta();
}
function irPaso(i){
  if(i>=SEG.pasos.length){terminarSeguir();aviso('¡Llegaste!');return;}
  SEG.i=Math.max(0,i);SEG.avisado=false;
  dibujarSeguir();panelSeguir();
  if(!SEG.pos)encuadrar(L.latLngBounds(SEG.pasos[SEG.i].pts));
}
function pantallaActiva(){
  if(SEG&&navigator.wakeLock)navigator.wakeLock.request('screen').then(function(l){if(SEG)SEG.lock=l;else l.release();}).catch(function(){});
}
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')pantallaActiva();});
function iniciarSeguir(op,o){
  SEG={op:op,o:o,i:0,pasos:armarPasos(op,o,DEST.ll),centrar:true,pos:null,wid:null,lock:null};
  document.body.classList.add('siguiendo');
  dibujar('__ruta');sg.style.display='none';
  SEG.pasos.forEach(function(p){if(p.tipo==='pie')caminoPie(p);});
  irPaso(0);
  if(navigator.geolocation){
    SEG.wid=navigator.geolocation.watchPosition(onPosSeguir,function(e){
      var n=el('falta');if(n)n.textContent=e.code===1?'Permite el acceso a tu ubicación, o avanza con «Siguiente paso».':'Sin señal de GPS: avanza con «Siguiente paso».';
    },{enableHighAccuracy:true,maximumAge:3000,timeout:20000});
  }
  pantallaActiva();
}
function terminarSeguir(){
  if(!SEG)return;
  var s=SEG;SEG=null;
  if(s.wid!==null)navigator.geolocation.clearWatch(s.wid);
  if(s.lock){try{s.lock.release();}catch(e){}}
  document.body.classList.remove('siguiendo');
  var i=OPS.indexOf(s.op);
  mostrarOpcion(i<0?0:i,s.o);
}
map.on('dragstart',function(){if(SEG)SEG.centrar=false;});
