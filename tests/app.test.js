/* Pruebas de la app (index.html) con cuentas, usando un Supabase "de mentira" en memoria.
   No usan internet ni la base de datos real. Ejecutar:  cd tests && npm install && npm test   */
const {JSDOM,VirtualConsole}=require('jsdom');
const fs=require('fs');
const path=require('path');
const FDB=require('fake-indexeddb');

const HTML=fs.readFileSync(process.env.APP_HTML||path.join(__dirname,'..','index.html'),'utf8')
  .replace(/<script src="https:\/\/cdn[^>]*><\/script>\n?/,'');   /* la librería real de Supabase se sustituye por la de mentira */
const URL_APP='https://nuiblanchevetements-bot.github.io/Labo.nuiblanche/';

/* ---------- Supabase de mentira: datos en memoria, con RLS simulada por usuario ---------- */
const SERVER={sug:[],admins:['11111111-1111-4111-8111-111111111111'],docs:[],files:{},users:{},tick:0,log:[],caido:false,confirmar:true,siguienteFallo:null};
function usuario(email,id,pw){SERVER.users[email]={id,email,pw:pw||'12345678',confirmado:true};}
usuario('a@x.com','11111111-1111-4111-8111-111111111111');
usuario('b@x.com','22222222-2222-4222-8222-222222222222');
const UA=SERVER.users['a@x.com'].id, UB=SERVER.users['b@x.com'].id;
const ahora=()=>new Date(Date.now()+(++SERVER.tick)).toISOString();
const red=()=>new Promise(r=>setTimeout(r,SERVER.lento||2));
const ERR_RED={message:'TypeError: Failed to fetch',name:'AuthRetryableFetchError'};

function fakeClient(dev){
  let current=dev.session||null;const subs=[];
  const uid=()=>current&&current.user.id;
  const emit=(ev,s)=>subs.forEach(cb=>cb(ev,s));
  function tablaSug(t){   /* RLS: cada cuenta ve las suyas; el administrador, todas */
    const b={_id:null,_up:null},adm=()=>SERVER.admins.includes(uid());
    b.select=()=>b;b.order=()=>b;b.limit=()=>b;b.update=c=>{b._up=c;return b;};b.eq=(k,v)=>{b._id=v;return b;};
    b.then=(res,rej)=>red().then(()=>{
      if(SERVER.caido)return {data:null,error:ERR_RED};
      if(t==='administradores')return {data:adm()?[{user_id:uid()}]:[],error:null};
      if(b._up){if(adm())SERVER.sug.filter(x=>x.id===b._id).forEach(x=>Object.assign(x,b._up));return {error:null};}
      return {data:SERVER.sug.filter(x=>adm()||x.user_id===uid()).slice().reverse().map(x=>Object.assign({},x)),error:null};
    }).then(res,rej);
    return b;
  }
  function builder(){
    const b={_m:'select',_f:[],_ord:[],_r:null,_lim:null,_count:false,_rows:null,_gte:null};
    b.select=(c,o)=>{b._count=!!(o&&o.count);return b;};
    b.order=(c,o)=>{b._ord.push([c,o&&o.ascending===false?-1:1]);return b;};
    b.range=(a,z)=>{b._r=[a,z];return b;};
    b.limit=n=>{b._lim=n;return b;};
    b.eq=(k,v)=>{b._f.push([k,v]);return b;};
    b.gte=(k,v)=>{b._gte=[k,v];return b;};
    b.upsert=rows=>{b._m='upsert';b._rows=Array.isArray(rows)?rows:[rows];return b;};
    b.delete=()=>{b._m='delete';return b;};
    b.then=(res,rej)=>red().then(()=>{
      if(SERVER.caido)return {data:null,error:ERR_RED};
      if(!uid())return {data:null,error:{message:'JWT expired',code:'PGRST301'}};
      if(b._m!=='select'&&SERVER.siguienteFallo){const e=SERVER.siguienteFallo;SERVER.siguienteFallo=null;return {error:e};}
      if(b._m==='upsert'){
        for(const row of b._rows){
          if(row.user_id!==uid())return {error:{message:'new row violates row-level security policy',code:'42501'}};
          if(!['articulos','ventas','cierres','materias','productos','encargos','historico','config','finanzas'].includes(row.col))return {error:{message:'check',code:'23514'}};
        }
        for(const row of b._rows){
          const i=SERVER.docs.findIndex(d=>d.user_id===row.user_id&&d.col===row.col&&d.id===row.id);
          const n={user_id:row.user_id,col:row.col,id:row.id,data:JSON.parse(JSON.stringify(row.data)),updated_at:ahora()};
          if(i>=0)SERVER.docs[i]=n;else SERVER.docs.push(n);
        }
        SERVER.log.push(['upsert',b._rows.length]);
        if(SERVER.sinRespuesta){SERVER.sinRespuesta=false;SERVER.caido=true;return {error:ERR_RED};}   /* llega al servidor pero se corta antes de contestar */
        return {error:null};
      }
      if(b._m==='delete'){
        SERVER.docs=SERVER.docs.filter(d=>!(d.user_id===uid()&&b._f.every(([k,v])=>d[k]===v)));
        return {error:null};
      }
      let rows=SERVER.docs.filter(d=>d.user_id===uid());
      if(b._gte)rows=rows.filter(d=>d[b._gte[0]]>=b._gte[1]);
      rows.sort((x,y)=>{for(const [c,dir] of b._ord){if(x[c]<y[c])return -dir;if(x[c]>y[c])return dir;}return 0;});
      const total=rows.length;
      if(b._r)rows=rows.slice(b._r[0],b._r[1]+1);
      if(b._lim)rows=rows.slice(0,b._lim);
      SERVER.log.push(['select',b._gte?'cambios':(b._count?'firma':'todo'),rows.length]);
      return {data:rows.map(r=>JSON.parse(JSON.stringify(r))),error:null,count:b._count?total:null};
    }).then(res,rej);
    return b;
  }
  /* al abrir la página: enlace de recuperación en la dirección (#access_token=...&type=recovery) */
  const hash=dev.hash||'';
  let recovery=false;
  if(/type=recovery/.test(hash)&&/access_token=ok/.test(hash)){const u=SERVER.users[dev.recoveryEmail];current={user:{id:u.id,email:u.email}};recovery=true;}
  setTimeout(()=>{if(recovery)emit('PASSWORD_RECOVERY',current);},1);
  return {
    from:t=>{if(t==='docs')return builder();if(t==='sugerencias'||t==='administradores')return tablaSug(t);throw new Error('tabla '+t);},
    functions:{invoke:(n,o)=>red().then(()=>{   /* como supabase/functions/sugerencia */
      if(n!=='sugerencia')throw new Error('función '+n);
      if(SERVER.caido)return {data:null,error:{name:'FunctionsFetchError',context:{}}};
      if(SERVER.sugLimite)return {data:null,error:{name:'FunctionsHttpError',context:{status:429}}};
      SERVER.sug.push({id:'s'+(SERVER.sug.length+1),user_id:uid(),correo:current.user.email,sobre:o.body.sobre,texto:o.body.texto,fotos:o.body.fotos,audio:o.body.audio,estado:'nueva',creado:ahora()});
      return {data:{ok:true,avisado:true},error:null};
    })},
    rpc:(n,a)=>red().then(()=>{
      if(SERVER.caido)return {error:ERR_RED};
      if(!uid())return {error:{message:'JWT expired'}};
      if(SERVER.siguienteFallo){const e=SERVER.siguienteFallo;SERVER.siguienteFallo=null;return {error:e};}
      const d=SERVER.docs.find(x=>x.user_id===uid()&&x.col===a.p_col&&x.id===a.p_id);
      if(d){d.data=Object.assign({},d.data,JSON.parse(JSON.stringify(a.p_campos)));d.updated_at=ahora();}   /* como docs_merge: solo si existe */
      return {error:null};
    }),
    storage:{from:()=>({createSignedUrls:rs=>red().then(()=>({data:rs.map(q=>({path:q,signedUrl:'https://firmada.test/'+q,error:null})),error:null})),upload:(ruta,blob,o)=>red().then(()=>{
      if(SERVER.caido||SERVER.storageCaido)return {error:ERR_RED};
      if(SERVER.alSubir)SERVER.alSubir(ruta);   /* para simular lo que hace otro dispositivo mientras se sube una foto */
      if(!ruta.startsWith(uid()+'/'))return {error:{message:'new row violates row-level security policy',statusCode:'403'}};
      if(SERVER.files[ruta])return {error:{message:'The resource already exists',statusCode:'409'}};
      SERVER.files[ruta]={size:blob.size,tipo:o&&o.contentType};return {data:{path:ruta},error:null};
    })})},
    auth:{
      onAuthStateChange:cb=>{subs.push(cb);setTimeout(()=>cb('INITIAL_SESSION',current),3);return {data:{subscription:{unsubscribe(){}}}};},
      getSession:()=>red().then(()=>({data:{session:current},error:null})),
      signInWithPassword:({email,password})=>red().then(()=>{
        if(SERVER.caido)return {data:{},error:ERR_RED};
        const u=SERVER.users[email];
        if(!u||u.pw!==password)return {data:{},error:{message:'Invalid login credentials',code:'invalid_credentials'}};
        if(!u.confirmado)return {data:{},error:{message:'Email not confirmed',code:'email_not_confirmed'}};
        current={user:{id:u.id,email:u.email}};dev.session=current;emit('SIGNED_IN',current);
        return {data:{session:current,user:current.user},error:null};
      }),
      signUp:({email,password,options})=>red().then(()=>{
        SERVER.log.push(['signUp',email,options&&options.emailRedirectTo]);
        if(SERVER.users[email]){   /* Supabase no da error: devuelve un usuario sin identidades */
          return SERVER.confirmar?{data:{user:{id:'ofuscado',identities:[]},session:null},error:null}
                                 :{data:{},error:{message:'User already registered',code:'user_already_exists'}};
        }
        const id='33333333-3333-4333-8333-'+String(Object.keys(SERVER.users).length).padStart(12,'0');
        SERVER.users[email]={id,email,pw:password,confirmado:!SERVER.confirmar};
        if(SERVER.confirmar)return {data:{user:{id,identities:[{}]},session:null},error:null};
        current={user:{id,email}};dev.session=current;emit('SIGNED_IN',current);
        return {data:{user:current.user,session:current},error:null};
      }),
      signOut:o=>{SERVER.log.push(['signOut',o&&o.scope]);current=null;dev.session=null;emit('SIGNED_OUT',null);return Promise.resolve({error:null});},
      updateUser:({password})=>red().then(()=>{
        if(!current)return {data:{},error:{message:'Auth session missing!'}};
        const u=Object.values(SERVER.users).find(x=>x.id===current.user.id);u.pw=password;emit('USER_UPDATED',current);
        return {data:{user:current.user},error:null};
      }),
      resetPasswordForEmail:(e,o)=>{SERVER.log.push(['reset',e,o&&o.redirectTo]);return Promise.resolve({data:{},error:null});}
    }
  };
}

/* un "dispositivo" = una pestaña con su propia sesión guardada y su propio almacén del navegador */
function abrir(dev){
  dev.idb=dev.idb||new FDB.IDBFactory();
  const errs=[];
  const vc=new VirtualConsole();
  vc.on('jsdomError',e=>{if(/navigation/.test(e.message))dev.recargas=(dev.recargas||0)+1;else errs.push('JSDOM '+e.message);});   /* location.reload() */
  vc.on('error',m=>errs.push('console.error '+m));
  const dom=new JSDOM(HTML,{runScripts:'dangerously',url:URL_APP+(dev.hash||''),pretendToBeVisual:true,virtualConsole:vc,
    beforeParse(w){
      w.supabase={createClient:()=>fakeClient(dev)};
      w.indexedDB=dev.idb;
      w.addEventListener('error',e=>errs.push('ERR '+e.message));
      w.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){},beginPath(){},moveTo(){},lineTo(){dev.lineas=(dev.lineas||0)+1;},stroke(){},arc(){},fill(){}});
      w.navigator.mediaDevices={getUserMedia:()=>dev.sinMicro?Promise.reject({name:'NotAllowedError'}):Promise.resolve({getTracks:()=>[{stop(){dev.microCerrado=(dev.microCerrado||0)+1;}}]})};
      w.MediaRecorder=function(st,o){this.mimeType=o.mimeType;this.state='inactive';this.start=()=>{this.state='recording';};this.stop=()=>{this.state='inactive';setTimeout(()=>{this.ondataavailable({data:new w.Blob(['voz'])});this.onstop();},1);};};
      w.MediaRecorder.isTypeSupported=x=>/webm/.test(x);
      w.URL.revokeObjectURL=()=>{};
      w.HTMLCanvasElement.prototype.toDataURL=()=>'data:image/jpeg;base64,'+Buffer.from('miniaturafalsa').toString('base64');
      w.Image=function(){const o={naturalWidth:800,naturalHeight:600,width:800,height:600};let u='';Object.defineProperty(o,'src',{get:()=>u,set:v=>{u=v;setTimeout(()=>{if(o.onload)o.onload();},1);}});return o;};   /* una foto "se abre" al momento */
      w.scrollTo=()=>{};
      w.URL.createObjectURL=()=>'blob:x';
      w.HTMLAnchorElement.prototype.click=function(){dev.descargas=(dev.descargas||0)+1;};
    }});
  dom.errs=errs;dom.dev=dev;return dom;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const txt=d=>d.window.document.getElementById('app').textContent.replace(/\s+/g,' ');
function set(d,id,v){const el=d.window.document.getElementById(id);if(!el)throw new Error('no hay #'+id+' en: '+txt(d).slice(0,200));el.value=v;el.dispatchEvent(new d.window.Event('input',{bubbles:true}));}
function click(d,sel){const el=d.window.document.querySelector(sel);if(!el)throw new Error('no hay '+sel+' en: '+txt(d).slice(0,300));el.click();}
function hay(d,sel){return !!d.window.document.querySelector(sel);}
function enter(d,id){const el=d.window.document.getElementById(id);el.dispatchEvent(new d.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));}
function cargarArchivo(d,obj){
  const inp=d.window.document.getElementById('restaurar');
  Object.defineProperty(inp,'files',{value:[new d.window.File([JSON.stringify(obj)],'c.json')],configurable:true});
  inp.dispatchEvent(new d.window.Event('change',{bubbles:true}));
}
const docsDe=(u,col)=>SERVER.docs.filter(x=>x.user_id===u&&(!col||x.col===col));
const doc=(u,col,id)=>{const x=SERVER.docs.find(y=>y.user_id===u&&y.col===col&&y.id===id);return x&&x.data;};
async function entrar(d,email,pw){set(d,'f-email',email);set(d,'f-clave',pw||'12345678');click(d,'[data-a="auth-entrar"]');await sleep(120);}
async function irA(d,p){click(d,'[data-a="nav"][data-p="'+p+'"], [data-a="ir"][data-p="'+p+'"]');await sleep(10);}
async function aInicio(d){if(hay(d,'[data-a="nav"][data-p="inicio"]'))click(d,'[data-a="nav"][data-p="inicio"]');else{for(let i=0;i<4&&!/Vendido hoy/.test(txt(d));i++){if(hay(d,'[data-a="atras"]'))click(d,'[data-a="atras"]');await sleep(5);}}await sleep(5);}
let fallos=0,total=0;
function ok(c,m){total++;console.log((c?'  OK     ':'  FALLA  ')+m);if(!c)fallos++;}
function seccion(t){console.log('\n— '+t);}

const FOTO='data:image/jpeg;base64,'+Buffer.from('fotofalsa'.repeat(20)).toString('base64');
const PREF='https://zttoihlzhkaljbahhpjp.supabase.co/storage/v1/object/public/fotos/';
const COPIA3={version:3,fecha:Date.now(),cats:['Beanies','Bandanas','Chaquetas'],colExtra:[['Mostaza','#cc9900']],estExtra:['Cuadros'],
  articulos:[{id:'a1',cat:'Beanies',nombre:'Beanie pana',precio:16,stock:5,creado:3,img:FOTO,color:'verde'},
             {id:'a2',cat:'Bandanas',nombre:'Bandana',precio:8,stock:3,creado:2,mini:FOTO},
             {id:'a3',cat:'Chaquetas',nombre:'Chaqueta <b>roja</b>',precio:70,stock:1,creado:1,foto:'blobdeclaude123',mini:FOTO}],
  ventas:[{id:'v1',ts:5,dia:'2026-12-01',tipo:'venta',total:8,efectivo:8,tarjeta:0,descuento:0,subtotal:8,lineas:[{articulo:'a2',cat:'Bandanas',precio:8}]}],
  cierres:[{id:'2026-12-01',dia:'2026-12-01',fondo:50,contado:58,esperado:58,descuadre:0,total:8,efectivo:8,tarjeta:0,n:1,ts:6}],
  materias:[{id:'m1',nombre:'Pana',unidad:'m2',stock:3,coste:5}],
  productos:[{id:'p1',tipo:'Beanies',nombre:'Gorro pana',materiales:[{mpId:'m1',cantidad:1}],horas:1,precioVenta:20,foto:PREF+UA+'/prod.jpg'}],
  encargos:[],historico:[],msgEnc:'Hola {cliente}, tu encargo está listo',calc:{hh:12,unidades:['ud','m','m2'],categorias:[]}};
/* copia antigua v2 (sin versión de Laboratorio ni encargos) */
const COPIA2={version:2,fecha:Date.now(),cats:['Beanies'],articulos:[{id:'old1',cat:'Beanies',nombre:'Beanie viejo',precio:15,stock:2,creado:0,img:FOTO}],
  ventas:[{id:'oldv',ts:1,dia:'2025-01-01',articulo:'old1',cat:'Beanies',precio:15,pago:'efectivo'}],cierres:[]};

(async()=>{
  /* ================= entrar ================= */
  seccion('Entrar, crear cuenta, errores');
  const A1={};let d=abrir(A1);await sleep(60);
  ok(/Entra en tu cuenta/.test(txt(d)),'sin sesión la app pide entrar');
  ok(!/Piezas en tienda/.test(txt(d)),'sin cuenta no se ve ningún dato');
  const em=d.window.document.getElementById('f-email');
  ok(em.getAttribute('autocapitalize')==='none'&&em.getAttribute('autocomplete')==='email'&&em.type==='email','correo: sin mayúscula automática y con autocompletar (teclado del iPad)');
  set(d,'f-email','a@x.com');set(d,'f-clave','mala');enter(d,'f-clave');await sleep(40);
  ok(/no son correctos/.test(txt(d)),'contraseña mala (con Enter): mensaje claro');
  SERVER.caido=true;set(d,'f-clave','12345678');click(d,'[data-a="auth-entrar"]');await sleep(40);
  ok(/No hay conexión/.test(txt(d)),'sin conexión al entrar: lo dice claramente');
  SERVER.caido=false;
  /* doble clic: solo un intento */
  const antes=SERVER.log.length;
  click(d,'[data-a="auth-entrar"]');enter(d,'f-clave');await sleep(150);
  ok(/Vendido hoy/.test(txt(d)),'entra con la cuenta A');
  ok(/Tus datos se guardan en tu cuenta/.test(txt(d)),'el inicio explica dónde se guardan los datos');
  ok(SERVER.log.slice(antes).filter(x=>x[0]==='select'&&x[1]==='todo').length===1,'doble clic / Enter repetido: los datos se cargan una sola vez');

  seccion('Crear cuenta');
  const N={};let dn=abrir(N);await sleep(50);
  click(dn,'[data-a="auth-modo"][data-m="crear"]');await sleep(5);
  set(dn,'f-email','a@x.com');set(dn,'f-clave','abcdefgh');set(dn,'f-clave2','abcdefgh');click(dn,'[data-a="auth-crear"]');await sleep(40);
  ok(/Ya hay una cuenta con ese correo/.test(txt(dn)),'correo ya registrado (con confirmación activa, Supabase no da error): se avisa igualmente');
  click(dn,'[data-a="auth-modo"][data-m="crear"]');await sleep(5);
  set(dn,'f-email','Nueva@X.com ');set(dn,'f-clave','abcdefgh');set(dn,'f-clave2','abcdefgX');click(dn,'[data-a="auth-crear"]');await sleep(10);
  ok(/no coinciden/.test(txt(dn)),'contraseñas distintas: no se envía');
  set(dn,'f-clave2','abcdefgh');click(dn,'[data-a="auth-crear"]');await sleep(40);
  ok(/Cuenta creada. Te hemos enviado un correo/.test(txt(dn)),'con confirmación por correo: pide confirmar');
  ok(SERVER.users['nueva@x.com']&&SERVER.log.some(x=>x[0]==='signUp'&&x[2]===URL_APP),'correo en minúsculas y enlace de vuelta a la app');
  SERVER.confirmar=false;
  click(dn,'[data-a="auth-modo"][data-m="crear"]');await sleep(5);
  set(dn,'f-email','directa@x.com');set(dn,'f-clave','abcdefgh');set(dn,'f-clave2','abcdefgh');click(dn,'[data-a="auth-crear"]');await sleep(150);
  ok(/Vendido hoy/.test(txt(dn)),'sin confirmación por correo: entra directamente');
  ok(/[^0-9]0Piezas en tienda/.test(txt(dn)),'una cuenta nueva empieza vacía');
  SERVER.confirmar=true;

  seccion('Contraseña olvidada y enlace de recuperación');
  const R={};let dr=abrir(R);await sleep(50);
  click(dr,'[data-a="auth-modo"][data-m="olvide"]');await sleep(5);
  set(dr,'f-email','b@x.com');click(dr,'[data-a="auth-olvide"]');await sleep(20);
  ok(/Si ese correo tiene cuenta/.test(txt(dr))&&SERVER.log.some(x=>x[0]==='reset'&&x[2]===URL_APP),'pide el enlace sin desvelar si el correo existe');
  const R2={hash:'#access_token=ok&refresh_token=r&type=recovery',recoveryEmail:'b@x.com'};const dr2=abrir(R2);await sleep(60);
  ok(/Elige una contraseña nueva/.test(txt(dr2)),'al abrir el enlace del correo pide la contraseña nueva (no entra directamente)');
  set(dr2,'f-clave','nuevaclave1');set(dr2,'f-clave2','nuevaclave1');click(dr2,'[data-a="auth-nueva"]');await sleep(150);
  ok(SERVER.users['b@x.com'].pw==='nuevaclave1','la contraseña nueva se guarda');
  ok(/Vendido hoy/.test(txt(dr2))&&/Contraseña cambiada/.test(txt(dr2)),'después entra en la cuenta');
  SERVER.users['b@x.com'].pw='12345678';
  const R3={hash:'#access_token=caducado&type=recovery',recoveryEmail:'b@x.com'};const dr3=abrir(R3);await sleep(60);
  ok(/ya no es válido/.test(txt(dr3))&&/Entra en tu cuenta/.test(txt(dr3)),'enlace de recuperación sin sesión válida: lo explica');
  const R4={hash:'#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'};const dr4=abrir(R4);await sleep(60);
  ok(/ha caducado o ya se ha usado/.test(txt(dr4)),'enlace del correo caducado: mensaje claro');

  /* ================= copias ================= */
  seccion('Cargar copias de seguridad v3 y v2');
  click(d,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  ok(/Tu cuenta/.test(txt(d))&&/a@x.com/.test(txt(d)),'Ajustes muestra la cuenta y Cerrar sesión');
  cargarArchivo(d,COPIA3);await sleep(60);
  ok(/¿Cargar esta copia\?/.test(txt(d)),'lee la copia v3');
  click(d,'[data-a="rest-si"]');await sleep(400);
  ok(/Copia de seguridad cargada: 3 artículos, 1 ventas y 1 cierres, 1 materias primas y 1 productos/.test(txt(d)),'importa: '+(txt(d).match(/Copia de seguridad cargada[^.]*/)||['(nada)'])[0]);
  ok(docsDe(UA,'articulos').length===3,'3 artículos en la cuenta A');
  const a1=doc(UA,'articulos','a1');
  ok(a1.foto&&a1.foto.startsWith(UA+'/copia-a1-')&&!a1.img,'la foto base64 se sube a Storage (carpeta de A, nombre fijo) y sale del documento');
  ok(Object.keys(SERVER.files).length===4,'se suben 4 archivos: a1 (foto grande + miniatura) y la miniatura de a2 y de a3 ('+Object.keys(SERVER.files).length+')');
  ok(a1.fm&&a1.fm.startsWith(UA+'/copia-a1-')&&a1.fm!==a1.foto,'a1 tiene también su miniatura (fm) en Storage');
  const a3=doc(UA,'articulos','a3');
  ok(a3.fotoAntigua==='blobdeclaude123'&&a3.foto&&a3.foto===a3.fm&&!a3.mini,'foto de la cuenta de Claude (no existe aquí): se aparta y su miniatura pasa a ser la foto, ya en Storage');
  ok(doc(UA,'config','categorias').lista.indexOf('Chaquetas')>=0,'tipos guardados');
  ok(doc(UA,'config','colores').lista[0][0]==='Mostaza'&&doc(UA,'config','estampados').lista[0]==='Cuadros','colores y estampados guardados');
  ok(/listo/.test(doc(UA,'config','encargos').mensaje),'mensaje de encargos (config/encargos) guardado');
  ok(doc(UA,'config','calc').hh===12,'configuración de la calculadora guardada');
  /* repetir la misma copia: no duplica nada */
  const nf=Object.keys(SERVER.files).length,nd=docsDe(UA).length;
  cargarArchivo(d,COPIA3);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(400);
  ok(Object.keys(SERVER.files).length===nf&&docsDe(UA).length===nd,'cargar dos veces la misma copia no duplica fotos ni documentos');
  ok(doc(UA,'articulos','a1').foto===a1.foto,'y la foto sigue apuntando al mismo archivo');
  cargarArchivo(d,COPIA2);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(300);
  ok(/Copia de seguridad cargada: 1 artículos, 1 ventas/.test(txt(d)),'importa una copia v2');
  ok(doc(UA,'ventas','oldv')&&doc(UA,'articulos','old1').foto,'venta antigua (formato v2) y su artículo con foto guardados');

  seccion('Todas las fotos van a la nube (artículos, histórico, productos, encargos)');
  const FOTO2='data:image/jpeg;base64,'+Buffer.from('otrafoto'.repeat(25)).toString('base64');
  const COPIA4={version:3,fecha:Date.now(),articulos:[{id:'f1',cat:'Beanies',nombre:'Con foto',precio:10,stock:1,creado:9,img:FOTO2}],
    historico:[{id:'h1',cat:'Beanies',nombre:'Borrado',precio:9,creado:1,borrado:2,img:FOTO2}],
    productos:[{id:'p9',tipo:'Beanies',nombre:'Prod foto',materiales:[],horas:1,precioVenta:9,foto:FOTO2}],
    encargos:[{id:'e9',cliente:'Marta',estado:'pendiente',creado:9,cambiado:9,lineas:[{tipo:'medida',nombre:'A medida',cat:'Beanies',precio:30,fotos:[FOTO,FOTO2]}]}],ventas:[],cierres:[]};
  const ficheros0=Object.keys(SERVER.files).length;
  cargarArchivo(d,COPIA4);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(600);
  ok(/Copia de seguridad cargada: 1 artículos/.test(txt(d)),'importa una copia con fotos en artículos, histórico, productos y encargos');
  const conBase64=docsDe(UA).filter(x=>JSON.stringify(x.data).indexOf('data:image')>=0);
  ok(conBase64.length===0,'ningún documento de la cuenta lleva fotos dentro ('+conBase64.map(x=>x.col+'/'+x.id).join(', ')+')');
  const f1=doc(UA,'articulos','f1');
  ok(f1.foto&&f1.fm&&f1.foto!==f1.fm&&!f1.img&&!f1.mini,'artículo: foto grande y miniatura en Storage');
  ok(doc(UA,'historico','h1').foto&&doc(UA,'historico','h1').fm&&!doc(UA,'historico','h1').img,'histórico: foto y miniatura en Storage');
  ok(doc(UA,'productos','p9').foto.indexOf(PREF+UA+'/')===0,'producto: la foto es una dirección de Storage');
  const e9=doc(UA,'encargos','e9').lineas[0].fotos;
  ok(e9.length===2&&e9.every(f=>f.indexOf(PREF+UA+'/')===0),'encargo a medida: sus 2 fotos están en Storage');
  ok(Object.keys(SERVER.files).length===ficheros0+7,'7 archivos nuevos (2 del artículo, 2 del histórico, 1 del producto, 2 del encargo): '+(Object.keys(SERVER.files).length-ficheros0));
  const peso=x=>JSON.stringify(x.data).length;
  ok(docsDe(UA).every(x=>peso(x)<2000),'ningún documento pesa más de 2 KB (antes, una foto sola pesaba decenas de KB)');
  cargarArchivo(d,COPIA4);await sleep(60);click(d,'[data-a="rest-si"]');await sleep(600);
  ok(Object.keys(SERVER.files).length===ficheros0+7,'repetir la copia no duplica fotos');
  ok(!hay(d,'[data-a="fotos-mover"]'),'en Ajustes no sale «Mover las fotos» si no hay fotos pendientes');

  seccion('Datos antiguos con fotos dentro: botón «Mover las fotos a la nube»');
  SERVER.docs.push({user_id:UA,col:'articulos',id:'leg1',data:{cat:'Beanies',nombre:'Legado',precio:5,stock:1,creado:1,img:FOTO},updated_at:new Date(Date.now()+99999).toISOString()});
  const A5={session:{user:{id:UA,email:'a@x.com'}}};const d5=abrir(A5);await sleep(200);
  click(d5,'[data-a="ir"][data-p="ajustes"]');await sleep(10);
  ok(hay(d5,'[data-a="fotos-mover"]')&&/Hay 1 ficha con fotos/.test(txt(d5)),'Ajustes avisa de que hay 1 ficha con foto dentro de los datos');
  click(d5,'[data-a="fotos-mover"]');await sleep(400);
  const leg=doc(UA,'articulos','leg1');
  ok(leg.foto&&leg.fm&&!leg.img&&/ya tiene sus fotos en la nube|ya tienen sus fotos/.test(txt(d5)),'las mueve a Storage y lo dice');
  ok(leg.nombre==='Legado'&&leg.precio===5&&leg.stock===1,'el resto de la ficha queda igual');
  ok(!hay(d5,'[data-a="fotos-mover"]'),'y el aviso desaparece');

  seccion('Pantallas con los datos importados');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  const imgs=[...d.window.document.querySelectorAll('#app img')].map(i=>i.getAttribute('src'));
  ok(imgs.some(s=>s.indexOf(PREF+UA+'/')===0),'las fotos se piden a Storage');
  const a1d=doc(UA,'articulos','a1');
  ok(imgs.indexOf(PREF+a1d.fm)>=0&&imgs.indexOf(PREF+a1d.foto)<0,'la lista pide la miniatura, no la foto grande');
  ok([...d.window.document.querySelectorAll('#app img')].every(i=>i.getAttribute('loading')==='lazy'&&i.getAttribute('decoding')==='async'),'todas las imágenes se cargan de forma diferida (lazy)');
  ok(!d.window.document.querySelector('#app b')||![...d.window.document.querySelectorAll('#app b')].some(b=>b.textContent==='roja'),'un nombre con <b> se muestra como texto (no se interpreta como HTML)');
  ok(/Chaqueta <b>roja<\/b>/.test(txt(d)),'… y se ve tal cual');

  /* ================= venta, devolución, cierre ================= */
  seccion('Venta con ticket, devolución y cierre de caja');
  await aInicio(d);
  click(d,'[data-a="modo"][data-m="venta"]');await sleep(5);
  const iBeanies=[...d.window.document.querySelectorAll('[data-a="cat"]')].findIndex(b=>/Beanies/.test(b.textContent));
  d.window.document.querySelectorAll('[data-a="cat"]')[iBeanies].click();await sleep(5);
  click(d,'[data-a="art"][data-id="a1"]');await sleep(5);
  click(d,'[data-a="precio-ok"]');await sleep(5);
  ok(/Beanie pana/.test(txt(d)),'el ticket lleva el artículo');
  click(d,'[data-a="ir"][data-p="pago"]');await sleep(5);
  click(d,'[data-a="pago"][data-p="efectivo"]');await sleep(80);
  ok(/Venta anotada: 16,00 €/.test(txt(d)),'venta anotada');
  const vs=docsDe(UA,'ventas').filter(v=>v.id!=='v1'&&v.id!=='oldv');
  ok(vs.length===1&&vs[0].data.total===16&&vs[0].data.lineas[0].articulo==='a1','la venta está en el servidor con su línea');
  ok(doc(UA,'articulos','a1').stock===4&&doc(UA,'articulos','a1').nombre==='Beanie pana','stock 5→4 sin perder el resto del artículo');
  const vid=vs[0].id;
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(d,'[data-a="ver"][data-id="'+vid+'"]');await sleep(5);
  click(d,'[data-a="dev"][data-i="0"]');await sleep(5);
  click(d,'[data-a="dev-si"][data-m="tarjeta"]');await sleep(80);
  ok(/Devolución anotada/.test(txt(d)),'devolución anotada');
  ok(doc(UA,'ventas',vid).lineas[0].devuelta===true&&docsDe(UA,'ventas').some(v=>v.data.tipo==='devolucion'&&v.data.origen===vid),'la venta queda marcada y existe la devolución');
  ok(doc(UA,'articulos','a1').stock===5,'la pieza vuelve al stock (5)');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="cierre"]');await sleep(5);
  set(d,'f-fondo','50');set(d,'f-contado','66');
  d.window.document.activeElement&&d.window.document.activeElement.blur&&d.window.document.activeElement.blur();
  click(d,'[data-a="cerrar"]');await sleep(60);
  const hoy=(()=>{const x=new Date();return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');})();
  ok(doc(UA,'cierres',hoy)&&doc(UA,'cierres',hoy).contado===66,'cierre de caja guardado con el día como código');

  /* ================= encargo ================= */
  seccion('Encargo: crear y cobrar');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="encargos"]');await sleep(5);
  click(d,'[data-a="enc-nuevo"]');await sleep(5);
  set(d,'f-cliente','Lucía');
  click(d,'[data-a="enc-elegir"]');await sleep(5);
  click(d,'[data-a="enc-art"][data-id="a2"]');await sleep(5);
  click(d,'[data-a="enc-guardar"]');await sleep(80);
  const enc=docsDe(UA,'encargos').find(x=>x.data.cliente==='Lucía');
  click(d,'[data-a="enc-cobrar"]');await sleep(80);
  ok(enc&&enc.data.cliente==='Lucía','encargo guardado');
  ok(doc(UA,'articulos','a2').stock===2,'la pieza del stock queda reservada (3→2)');
  click(d,'[data-a="enc-pago"][data-p="efectivo"]');await sleep(100);
  ok(doc(UA,'encargos',enc.id).estado==='entregado'&&doc(UA,'encargos',enc.id).venta,'cobrar el encargo lo marca entregado y crea la venta');

  /* ================= laboratorio ================= */
  seccion('Laboratorio: fabricar un producto');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="calculo"]');await sleep(5);
  click(d,'[data-a="c3-tab"][data-t="prod"]');await sleep(5);
  click(d,'[data-a="c3-prod-abrir"][data-id="p1"]');await sleep(5);
  click(d,'[data-a="c3-fab"]');await sleep(100);
  const fab=docsDe(UA,'articulos').find(x=>x.data.producto==='p1');
  ok(fab&&fab.data.stock===1&&fab.data.precio===20,'fabricar crea la pieza en Stock');
  ok(fab&&fab.data.foto===UA+'/prod.jpg','la foto del producto (URL de Storage) se guarda como código de foto');
  ok(doc(UA,'materias','m1').stock===2,'y descuenta la materia prima (3→2)');

  /* ================= borrar artículo vendido -> histórico ================= */
  seccion('Borrar un artículo vendido lo pasa al Histórico');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(d,'[data-a="art-borrar"][data-id="a2"]');await sleep(5);
  click(d,'[data-a="art-borrar"][data-id="a2"]');await sleep(80);
  ok(!doc(UA,'articulos','a2')&&doc(UA,'historico','a2'),'a2 sale de artículos y queda en el histórico');

  /* ================= tipos y colores ================= */
  seccion('Tipos de artículo y colores');
  await aInicio(d);
  click(d,'[data-a="modo"][data-m="nuevo"]');await sleep(5);
  click(d,'[data-a="cat-nueva"]');await sleep(5);
  set(d,'f-catNombre','Mochilas');click(d,'[data-a="cat-guardar"]');await sleep(60);
  ok(doc(UA,'config','categorias').lista.indexOf('Mochilas')>=0,'tipo nuevo guardado en la cuenta');

  /* ================= error de red con vuelta atrás ================= */
  seccion('Fallo al guardar: se vuelve a lo guardado');
  await aInicio(d);
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  SERVER.siguienteFallo={message:'TypeError: Failed to fetch'};
  click(d,'[data-a="uds-art"][data-id="a1"][data-d="1"]');await sleep(10);
  await sleep(80);
  ok(/No se ha podido guardar/.test(txt(d)),'avisa de que no se ha guardado');
  ok(doc(UA,'articulos','a1').stock===5,'el servidor sigue con 5');
  const vis=[...d.window.document.querySelectorAll('#app li, #app .ficha, #app tr')].map(x=>x.textContent).join('|');
  ok(!/Beanie pana[^|]*6 uds/.test(vis),'y la pantalla vuelve a 5 (no se queda con un dato que no existe)');

  /* ================= dos dispositivos ================= */
  seccion('Dos dispositivos con la misma cuenta');
  const A2={session:{user:{id:UA,email:'a@x.com'}}};const d2=abrir(A2);await sleep(150);
  ok(/Vendido hoy/.test(txt(d2)),'el segundo dispositivo entra solo (sesión guardada)');
  const piezas=t=>Number((t.match(/(\d+)Piezas en tienda/)||[])[1]);
  await aInicio(d);
  ok(piezas(txt(d2))===piezas(txt(d)),'los dos ven las mismas piezas ('+piezas(txt(d))+')');
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(d,'[data-a="uds-art"][data-id="a1"][data-d="1"]');await sleep(60);
  ok(doc(UA,'articulos','a1').stock===6,'dispositivo 1 sube el stock a 6');
  const marca=SERVER.log.length;
  d2.window.document.dispatchEvent(new d2.window.Event('visibilitychange'));await sleep(120);
  const pedidas=SERVER.log.slice(marca).filter(x=>x[0]==='select');
  ok(pedidas.some(x=>x[1]==='cambios')&&!pedidas.some(x=>x[1]==='todo'),'el dispositivo 2 baja solo lo cambiado, no todo ('+pedidas.map(x=>x[1]+':'+x[2]).join(', ')+')');
  await aInicio(d);
  ok(piezas(txt(d2))===piezas(txt(d)),'el dispositivo 2 se entera sin recargar ('+piezas(txt(d2))+')');
  /* borrado en el 2 -> el 1 se entera */
  const fabId=fab.id;
  click(d2,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d2,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(d2,'[data-a="art-borrar"][data-id="'+fabId+'"]');await sleep(5);click(d2,'[data-a="art-borrar"][data-id="'+fabId+'"]');await sleep(60);
  ok(!doc(UA,'articulos',fabId),'dispositivo 2 borra la pieza fabricada');
  click(d,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  ok(/Gorro pana/.test(txt(d)),'(el dispositivo 1 aún muestra la pieza fabricada)');
  d.window.dispatchEvent(new d.window.Event('focus'));await sleep(150);
  ok(!/Gorro pana/.test(txt(d)),'el dispositivo 1 se entera del borrado al volver a la app');
  /* el 1 no puede "resucitar" a medias la pieza borrada al cambiarle el stock */
  ok(!hay(d,'[data-a="uds-art"][data-id="'+fabId+'"]'),'(y ya no ofrece tocar su stock)');
  /* sin escrituras: el sondeo solo hace una consulta pequeña */
  d2.window.document.dispatchEvent(new d2.window.Event('visibilitychange'));await sleep(80);
  const m2=SERVER.log.length;
  d2.window.document.dispatchEvent(new d2.window.Event('visibilitychange'));await sleep(80);
  ok(SERVER.log.slice(m2).length>0&&SERVER.log.slice(m2).every(x=>x[1]==='firma'),'sin cambios nuevos, cada comprobación es solo una consulta pequeña');

  /* ================= cuenta B ================= */
  seccion('Cuenta B: aislada');
  const B={session:{user:{id:UB,email:'b@x.com'}}};const d3=abrir(B);await sleep(150);
  ok(/Vendido hoy/.test(txt(d3))&&piezas(txt(d3))===0,'la cuenta B entra y ve 0 piezas');
  click(d3,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  click(d3,'[data-a="copia"]');await sleep(10);
  const exp=d3.window.document.getElementById('exp-texto');
  const copiaB=exp?JSON.parse(exp.value):null;
  ok(copiaB&&copiaB.articulos.length===0&&copiaB.ventas.length===0,'la copia de B no contiene nada de A');
  ok(docsDe(UB).every(x=>x.user_id===UB)&&docsDe(UA).length>0,'en el servidor cada fila es de su cuenta');

  seccion('Copia de seguridad completa (más de 1000 ventas)');
  const muchas=[];for(let i=0;i<1205;i++)muchas.push({id:'mv'+i,ts:1000+i,dia:'2026-01-01',tipo:'venta',total:1,efectivo:1,tarjeta:0,descuento:0,subtotal:1,lineas:[{articulo:'x',cat:'Beanies',precio:1}]});
  await aInicio(d);
  click(d,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  cargarArchivo(d,{version:3,articulos:[],ventas:muchas,cierres:[]});await sleep(60);click(d,'[data-a="rest-si"]');await sleep(400);
  ok(/1205 ventas/.test(txt(d)),'1205 ventas importadas por lotes');
  ok(SERVER.log.filter(x=>x[0]==='upsert'&&x[1]>1).length>=7,'en lotes de 200');
  click(d,'[data-a="copia"]');await sleep(10);
  const cA=JSON.parse(d.window.document.getElementById('exp-texto').value);
  ok(cA.ventas.length>=1205+4,'la copia descargada incluye TODAS las ventas ('+cA.ventas.length+'), no solo las 1000 últimas');
  const dRec={session:{user:{id:UA,email:'a@x.com'}}};const d4=abrir(dRec);await sleep(250);
  ok(SERVER.log.some(x=>x[0]==='select'&&x[1]==='todo'&&x[2]===1000),'la carga inicial va de 1000 en 1000');

  /* ================= datos de la versión anterior en el dispositivo ================= */
  seccion('Datos de la app anterior guardados en el dispositivo');
  const viejo={};viejo.idb=new FDB.IDBFactory();
  await new Promise((res,rej)=>{const r=viejo.idb.open('labo-nuiblanche',4);
    r.onupgradeneeded=()=>{const x=r.result;['articulos','ventas','cierres','config','materias','productos','encargos','historico'].forEach(n=>x.createObjectStore(n,{keyPath:'id'}));};
    r.onsuccess=()=>{const x=r.result,tx=x.transaction(['articulos','ventas','config'],'readwrite');
      tx.objectStore('articulos').put({id:'loc1',cat:'Bandanas',nombre:'Bandana local',precio:9,stock:4,creado:1,img:FOTO});
      tx.objectStore('ventas').put({id:'locv',ts:2,dia:'2026-11-01',tipo:'venta',total:9,efectivo:9,tarjeta:0,lineas:[{articulo:'loc1',precio:9}]});
      tx.objectStore('config').put({id:'categorias',lista:['Bandanas','Gorros']});
      tx.objectStore('config').put({id:'pin',v:'h123'});
      tx.oncomplete=()=>{x.close();res();};tx.onerror=rej;};r.onerror=rej;});
  const dv=abrir(viejo);await sleep(60);
  ok(/Entra en tu cuenta/.test(txt(dv)),'con la versión nueva, el dispositivo pide cuenta');
  await entrar(dv,'b@x.com');
  click(dv,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  click(dv,'[data-a="local-traer"]');await sleep(80);
  ok(/¿Cargar esta copia\?/.test(txt(dv))&&/Artículos1/.test(txt(dv)),'encuentra los datos antiguos del dispositivo y los enseña antes de cargarlos');
  click(dv,'[data-a="rest-si"]');await sleep(300);
  ok(doc(UB,'articulos','loc1')&&doc(UB,'ventas','locv')&&doc(UB,'config','categorias').lista.indexOf('Gorros')>=0,'los sube a la cuenta B (artículos, ventas y tipos)');
  ok(!doc(UB,'config','pin'),'el PIN antiguo no se copia');
  const sinDatos={};const ds=abrir(sinDatos);await sleep(50);await entrar(ds,'b@x.com');
  click(ds,'[data-a="ir"][data-p="ajustes"]');await sleep(5);click(ds,'[data-a="local-traer"]');await sleep(60);
  ok(/no hay datos de la versión anterior/.test(txt(ds)),'si no hay datos antiguos, lo dice');

  seccion('Sin internet o navegador antiguo');
  const off={};const doff=new JSDOM(HTML,{runScripts:'dangerously',url:URL_APP,pretendToBeVisual:true,beforeParse(w){w.SB_SIN_RED=true;w.indexedDB=viejo.idb;w.scrollTo=()=>{};w.URL.createObjectURL=()=>'blob:x';w.HTMLAnchorElement.prototype.click=function(){off.desc=(off.desc||0)+1;};}});
  await sleep(60);
  ok(/Sin conexión/.test(txt(doff)),'sin la librería por falta de red: pantalla «Sin conexión»');
  doff.window.document.querySelector('[data-a="auth-local-copia"]').click();await sleep(60);
  ok(off.desc===1,'… y deja descargar los datos antiguos del dispositivo');
  const dold=new JSDOM(HTML,{runScripts:'dangerously',url:URL_APP,pretendToBeVisual:true,beforeParse(w){w.scrollTo=()=>{};}});
  await sleep(60);
  ok(/demasiado antiguo/.test(txt(dold)),'librería que no arranca (Safari antiguo): lo explica');

  /* ================= fotos: carreras, fallos, tamaños, copias exportadas ================= */
  seccion('Mover fotos: no pisa cambios hechos mientras tanto, no resucita borrados y no pierde nada si falla');
  usuario('c@x.com','44444444-4444-4444-8444-444444444444');const UC=SERVER.users['c@x.com'].id;
  const T=()=>new Date(Date.now()+99999+(++SERVER.tick)).toISOString();
  const FOTO3='data:image/jpeg;base64,'+Buffer.from('terceraf'.repeat(30)).toString('base64');
  const srv=(u,col,id)=>SERVER.docs.find(y=>y.user_id===u&&y.col===col&&y.id===id);
  SERVER.docs.push({user_id:UC,col:'articulos',id:'r1',data:{cat:'Beanies',nombre:'Carrera',precio:5,stock:1,creado:1,img:FOTO3},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'articulos',id:'r2',data:{cat:'Beanies',nombre:'Se borra',precio:5,stock:1,creado:2,img:FOTO2},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'articulos',id:'r3',data:{cat:'Beanies',nombre:'Se edita',precio:5,stock:1,creado:3,img:FOTO},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'ventas',id:'vv',data:{tipo:'venta',ts:3,dia:'2026-12-01',total:5,efectivo:5,tarjeta:0,descuento:0,subtotal:5,lineas:[{cat:'Beanies',nombre:'Antigua',precio:5,img:FOTO3}]},updated_at:T()});
  SERVER.docs.push({user_id:UC,col:'encargos',id:'ee',data:{cliente:'Ana',estado:'pendiente',creado:1,cambiado:1,lineas:[{tipo:'medida',nombre:'X',cat:'Beanies',precio:3,fotos:[FOTO]}]},updated_at:T()});
  const C1={session:{user:{id:UC,email:'c@x.com'}}};const dc=abrir(C1);await sleep(200);
  /* editar un artículo con foto dentro y ponerle otra foto: la vieja no puede quedarse dentro */
  click(dc,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(dc,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  click(dc,'[data-a="art-editar"][data-id="r3"]');await sleep(10);
  const fc=dc.window.document.getElementById('foto-cambio');
  Object.defineProperty(fc,'files',{value:[new dc.window.File([Buffer.from('jpegnuevo')],'n.jpg',{type:'image/jpeg'})],configurable:true});
  fc.dispatchEvent(new dc.window.Event('change',{bubbles:true}));await sleep(60);
  click(dc,'[data-a="art-guardar"]');await sleep(80);
  const r3=doc(UC,'articulos','r3');
  ok(r3.foto&&r3.foto.startsWith(UC+'/')&&r3.fm&&!r3.img,'editar con foto nueva: queda la nueva en Storage y se quita la vieja de dentro de la ficha');
  await aInicio(dc);
  click(dc,'[data-a="ir"][data-p="ajustes"]');await sleep(10);
  ok(/Hay 4 fichas con fotos/.test(txt(dc)),'cuenta las fichas pendientes, también ventas y encargos (4)');
  SERVER.storageCaido=true;
  click(dc,'[data-a="fotos-mover"]');await sleep(300);
  ok(srv(UC,'articulos','r1').data.img===FOTO3&&srv(UC,'ventas','vv').data.lineas[0].img===FOTO3&&srv(UC,'encargos','ee').data.lineas[0].fotos[0]===FOTO,'si las fotos no se pueden subir, se quedan en su ficha (no se pierde nada)');
  ok(/4 fichas no se han podido mover/.test(txt(dc))&&hay(dc,'[data-a="fotos-mover"]'),'lo dice y deja volver a intentarlo');
  SERVER.storageCaido=false;
  let subidas=0;
  SERVER.alSubir=()=>{   /* mientras sube la primera foto, otro dispositivo vende/cambia r1 y borra r2 */
    if(++subidas!==1)return;
    const x=srv(UC,'articulos','r1');x.data.stock=7;x.data.precio=6;x.updated_at=T();
    SERVER.docs=SERVER.docs.filter(y=>!(y.user_id===UC&&y.col==='articulos'&&y.id==='r2'));
  };
  click(dc,'[data-a="fotos-mover"]');click(dc,'[data-a="fotos-mover"]');await sleep(500);
  SERVER.alSubir=null;
  const r1=doc(UC,'articulos','r1');
  ok(r1.stock===7&&r1.precio===6,'lo que otro dispositivo cambió mientras se subían las fotos no se pisa (stock '+r1.stock+', precio '+r1.precio+')');
  ok(r1.foto&&r1.fm&&!r1.img,'y la ficha queda con sus fotos en Storage');
  ok(!srv(UC,'articulos','r2'),'una ficha borrada en otro dispositivo mientras tanto no vuelve a aparecer');
  ok(srv(UC,'ventas','vv').data.lineas[0].img.indexOf(PREF+UC+'/')===0,'venta con foto dentro: la foto pasa a Storage');
  ok(srv(UC,'encargos','ee').data.lineas[0].fotos[0].indexOf(PREF+UC+'/')===0,'encargo con foto dentro: la foto pasa a Storage');
  ok(subidas===6,'doble toque en el botón: se mueve una sola vez ('+subidas+' subidas)');
  ok(docsDe(UC).every(x=>JSON.stringify(x.data).indexOf('data:image')<0),'ya no queda ninguna foto dentro de los datos de la cuenta C');

  seccion('Fotos de una copia: tamaño, formato, direcciones completas y miniaturas de otra app');
  const GRANDE='data:image/jpeg;base64,'+Buffer.alloc(1700000,7).toString('base64');
  const PNG='data:image/png;base64,'+Buffer.from('pngfalso'.repeat(10)).toString('base64');
  const SVG='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const fich0=new Set(Object.keys(SERVER.files));
  const COPIA5={version:3,fecha:Date.now(),articulos:[
      {id:'g1',cat:'Beanies',nombre:'Enorme',precio:1,stock:1,creado:1,img:GRANDE},
      {id:'g2',cat:'Beanies',nombre:'Png',precio:1,stock:1,creado:2,img:PNG},
      {id:'g3',cat:'Beanies',nombre:'Svg',precio:1,stock:1,creado:3,img:SVG},
      {id:'g4',cat:'Beanies',nombre:'Web',precio:1,stock:1,creado:4,foto:'https://ejemplo.com/foto.jpg'},
      {id:'g5',cat:'Beanies',nombre:'Ajena',precio:1,stock:1,creado:5,foto:UC+'/existe.jpg',fm:'blobdeclaude999'}],
    ventas:[{id:'vc',ts:9,dia:'2026-12-02',tipo:'venta',total:1,efectivo:1,tarjeta:0,descuento:0,subtotal:1,lineas:[{cat:'Beanies',precio:1,mini:PNG}]}],cierres:[]};
  cargarArchivo(dc,COPIA5);await sleep(60);click(dc,'[data-a="rest-si"]');await sleep(600);
  const nuevos=Object.keys(SERVER.files).filter(k=>!fich0.has(k));
  const deG1=nuevos.filter(k=>k.indexOf('copia-g1-')>=0);
  ok(deG1.length===2&&deG1.every(k=>SERVER.files[k].size<1500000),'una foto de 1,7 MB se reduce antes de subirla ('+deG1.map(k=>SERVER.files[k].size).join(', ')+' bytes)');
  const g2=doc(UC,'articulos','g2');
  ok(/\.png$/.test(g2.foto)&&SERVER.files[g2.foto].tipo==='image/png','una foto PNG se sube como PNG');
  const g3=doc(UC,'articulos','g3');
  ok(g3.foto&&SERVER.files[g3.foto].tipo==='image/jpeg'&&!g3.img,'una imagen SVG (formato no admitido, podría llevar código) se convierte en JPEG');
  ok(doc(UC,'articulos','g5').foto===UC+'/existe.jpg'&&!doc(UC,'articulos','g5').fm,'la miniatura de otra app (no existe aquí) se aparta; la foto buena se queda');
  ok(JSON.stringify(doc(UC,'ventas','vc')).indexOf('data:image')<0,'venta de la copia con foto dentro: también va a Storage');
  click(dc,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(dc,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  const srcs=[...dc.window.document.querySelectorAll('#app img')].map(i=>i.getAttribute('src'));
  ok(srcs.indexOf('https://ejemplo.com/foto.jpg')>=0&&!srcs.some(x=>x.indexOf(PREF+'https:')===0),'una foto que ya es una dirección completa se muestra tal cual (sin pegarle delante la del almacén)');
  ok(srcs.indexOf(PREF+UC+'/existe.jpg')>=0,'si no hay miniatura válida, la lista usa la foto');

  seccion('Copia exportada: se vuelve a cargar sin perder fotos');
  await aInicio(dc);
  click(dc,'[data-a="ir"][data-p="ajustes"]');await sleep(5);
  click(dc,'[data-a="copia"]');await sleep(10);
  const cC=JSON.parse(dc.window.document.getElementById('exp-texto').value);
  const cr1=cC.articulos.find(x=>x.id==='r1');
  ok(cr1&&cr1.foto===r1.foto&&cr1.fm===r1.fm&&JSON.stringify(cC).indexOf('data:image')<0,'la copia lleva la ruta de cada foto (foto y miniatura), no la foto en sí');
  const fich1=Object.keys(SERVER.files).length;
  cargarArchivo(dc,cC);await sleep(60);click(dc,'[data-a="rest-si"]');await sleep(500);
  ok(doc(UC,'articulos','r1').foto===r1.foto&&doc(UC,'articulos','r1').fm===r1.fm&&Object.keys(SERVER.files).length===fich1,'cargarla en la misma cuenta: mismas fotos, sin subir nada');
  cargarArchivo(d3,cC);await sleep(60);click(d3,'[data-a="rest-si"]');await sleep(500);
  ok(doc(UB,'articulos','r1')&&doc(UB,'articulos','r1').foto===r1.foto&&doc(UB,'articulos','r1').fm===r1.fm,'cargarla en otra cuenta: las fichas siguen apuntando a las mismas fotos');
  click(d3,'[data-a="nav"][data-p="menuStock"]');await sleep(5);
  click(d3,'[data-a="ir"][data-p="articulos"]');await sleep(10);
  ok([...d3.window.document.querySelectorAll('#app img')].some(i=>i.getAttribute('src')===PREF+r1.fm),'y se ven (miniatura)');

  seccion('Histórico: la búsqueda también carga las fotos de forma diferida');
  await aInicio(dc);
  click(dc,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);
  click(dc,'[data-a="ir"][data-p="historico"]');await sleep(10);
  set(dc,'f-hBuscar','antigua');await sleep(5);
  const himgs=[...dc.window.document.querySelectorAll('#hist-lista img')];
  ok(himgs.length>=1&&himgs.every(i=>i.getAttribute('loading')==='lazy')&&himgs.every(i=>i.getAttribute('src').indexOf('data:')!==0),'búsqueda en el Histórico: fotos diferidas y desde Storage');

  seccion('Sugerencias');
  const G1={},G2={};const sgA=abrir(G1),sgB=abrir(G2);await sleep(60);
  await entrar(sgB,'b@x.com');
  click(sgB,'[data-a="ir"][data-p="sugerencias"]');await sleep(20);
  ok(/Tus sugerencias/.test(txt(sgB))&&/Todavía no has enviado ninguna/.test(txt(sgB)),'cualquier cuenta tiene su apartado, vacío al principio');
  click(sgB,'[data-a="sug-enviar"]');await sleep(10);
  ok(/Escribe qué te gustaría cambiar/.test(txt(sgB))&&SERVER.sug.length===0,'vacía: no se envía');
  click(sgB,'[data-a="sug-sobre"][data-v="web"]');
  set(sgB,'f-sugTexto','Fotos <img src=x onerror=alert(1)> más grandes');
  SERVER.caido=true;click(sgB,'[data-a="sug-enviar"]');await sleep(20);SERVER.caido=false;
  ok(/No se ha podido enviar/.test(txt(sgB))&&/más grandes/.test(sgB.window.document.getElementById('f-sugTexto').value),'sin conexión: avisa y no se pierde el texto');
  click(sgB,'[data-a="sug-enviar"]');click(sgB,'[data-a="sug-enviar"][disabled], [data-a="sug-sobre"]');await sleep(40);
  ok(SERVER.sug.length===1&&SERVER.sug[0].sobre==='web'&&/Sugerencia enviada/.test(txt(sgB)),'se envía una sola vez, para la web');
  ok(sgB.window.document.getElementById('f-sugTexto').value===''&&/Enviada/.test(txt(sgB)),'el cuadro se vacía y sale en su lista');
  ok(!hay(sgB,'.sug img')&&!hay(sgB,'[data-a="sug-estado"]'),'el texto va escapado y quien no administra no puede marcarla');
  SERVER.sugLimite=true;set(sgB,'f-sugTexto','otra más');click(sgB,'[data-a="sug-enviar"]');await sleep(20);SERVER.sugLimite=false;
  ok(/muchas sugerencias hoy/.test(txt(sgB)),'límite diario: lo explica');
  await entrar(sgA,'a@x.com');await sleep(20);
  ok(/1 cambio por hacer/.test(txt(sgA)),'quien administra ve en Inicio cuántos cambios hay por hacer');
  click(sgA,'[data-a="ir"][data-p="sugerencias"]');await sleep(20);
  ok(/Sugerencias recibidas/.test(txt(sgA))&&/b@x.com/.test(txt(sgA)),'y quién ha pedido cada uno');
  click(sgA,'[data-a="sug-estado"]');await sleep(20);
  ok(SERVER.sug[0].estado==='hecha'&&/No hay cambios por hacer/.test(txt(sgA)),'marca como hecha');
  click(sgA,'[data-a="sug-filtro"][data-v="hecha"]');await sleep(5);
  ok(/más grandes/.test(txt(sgA)),'y queda en Hechas');

  seccion('Sugerencias: capturas, dibujo y audio');
  await aInicio(sgB);click(sgB,'[data-a="ir"][data-p="sugerencias"]');await sleep(20);
  const W=sgB.window,D2=W.document;
  const elegir=n=>{const i=D2.getElementById('sug-foto');Object.defineProperty(i,'files',{value:Array.from({length:n},()=>new W.File(['x'],'c.png',{type:'image/png'})),configurable:true});i.dispatchEvent(new W.Event('change',{bubbles:true}));};
  elegir(1);await sleep(40);
  ok(hay(sgB,'.capa canvas'),'al añadir una captura se abre para pintar');
  const ev=(t,x,y)=>{const e=new W.MouseEvent(t,{bubbles:true,clientX:x,clientY:y,button:0});e.pointerId=1;D2.querySelector('.capa canvas').dispatchEvent(e);};
  ok(D2.querySelector('[data-b="deshacer"]').disabled,'sin trazos no hay nada que deshacer');
  ev('pointerdown',5,5);ev('pointermove',20,20);ev('pointerup',20,20);
  ok(G2.lineas>0&&!D2.querySelector('[data-b="deshacer"]').disabled,'se pinta con el dedo');
  click(sgB,'[data-b="deshacer"]');ok(D2.querySelector('[data-b="deshacer"]').disabled,'y se puede deshacer');
  ev('pointerdown',5,5);ev('pointermove',20,20);ev('pointerup',20,20);
  click(sgB,'[data-b="listo"]');ok(!hay(sgB,'.capa')&&/1 de 4/.test(txt(sgB)),'Listo guarda la captura pintada');
  elegir(5);await sleep(60);
  ok(/4 de 4/.test(txt(sgB))&&/Como mucho 4/.test(txt(sgB))&&!hay(sgB,'#sug-foto'),'como mucho 4 capturas');
  click(sgB,'[data-a="sug-foto-quitar"][data-i="3"]');ok(/3 de 4/.test(txt(sgB)),'se puede quitar una');
  click(sgB,'[data-a="sug-enviar"]');await sleep(20);ok(/graba un audio/.test(txt(sgB)),'solo capturas, sin explicar nada: pide texto o audio');
  G2.sinMicro=true;click(sgB,'[data-a="sug-grabar"]');await sleep(10);ok(/no tiene permiso para usar el micrófono/.test(txt(sgB)),'sin permiso de micrófono: lo explica');G2.sinMicro=false;
  click(sgB,'[data-a="sug-grabar"]');await sleep(700);
  ok(hay(sgB,'[data-a="sug-parar"]')&&D2.querySelector('[data-a="sug-enviar"]').disabled,'mientras graba no se puede enviar');
  click(sgB,'[data-a="sug-parar"]');await sleep(20);
  ok(hay(sgB,'.sug-voz audio')&&G2.microCerrado===1,'el audio se puede escuchar y el micrófono se apaga');
  SERVER.sugLimite=true;const nArch=Object.keys(SERVER.files).length;click(sgB,'[data-a="sug-enviar"]');await sleep(60);SERVER.sugLimite=false;
  ok(Object.keys(SERVER.files).length===nArch+4&&/3 de 4/.test(txt(sgB))&&hay(sgB,'.sug-voz audio'),'si falla el envío, no se pierde nada');
  click(sgB,'[data-a="sug-enviar"]');await sleep(60);
  const su=SERVER.sug[SERVER.sug.length-1];
  ok(Object.keys(SERVER.files).length===nArch+4&&su.texto===''&&su.fotos.length===3&&/\.webm$/.test(su.audio)&&su.fotos.every(f=>f.startsWith(UB+'/')),'al reintentar se envía sin volver a subir los archivos');
  ok(/0 de 4/.test(txt(sgB))&&D2.querySelectorAll('.sug .sug-ver').length===3&&hay(sgB,'.sug audio'),'el formulario se vacía y la sugerencia sale con sus capturas y su audio');
  click(sgB,'.sug .sug-ver');ok(/firmada/.test(D2.querySelector('.capa img').src),'se ve en grande');click(sgB,'.capa button');ok(!hay(sgB,'.capa'),'y se cierra');
  click(sgB,'[data-a="sug-grabar"]');await sleep(20);click(sgB,'[data-a="nav"][data-p="menuStock"]');await sleep(20);
  ok(G2.microCerrado===2&&/1.1 Stock/.test(txt(sgB)),'salir mientras graba apaga el micrófono');

  seccion('Ajustes en puntitos y modificar ventas antiguas');
  {
    const uid4='44444444-4444-4444-8444-444444444444';usuario('v@x.com',uid4);
    const V={};const e=abrir(V);await sleep(60);await entrar(e,'v@x.com');
    ok(hay(e,'.ini-saludo [data-p="ajustes"]')&&!hay(e,'.modulo[data-p="ajustes"]'),'Ajustes son unos puntitos junto al saludo, ya no una tarjeta');
    click(e,'.ini-puntos');await sleep(5);
    ok(/Copia de seguridad/.test(txt(e)),'y abren Ajustes');
    const ln=(a,p,x)=>Object.assign({articulo:a,cat:'Beanies',nombre:'Gorro '+a,precio:p,coste:4},x||{}),t0=new Date(2026,11,1,17,30).getTime();
    cargarArchivo(e,{version:3,fecha:1,cats:['Beanies','Chaquetas'],materias:[],productos:[],encargos:[],historico:[],
      articulos:[{id:'g1',cat:'Beanies',nombre:'Gorro g1',precio:16,stock:2,creado:1},{id:'g2',cat:'Beanies',nombre:'Gorro g2',precio:20,stock:3,creado:2}],
      ventas:[{id:'h1',ts:t0,dia:'2026-12-01',tipo:'venta',subtotal:32,descuento:0,total:32,efectivo:32,tarjeta:0,lineas:[ln('g1',16),ln('g1',16)]},
              {id:'h2',ts:t0+1,dia:'2026-12-01',tipo:'venta',subtotal:26,descuento:0,total:26,efectivo:0,tarjeta:26,lineas:[ln('g1',16,{devuelta:true}),ln('',10,{nombre:'A medida',articulo:undefined})]}],
      cierres:[{id:'2026-12-01',dia:'2026-12-01',fondo:0,contado:32,esperado:32,descuadre:0,total:58,efectivo:32,tarjeta:26,n:2,ts:6}]});
    await sleep(60);click(e,'[data-a="rest-si"]');await sleep(300);
    const va=i=>doc(uid4,'ventas',i),st=i=>doc(uid4,'articulos',i).stock,K=(c,n)=>'f-ve_'+c+'_'+n;
    const abre=async id=>{if(!hay(e,'[data-a="nav"][data-p="menuVentas"]'))for(let i=0;i<5&&!hay(e,'[data-a="nav"][data-p="menuVentas"]');i++){click(e,'[data-a="atras"]');await sleep(5);}
      click(e,'[data-a="nav"][data-p="menuVentas"]');await sleep(5);click(e,'[data-a="ir"][data-p="historico"]');await sleep(5);click(e,'[data-a="hist-orden"][data-v="fecha"]');await sleep(5);
      click(e,'[data-a="ver"][data-id="'+id+'"]');await sleep(5);click(e,'[data-a="ve-abrir"]');await sleep(5);};
    await abre('h1');
    set(e,K('precio',0),'12,50');
    ok(/28,50/.test(e.window.document.getElementById('ve-total').textContent),'el total cambia mientras se escribe el precio');
    click(e,'[data-a="ve-cambiar"][data-n="1"]');await sleep(5);click(e,'[data-a="ve-art"][data-id="g2"]');await sleep(5);
    ok(e.window.document.getElementById(K('precio',1)).value==='16'&&/Gorro g2/.test(txt(e)),'cambiar el artículo mantiene el precio cobrado');
    ok(va('h1').total===32&&st('g2')===3,'nada se guarda hasta pulsar Guardar cambios');
    set(e,'f-ve_fecha','2026-11-28');click(e,'[data-a="ve-pago"][data-v="tarjeta"]');await sleep(5);
    click(e,'[data-a="ve-guardar"]');await sleep(80);
    let w=va('h1');
    ok(w.total===28.5&&w.subtotal===28.5&&w.efectivo===0&&w.tarjeta===28.5,'precio, total y forma de pago guardados');
    ok(w.dia==='2026-11-28'&&new Date(w.ts).getHours()===17&&new Date(w.ts).getDate()===28,'fecha cambiada, con la misma hora');
    ok(w.lineas[1].articulo==='g2'&&st('g1')===3&&st('g2')===2,'el artículo cambiado vuelve a la tienda y el nuevo se resta');
    ok(/Cambios guardados/.test(txt(e))&&/caja del 01\/12 ya estaba cerrada/.test(txt(e)),'avisa de que el cierre de ese día no cambia');
    click(e,'[data-a="atras"]');await sleep(5);ok(/Histórico de ventas/.test(txt(e)),'Atrás vuelve al Histórico');
    await abre('h1');click(e,'[data-a="ve-quitar"][data-n="0"]');await sleep(5);set(e,'f-ve_desc','1');click(e,'[data-a="ve-pago"][data-v="mixto"]');await sleep(5);
    set(e,'f-ve_efe','50');click(e,'[data-a="ve-guardar"]');await sleep(20);ok(/pago mixto/.test(txt(e))&&va('h1').lineas.length===2,'pago mixto imposible: avisa y no guarda');
    set(e,'f-ve_efe','5');click(e,'[data-a="ve-guardar"]');await sleep(80);w=va('h1');
    ok(w.lineas.length===1&&w.total===15&&w.descuento===1&&w.efectivo===5&&w.tarjeta===10&&st('g1')===4,'quitar un artículo: total, descuento, pago mixto y stock correctos');
    await abre('h1');click(e,'[data-a="ve-quitar"]');await sleep(5);click(e,'[data-a="ve-guardar"]');await sleep(20);ok(/sin artículos/.test(txt(e))&&va('h1').lineas.length===1,'no deja una venta vacía');
    await abre('h1');set(e,K('precio',0),'abc');click(e,'[data-a="ve-guardar"]');await sleep(20);ok(/Revisa los precios/.test(txt(e)),'precio que no es un número: avisa');
    set(e,K('precio',0),'16');set(e,'f-ve_fecha','2999-01-01');click(e,'[data-a="ve-guardar"]');await sleep(20);ok(/posterior a hoy/.test(txt(e)),'fecha futura: avisa');
    await abre('h2');
    ok(!hay(e,'#'+K('precio',0))&&hay(e,'#'+K('precio',1)),'la pieza ya devuelta no se puede tocar');
    click(e,'[data-a="ve-datos"][data-n="1"]');await sleep(5);set(e,K('nombre',1),'Chaqueta <i>azul</i>');set(e,K('talla',1),'M');
    click(e,'[data-a="ve-anadir"]');await sleep(5);click(e,'[data-a="ve-art"][data-id="g2"]');await sleep(5);click(e,'[data-a="ve-guardar"]');await sleep(80);w=va('h2');
    ok(w.lineas.length===3&&w.lineas[0].devuelta&&w.lineas[1].talla==='M'&&w.total===46&&w.tarjeta===46&&st('g2')===1&&st('g1')===4,'datos de la pieza y artículo añadido, sin contar otra vez la devuelta');
    ok(w.dia==='2026-12-01'&&w.ts===t0+1,'si no se toca la fecha, no cambia');
    ok(!e.window.document.querySelector('#app .lista i:not(:empty)'),'los textos van escapados');
    await abre('h2');doc(uid4,'ventas','h2');e.window.document.activeElement.blur();
    SERVER.siguienteFallo={message:'x',code:'500'};click(e,'[data-a="ve-guardar"]');await sleep(80);
    ok(/No se ha podido guardar/.test(txt(e))&&hay(e,'[data-a="ve-guardar"]'),'si falla al guardar, lo dice y sigue en la pantalla');
    ok(e.errs.length===0,'sin errores de JavaScript '+e.errs.join('|'));
  }

  seccion('Finanzas');
  {
    const u5='55555555-5555-4555-8555-555555555555';usuario('f@x.com',u5);
    const F={};let e=abrir(F);await sleep(60);await entrar(e,'f@x.com');
    const h=new Date(),D8=x=>x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0'),hoy=D8(h),ant=D8(new Date(h.getFullYear(),h.getMonth()-1,15));
    const V=(id,total,x)=>Object.assign({id,ts:h.getTime(),dia:hoy,tipo:'venta',subtotal:total,descuento:0,total,efectivo:total,tarjeta:0,lineas:[{cat:'Beanies',nombre:'Gorro '+id,precio:total}]},x||{});
    click(e,'.ini-puntos');await sleep(5);cargarArchivo(e,{version:3,articulos:[],cierres:[],ventas:[V('w1',50),V('w2',30,{anulada:{ts:1,motivo:'x'}}),V('w3',-10,{tipo:'devolucion'}),V('w4',99,{dia:ant,ts:new Date(ant+'T12:00').getTime()})],
      finanzas:[{id:'fz',tipo:'gasto',importe:7,concepto:'Sobres',categoria:'Embalaje',metodo:'tarjeta',dia:ant,ts:1}]});await sleep(60);
    click(e,'[data-a="rest-si"]');await sleep(200);ok(doc(u5,'finanzas','fz')&&/1 gastos e ingresos/.test(txt(e)),'la copia de seguridad también lleva Finanzas');
    await aInicio(e);if(!hay(e,'.modulo'))click(e,'[data-a="nav"][data-p="inicio"]');await sleep(5);
    click(e,'.modulo[data-p="finanzas"]');await sleep(5);
    const datos=()=>[...e.window.document.querySelectorAll('.resumen .dato b')].map(x=>x.textContent.replace(/\s/g,' '));
    ok(/40,00/.test(datos()[0])&&/^0,00/.test(datos()[1])&&/40,00/.test(datos()[2]),'las ventas entran solas; la anulada no cuenta y la devolución resta: '+datos().join(' | '));
    click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);
    click(e,'[data-a="fin-guardar"]');await sleep(5);ok(/Escribe el importe/.test(txt(e)),'sin importe: avisa');
    set(e,'f-fin_importe','60,50');click(e,'[data-a="fin-guardar"]');await sleep(5);ok(/Elige en qué/.test(txt(e))&&docsDe(u5,'finanzas').length===1,'sin categoría: avisa y no guarda');
    click(e,'[data-a="fin-cat"][data-v="Puestos y ferias"]');set(e,'f-fin_concepto','Mercado <b>Navidad</b>');click(e,'[data-a="fin-guardar"]');await sleep(40);
    ok(/Gasto de 60,50/.test(txt(e))&&/60,50/.test(datos()[1])&&/20,50/.test(datos()[2])&&hay(e,'.dato.resta'),'gasto guardado y «Queda» en negativo');
    ok(!hay(e,'.lista b')&&/Puestos y ferias/.test(txt(e)),'texto escapado y gasto por categoría');
    click(e,'[data-a="fin-nuevo"][data-v="ingreso"]');await sleep(5);set(e,'f-fin_importe','100');click(e,'[data-a="fin-cat"][data-v="Ayudas"]');click(e,'[data-a="fin-guardar"]');await sleep(40);
    ok(/140,00/.test(datos()[0]),'ingreso a mano sumado a las ventas');
    click(e,'[data-a="fin-filtro"][data-v="gas"]');await sleep(5);ok(e.window.document.querySelectorAll('.lista li').length===1,'filtro de gastos');
    click(e,'[data-a="fin-abrir"]');await sleep(5);set(e,'f-fin_importe','40');SERVER.siguienteFallo={message:'x',code:'500'};click(e,'[data-a="fin-guardar"]');await sleep(60);
    ok(/No se ha podido guardar/.test(txt(e))&&e.window.document.getElementById('f-fin_importe').value==='40','si falla, avisa y no se pierde lo escrito');
    click(e,'[data-a="fin-guardar"]');await sleep(40);ok(/40,00/.test(datos()[1])&&docsDe(u5,'finanzas').length===3,'modificar un gasto no lo duplica');
    click(e,'[data-a="fin-filtro"][data-v="todo"]');click(e,'[data-a="fin-ant"]');await sleep(5);ok(/99,00/.test(datos()[0])&&/7,00/.test(datos()[1]),'mes anterior');
    click(e,'[data-a="fin-sig"]');await sleep(5);ok(e.window.document.querySelector('[data-a="fin-sig"]').disabled,'no se pasa del mes actual');
    click(e,'[data-a="ver"][data-id="w1"]');await sleep(5);click(e,'[data-a="ve-abrir"]');await sleep(5);set(e,'f-ve_precio_0','55');click(e,'[data-a="ve-guardar"]');await sleep(60);click(e,'[data-a="atras"]');await sleep(5);
    ok(/Finanzas/.test(txt(e))&&/145,00/.test(datos()[0]),'si se modifica una venta, Finanzas cambia sola y Atrás vuelve aquí');
    click(e,'[data-a="fin-filtro"][data-v="gas"]');click(e,'[data-a="fin-abrir"]');await sleep(5);click(e,'[data-a="fin-borrar"]');await sleep(5);ok(docsDe(u5,'finanzas').length===3,'borrar pide confirmación');
    click(e,'[data-a="fin-borrar"]');await sleep(40);ok(docsDe(u5,'finanzas').length===2&&/Gasto borrado/.test(txt(e)),'y borra');
    click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);set(e,'f-fin_importe','9');
    click(e,'[data-a="fin-cat-nueva"]');set(e,'f-fin_nuevo','  Gasolina "A7" ');click(e,'[data-a="fin-cat-guardar"]');await sleep(30);
    const cf=()=>doc(u5,'config','finanzas');
    ok(cf().gasto.includes('Gasolina "A7"')&&cf().gasto.length===9&&hay(e,'.chip.sel[data-a="fin-cat"]')&&e.window.document.getElementById('f-fin_importe').value==='9','motivo nuevo guardado y elegido, sin perder el importe');
    click(e,'[data-a="fin-cat-nueva"]');set(e,'f-fin_nuevo','envíos');click(e,'[data-a="fin-cat-guardar"]');await sleep(20);
    ok(cf().gasto.length===9&&/Envíos/.test(e.window.document.querySelector('.chip.sel[data-a="fin-cat"]').textContent),'un motivo repetido no se duplica: se elige el que ya había');
    click(e,'[data-a="fin-cat-editar"]');click(e,'[data-a="fin-cat-quitar"][data-v="Publicidad"]');await sleep(20);click(e,'[data-a="fin-cat-quitar"][data-v="Embalaje"]');await sleep(20);
    ok(!cf().gasto.includes('Publicidad')&&cf().gasto.length===7,'se quitan motivos de los que venían puestos');
    SERVER.siguienteFallo={message:'x',code:'500'};click(e,'[data-a="fin-cat-quitar"][data-v="Comisiones"]');await sleep(40);
    ok(/No se ha podido guardar/.test(txt(e))&&hay(e,'[data-a="fin-cat-quitar"][data-v="Comisiones"]'),'si falla al quitar, el motivo vuelve');
    click(e,'[data-a="fin-cat-editar"]');ok(hay(e,'[data-a="fin-cat"]')&&!hay(e,'[data-a="fin-cat-quitar"]'),'Listo vuelve a la lista normal');
    click(e,'[data-a="atras"]');await sleep(5);ok(/cambios sin guardar/.test(txt(e)),'Atrás con cambios: avisa antes de perderlos');
    click(e,'[data-a="atras"]');await sleep(5);click(e,'[data-a="fin-ant"]');await sleep(5);
    ok(/Embalaje/.test(txt(e)),'lo apuntado con un motivo quitado no cambia');
    click(e,'[data-a="fin-abrir"][data-id="fz"]');await sleep(5);ok(/Embalaje/.test(e.window.document.querySelector('.chip.sel[data-a="fin-cat"]').textContent),'y al abrirlo conserva su motivo');
    const e2=abrir({session:F.session});await sleep(150);click(e2,'.modulo[data-p="finanzas"]');await sleep(5);click(e2,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);
    ok(/Gasolina/.test(txt(e2))&&!/Publicidad/.test(txt(e2)),'los motivos son los mismos en otro dispositivo');
    ok(e.errs.length===0,'sin errores de JavaScript '+e.errs.join('|'));
  }

  seccion('Compras de materia prima: Finanzas <-> Laboratorio');
  {
    const u6='66666666-6666-4666-8666-666666666666';usuario('m@x.com',u6);
    const e=abrir({});await sleep(60);await entrar(e,'m@x.com');const W6=e.window.document;
    click(e,'.ini-puntos');await sleep(5);cargarArchivo(e,{version:3,articulos:[],ventas:[],cierres:[],productos:[],calc:{hh:10,unidades:['ud','m','m2'],categorias:[{nombre:'Tela',unidad:'m2'},{nombre:'Cinta',unidad:'m'}]},
      materias:[{id:'t1',categoria:'Tela',nombre:'Pana',unidad:'m2',stock:4,coste:8,largo:2,ancho:2,creado:1},{id:'c1',categoria:'Cinta',nombre:'Negra',unidad:'m',stock:10,coste:0.5,creado:1}]});await sleep(60);
    click(e,'[data-a="rest-si"]');await sleep(200);
    const mt=i=>doc(u6,'materias',i),fz=()=>docsDe(u6,'finanzas').map(x=>Object.assign({_id:x.id},x.data));
    const c3=(k,v)=>set(e,'c3-'+k,v),sel=(k,v)=>{const x=W6.getElementById('c3-'+k);x.value=v;x.dispatchEvent(new e.window.Event('change',{bubbles:true}));};
    const fin=async()=>{await aInicio(e);if(!hay(e,'.modulo'))click(e,'[data-a="nav"][data-p="inicio"]');await sleep(5);click(e,'.modulo[data-p="finanzas"]');await sleep(5);};
    await fin();click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);click(e,'[data-a="fin-cat"][data-v="Materia prima"]');await sleep(5);
    ok(['catSel','nombre','unidad','largo','ancho','stock','coste'].every(k=>W6.getElementById('c3-'+k))&&/Coste total/.test(txt(e))&&/Por unidad/.test(txt(e))&&!hay(e,'#f-fin_importe'),'el gasto de materia prima usa el mismo formulario del Laboratorio');
    click(e,'[data-a="fin-guardar"]');await sleep(5);ok(/Elige la materia prima/.test(txt(e))&&fz().length===0,'sin elegirla: avisa y no guarda');
    sel('catSel','0');await sleep(5);click(e,'[data-a="c3-mp-var"][data-id="t1"]');await sleep(5);
    c3('largo','2');c3('ancho','2');c3('coste','40');
    ok(/Al guardar tendrás 8 m2 a 9,00/.test(txt(e).replace(/\u00a0/g,' ')),'enseña cómo quedará el stock y el coste medio');
    SERVER.siguienteFallo={message:'x',code:'500'};click(e,'[data-a="fin-guardar"]');await sleep(80);
    ok(/No se ha podido guardar/.test(txt(e))&&fz().length===0&&mt('t1').stock===4&&W6.getElementById('c3-coste').value==='40','si falla no se guarda nada a medias y lo escrito sigue');
    click(e,'[data-a="fin-guardar"]');await sleep(80);
    let g=fz()[0];
    ok(fz().length===1&&g.importe===40&&g.categoria==='Materia prima'&&g.mp.id==='t1'&&g.mp.cantidad===4,'gasto apuntado');
    ok(mt('t1').stock===8&&mt('t1').coste===9&&docsDe(u6,'materias').length===2,'y sumado a la materia prima que ya había (8 m2 a 9 €)');
    ok(/Tela · Pana, 4 m2/.test(txt(e)),'en la lista sale qué y cuánto');
    click(e,'[data-a="fin-abrir"]');await sleep(5);ok(W6.getElementById('c3-stock').value==='4'&&!hay(e,'#c3-catSel')&&!hay(e,'[data-a="fin-cat"]'),'al modificarla salen cantidad y coste');
    c3('stock','6');c3('coste','60');click(e,'[data-a="fin-guardar"]');await sleep(80);
    ok(fz().length===1&&fz()[0].importe===60&&mt('t1').stock===10&&mt('t1').coste===9.2,'modificar la compra corrige stock y coste ('+mt('t1').stock+' a '+mt('t1').coste+')');
    click(e,'[data-a="fin-abrir"]');await sleep(5);click(e,'[data-a="fin-borrar"]');await sleep(5);ok(/borrar y restar 6 m2/.test(txt(e)),'al borrar avisa de que se resta');
    click(e,'[data-a="fin-borrar"]');await sleep(80);ok(fz().length===0&&mt('t1').stock===4&&mt('t1').coste===8,'borrar la compra deja la materia prima como estaba');
    click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);click(e,'[data-a="fin-cat"][data-v="Materia prima"]');click(e,'[data-a="fin-lab"][data-v="no"]');await sleep(5);
    set(e,'f-fin_importe','12');click(e,'[data-a="fin-guardar"]');await sleep(60);ok(fz().length===1&&!fz()[0].mp&&mt('t1').stock===4,'«ya está sumada»: solo el dinero');
    click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);click(e,'[data-a="fin-cat"][data-v="Materia prima"]');await sleep(5);sel('catSel','1');await sleep(5);c3('nombre',' negra ');sel('unidad','ud');await sleep(5);c3('stock','5');c3('coste','1');click(e,'[data-a="fin-guardar"]');await sleep(20);
    ok(/medida en m\./.test(txt(e))&&fz().length===1,'unidad distinta de la que ya hay: avisa');
    click(e,'[data-a="atras"]');await sleep(5);await aInicio(e);if(!hay(e,'.modulo'))click(e,'[data-a="nav"][data-p="inicio"]');click(e,'.modulo[data-p="calculo"]');await sleep(5);
    if(!hay(e,'[data-a="c3-mp-nueva"]'))click(e,'[data-a="c3-tab"][data-t="mp"]');await sleep(5);
    ok(hay(e,'[data-a="c3-mp-nueva"]'),'salir del gasto no deja el formulario abierto en el Laboratorio');
    click(e,'[data-a="c3-mp-nueva"]');await sleep(5);sel('catSel','nueva');await sleep(5);c3('catNueva','Borrego');c3('nombre','Blanco');click(e,'[data-a="c3-mp-modo"][data-m="ud"]');await sleep(5);click(e,'[data-a="c3-mp-gasto"][data-v="si"]');await sleep(5);
    c3('stock','3');c3('coste','7,5');click(e,'[data-a="c3-mp-met"][data-v="efectivo"]');await sleep(5);click(e,'[data-a="c3-mp-guardar"]');await sleep(100);
    g=fz().find(x=>x.mp);const nb=docsDe(u6,'materias').find(x=>x.data.categoria==='Borrego');
    ok(nb&&nb.data.stock===3&&nb.data.coste===7.5&&g&&g.importe===22.5&&g.metodo==='efectivo'&&g.mp.id===nb.id,'al añadirla en el Laboratorio, el gasto se apunta solo en Finanzas');
    ok(doc(u6,'config','calc').categorias.some(c=>c.nombre==='Borrego'),'y la materia prima nueva queda creada');
    click(e,'[data-a="c3-mp-comprar"][data-id="c1"]');await sleep(5);ok(W6.getElementById('c3-nombre').value==='Negra'&&W6.getElementById('c3-unidad').value==='m','«Comprar más» sale ya rellenado');
    c3('stock','10');c3('coste','10');click(e,'[data-a="c3-mp-guardar"]');await sleep(80);ok(mt('c1').stock===20&&mt('c1').coste===0.75&&docsDe(u6,'finanzas').length===3,'y suma sin duplicar');
    click(e,'[data-a="c3-mp-nueva"]');await sleep(5);sel('catSel','1');await sleep(5);c3('nombre','Roja');c3('stock','2');c3('coste','2');click(e,'[data-a="c3-mp-guardar"]');await sleep(10);ok(/Dime si es una compra/.test(txt(e)),'al añadir hay que decir si es una compra: no se da por hecho');click(e,'[data-a="c3-mp-gasto"][data-v="no"]');await sleep(5);click(e,'[data-a="c3-mp-guardar"]');await sleep(80);
    ok(docsDe(u6,'materias').some(x=>x.data.nombre==='Roja')&&docsDe(u6,'finanzas').length===3,'«solo sumar el stock» no apunta gasto');
    ok(e.errs.length===0,'sin errores de JavaScript '+e.errs.join('|'));
  }

  seccion('Fallos encontrados en la revisión independiente');
  {
    const u7='77777777-7777-4777-8777-777777777777';usuario('r@x.com',u7);
    const R7={};const e=abrir(R7);await sleep(60);await entrar(e,'r@x.com');const W7=e.window.document;
    const L7=(a,p,x)=>Object.assign({articulo:a,cat:'Beanies',nombre:'Gorro '+a,precio:p},x||{}),t7=Date.now()-86400000,d7=(d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'))(new Date(t7)),h7=(d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'))(new Date());
    const V7=(id,total,ls,x)=>Object.assign({id,ts:t7,dia:d7,tipo:'venta',subtotal:total,descuento:0,total,efectivo:total,tarjeta:0,lineas:ls},x||{});
    click(e,'.ini-puntos');await sleep(5);cargarArchivo(e,{version:3,cierres:[],
      articulos:[{id:'A',cat:'Beanies',nombre:'Gorro A',precio:20,stock:3,creado:1},{id:'B',cat:'Beanies',nombre:'Gorro B',precio:20,stock:0,creado:2}],
      ventas:[V7('s1',40,[L7('A',20),L7('A',20)]),V7('s2',20,[L7('A',20)]),
        V7('s3',30,[L7('A',20,{devuelta:true}),L7('A',20)],{subtotal:40,descuento:10}),V7('s3d',-15,[L7('A',20)],{tipo:'devolucion',origen:'s3',subtotal:-15,efectivo:-15}),
        V7('s4d',-30,[L7('A',30)],{tipo:'devolucion',origen:'ya-no-existe',efectivo:-30})],
      calc:{hh:10,unidades:['ud','m','m2'],categorias:[{nombre:'Cinta',unidad:'m'}]},productos:[],
      materias:[{id:'c1',categoria:'Cinta',nombre:'Negra',unidad:'m',stock:10,coste:2,creado:1}]});await sleep(60);click(e,'[data-a="rest-si"]');await sleep(250);
    const D7=(c,i)=>doc(u7,c,i),fz=()=>docsDe(u7,'finanzas'),c3=(k,v)=>set(e,'c3-'+k,v);
    const ini=async()=>{for(let i=0;i<8&&!hay(e,'.modulo');i++){if(hay(e,'[data-a="nav"][data-p="inicio"]'))click(e,'[data-a="nav"][data-p="inicio"]');else click(e,'[data-a="atras"]');await sleep(5);}};
    const mod=async p=>{await ini();click(e,'.modulo[data-p="'+p+'"]');await sleep(5);};
    const venta=async id=>{await mod('menuVentas');click(e,'[data-a="ir"][data-p="historico"]');await sleep(5);click(e,'[data-a="hist-orden"][data-v="fecha"]');await sleep(5);click(e,'[data-a="ver"][data-id="'+id+'"]');await sleep(5);click(e,'[data-a="ve-abrir"]');await sleep(5);};
    await mod('finanzas');
    const dat=()=>[...W7.querySelectorAll('.fin-res b')].map(x=>x.textContent.replace(/\s/g,' '));
    if(d7.slice(0,7)===h7.slice(0,7))ok(/^75,00/.test(dat()[0]),'la devolución de una venta eliminada no resta (90 − 15): '+dat()[0]);
    /* 1: compra sin conexión, dos intentos y vuelve la red */
    await mod('calculo');if(!hay(e,'[data-a="c3-mp-comprar"]'))click(e,'[data-a="c3-tab"][data-t="mp"]');await sleep(5);
    click(e,'[data-a="c3-mp-comprar"]');await sleep(5);c3('stock','5');c3('coste','20');
    SERVER.caido=true;click(e,'[data-a="c3-mp-guardar"]');await sleep(60);click(e,'[data-a="c3-mp-guardar"]');await sleep(60);SERVER.caido=false;click(e,'[data-a="c3-mp-guardar"]');await sleep(120);
    ok(D7('materias','c1').stock===15&&fz().length===1,'1. compra reintentada sin red: se suma una sola vez ('+D7('materias','c1').stock+' m, '+fz().length+' gasto)');
    /* 4 */
    click(e,'[data-a="c3-mp-comprar"]');await sleep(5);click(e,'[data-a="c3-mp-gasto"][data-v="no"]');await sleep(5);c3('stock','5');c3('coste','');click(e,'[data-a="c3-mp-guardar"]');await sleep(120);
    ok(docsDe(u7,'materias').length===1&&D7('materias','c1').stock===20&&D7('materias','c1').coste>2&&fz().length===1,'4. «ya la tenía» suma a la que hay, sin duplicar ni cambiar el coste');
    /* 6: compra ya gastada */
    D7('materias','c1').stock=2;SERVER.docs.find(x=>x.user_id===u7&&x.id==='c1').updated_at=ahora();
    const compra=async q=>{await mod('finanzas');click(e,'[data-a="fin-abrir"]');await sleep(5);c3('stock',q);click(e,'[data-a="fin-guardar"]');await sleep(120);};
    await compra('1');ok(D7('materias','c1').stock===0&&/gastado parte/.test(txt(e)),'6. bajar una compra ya gastada: stock 0 y lo explica');
    await compra('5');ok(D7('materias','c1').stock===2,'6. y al volver a la cantidad de antes, el stock también vuelve ('+D7('materias','c1').stock+')');
    /* 5: unidad cambiada */
    Object.assign(D7('materias','c1'),{unidad:'ud',stock:100});SERVER.docs.find(x=>x.user_id===u7&&x.id==='c1').updated_at=ahora();
    await compra('8');ok(D7('materias','c1').stock===100&&/se mide ahora en ud/.test(txt(e))&&fz()[0].data.mp.cantidad===8,'5. si la unidad ha cambiado no mezcla metros con unidades, y lo dice');
    /* 2: venta sin conexión */
    await venta('s1');click(e,'[data-a="ve-quitar"]');await sleep(5);SERVER.caido=true;click(e,'[data-a="ve-guardar"]');await sleep(60);SERVER.caido=false;click(e,'[data-a="ve-guardar"]');await sleep(120);
    ok(D7('ventas','s1').lineas.length===1&&D7('articulos','A').stock===4,'2. venta modificada tras un corte: la pieza vuelve a la tienda');
    await venta('s1');click(e,'[data-a="ve-cambiar"]');await sleep(5);click(e,'[data-a="ve-art"][data-id="B"]');await sleep(5);
    SERVER.siguienteFallo={message:'x',code:'500'};click(e,'[data-a="ve-guardar"]');await sleep(80);ok(D7('ventas','s1').lineas[0].articulo==='A'&&D7('articulos','A').stock===4,'2. si falla, ni venta ni stock quedan a medias');
    /* 7: artículo sin stock, ida y vuelta */
    ok(/no queda ninguna, se deja en 0/.test(txt(e)),'7. avisa de lo que pasará con las piezas');
    click(e,'[data-a="ve-guardar"]');await sleep(120);ok(D7('articulos','A').stock===5&&D7('articulos','B').stock===0,'7. cambia A por B');
    await venta('s1');click(e,'[data-a="ve-cambiar"]');await sleep(5);click(e,'[data-a="ve-art"][data-id="A"]');await sleep(5);click(e,'[data-a="ve-guardar"]');await sleep(120);
    ok(D7('articulos','A').stock===4&&D7('articulos','B').stock===0,'7. y al deshacerlo B no gana una pieza que no existe');
    await venta('s2');click(e,'[data-a="ve-cambiar"]');await sleep(5);click(e,'[data-a="ve-art"][data-id="B"]');await sleep(5);click(e,'[data-a="ve-stock"][data-v="no"]');await sleep(5);click(e,'[data-a="ve-guardar"]');await sleep(120);
    ok(D7('ventas','s2').lineas[0].articulo==='B'&&D7('articulos','A').stock===4,'7. se puede corregir la venta sin tocar las piezas');
    /* 3: devolución con descuento */
    await venta('s3d');ok(W7.getElementById('f-ve_precio_0').value==='15'&&/Importe devuelto/.test(txt(e)),'3. la devolución enseña lo que se devolvió de verdad');
    set(e,'f-ve_fecha',h7);click(e,'[data-a="ve-guardar"]');await sleep(120);ok(D7('ventas','s3d').total===-15&&D7('ventas','s3d').dia===h7,'3. cambiar solo la fecha no cambia el importe');
    /* 12 */
    await mod('menuVentas');click(e,'[data-a="ir"][data-p="historico"]');await sleep(5);click(e,'[data-a="ver"][data-id="s3"]');await sleep(5);set(e,'f-motivo','error');click(e,'[data-a="anular"]');await sleep(120);
await mod('finanzas');if(d7.slice(0,7)===h7.slice(0,7))ok(/^40,00/.test(dat()[0]),'12. en Finanzas, al anular una venta su devolución deja de restar: '+dat()[0]);
    /* 8 y 9 */
    await mod('calculo');click(e,'[data-a="c3-tab"][data-t="mp"]');await sleep(5);click(e,'[data-a="c3-mp-nueva"]');await sleep(5);c3('nombre','A medias');click(e,'[data-a="c3-mp-gasto"][data-v="si"]');await sleep(5);
    await mod('finanzas');click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);click(e,'[data-a="atras"]');await sleep(5);await mod('calculo');
    ok(W7.getElementById('c3-nombre').value==='A medias'&&W7.getElementById('c3-fecha').value===h7,'8 y 9. pasar por Finanzas no borra lo que estaba a medias en el Laboratorio, ni la fecha');
    click(e,'[data-a="c3-mp-cancelar"]');
    /* 11 y 13 */
    await mod('finanzas');const a11=dat();click(e,'[data-a="fin-nuevo"][data-v="ingreso"]');await sleep(5);set(e,'f-fin_importe','500');click(e,'[data-a="fin-cat"][data-v="Dinero que pongo yo"]');click(e,'[data-a="fin-guardar"]');await sleep(60);
    ok(dat().join()===a11.join()&&/500,00.€ tuyos/.test(txt(e)),'11. el dinero propio se ve aparte y no infla el resultado');
    click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);click(e,'[data-a="fin-cat-editar"]');click(e,'[data-a="fin-cat-quitar"][data-v="Materia prima"]');await sleep(30);click(e,'[data-a="fin-cat-editar"]');click(e,'[data-a="fin-cat-nueva"]');set(e,'f-fin_nuevo','materia PRIMA');click(e,'[data-a="fin-cat-guardar"]');await sleep(30);
    ok(hay(e,'#c3-catSel'),'13. si se quita «Materia prima» y se vuelve a crear, sigue unida al Laboratorio');
    /* 14 */
    await venta('s2');set(e,'f-ve_precio_0','99');click(e,'[data-a="atras"]');await sleep(5);ok(/cambios sin guardar/.test(txt(e))&&W7.getElementById('f-ve_precio_0').value==='99','14. Atrás en una venta con cambios: avisa');
    click(e,'[data-a="atras"]');await sleep(5);ok(!hay(e,'#f-ve_precio_0')&&D7('ventas','s2').total===20,'14. y a la segunda sale sin guardar');
    ok(e.errs.length===0,'sin errores de JavaScript '+e.errs.join('|'));
  }

  seccion('Segunda revisión: reintentos, formularios abiertos y caja');
  {
    const u8='88888888-8888-4888-8888-888888888888';usuario('s@x.com',u8);
    const e=abrir({});await sleep(60);await entrar(e,'s@x.com');const W8=e.window.document;
    const fd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),hoy=fd(new Date()),ay=new Date(Date.now()-86400000),ayer=fd(ay);
    const L8=(a,p,x)=>Object.assign({articulo:a,cat:'Beanies',nombre:'Gorro '+a,precio:p},x||{});
    const V8=(id,dd,ls,x)=>Object.assign({id,ts:dd===hoy?Date.now():ay.getTime(),dia:dd,tipo:'venta',subtotal:20,descuento:0,total:20,efectivo:20,tarjeta:0,lineas:ls},x||{});
    click(e,'.ini-puntos');await sleep(5);cargarArchivo(e,{version:3,cierres:[],articulos:[{id:'A',cat:'Beanies',nombre:'Gorro A',precio:20,stock:5,creado:1},{id:'B',cat:'Beanies',nombre:'Gorro B',precio:20,stock:4,creado:2}],
      ventas:[V8('x1',ayer,[L8('A',20)]),V8('x2',ayer,[L8('A',20,{devuelta:true})]),V8('x2d',hoy,[L8('A',20)],{tipo:'devolucion',origen:'x2',subtotal:-20,total:-20,efectivo:-20}),V8('x3',ayer,[L8('A',20)])],
      calc:{hh:10,unidades:['ud','m','m2'],categorias:[{nombre:'Cinta',unidad:'m'}]},productos:[],materias:[{id:'c1',categoria:'Cinta',nombre:'Negra',unidad:'m',stock:10,coste:2,creado:1}]});await sleep(60);click(e,'[data-a="rest-si"]');await sleep(250);
    const G=(c,i)=>doc(u8,c,i),c3=(k,v)=>set(e,'c3-'+k,v),fz=()=>docsDe(u8,'finanzas');
    const otro=(c,i,x)=>{const y=SERVER.docs.find(z=>z.user_id===u8&&z.col===c&&z.id===i);Object.assign(y.data,x);y.updated_at=ahora();};
    const ini=async()=>{for(let i=0;i<8&&!hay(e,'.modulo');i++){if(hay(e,'[data-a="nav"][data-p="inicio"]'))click(e,'[data-a="nav"][data-p="inicio"]');else click(e,'[data-a="atras"]');await sleep(5);}};
    const mod=async p=>{await ini();click(e,'.modulo[data-p="'+p+'"]');await sleep(5);};
    const lab=async()=>{await mod('calculo');if(!hay(e,'#c3-stock')&&!hay(e,'[data-a="c3-mp-nueva"]'))click(e,'[data-a="c3-tab"][data-t="mp"]');await sleep(5);};
    const g=async()=>{click(e,'[data-a="c3-mp-guardar"]');await sleep(150);};
    const venta=async id=>{await mod('menuVentas');click(e,'[data-a="ir"][data-p="historico"]');await sleep(5);click(e,'[data-a="hist-orden"][data-v="fecha"]');await sleep(5);click(e,'[data-a="ver"][data-id="'+id+'"]');await sleep(5);};
    /* respuesta perdida */
    await lab();click(e,'[data-a="c3-mp-comprar"]');await sleep(5);c3('stock','5');c3('coste','10');SERVER.sinRespuesta=true;await g();SERVER.caido=false;await g();
    ok(G('materias','c1').stock===15&&fz().length===1,'compra cuya respuesta se pierde: al reintentar no se repite ('+G('materias','c1').stock+')');
    await mod('finanzas');click(e,'[data-a="fin-abrir"]');await sleep(5);c3('stock','8');c3('coste','16');SERVER.sinRespuesta=true;click(e,'[data-a="fin-guardar"]');await sleep(150);SERVER.caido=false;click(e,'[data-a="fin-guardar"]');await sleep(150);
    ok(G('materias','c1').stock===18&&fz().length===1,'lo mismo al modificarla ('+G('materias','c1').stock+')');
    await lab();click(e,'[data-a="c3-mp-comprar"]');await sleep(5);click(e,'[data-a="c3-mp-gasto"][data-v="no"]');await sleep(5);c3('stock','5');SERVER.sinRespuesta=true;await g();SERVER.caido=false;await g();
    ok(G('materias','c1').stock===23,'y al sumar sin gasto ('+G('materias','c1').stock+')');
    /* formulario Modificar abierto mientras se compra en Finanzas */
    await lab();click(e,'[data-a="c3-mp-editar"]');await sleep(5);
    await mod('finanzas');click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(5);click(e,'[data-a="fin-cat"][data-v="Materia prima"]');await sleep(5);{const x=W8.getElementById('c3-catSel');x.value='0';x.dispatchEvent(new e.window.Event('change',{bubbles:true}));}await sleep(5);
    click(e,'[data-a="c3-mp-var"]');await sleep(5);c3('stock','2');c3('coste','4');click(e,'[data-a="fin-guardar"]');await sleep(150);
    await lab();ok(hay(e,'#c3-stock')&&G('materias','c1').stock===25,'el formulario a medias sigue abierto');
    c3('nombre','Negra mate');await g();ok(G('materias','c1').stock===25&&G('materias','c1').nombre==='Negra mate','guardar otra cosa en «Modificar» no borra la compra hecha entretanto');
    click(e,'[data-a="c3-mp-editar"]');await sleep(5);otro('materias','c1',{stock:20});c3('stock','30');await g();
    ok(G('materias','c1').stock===20&&/ha cambiado: ahora hay 20 m/.test(txt(e)),'si el stock ha cambiado en otro dispositivo, avisa antes de pisarlo');
    c3('stock','30');await g();ok(G('materias','c1').stock===30,'y a la segunda guarda la corrección');
    /* falta vieja */
    otro('materias','c1',{stock:1});await mod('finanzas');
    const compra=async(q,c)=>{await mod('finanzas');click(e,'[data-a="fin-abrir"][data-id="'+fz()[0].id+'"]');await sleep(5);if(q)c3('stock',q);if(c)set(e,'f-fin_concepto',c);click(e,'[data-a="fin-guardar"]');await sleep(150);};
    await compra('4');ok(G('materias','c1').stock===0&&fz()[0].data.mp.falta===3,'compra ya gastada: queda en 0 y se recuerda lo que faltó');
    otro('materias','c1',{stock:10});await compra(null,'Tienda de Lyon');ok(G('materias','c1').stock===10&&fz()[0].data.concepto==='Tienda de Lyon','cambiar solo la descripción no toca el stock ('+G('materias','c1').stock+')');
    /* gasto borrado en otro dispositivo */
    await mod('finanzas');const idg=fz()[0].id;click(e,'[data-a="fin-abrir"][data-id="'+idg+'"]');await sleep(5);click(e,'[data-a="fin-borrar"]');SERVER.docs=SERVER.docs.filter(x=>!(x.user_id===u8&&x.id===idg));click(e,'[data-a="fin-borrar"]');await sleep(150);
    ok(G('materias','c1').stock===10&&/ya estaba borrado/.test(txt(e)),'un gasto ya borrado en otro dispositivo no resta dos veces');
    /* venta borrada en otro dispositivo */
    await venta('x3');click(e,'[data-a="ve-abrir"]');await sleep(5);set(e,'f-ve_precio_0','25');SERVER.docs=SERVER.docs.filter(x=>!(x.user_id===u8&&x.id==='x3'));click(e,'[data-a="ve-guardar"]');await sleep(150);
    ok(!G('ventas','x3'),'una venta borrada en otro dispositivo no vuelve a aparecer');
    /* no tocar piezas y luego anular */
    await venta('x1');click(e,'[data-a="ve-abrir"]');await sleep(5);click(e,'[data-a="ve-cambiar"]');await sleep(5);click(e,'[data-a="ve-art"][data-id="B"]');await sleep(5);click(e,'[data-a="ve-stock"][data-v="no"]');await sleep(5);click(e,'[data-a="ve-guardar"]');await sleep(150);
    ok(G('articulos','A').stock===5&&G('articulos','B').stock===4,'«ya están bien»: no toca las piezas');
    set(e,'f-motivo','error');click(e,'[data-a="anular"]');await sleep(150);ok(G('articulos','B').stock===5,'al anularla después, la pieza sí vuelve a la tienda');
    /* caja de hoy con devolución de una venta de ayer */
    const caja=()=>W8.querySelector('.resumen b').textContent.replace(/\s/g,' ');
    await mod('menuVentas');ok(/20,00/.test(caja()),'devolución de hoy de una venta de ayer: sale de la caja');
    await venta('x2');set(e,'f-motivo','error');click(e,'[data-a="anular"]');await sleep(150);await mod('menuVentas');ok(/^.20,00/.test(caja()),'y sigue saliendo aunque se anule la venta de ayer: '+caja());
    /* venta de hoy devuelta y luego eliminada */
    {const antes=caja();const vid='hoy1';SERVER.docs.push({user_id:u8,col:'ventas',id:vid,data:V8(vid,hoy,[L8('A',20,{devuelta:true})]),updated_at:ahora()},{user_id:u8,col:'ventas',id:'hoy1d',data:V8('hoy1d',hoy,[L8('A',20)],{tipo:'devolucion',origen:vid,subtotal:-20,total:-20,efectivo:-20}),updated_at:ahora()});
    e.window.dispatchEvent(new e.window.Event('focus'));await sleep(60);await venta(vid);click(e,'[data-a="venta-borrar"]');await sleep(5);click(e,'[data-a="venta-borrar"]');await sleep(150);await mod('menuVentas');
    ok(!G('ventas',vid)&&caja()===antes,'eliminar una venta de hoy ya devuelta no descuadra la caja: '+caja());}
    /* dos toques sin red */
    await mod('menuStock');click(e,'[data-a="ir"][data-p="articulos"]');await sleep(5);
    if(hay(e,'[data-a="uds-art"][data-id="A"][data-d="1"]')){SERVER.caido=true;click(e,'[data-a="uds-art"][data-id="A"][data-d="1"]');click(e,'[data-a="uds-art"][data-id="A"][data-d="1"]');await sleep(80);SERVER.caido=false;click(e,'[data-a="uds-art"][data-id="A"][data-d="1"]');await sleep(80);ok(G('articulos','A').stock===6,'dos toques sin red no dejan piezas fantasma ('+G('articulos','A').stock+')');}
    else{await mod('menuStock');click(e,'[data-a="ir"][data-p="stock"]');await sleep(5);const s='[data-a="uds-art"][data-id="A"][data-d="1"]';SERVER.caido=true;click(e,s);click(e,s);await sleep(80);SERVER.caido=false;click(e,s);await sleep(80);ok(G('articulos','A').stock===6,'dos toques sin red no dejan piezas fantasma ('+G('articulos','A').stock+')');}
    ok(e.errs.length===0,'sin errores de JavaScript '+e.errs.join('|'));
  }

  seccion('Revisión de Opus: respuesta perdida en todo y red lenta');
  {
    const u9='99999999-9999-4999-8999-999999999999';usuario('o@x.com',u9);
    const e=abrir({});await sleep(60);await entrar(e,'o@x.com');const W9=e.window.document;
    const fd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),hoy=fd(new Date());
    click(e,'.ini-puntos');await sleep(5);cargarArchivo(e,{version:3,cierres:[],cats:['Beanies'],articulos:[{id:'A',cat:'Beanies',nombre:'Gorro A',precio:20,stock:10,creado:1}],ventas:[],productos:[],
      encargos:[{id:'en1',cliente:'Ana',estado:'listo',creado:1,lineas:[{tipo:'medida',cat:'Beanies',nombre:'A medida',precio:30}]}],
      calc:{hh:10,unidades:['ud','m','m2'],categorias:[{nombre:'Cinta',unidad:'m'}]},materias:[{id:'c1',categoria:'Cinta',nombre:'Negra',unidad:'m',stock:10,coste:2,creado:1}],
      finanzas:[{id:'viejo',tipo:'gasto',importe:30,concepto:'',categoria:'Materia prima',metodo:'tarjeta',dia:hoy,ts:1}]});await sleep(60);click(e,'[data-a="rest-si"]');await sleep(250);
    const G=(c,i)=>doc(u9,c,i),n=c=>docsDe(u9,c).length,c3=(k,v)=>set(e,'c3-'+k,v),st=()=>G('articulos','A').stock,mt=()=>G('materias','c1').stock;
    const ini=async()=>{for(let i=0;i<8&&!hay(e,'.modulo');i++){if(hay(e,'[data-a="nav"][data-p="inicio"]'))click(e,'[data-a="nav"][data-p="inicio"]');else click(e,'[data-a="atras"]');await sleep(5);}};
    const mod=async p=>{await ini();click(e,'.modulo[data-p="'+p+'"]');await sleep(5);};
    const sel=async v=>{const x=W9.getElementById('c3-catSel');x.value=v;x.dispatchEvent(new e.window.Event('change',{bubbles:true}));await sleep(5);};
    /* pulsa, se pierde la respuesta, vuelve la red y se pulsa otra vez */
    const dos=async s=>{SERVER.sinRespuesta=true;click(e,s);await sleep(150);SERVER.caido=false;if(hay(e,s))click(e,s);await sleep(200);};
    const carro=async()=>{await ini();click(e,'[data-a="modo"][data-m="venta"]');await sleep(5);click(e,'[data-a="cat"]');await sleep(5);click(e,'[data-a="art"]');await sleep(5);click(e,'[data-a="precio-ok"]');await sleep(5);};
    await carro();click(e,'[data-a="ir"][data-p="pago"], [data-a="pago"][data-p="efectivo"]');await sleep(5);if(n('ventas')===0&&hay(e,'[data-a="pago"][data-p="efectivo"]')&&!SERVER.caido)await dos('[data-a="pago"][data-p="efectivo"]');
    ok(n('ventas')===1&&st()===9,'7. venta con respuesta perdida: una sola venta y una sola pieza ('+n('ventas')+', '+st()+')');
    const vid=docsDe(u9,'ventas')[0].id;
    const ver=async id=>{await mod('menuVentas');click(e,'[data-a="ver"][data-id="'+id+'"]');await sleep(5);};
    await ver(vid);click(e,'[data-a="dev"]');await sleep(5);await dos('[data-a="dev-si"][data-m="efectivo"]');
    ok(n('ventas')===2&&st()===10,'7. devolución con respuesta perdida: una sola ('+n('ventas')+', '+st()+')');
    const did=docsDe(u9,'ventas').find(x=>x.data.tipo==='devolucion').id;
    await ver(did);click(e,'[data-a="ve-abrir"]');await sleep(5);set(e,'f-ve_precio_0','99');click(e,'[data-a="ve-guardar"]');await sleep(80);
    ok(/más de lo que se cobró/.test(txt(e))&&G('ventas',did).total===-20,'una devolución no puede superar lo cobrado');
    await carro();if(hay(e,'[data-a="ir"][data-p="pago"]')){click(e,'[data-a="ir"][data-p="pago"]');await sleep(5);}click(e,'[data-a="pago"][data-p="efectivo"]');await sleep(150);
    const v2=docsDe(u9,'ventas').find(x=>x.data.tipo==='venta'&&x.id!==vid).id;ok(st()===9,'venta normal');
    await ver(v2);set(e,'f-motivo','x');await dos('[data-a="anular"]');ok(!!G('ventas',v2).anulada&&st()===10,'anular con respuesta perdida: la pieza vuelve una vez ('+st()+')');
    await ver(vid);click(e,'[data-a="venta-borrar"]');await sleep(5);await dos('[data-a="venta-borrar"]');ok(!G('ventas',vid)&&st()===10,'eliminar con respuesta perdida ('+st()+')');
    await mod('menuVentas');click(e,'[data-a="ir"][data-p="encargos"]');await sleep(5);click(e,'[data-a="enc-abrir"]');await sleep(5);click(e,'[data-a="enc-cobrar"]');await sleep(80);
    const nv=n('ventas'),sp=['[data-a="enc-pago"][data-m="efectivo"]','[data-a="enc-pago"][data-p="efectivo"]','[data-a="enc-pagar"][data-m="efectivo"]'].find(x=>hay(e,x));if(sp)await dos(sp);
    ok(n('ventas')===nv+1&&G('encargos','en1').estado==='entregado','cobrar un encargo con respuesta perdida: una sola venta '+(sp||txt(e).slice(0,200)));
    /* 1 */
    await mod('finanzas');click(e,'[data-a="fin-abrir"]');await sleep(5);click(e,'[data-a="fin-lab"][data-v="si"]');await sleep(5);await sel('0');c3('nombre','Negra');c3('stock','5');c3('coste','30');await dos('[data-a="fin-guardar"]');
    ok(mt()===15&&n('finanzas')===1,'1. gasto antiguo convertido en compra: suma una vez ('+mt()+')');
    /* 3 */
    if(hay(e,'[data-a="fin-guardar"]')){click(e,'[data-a="atras"]');await sleep(5);if(hay(e,'[data-a="fin-guardar"]'))click(e,'[data-a="atras"]');await sleep(5);}
    await mod('finanzas');click(e,'[data-a="fin-abrir"]');await sleep(5);click(e,'[data-a="fin-borrar"]');await sleep(5);await dos('[data-a="fin-borrar"]');
    ok(mt()===10&&(n('finanzas')===0||G('finanzas','viejo').borrado),'3. borrar la compra con respuesta perdida: resta una vez ('+mt()+')');
    await mod('finanzas');ok(!hay(e,'[data-a="fin-abrir"]'),'3. y ya no sale en Finanzas');
    /* 2 */
    const lab=async()=>{await mod('calculo');if(!hay(e,'[data-a="c3-mp-nueva"]')&&!hay(e,'#c3-stock'))click(e,'[data-a="c3-tab"][data-t="mp"]');await sleep(5);};
    await lab();click(e,'[data-a="c3-mp-nueva"]');await sleep(5);await sel('0');c3('nombre','Roja');c3('stock','7');c3('coste','14');click(e,'[data-a="c3-mp-gasto"][data-v="no"]');await sleep(5);await dos('[data-a="c3-mp-guardar"]');
    const roja=docsDe(u9,'materias').filter(x=>x.data.nombre==='Roja');ok(roja.length===1&&roja[0].data.stock===7,'2. materia nueva con respuesta perdida: una vez ('+roja.map(x=>x.data.stock)+')');
    /* 6 */
    await lab();click(e,'[data-a="c3-mp-comprar"]');await sleep(5);c3('stock','100');c3('coste','1.200');const nf=n('finanzas');click(e,'[data-a="c3-mp-guardar"]');await sleep(80);ok(/no está claro/.test(txt(e))&&n('finanzas')===nf,'6. «1.200» no se guarda como 1,20 €: pregunta');
    /* 5: abrir un gasto mientras se guarda la compra del Laboratorio */
    c3('stock','1');c3('coste','2');const m0=docsDe(u9,'materias').reduce((a,x)=>a+x.data.stock,0);SERVER.lento=60;click(e,'[data-a="c3-mp-guardar"]');await sleep(5);
    await ini();click(e,'.modulo[data-p="finanzas"]');await sleep(5);click(e,'[data-a="fin-nuevo"][data-v="gasto"]');await sleep(2);click(e,'[data-a="fin-cat"][data-v="Materia prima"]');await sleep(5);c3('nombre','escribiendo');await sleep(700);
    ok(hay(e,'#c3-nombre')&&W9.getElementById('c3-nombre').value==='escribiendo'&&e.errs.length===0&&docsDe(u9,'materias').reduce((a,x)=>a+x.data.stock,0)===m0+1,'5. la compra termina sin cerrar el gasto que se está escribiendo '+e.errs.join('|'));
    /* 4: guardar un gasto y ponerse a vender */
    click(e,'[data-a="fin-lab"][data-v="no"]');await sleep(5);set(e,'f-fin_importe','9');click(e,'[data-a="fin-guardar"]');await sleep(2);click(e,'[data-a="atras"]');await sleep(2);await carro();await sleep(700);SERVER.lento=0;
    ok(!/Movimientos/.test(txt(e))&&/20,00/.test(txt(e))&&docsDe(u9,'finanzas').some(x=>x.data.importe===9),'4. el gasto se guarda y la venta que se estaba anotando sigue ahí');
    /* 9 */
    click(e,'[data-a="inicio"]');await sleep(5);await mod('finanzas');click(e,'[data-a="fin-nuevo"][data-v="ingreso"]');await sleep(5);click(e,'[data-a="fin-cat-editar"]');click(e,'[data-a="fin-cat-quitar"][data-v="Dinero que pongo yo"]');await sleep(30);click(e,'[data-a="fin-cat-editar"]');click(e,'[data-a="fin-cat-nueva"]');set(e,'f-fin_nuevo','dinero que pongo yo');click(e,'[data-a="fin-cat-guardar"]');await sleep(30);
    set(e,'f-fin_importe','500');click(e,'[data-a="fin-guardar"]');await sleep(60);ok(/500,00.€ tuyos/.test(txt(e)),'9. el dinero propio se reconoce aunque se vuelva a crear en minúsculas');
    ok(e.errs.length===0,'sin errores de JavaScript '+e.errs.join('|'));
  }

  seccion('Cobro cortado y ticket cambiado; eliminar a medias; varias devoluciones');
  {
    const uz='12121212-1212-4212-8212-121212121212';usuario('z@x.com',uz);
    const e=abrir({});await sleep(60);await entrar(e,'z@x.com');const Wz=e.window.document;
    const fd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),hoy=fd(new Date()),L=(a,p,x)=>Object.assign({articulo:a,cat:'Beanies',nombre:a,precio:p},x||{});
    click(e,'.ini-puntos');await sleep(5);cargarArchivo(e,{version:3,cierres:[],cats:['Beanies'],articulos:[{id:'A',cat:'Beanies',nombre:'Gorro A',precio:20,stock:3,creado:2},{id:'B',cat:'Beanies',nombre:'Gorro B',precio:10,stock:2,creado:1}],
      ventas:[{id:'z0',ts:1,dia:'2026-01-05',tipo:'venta',subtotal:40,descuento:0,total:40,efectivo:40,tarjeta:0,lineas:[L('A',20,{devuelta:true}),L('A',20,{devuelta:true})]},
        {id:'z1',ts:2,dia:'2026-01-05',tipo:'devolucion',origen:'z0',subtotal:-20,descuento:0,total:-20,efectivo:-20,tarjeta:0,lineas:[L('A',20)]},{id:'z2',ts:3,dia:'2026-01-05',tipo:'devolucion',origen:'z0',subtotal:-20,descuento:0,total:-20,efectivo:-20,tarjeta:0,lineas:[L('A',20)]}]});
    await sleep(60);click(e,'[data-a="rest-si"]');await sleep(250);
    const G=(c,i)=>doc(uz,c,i),st=i=>G('articulos',i).stock,nuevas=()=>docsDe(uz,'ventas').filter(x=>x.data.dia===hoy);
    const ini=async()=>{if(hay(e,'[data-a="inicio"]')){click(e,'[data-a="inicio"]');await sleep(5);}for(let i=0;i<8&&!hay(e,'.modulo');i++){if(hay(e,'[data-a="nav"][data-p="inicio"]'))click(e,'[data-a="nav"][data-p="inicio"]');else click(e,'[data-a="atras"]');await sleep(5);}};
    const pieza=async id=>{click(e,'[data-a="cat"]');await sleep(5);click(e,'[data-a="art"][data-id="'+id+'"]');await sleep(5);click(e,'[data-a="precio-ok"]');await sleep(5);};
    const pagar=async(p,corte)=>{if(hay(e,'[data-a="ir"][data-p="pago"]')){click(e,'[data-a="ir"][data-p="pago"]');await sleep(5);}if(corte)SERVER.sinRespuesta=true;click(e,'[data-a="pago"][data-p="'+p+'"]');await sleep(150);SERVER.caido=false;};
    await ini();click(e,'[data-a="modo"][data-m="venta"]');await sleep(5);await pieza('A');await pagar('efectivo',true);
    ok(/No se ha podido guardar/.test(txt(e))&&nuevas().length===1,'el cobro llega al servidor pero se corta la respuesta');
    click(e,'[data-a="atras"]');await sleep(5);click(e,'[data-a="otro"]');await sleep(5);await pieza('B');await pagar('tarjeta');
    let v=nuevas();ok(v.length===1&&v[0].data.total===30&&v[0].data.lineas.length===2&&v[0].data.tarjeta===30&&v[0].data.efectivo===0&&st('A')===2&&st('B')===1,'A. vale el ticket que se ve: '+JSON.stringify([v.map(x=>[x.data.total,x.data.efectivo,x.data.tarjeta]),st('A'),st('B')]));
    ok(/Venta anotada: 30,00/.test(txt(e)),'A. y lo que dice la app es lo que se ha guardado');
    await ini();click(e,'[data-a="modo"][data-m="venta"]');await sleep(5);await pieza('A');await pagar('efectivo');ok(nuevas().length===2&&st('A')===1,'la siguiente venta es otra');
    /* eliminar a medias */
    const id=nuevas().find(x=>x.data.total===20).id;await ini();click(e,'.modulo[data-p="menuVentas"]');await sleep(5);click(e,'[data-a="ver"][data-id="'+id+'"]');await sleep(5);click(e,'[data-a="venta-borrar"]');await sleep(5);
    SERVER.sinRespuesta=true;click(e,'[data-a="venta-borrar"]');await sleep(150);SERVER.caido=false;e.window.dispatchEvent(new e.window.Event('focus'));await sleep(80);
    await ini();click(e,'.modulo[data-p="menuVentas"]');await sleep(5);
    ok(st('A')===2&&!hay(e,'[data-a="ver"][data-id="'+id+'"]')&&/^30,00/.test(Wz.querySelector('.resumen b').textContent),'B. una venta a medio eliminar ya no se ve ni cuenta');
    /* varias devoluciones */
    click(e,'[data-a="ir"][data-p="historico"]');await sleep(5);click(e,'[data-a="hist-orden"][data-v="fecha"]');await sleep(5);click(e,'[data-a="ver"][data-id="z1"]');await sleep(5);click(e,'[data-a="ve-abrir"]');await sleep(5);set(e,'f-ve_precio_0','40');click(e,'[data-a="ve-guardar"]');await sleep(80);
    ok(/ya se han devuelto otros 20,00/.test(txt(e))&&G('ventas','z1').total===-20,'C. entre todas las devoluciones no se pasa de lo cobrado');
    ok(e.errs.length===0,'sin errores de JavaScript '+e.errs.join('|'));
  }

  seccion('Cerrar sesión');
  click(d,'[data-a="salir"]');await sleep(30);
  ok(SERVER.log.some(x=>x[0]==='signOut'&&x[1]==='local'),'cierra la sesión solo en este dispositivo');
  ok(A1.recargas>=1,'recarga la página (se borran de la memoria los datos de la cuenta)');
  ok(!A1.session,'la sesión guardada desaparece');
  ok(A2.session&&!A2.recargas,'el otro dispositivo sigue dentro');

  const errs=[sgA,sgB,d,dn,dr,dr2,dr3,dr4,d2,d3,d4,dv,ds,dc].reduce((a,x)=>a.concat(x.errs),[]);
  ok(errs.length===0,'sin errores de JavaScript'+(errs.length?': '+errs.join(' | '):''));
  console.log(fallos?('\n'+fallos+' de '+total+' FALLAN'):('\nTODO OK ('+total+' comprobaciones)'));
  process.exit(fallos?1:0);
})().catch(e=>{console.error('EXCEPCIÓN',e);process.exit(2);});
