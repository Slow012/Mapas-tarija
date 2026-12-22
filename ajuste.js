/* Herramientas del administrador (solo se cargan con ?ajuste=1):
   alinear las líneas con el mapa, pegarlas a las calles e importar recorridos grabados con GPS. */
var paresL=L.layerGroup().addTo(map);
/* ===== modo ajuste (?ajuste=1) ===== */
var pares=[], marcando=null, pend=null, pendMk=null, modoAfin=false, radio=60, cancelar=false, snapOcupado=false;

function icoS(){return L.divIcon({className:'',html:'<div class="mk-s"></div>',iconSize:[16,16]});}
function icoT(){return L.divIcon({className:'',html:'<div class="mk-t"></div>',iconSize:[18,18]});}
function crearPar(s,t){
  var p={s:s,t:t};
  p.ln=L.polyline([s,t],{color:'#14201A',weight:2,dashArray:'4 4',interactive:false}).addTo(paresL);
  p.ms=L.marker(s,{icon:icoS(),draggable:true}).addTo(paresL);
  p.mt=L.marker(t,{icon:icoT(),draggable:true}).addTo(paresL);
  function sync(){var a=p.ms.getLatLng(),b=p.mt.getLatLng();p.s=[a.lat,a.lng];p.t=[b.lat,b.lng];p.ln.setLatLngs([a,b]);}
  p.ms.on('drag',sync);p.mt.on('drag',sync);p.ms.on('dragend',sync);p.mt.on('dragend',sync);
  pares.push(p);
}
function limpiarPares(){paresL.clearLayers();pares=[];pend=null;pendMk=null;marcando=null;}
function clickAjuste(e){
  var ll=[e.latlng.lat,e.latlng.lng];
  if(marcando==='s'){
    pend=ll;pendMk=L.marker(ll,{icon:icoS(),interactive:false}).addTo(paresL);marcando='t';panelAjuste();aviso('Ahora toca dónde debería estar en la calle.');
  }else if(marcando==='t'){
    if(pendMk)paresL.removeLayer(pendMk);
    crearPar(pend,ll);pend=null;pendMk=null;marcando=null;panelAjuste();
  }
}

/* Ajuste a partir de pares (S = donde se ve ahora, T = donde debería estar). Devuelve [a,b,c,d,e,f]. */
function similitud(S,T){
  var n=S.length,i,scx=0,scy=0,tcx=0,tcy=0;
  for(i=0;i<n;i++){scx+=S[i][0];scy+=S[i][1];tcx+=T[i][0];tcy+=T[i][1];}
  scx/=n;scy/=n;tcx/=n;tcy/=n;
  var num1=0,num2=0,den=0;
  for(i=0;i<n;i++){
    var sx=S[i][0]-scx,sy=S[i][1]-scy,tx=T[i][0]-tcx,ty=T[i][1]-tcy;
    num1+=sx*tx+sy*ty;num2+=sx*ty-sy*tx;den+=sx*sx+sy*sy;
  }
  if(den<1e-6)return [1,0,0,1,tcx-scx,tcy-scy];
  var a=num1/den,c=num2/den,b=-c,d=a;
  return [a,b,c,d,tcx-(a*scx+b*scy),tcy-(c*scx+d*scy)];
}
function afin(S,T){
  var n=S.length,i,scx=0,scy=0,tcx=0,tcy=0;
  for(i=0;i<n;i++){scx+=S[i][0];scy+=S[i][1];tcx+=T[i][0];tcy+=T[i][1];}
  scx/=n;scy/=n;tcx/=n;tcy/=n;
  var sxx=0,sxy=0,syy=0,ax=0,ay=0,bx=0,by=0;
  for(i=0;i<n;i++){
    var sx=S[i][0]-scx,sy=S[i][1]-scy,tx=T[i][0]-tcx,ty=T[i][1]-tcy;
    sxx+=sx*sx;sxy+=sx*sy;syy+=sy*sy;ax+=sx*tx;ay+=sy*tx;bx+=sx*ty;by+=sy*ty;
  }
  var det=sxx*syy-sxy*sxy;
  if(sxx*syy<=0||det<1e-4*sxx*syy)return null; /* puntos casi en línea recta */
  var a=(ax*syy-ay*sxy)/det,b=(ay*sxx-ax*sxy)/det,c=(bx*syy-by*sxy)/det,d=(by*sxx-bx*sxy)/det;
  return [a,b,c,d,tcx-(a*scx+b*scy),tcy-(c*scx+d*scy)];
}
function ajusteDePares(){
  var n=pares.length;if(!n)return null;
  var S=pares.map(function(p){return xy(p.s);}),T=pares.map(function(p){return xy(p.t);});
  if(n===1)return [1,0,0,1,T[0][0]-S[0][0],T[0][1]-S[0][1]];
  if(modoAfin&&n>=3){var M=afin(S,T);if(M)return M;aviso('Los puntos están casi en línea: se usó mover/girar/escalar.');}
  return similitud(S,T);
}
function comp(F,M){
  return [F[0]*M[0]+F[1]*M[2],F[0]*M[1]+F[1]*M[3],F[2]*M[0]+F[3]*M[2],F[2]*M[1]+F[3]*M[3],
          F[0]*M[4]+F[1]*M[5]+F[4],F[2]*M[4]+F[3]*M[5]+F[5]];
}
function guardarLocal(){
  try{localStorage.setItem('mr_cal3',JSON.stringify({cal:CAL,tr:TR}));}catch(e){}
  try{if(SNAP)localStorage.setItem('mr_snap2',JSON.stringify(SNAP));else localStorage.removeItem('mr_snap2');}catch(e){}
  try{if(REAL)localStorage.setItem('mr_real2',JSON.stringify(REAL));else localStorage.removeItem('mr_real2');}catch(e){}
}
function aplicarPares(){
  var F=ajusteDePares();
  if(!F){aviso('Marca al menos 1 par de puntos.');return;}
  HIST.push({cal:CAL.slice(),tr:TR?JSON.parse(JSON.stringify(TR)):null});
  CAL=comp(F,CAL);
  if(TR)Object.keys(TR).forEach(function(id){TR[id]=TR[id].map(function(M){return M?comp(F,M):M;});});
  SNAP=null;VISTA='cal';
  limpiarPares();aplicarCal();dibujar(null);guardarLocal();
  aviso('Alineado aplicado. Si falta, marca otros puntos y repite.');
  panelAjuste();
}
function deshacer(){
  if(!HIST.length){aviso('No hay nada que deshacer.');return;}
  var h=HIST.pop();CAL=h.cal;TR=h.tr;SNAP=null;VISTA='cal';
  limpiarPares();aplicarCal();dibujar(null);guardarLocal();panelAjuste();
}
function restablecer(){
  CAL=[1,0,0,1,0,0];TR=null;SNAP=null;VISTA='cal';HIST=[];limpiarPares();
  try{localStorage.removeItem('mr_cal3');localStorage.removeItem('mr_cal2');localStorage.removeItem('mr_snap2');}catch(e){}
  aplicarCal();dibujar(null);panelAjuste();
}
function descargar(nombreArch,obj){
  var b=new Blob([JSON.stringify(obj,function(k,v){return typeof v==='number'?Math.round(v*1e7)/1e7:v;})],{type:'application/json'});
  var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=nombreArch;
  document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},800);
}

/* ===== alineado automático contra las calles de OpenStreetMap =====
   1) baja las calles (Overpass) y arma un mapa de "distancia a la calle más cercana";
   2) busca el desplazamiento, giro y escala que dejan las líneas lo más pegadas a calles;
   3) refina con una deformación afín y después corrige cada trazo por separado (poco y con límites). */
var CAMPO=null, autoOcupado=false, calAntes=null;
var GX0=-7300,GY0=-7200,GX1=7300,GY1=6200,RES=10;
var AN=[(-64.73426+64.73)*KLNG,(-21.53392-LAT0)*KLAT]; /* Plaza Luis de Fuentes, ancla de giro/escala */
var OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://overpass.private.coffee/api/interpreter'];
var QCALLES='[out:json][timeout:90];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](-21.60,-64.80,-21.48,-64.66);out geom;';

function construirCampo(els){
  var w=Math.ceil((GX1-GX0)/RES),h=Math.ceil((GY1-GY0)/RES),g=new Float32Array(w*h),i,x,y,k;
  for(i=0;i<g.length;i++)g[i]=1e4;
  els.forEach(function(wy){
    var gm=wy.geometry;if(!gm)return;
    for(var s=0;s<gm.length-1;s++){
      var a=xy([gm[s].lat,gm[s].lon]),b=xy([gm[s+1].lat,gm[s+1].lon]);
      var L=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.ceil(L/4));
      for(var j=0;j<=n;j++){
        var px=a[0]+(b[0]-a[0])*j/n,py=a[1]+(b[1]-a[1])*j/n,cx=Math.floor((px-GX0)/RES),cy=Math.floor((py-GY0)/RES);
        if(cx>=0&&cy>=0&&cx<w&&cy<h)g[cy*w+cx]=0;
      }
    }
  });
  var D2=1.41421356,v;
  for(y=0;y<h;y++)for(x=0;x<w;x++){
    k=y*w+x;v=g[k];
    if(x>0&&g[k-1]+1<v)v=g[k-1]+1;
    if(y>0){
      if(g[k-w]+1<v)v=g[k-w]+1;
      if(x>0&&g[k-w-1]+D2<v)v=g[k-w-1]+D2;
      if(x<w-1&&g[k-w+1]+D2<v)v=g[k-w+1]+D2;
    }
    g[k]=v;
  }
  for(y=h-1;y>=0;y--)for(x=w-1;x>=0;x--){
    k=y*w+x;v=g[k];
    if(x<w-1&&g[k+1]+1<v)v=g[k+1]+1;
    if(y<h-1){
      if(g[k+w]+1<v)v=g[k+w]+1;
      if(x<w-1&&g[k+w+1]+D2<v)v=g[k+w+1]+D2;
      if(x>0&&g[k+w-1]+D2<v)v=g[k+w-1]+D2;
    }
    g[k]=v*RES;
  }
  return {g:g,w:w,h:h};
}
function cargarCalles(){
  if(CAMPO)return Promise.resolve(CAMPO);
  var i=0;
  function intentar(){
    if(i>=OVERPASS.length)return Promise.reject(new Error('sin_calles'));
    var url=OVERPASS[i++];
    progreso('Descargando las calles de OpenStreetMap ('+i+'/'+OVERPASS.length+')…',0.05);
    var ctl=(typeof AbortController!=='undefined')?new AbortController():null;
    var to=setTimeout(function(){if(ctl)ctl.abort();},90000);
    return fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(QCALLES),signal:ctl?ctl.signal:undefined})
      .then(function(r){clearTimeout(to);if(!r.ok)throw new Error('http '+r.status);return r.json();})
      .then(function(js){
        if(!js.elements||!js.elements.length)throw new Error('vacío');
        progreso('Procesando las calles…',0.12);
        return esperar(30).then(function(){CAMPO=construirCampo(js.elements);return CAMPO;});
      })
      .catch(function(){clearTimeout(to);return intentar();});
  }
  return intentar();
}
function dcalle(x,y){
  var C=CAMPO,fx=(x-GX0)/RES-0.5,fy=(y-GY0)/RES-0.5;
  if(fx<0||fy<0||fx>=C.w-1||fy>=C.h-1)return 500;
  var ix=fx|0,iy=fy|0,ux=fx-ix,uy=fy-iy,g=C.g,k=iy*C.w+ix;
  return (g[k]*(1-ux)+g[k+1]*ux)*(1-uy)+(g[k+C.w]*(1-ux)+g[k+C.w+1]*ux)*uy;
}
/* muestras de los trazos originales, cada `paso` metros; rangos contiguos por trazo */
function muestrasBase(paso){
  var X=[],Y=[],rng=[];
  LINEAS.forEach(function(l,li){l.base.forEach(function(t,k){
    var a0=X.length,P=t.map(xy);
    for(var i=0;i<P.length-1;i++){
      var L=Math.hypot(P[i+1][0]-P[i][0],P[i+1][1]-P[i][1]),n=Math.max(1,Math.round(L/paso));
      for(var j=0;j<n;j++){X.push(P[i][0]+(P[i+1][0]-P[i][0])*j/n);Y.push(P[i][1]+(P[i+1][1]-P[i][1])*j/n);}
    }
    rng.push({li:li,k:k,a:a0,b:X.length});
  });});
  return {X:Float64Array.from(X),Y:Float64Array.from(Y),n:X.length,rng:rng};
}
function mSim(tx,ty,th,s,ax,ay){
  var c=s*Math.cos(th),sn=s*Math.sin(th);
  return [c,-sn,sn,c,ax+tx-(c*ax-sn*ay),ay+ty-(sn*ax+c*ay)];
}
function costoM(M,S,cap,paso,a,b){
  var tot=0,c=0;
  for(var i=a||0;i<(b===undefined?S.n:b);i+=paso){
    var x=M[0]*S.X[i]+M[1]*S.Y[i]+M[4],y=M[2]*S.X[i]+M[3]*S.Y[i]+M[5],d=dcalle(x,y);
    tot+=d<cap?d:cap;c++;
  }
  return c?tot/c:cap;
}
/* búsqueda por patrones: prueba +/- paso en cada parámetro y reduce el paso a la mitad */
function patron(p,costo,pasos,minimos){
  var best=costo(p),paso=pasos.slice(),it=0,i,sg;
  while(it++<600){
    var mov=false;
    for(i=0;i<p.length;i++)for(sg=-1;sg<=1;sg+=2){
      var q=p.slice();q[i]+=sg*paso[i];
      var c=costo(q);
      if(c<best-1e-9){best=c;p=q;mov=true;}
    }
    if(!mov){
      var fin=true;
      for(i=0;i<paso.length;i++){paso[i]/=2;if(paso[i]>minimos[i])fin=false;}
      if(fin)break;
    }
  }
  return {p:p,c:best};
}
function busquedaGruesa(S){
  var R=800,P=40,ths=[-6,-4.5,-3,-1.5,0,1.5,3,4.5,6],ss=[0.88,0.91,0.94,0.97,1,1.03,1.06,1.09,1.12];
  var paso=Math.max(1,Math.ceil(S.n/500)),cand=[],tx=-R;
  return new Promise(function(res){
    function fila(){
      if(cancelar){res(null);return;}
      if(tx>R){
        cand.sort(function(a,b){return a[0]-b[0];});
        var top=[];
        for(var i=0;i<cand.length&&top.length<6;i++){
          var c=cand[i];
          if(top.every(function(t){return Math.hypot(t[1]-c[1],t[2]-c[2])>=120;}))top.push(c);
        }
        res(top);return;
      }
      for(var ty=-R;ty<=R;ty+=P)for(var a=0;a<ths.length;a++)for(var b=0;b<ss.length;b++){
        var M=mSim(tx,ty,ths[a]*Math.PI/180,ss[b],AN[0],AN[1]);
        cand.push([costoM(M,S,150,paso),tx,ty,ths[a],ss[b]]);
      }
      progreso('Buscando la mejor posición…',0.15+0.35*(tx+R)/(2*R));
      tx+=P;setTimeout(fila,0);
    }
    fila();
  });
}
function afinarGlobal(S,cand){
  var mejor=null,k=0;
  return new Promise(function(res){
    function sig(){
      if(cancelar){res(null);return;}
      if(k>=cand.length){
        progreso('Afinando la deformación…',0.7);
        setTimeout(function(){
          /* deformación afín suave a partir de la mejor similitud */
          var r=patron(mejor.M.slice(),function(q){return costoM(q,S,30,2);},[0.004,0.004,0.004,0.004,8,8],[0.00015,0.00015,0.00015,0.00015,0.5,0.5]);
          var cf=costoM(r.p,S,30,1);
          if(cf<mejor.c-0.4)mejor={M:r.p,c:cf,afin:true};
          res(mejor);
        },0);
        return;
      }
      var c=cand[k++];
      progreso('Afinando la posición ('+k+' de '+cand.length+')…',0.5+0.2*k/cand.length);
      var p=[c[1],c[2],c[3]*Math.PI/180,c[4]];
      [80,50,30].forEach(function(cap){
        p=patron(p,function(q){return costoM(mSim(q[0],q[1],q[2],q[3],AN[0],AN[1]),S,cap,2);},
                 [24,24,0.012,0.012],[0.5,0.5,0.0002,0.0002]).p;
      });
      var M=mSim(p[0],p[1],p[2],p[3],AN[0],AN[1]),cf=costoM(M,S,30,1);
      if(!mejor||cf<mejor.c)mejor={M:M,c:cf};
      setTimeout(sig,0);
    }
    sig();
  });
}
/* corrección pequeña por trazo: ±90 m, ±2°, ±4 %, con penalización para no saltar a otra calle paralela */
function afinarTrazos(S,G){
  var tr={},mejoradas=0,total=0;
  function pen(q){return 0.05*Math.hypot(q[0],q[1])+60*Math.abs(q[2])+30*Math.abs(q[3]-1);}
  return new Promise(function(res){
    var i=0;
    function sig(){
      if(cancelar){res(null);return;}
      if(i>=S.rng.length){res({tr:tr,mej:mejoradas,total:total});return;}
      var r=S.rng[i++],id=LINEAS[r.li].id;
      progreso('Afinando trazo '+i+' de '+S.rng.length+' (línea '+id+')…',0.75+0.2*i/S.rng.length);
      var n=r.b-r.a,paso=Math.max(1,Math.ceil(n/200)),cx=0,cy=0,j;
      for(j=r.a;j<r.b;j++){cx+=G[0]*S.X[j]+G[1]*S.Y[j]+G[4];cy+=G[2]*S.X[j]+G[3]*S.Y[j]+G[5];}
      cx/=n;cy/=n;
      function costo(q){
        var H=mSim(q[0],q[1],q[2],q[3],cx,cy),T=comp(H,G);
        return costoM(T,S,40,paso,r.a,r.b)+pen(q);
      }
      var c0=costo([0,0,0,1]),best=[c0,0,0,0,1],tx,ty,a,b;
      for(tx=-90;tx<=90;tx+=15)for(ty=-90;ty<=90;ty+=15)for(a=-2;a<=2;a++)for(b=-2;b<=2;b++){
        var q=[tx,ty,a*Math.PI/180,1+b*0.02],c=costo(q);
        if(c<best[0])best=[c,tx,ty,q[2],q[3]];
      }
      var f=patron(best.slice(1),costo,[8,8,0.006,0.01],[0.5,0.5,0.0003,0.0005]);
      total++;
      if(c0-f.c>=0.8){
        mejoradas++;
        tr[id]=tr[id]||[];
        tr[id][r.k]=comp(mSim(f.p[0],f.p[1],f.p[2],f.p[3],cx,cy),G);
      }
      setTimeout(sig,0);
    }
    sig();
  });
}
/* calidad = % de puntos de las líneas mostradas a menos de 15 m de una calle, y distancia mediana */
function calidad(){
  if(!CAMPO)return null;
  var ds=[],ok=0;
  LINEAS.forEach(function(l){l.tr.forEach(function(t){
    var P=t.map(xy);
    for(var i=0;i<P.length-1;i++){
      var L=Math.hypot(P[i+1][0]-P[i][0],P[i+1][1]-P[i][1]),n=Math.max(1,Math.round(L/20));
      for(var j=0;j<n;j++){
        var d=dcalle(P[i][0]+(P[i+1][0]-P[i][0])*j/n,P[i][1]+(P[i+1][1]-P[i][1])*j/n);
        ds.push(d);if(d<15)ok++;
      }
    }
  });});
  ds.sort(function(a,b){return a-b;});
  return {p:ok/ds.length,med:ds[Math.floor(ds.length/2)]};
}
function textoCalidad(c,antes){
  return Math.round(c.p*100)+'% de los puntos de las líneas están a menos de 15 m de una calle (mediana '+Math.round(c.med)+' m)'+
    (antes?' · antes: '+Math.round(antes.p*100)+'%':'');
}
function alinearAuto(){
  if(autoOcupado||snapOcupado)return Promise.resolve(false);
  if(!navigator.onLine){aviso('Necesitas internet para alinear.');return Promise.resolve(false);}
  autoOcupado=true;cancelar=false;panelAjuste();
  var hecho=false;
  return cargarCalles().then(function(){
    calAntes=calidad();
    var S=muestrasBase(30);
    return busquedaGruesa(S).then(function(top){
      if(!top)return;
      progreso('Afinando la posición…',0.5);
      return afinarGlobal(S,top).then(function(g){
        if(!g)return;
        progreso('Afinando cada trazo…',0.75);
        return afinarTrazos(S,g.M).then(function(rt){
          if(!rt)return;
          HIST.push({cal:CAL.slice(),tr:TR?JSON.parse(JSON.stringify(TR)):null});
          CAL=g.M;TR=rt.mej?rt.tr:null;SNAP=null;VISTA='cal';
          aplicarCal();dibujar(null);guardarLocal();hecho=true;
          aviso('Alineado'+(g.afin?' (con deformación)':'')+'; '+rt.mej+' de '+rt.total+' trazos con ajuste propio.');
        });
      });
    });
  }).catch(function(){
    aviso('No se pudieron descargar las calles. Revisa tu internet e inténtalo otra vez.');
  }).then(function(){
    autoOcupado=false;panelAjuste();return hecho;
  });
}
function todoAuto(){
  alinearAuto().then(function(ok){if(ok&&!cancelar)ajustarACalles();});
}

/* ===== ajuste automático a calles (OSRM /match) ===== */
function sinRepetidos(pts){
  var out=[pts[0]];
  for(var i=1;i<pts.length;i++){
    var a=xy(out[out.length-1]),b=xy(pts[i]);
    if(Math.hypot(a[0]-b[0],a[1]-b[1])>=6)out.push(pts[i]);
  }
  return out;
}
/* El plano solo tiene vértices en las esquinas (hay tramos rectos de 1 a 3 km), así que
   antes de pedir el ajuste se rellena cada tramo con puntos cada ~45 m. Cada bloque se prueba con tolerancias cada vez mayores y se rechaza
   si el resultado se aleja demasiado de la línea original. */
function densificar(pts,paso){
  var out=[pts[0]];
  for(var i=0;i<pts.length-1;i++){
    var a=xy(pts[i]),b=xy(pts[i+1]),L=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.round(L/paso));
    for(var j=1;j<n;j++){
      var x=a[0]+(b[0]-a[0])*j/n,y=a[1]+(b[1]-a[1])*j/n;
      out.push([y/KLAT+LAT0,x/KLNG-64.73]);
    }
    out.push(pts[i+1]);
  }
  return out;
}
/* mayor distancia (m) entre un punto del resultado y la línea original */
function desvio(out,ref){
  var R=ref.map(xy),peor=0;
  for(var i=0;i<out.length;i+=2){
    var q=xy(out[i]),m=1e9;
    for(var j=0;j<R.length;j++){var d=Math.hypot(q[0]-R[j][0],q[1]-R[j][1]);if(d<m)m=d;}
    if(m>peor)peor=m;
  }
  return peor;
}
function pedir(url,reint){
  return fetch(url).then(function(res){
    if(res.status===429||res.status>=500)throw new Error('http '+res.status);
    return res.json();
  }).catch(function(){
    if(reint>=3||cancelar)return null;
    return esperar(1500*(reint+1)).then(function(){return pedir(url,reint+1);});
  });
}
function coordsDe(chunk){return chunk.map(function(p){return p[1].toFixed(6)+','+p[0].toFixed(6);}).join(';');}
function geomDe(js){
  var out=[];
  if(js&&js.code==='Ok'){
    (js.matchings||js.routes||[]).forEach(function(m){
      m.geometry.coordinates.forEach(function(c){out.push([+c[1].toFixed(6),+c[0].toFixed(6)]);});
    });
  }
  return out.length>1?out:null;
}
function osrm(chunk,r){
  var rad=chunk.map(function(){return r;}).join(';');
  return pedir('https://router.project-osrm.org/match/v1/driving/'+coordsDe(chunk)+'?geometries=geojson&overview=full&steps=false&gaps=ignore&radiuses='+rad,0);
}
function osrmRuta(chunk){
  var w=[],paso=Math.max(1,Math.ceil(chunk.length/20));
  for(var i=0;i<chunk.length;i+=paso)w.push(chunk[i]);
  if(w[w.length-1]!==chunk[chunk.length-1])w.push(chunk[chunk.length-1]);
  return pedir('https://router.project-osrm.org/route/v1/driving/'+coordsDe(w)+'?geometries=geojson&overview=full&steps=false',0);
}
/* devuelve {pts,tipo} con tipo 'calle' | 'ruta' | 'crudo' */
function snapChunk(chunk,r){
  var tiers=[r,r*2.5,Math.max(r*5,250)];
  function t(i){
    if(cancelar)return Promise.resolve({pts:chunk,tipo:'crudo'});
    if(i>=tiers.length){
      return osrmRuta(chunk).then(function(js){
        var o=geomDe(js);
        if(o&&desvio(o,chunk)<=250)return {pts:o,tipo:'ruta'};
        return {pts:chunk,tipo:'crudo'};
      });
    }
    return osrm(chunk,tiers[i]).then(function(js){
      var o=geomDe(js);
      if(o&&desvio(o,chunk)<=tiers[i]+60)return {pts:o,tipo:'calle'};
      return esperar(250).then(function(){return t(i+1);});
    });
  }
  return t(0);
}
function snapTraza(trazo,r){
  var pts=densificar(sinRepetidos(trazo),45),TAM=90,chunks=[];
  for(var i=0;i<pts.length-1;i+=TAM-1)chunks.push(pts.slice(i,Math.min(i+TAM,pts.length)));
  var res=[],cuenta={calle:0,ruta:0,crudo:0};
  function sig(k){
    if(k>=chunks.length||cancelar)return Promise.resolve({pts:res,fallos:cuenta.crudo,rutas:cuenta.ruta,total:chunks.length});
    return snapChunk(chunks[k],r).then(function(o){
      cuenta[o.tipo]++;res=res.concat(o.pts);
      return esperar(300).then(function(){return sig(k+1);});
    });
  }
  return sig(0);
}
function progreso(txt,frac){
  var p=el('prog');if(p)p.textContent=txt;
  var b=el('progb');if(b)b.style.width=Math.round(frac*100)+'%';
}
function ajustarACalles(){
  if(snapOcupado||autoOcupado)return;
  if(!navigator.onLine){aviso('Necesitas internet para ajustar a las calles.');return;}
  snapOcupado=true;cancelar=false;
  var tareas=[],nuevo={},fallos=0,aprox=0,tramos=0;
  LINEAS.forEach(function(l){nuevo[l.id]=[];l.cal.forEach(function(t,k){tareas.push({l:l,k:k,t:t});});});
  panelAjuste();
  function fin(ok){
    snapOcupado=false;
    if(ok){
      SNAP=nuevo;VISTA='snap';
      LINEAS.forEach(usarTrazos);dibujar(null);guardarLocal();
      aviso('Listo: '+(tramos-fallos-aprox)+' de '+tramos+' bloques pegados a calles'+(aprox?', '+aprox+' aproximados por ruta':'')+(fallos?', '+fallos+' sin pegar (quedaron como estaban)':'')+'.');
    }else aviso('Cancelado.');
    panelAjuste();
  }
  function sig(i){
    if(cancelar){fin(false);return;}
    if(i>=tareas.length){fin(true);return;}
    var tk=tareas[i];
    progreso('Línea '+tk.l.id+' ('+(i+1)+' de '+tareas.length+')',i/tareas.length);
    snapTraza(tk.t,radio).then(function(r){
      if(cancelar){fin(false);return;}
      nuevo[tk.l.id][tk.k]=r.pts;fallos+=r.fallos;aprox+=r.rutas;tramos+=r.total;
      sig(i+1);
    });
  }
  sig(0);
}

function panelAjuste(){
  capaX.clearLayers();dibujar(null);
  var ocup=snapOcupado||autoOcupado;
  var h='<h2>Ajustar líneas al mapa</h2>';
  h+='<p class="nota">Toca «Todo automático» y espera. Cuando termine, descarga los 2 archivos y súbelos a GitHub junto a index.html.</p>';
  var cq=CAMPO?calidad():null;
  if(cq){
    h+='<div class="msg">'+textoCalidad(cq,calAntes)+(cq.p<0.6?'<br>Todavía hay diferencia: repite «Alinear automático» o corrige a mano abajo.':'')+'</div>';
  }
  if(ocup){
    h+='<div class="prog"><i id="progb"></i></div><p class="nota" id="prog">Preparando…</p><div class="cal2"><button data-a="ca">Cancelar</button></div>';
  }else{
    h+='<div class="cal2"><button data-a="todo" style="grid-column:1/-1;background:#1B6B4A;color:#fff">⚡ Todo automático</button>'+
       '<button data-a="au">1 · Alinear</button><button data-a="sn">2 · Pegar a calles</button>'+
       '<button data-a="vi"'+(SNAP?'':' disabled style="opacity:.5"')+'>Ver: '+(VISTA==='snap'?'pegado a calles':'solo alineado')+'</button><button data-a="de">Deshacer</button></div>';
    h+='<div class="chips"><span class="nota" style="align-self:center;margin:0">Tolerancia al pegar:</span>';
    [30,60,100].forEach(function(v){h+='<button class="chip" data-r="'+v+'" style="background:'+(v===radio?'#1B6B4A':'#DDE3DE')+';color:'+(v===radio?'#fff':'#14201A')+'">'+v+' m</button>';});
    h+='</div>';
    h+='<h2 style="margin-top:6px">Corregir a mano</h2>';
    h+='<div class="msg">'+(marcando==='s'?'① Toca un punto reconocible de una línea dibujada (una esquina, una curva).':
        marcando==='t'?'② Ahora toca dónde debería estar ese punto en la calle del mapa.':
        pares.length?'Puedes arrastrar los puntos (gris = dónde está, amarillo = dónde debe ir). Con 2 o más pares se corrige también el giro y la escala.':
        'Toca «Marcar punto», elige un punto de una línea y luego su lugar correcto en el mapa.')+'</div>';
    h+='<div class="cal2"><button data-a="m">'+(marcando?'Cancelar marca':'＋ Marcar punto')+'</button><button data-a="ap"'+(pares.length?'':' disabled style="opacity:.5"')+'>Aplicar ('+pares.length+')</button>'+
       '<button data-a="bm">Borrar marcas</button><button data-a="mo'+(modoAfin?'0':'1')+'">'+(modoAfin?'Modo: deformar':'Modo: mover/girar')+'</button></div>';
    h+='<h2 style="margin-top:6px">Guardar</h2><div class="cal2">'+
       '<button data-a="d1">Descargar calibracion.json</button>'+
       '<button data-a="d2"'+(SNAP?'':' disabled style="opacity:.5"')+'>Descargar lineas_snap.json</button>'+
       '<button data-a="rs">Restablecer todo</button><button data-a="imp">Importar recorridos GPS</button>'+
       (REAL?'<button data-a="d3">Descargar recorridos.json</button><span></span>':'')+'</div>';
    h+='<p class="nota">Mientras trabajas todo se guarda en este navegador. Para publicarlo, sube <b>calibracion.json</b> y <b>lineas_snap.json</b> a GitHub.</p>';
  }
  h+='<button class="back" id="volver">← Líneas</button>';
  el('body').innerHTML=h;
  el('volver').onclick=function(){if(snapOcupado||autoOcupado)cancelar=true;limpiarPares();panelLineas();};
  el('body').querySelectorAll('[data-r]').forEach(function(b){b.onclick=function(){radio=parseInt(b.getAttribute('data-r'),10);panelAjuste();};});
  el('body').querySelectorAll('[data-a]').forEach(function(b){b.onclick=function(){
    if(b.disabled)return;
    var a=b.getAttribute('data-a');
    if(a==='m'){if(marcando){if(pendMk)paresL.removeLayer(pendMk);pend=null;pendMk=null;marcando=null;}else{marcando='s';aviso('Toca un punto de una línea.');}panelAjuste();}
    else if(a==='ap')aplicarPares();
    else if(a==='de')deshacer();
    else if(a==='bm'){limpiarPares();panelAjuste();}
    else if(a==='mo0'){modoAfin=false;panelAjuste();}
    else if(a==='mo1'){modoAfin=true;panelAjuste();}
    else if(a==='au')alinearAuto();
    else if(a==='todo')todoAuto();
    else if(a==='sn')ajustarACalles();
    else if(a==='ca'){cancelar=true;}
    else if(a==='vi'){VISTA=(VISTA==='snap')?'cal':'snap';LINEAS.forEach(usarTrazos);dibujar(null);panelAjuste();}
    else if(a==='d1')descargar('calibracion.json',{cal:CAL,tr:TR});
    else if(a==='d2')descargar('lineas_snap.json',SNAP);
    else if(a==='d3')descargar('recorridos.json',exportarReal());
    else if(a==='imp')panelImportar();
    else if(a==='rs'){if(confirm('¿Borrar la calibración y el ajuste a calles guardados en este navegador?'))restablecer();}
  };});
  setSheet(marcando==='s'||marcando==='t');
}



/* ===== importar recorridos grabados con GPS (recorrido-*.json) ===== */
var IMPORTADOS=[];
function exportarReal(){
  var o={},nuevas={};
  Object.keys(REAL||{}).forEach(function(id){
    o[id]=REAL[id];
    var l=buscarLinea(id);
    if(l&&!l.base.length)nuevas[id]={color:l.color};
  });
  if(Object.keys(nuevas).length)o._nuevas=nuevas;
  return o;
}
function panelImportar(){
  panelActual='importar';capaX.clearLayers();dibujar(null);
  var h='<h2>Importar recorridos GPS</h2><p class="nota">Elige los archivos <b>recorrido-….json</b> que te enviaron. Toca uno para verlo en el mapa y marca los que quieres usar.</p>';
  h+='<input type="file" id="arch" accept=".json,application/json" multiple style="margin:6px 0;max-width:100%">';
  IMPORTADOS.forEach(function(r,i){
    var l=buscarLinea(r.linea),c=l?l.color:colorDe(r.linea);
    h+='<div class="row" data-i="'+i+'"><input type="checkbox" data-u="'+i+'"'+(r.usar?' checked':'')+' style="width:22px;height:22px"><div class="badge" style="background:'+c+';color:'+txt(c)+'">'+esc(r.linea)+'</div><div style="flex:1"><b>Línea '+esc(r.linea)+' · '+r.km+' km</b><small>'+esc(r.fecha||'')+' · '+r.pts.length+' puntos'+(l?'':' · línea nueva')+'</small></div>'+
       '<select data-m="'+i+'"><option value="reemplazar"'+(r.modo==='reemplazar'?' selected':'')+'>Reemplazar</option><option value="agregar"'+(r.modo==='agregar'?' selected':'')+'>Agregar</option></select></div>';
  });
  var reales=Object.keys(REAL||{});
  if(reales.length){
    h+='<h2 style="margin-top:8px">Líneas con GPS ahora</h2><div class="chips">';
    reales.forEach(function(id){h+='<button class="chip" data-q="'+esc(id)+'" style="background:#DDE3DE">'+esc(id)+' ✕</button>';});
    h+='</div>';
  }
  h+='<div class="cal2"><button id="apl"'+(IMPORTADOS.length?'':' disabled style="opacity:.5"')+'>Aplicar y descargar recorridos.json</button><span></span></div>';
  h+='<p class="nota">«Reemplazar» cambia el dibujo de esa línea por tu recorrido (úsalo con el primero de cada línea); «Agregar» suma otro trazo (por ejemplo la vuelta). Sube el recorridos.json descargado a GitHub.</p>';
  h+='<button class="back" id="volver">← Herramientas</button>';
  el('body').innerHTML=h;el('volver').onclick=panelAjuste;
  el('arch').onchange=function(){
    var fs=Array.prototype.slice.call(el('arch').files||[]);
    Promise.all(fs.map(function(f){return f.text().then(function(t){
      try{
        var o=JSON.parse(t);
        if(typeof o.linea==='string'&&o.pts&&o.pts.length>1)IMPORTADOS.push({linea:o.linea.toUpperCase(),fecha:o.fecha,km:o.km||+kmDe(o.pts).toFixed(1),pts:o.pts,usar:true,modo:'reemplazar'});
        else aviso(f.name+': no es un recorrido válido.');
      }catch(e){aviso(f.name+': no se pudo leer.');}
    });})).then(panelImportar);
  };
  ligar('[data-i]',function(n,ev){
    var t=ev.target;if(t.tagName==='INPUT'||t.tagName==='SELECT')return;
    verRec(IMPORTADOS[parseInt(n.getAttribute('data-i'),10)]);
  });
  el('body').querySelectorAll('[data-u]').forEach(function(c){c.onchange=function(){IMPORTADOS[parseInt(c.getAttribute('data-u'),10)].usar=c.checked;};});
  el('body').querySelectorAll('[data-m]').forEach(function(c){c.onchange=function(){IMPORTADOS[parseInt(c.getAttribute('data-m'),10)].modo=c.value;};});
  ligar('[data-q]',function(n){
    var id=n.getAttribute('data-q');
    if(!confirm('¿Quitar el recorrido GPS de la línea '+id+' y volver al del plano?'))return;
    delete REAL[id];if(!Object.keys(REAL).length)REAL=null;
    aplicarCal();dibujar(null);guardarLocal();panelImportar();
  });
  if(el('apl'))el('apl').onclick=function(){
    var nuevo=JSON.parse(JSON.stringify(REAL||{})),hecho={};
    IMPORTADOS.filter(function(r){return r.usar;}).forEach(function(r){
      if(!buscarLinea(r.linea))agregarLinea(r.linea);
      if(r.modo==='reemplazar'&&!hecho[r.linea]){nuevo[r.linea]=[r.pts];hecho[r.linea]=true;}
      else nuevo[r.linea]=(nuevo[r.linea]||[]).concat([r.pts]);
    });
    REAL=nuevo;IMPORTADOS=[];VISTA='snap';
    aplicarCal();dibujar(null);guardarLocal();
    descargar('recorridos.json',exportarReal());
    aviso('Listo: se descargó recorridos.json. Súbelo a GitHub.');
    panelImportar();
  };
  setSheet(false);
}
