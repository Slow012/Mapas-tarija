/* Grabadora de recorridos reales con GPS.
   Una persona se sube a un micro, graba el recorrido y lo envía; el administrador lo importa
   (ajuste.js) y pasa a reemplazar el dibujo del plano de 2007 en esa línea. */
var REC={on:false,linea:null,sel:null,pts:[],t0:0,dist:0,acc:0,wid:null,lock:null,timer:null,cap:L.layerGroup().addTo(map),poly:null};

function recGuardados(){return leer('mr_grab',[]);}
function dm(a,b){var p=xy(a),q=xy(b);return Math.hypot(p[0]-q[0],p[1]-q[1]);}
/* simplifica el recorrido (Douglas-Peucker, tolerancia en metros) */
function simplificarRec(pts,tol){
  if(pts.length<3)return pts.slice();
  var P=pts.map(xy),keep=new Array(pts.length),stack=[[0,pts.length-1]],i;
  keep[0]=keep[pts.length-1]=true;
  while(stack.length){
    var r=stack.pop(),a=P[r[0]],b=P[r[1]],dx=b[0]-a[0],dy=b[1]-a[1],L2=dx*dx+dy*dy||1e-9,mx=0,mi=-1;
    for(i=r[0]+1;i<r[1];i++){
      var t=Math.max(0,Math.min(1,((P[i][0]-a[0])*dx+(P[i][1]-a[1])*dy)/L2));
      var d=Math.hypot(P[i][0]-(a[0]+t*dx),P[i][1]-(a[1]+t*dy));
      if(d>mx){mx=d;mi=i;}
    }
    if(mx>tol&&mi>0){keep[mi]=true;stack.push([r[0],mi],[mi,r[1]]);}
  }
  return pts.filter(function(p,k){return keep[k];});
}
function kmDe(pts){var s=0;for(var i=1;i<pts.length;i++)s+=dm(pts[i-1],pts[i]);return s/1000;}
function fechaHoy(){var d=new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);}

function panelGrabar(id){
  panelActual='grabar';
  if(REC.on){panelEnCurso();return;}
  capaX.clearLayers();dibujar(null);
  if(id)REC.sel=id;
  var tmp=leer('mr_rec_tmp',null),h='<h2>🔴 Grabar un recorrido</h2>';
  if(tmp&&tmp.pts&&tmp.pts.length>2){
    h+='<div class="msg">Quedó una grabación sin terminar de la Línea '+esc(tmp.linea)+' ('+tmp.pts.length+' puntos, '+kmDe(tmp.pts).toFixed(1)+' km).</div>'+
       '<div class="cal2"><button id="rtmp">Terminar y guardar</button><button id="dtmp">Descartar</button></div>';
  }
  h+='<p class="nota" style="font-size:14px">Súbete al micro, elige la línea y toca «Empezar». Deja la pantalla encendida y esta página abierta hasta llegar al final. Con tu recorrido real corregimos el mapa para todos.</p>';
  h+='<div class="chips">';
  LINEAS.forEach(function(l){var on=REC.sel===l.id;h+='<button class="chip" data-l="'+esc(l.id)+'" style="background:'+l.color+';color:'+txt(l.color)+';border-color:'+(on?'#14201A':'transparent')+'">'+esc(l.id)+'</button>';});
  h+='<button class="chip" data-l="+" style="background:#DDE3DE">＋ Otra</button></div>';
  h+='<div class="cal2"><button id="ini"'+(REC.sel?'':' disabled style="opacity:.5"')+'>'+(REC.sel?'🔴 Empezar en la Línea '+esc(REC.sel):'Elige una línea')+'</button><span></span></div>';
  var g=recGuardados();
  if(g.length){
    h+='<h2 style="margin-top:8px">Mis recorridos</h2>';
    g.forEach(function(r,i){
      var l=buscarLinea(r.linea),c=l?l.color:colorDe(r.linea);
      h+='<div class="row" data-v="'+i+'"><div class="badge" style="background:'+c+';color:'+txt(c)+'">'+esc(r.linea)+'</div><div style="flex:1"><b>Línea '+esc(r.linea)+' · '+r.km.toFixed(1)+' km</b><small>'+esc(r.fecha)+' · '+r.min+' min · toca para ver</small></div><button class="x" data-s="'+i+'" aria-label="Enviar">↗</button><button class="x" data-d="'+i+'" aria-label="Borrar">✕</button></div>';
    });
    h+='<p class="nota">Toca ↗ para enviar el recorrido (WhatsApp, correo…). Solo contiene la forma de la ruta, sin horas ni datos tuyos.</p>';
  }
  h+='<button class="back" id="volver">← Líneas</button>';
  el('body').innerHTML=h;el('volver').onclick=panelLineas;
  ligar('[data-l]',function(n){
    var v=n.getAttribute('data-l');
    if(v==='+'){
      var nom=prompt('Nombre o número de la línea nueva (máximo 4 caracteres):');
      if(!nom)return;nom=nom.trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);
      if(!nom)return;REC.sel=nom;
    }else REC.sel=v;
    panelGrabar();
  });
  if(el('ini'))el('ini').onclick=empezarRec;
  if(el('rtmp'))el('rtmp').onclick=function(){REC.linea=tmp.linea;REC.pts=tmp.pts;REC.dist=tmp.dist||0;REC.t0=tmp.t0||Date.now();terminarRec(true);};
  if(el('dtmp'))el('dtmp').onclick=function(){try{localStorage.removeItem('mr_rec_tmp');}catch(e){}panelGrabar();};
  ligar('[data-v]',function(n,ev){
    if(ev.target.getAttribute('data-s')!==null||ev.target.getAttribute('data-d')!==null)return;
    verRec(g[parseInt(n.getAttribute('data-v'),10)]);
  });
  ligar('[data-s]',function(n,ev){ev.stopPropagation();enviarRec(g[parseInt(n.getAttribute('data-s'),10)]);});
  ligar('[data-d]',function(n,ev){
    ev.stopPropagation();
    if(!confirm('¿Borrar este recorrido?'))return;
    var b=recGuardados();b.splice(parseInt(n.getAttribute('data-d'),10),1);guardar('mr_grab',b);panelGrabar();
  });
  setSheet(false);
}
function verRec(r){
  capaX.clearLayers();
  L.polyline(r.pts,{color:'#fff',weight:9,opacity:.9,interactive:false}).addTo(capaX);
  L.polyline(r.pts,{color:'#E4007C',weight:5,interactive:false}).addTo(capaX);
  encuadrar(L.latLngBounds(r.pts));
}
function enviarRec(r){
  var datos={v:1,linea:r.linea,fecha:r.fecha,km:+r.km.toFixed(2),min:r.min,pts:r.pts};
  var json=JSON.stringify(datos),nombreArch='recorrido-'+r.linea+'-'+r.fecha+'.json';
  var texto='Recorrido real de la Línea '+r.linea+' ('+r.km.toFixed(1)+' km) grabado con MicroRuta Tarija.';
  try{
    var f=new File([json],nombreArch,{type:'application/json'});
    if(navigator.canShare&&navigator.canShare({files:[f]})){navigator.share({files:[f],title:'Recorrido Línea '+r.linea,text:texto}).catch(function(){});return;}
  }catch(e){}
  var b=new Blob([json],{type:'application/json'}),a=document.createElement('a');
  a.href=URL.createObjectURL(b);a.download=nombreArch;document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},800);
  aviso('Se descargó el archivo '+nombreArch+'. Envíalo por WhatsApp o correo.');
}

/* --- grabación en curso --- */
function pedirLock(){
  if(navigator.wakeLock)navigator.wakeLock.request('screen').then(function(l){REC.lock=l;}).catch(function(){});
}
document.addEventListener('visibilitychange',function(){if(REC.on&&document.visibilityState==='visible')pedirLock();});
function empezarRec(){
  if(!navigator.geolocation){aviso('Tu navegador no permite usar el GPS.');return;}
  if(!REC.sel)return;
  REC.on=true;REC.linea=REC.sel;REC.pts=[];REC.dist=0;REC.acc=0;REC.salto=null;REC.nsalto=0;REC.t0=Date.now();
  REC.cap.clearLayers();capaX.clearLayers();dibujar(null);
  REC.poly=L.polyline([],{color:'#E4007C',weight:6,opacity:.9}).addTo(REC.cap);
  REC.wid=navigator.geolocation.watchPosition(onPosRec,function(e){
    aviso(e.code===1?'Permite el acceso a tu ubicación para grabar.':'No hay señal de GPS todavía…');
  },{enableHighAccuracy:true,maximumAge:0,timeout:30000});
  pedirLock();
  REC.timer=setInterval(statsRec,1000);
  panelEnCurso();
}
function onPosRec(p){
  REC.acc=p.coords.accuracy;
  fijarYo(p);
  if(p.coords.accuracy>40){statsRec();return;}
  var ll=[+p.coords.latitude.toFixed(6),+p.coords.longitude.toFixed(6)];
  if(REC.pts.length){
    var d=dm(REC.pts[REC.pts.length-1],ll);
    if(d<12)return;
    if(d>600){
      /* un salto aislado se ignora; si las lecturas siguientes lo confirman, era la anterior la mala
         (o se perdió la señal un rato) */
      var conf=REC.salto&&dm(REC.salto,ll)<200;
      REC.salto=ll;REC.nsalto=conf?REC.nsalto+1:1;
      if(REC.nsalto<3)return;
      if(REC.pts.length<5){REC.pts=[];REC.dist=0;REC.poly.setLatLngs([]);}
      d=0;
    }
    REC.salto=null;REC.nsalto=0;
    REC.dist+=d;
  }
  REC.pts.push(ll);REC.poly.addLatLng(ll);
  map.panTo(ll,{animate:true});
  if(REC.pts.length%8===0)guardar('mr_rec_tmp',{linea:REC.linea,pts:REC.pts,dist:REC.dist,t0:REC.t0});
  statsRec();
}
function statsRec(){
  var n=el('rs');if(!n)return;
  var seg=Math.round((Date.now()-REC.t0)/1000);
  n.innerHTML='<div><strong>'+(REC.dist/1000).toFixed(2)+' km</strong>recorridos</div><div><strong>'+Math.floor(seg/60)+':'+('0'+(seg%60)).slice(-2)+'</strong>tiempo</div><div><strong>'+REC.pts.length+'</strong>puntos</div>';
  var a=el('ra');if(a)a.textContent=REC.acc?(REC.acc>40?'Señal GPS débil (±'+Math.round(REC.acc)+' m): espera o acércate a una ventana.':'Señal GPS buena (±'+Math.round(REC.acc)+' m).'):'Buscando señal GPS…';
}
function panelEnCurso(){
  panelActual='grabando';
  var l=buscarLinea(REC.linea),c=l?l.color:colorDe(REC.linea);
  var h='<h2>🔴 Grabando Línea '+esc(REC.linea)+'</h2><div class="times" id="rs"></div><div class="msg" id="ra"></div>'+
    '<p class="nota">Deja esta página abierta y la pantalla encendida (la mantenemos despierta). Si cambias de aplicación el celular puede pausar el GPS.</p>'+
    '<div class="cal2"><button id="fin" style="background:#1B6B4A;color:#fff">■ Terminar y guardar</button><button id="can">Cancelar</button></div>';
  el('body').innerHTML=h;statsRec();
  el('fin').onclick=function(){terminarRec(false);};
  el('can').onclick=function(){if(confirm('¿Cancelar y borrar esta grabación?'))detenerRec(true);};
  setSheet(false);
}
function detenerRec(borrar){
  if(REC.wid!==null)navigator.geolocation.clearWatch(REC.wid);
  clearInterval(REC.timer);REC.wid=null;REC.on=false;
  if(REC.lock){try{REC.lock.release();}catch(e){}REC.lock=null;}
  REC.cap.clearLayers();
  if(borrar){try{localStorage.removeItem('mr_rec_tmp');}catch(e){}panelGrabar();}
}
function terminarRec(desdeTmp){
  var pts=REC.pts.slice(),km=kmDe(pts),min=Math.max(1,Math.round((Date.now()-REC.t0)/60000)),linea=REC.linea;
  if(!desdeTmp)detenerRec(false);
  if(pts.length<8||km<0.3){
    aviso('El recorrido es muy corto para guardarlo (menos de 300 m).');
    try{localStorage.removeItem('mr_rec_tmp');}catch(e){}
    panelGrabar();return;
  }
  var s=simplificarRec(pts,5),g=recGuardados();
  g.unshift({linea:linea,fecha:fechaHoy(),km:kmDe(s),min:min,pts:s});
  guardar('mr_grab',g.slice(0,30));
  try{localStorage.removeItem('mr_rec_tmp');}catch(e){}
  aviso('¡Recorrido guardado! Toca ↗ para enviarlo.');
  panelGrabar();verRec(g[0]);
}
