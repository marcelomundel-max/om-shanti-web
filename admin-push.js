// Om Shanti: only administrator opt-in, no guest data or local storage.
(() => {
 const statusEl=$("pushStatus"),toggle=$("pushToggle"),test=$("pushTest");
 if(!statusEl||!toggle||!test)return;
 let busy=false,enabled=false,known=false;
 const supported=()=>isSecureContext&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
 function message(s){statusEl.textContent=s;}
 function controls(){toggle.textContent=enabled?"Desactivar avisos":"Activar avisos";toggle.disabled=busy||!known||!supported();test.hidden=!enabled;test.disabled=busy||!enabled;}
 async function registration(){
   const reg=await navigator.serviceWorker.getRegistration("/admin.html");
   if(!reg||!reg.active||new URL(reg.scope).pathname!=="/admin")throw new Error("Volvé a abrir el panel para activar el servicio.");
   return reg;
 }
 async function call(action,sub=null){
   if(!token)throw new Error("Ingresá al panel nuevamente.");
   const r=await fetch(SUPABASE_URL+"/functions/v1/om-admin-push",{method:"POST",cache:"no-store",headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action,...(sub?{endpoint:sub.endpoint,keys:sub.toJSON().keys}:{})}),signal:AbortSignal.timeout(8000)});
   const j=await r.json();if(!r.ok)throw new Error(j.error||"No se pudo conectar con los avisos.");return j;
 }
 function keyBytes(value){const s=value.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(s+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
 async function refresh(){
   if(busy)return;
   known=false;enabled=false;controls();
   if(!supported()){message("Este navegador no admite avisos push.");return;}
   if(Notification.permission==="denied"){message("Permiso bloqueado. Habilitá las notificaciones desde Android o Chrome.");return;}
   busy=true;controls();
   try{const reg=await registration(),sub=await reg.pushManager.getSubscription();enabled=Notification.permission==="granted"&&!!sub&&(await call("status",sub)).enabled===true;known=true;message(enabled?"Avisos activos en este dispositivo.":"Activá los avisos para recibirlos con la app cerrada.");}
   catch(e){message("No se pudo verificar. Cerrá y volvé a abrir la campanita.");}
   finally{busy=false;controls();}
 }
 async function disable(){
   const reg=await registration(),sub=await reg.pushManager.getSubscription();
   if(sub){
     const results=await Promise.allSettled([call("unsubscribe",sub),sub.unsubscribe()]);
     if(results[0].status!=="fulfilled"&&(results[1].status!=="fulfilled"||results[1].value!==true))throw new Error("No se pudo desactivar; revisá la conexión.");
   }
   try{for(const n of await reg.getNotifications({tag:"om-shanti-attention"}))n.close();}catch{}
   enabled=false;
 }
 toggle.onclick=async()=>{
   if(busy||!known)return;busy=true;controls();
   try{
     if(enabled){await disable();message("Avisos desactivados en este dispositivo.");}
     else{
       const permission=await Notification.requestPermission();
       if(permission!=="granted"){message("Permiso no concedido. Podés habilitarlo desde Android o Chrome.");return;}
       const reg=await registration(),cfg=await call("config");
       let sub=await reg.pushManager.getSubscription();
       if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(cfg.publicKey)});
       try{await call("subscribe",sub);}catch(e){await sub.unsubscribe().catch(()=>{});throw e;}
       enabled=true;message("Avisos activos. Ahora podés enviar una prueba.");
     }
   }catch(e){message(e.message||"No se pudo completar la operación.");}
   finally{busy=false;controls();}
 };
 test.onclick=async()=>{
   if(busy||!enabled)return;busy=true;controls();
   try{const sub=await (await registration()).pushManager.getSubscription();if(!sub)throw new Error("Volvé a activar los avisos.");
     await call("test",sub);message("Prueba programada. Volvé a la pantalla de inicio: debería llegar en 15 a 75 segundos, según la conexión.");
   }catch(e){message(e.message||"No se pudo programar la prueba.");}
   finally{busy=false;controls();}
 };
 $("attentionBtn").addEventListener("click",refresh);
 window.disableAdminPushBeforeLogout=async()=>{if(!supported())return;try{await disable();}catch(e){console.warn("No se pudo confirmar la baja de avisos.");}};
 controls();
})();