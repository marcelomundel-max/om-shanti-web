
const SUPABASE_URL='https://gptevruejeluzmnrfkks.supabase.co';
const SUPABASE_KEY='sb_publishable_msDkHKMUawuS-S6uqn5FbA_vsoaK3mJ';
const RESET_URL='https://cabanasomshanti.com/admin-reset.html';
const $=id=>document.getElementById(id);
const ARS=n=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0}).format(Number(n||0));
const fmt=d=>new Intl.DateTimeFormat('es-AR',{day:'numeric',month:'short',year:'numeric'}).format(new Date(d+'T12:00:00'));
const fmtDateTime24=d=>new Intl.DateTimeFormat('es-AR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(d))+' hs';
const fmtTime24=d=>new Intl.DateTimeFormat('es-AR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(d)+' hs';
let token=null,user=null,bookings=[],blocks=[],history=[],rates=null,ratePeriods=[],stayDiscounts=[],calDate=new Date(),current=null;
let airbnbSummaries=[],payoneerConversions=[],airbnbDataError='',airbnbDraft=null,conversionDraft=null;
let payments=[],paymentsError='',manualBlockId=null,manualDraft=null,webPaymentId=null,modalPaymentDraft=null;
let adminProofDraft=null,adminProofBusy=false;
let editingRatePeriodId=null;
let editingStayDiscountId=null;
let refreshTimer=null, refreshInProgress=false, lastRefreshAt=null;
let sessionExpiryHandled=false;
let attentionBookingReady=false, attentionReviewCount=null, attentionReviewRequest=0;
let attentionReviewKeys=null, attentionReadKeys=new Set(), attentionReadsReady=false, attentionWriting=new Set();
let attentionBookingCheckedAt=0, attentionReviewCheckedAt=0, attentionNotificationSyncRunning=false;

// Navegación Atrás del dispositivo. Una sola entrada de historial, sin datos de huéspedes.
function createAdminBackNavigation({browser,enabled,getSection,goSection,getOverlay,closeOverlay}){
  const marker='omShantiAdminBack';
  const previous=[];
  let returning=false;
  function arm(){
    if(!enabled()||browser.history.state?.[marker]===true)return;
    try{browser.history.pushState({[marker]:true},'');}
    catch(err){console.warn('No se pudo preparar la navegación Atrás:',err);}
  }
  function sectionChanged(next){
    const current=getSection();
    if(returning||!enabled()||!current||current===next)return;
    previous.push(current);
    if(previous.length>50)previous.shift();
    arm();
  }
  function onPopState(event){
    if(!enabled()||event.state?.[marker]===true)return;
    const overlay=getOverlay();
    if(overlay){
      // Usa el mismo cierre del panel, que puede impedir salir durante un guardado.
      closeOverlay(overlay);
    }else if(previous.length){
      returning=true;
      try{goSection(previous.pop());}finally{returning=false;}
    }
    if(getOverlay()||previous.length)arm();
  }
  browser.addEventListener('popstate',onPopState);
  return {arm,sectionChanged,reset:()=>{previous.length=0;}};
}
const adminBack=createAdminBackNavigation({
  browser:window,
  enabled:()=>!!token&&!$('app').classList.contains('hidden'),
  getSection:()=>document.querySelector('.sidebtn.active')?.dataset.section,
  goSection:section=>document.querySelector('.sidebtn[data-section="'+section+'"]')?.click(),
  getOverlay:()=>{
    if($('attentionDialog').open)return 'attentionClose';
    return [['conversionModal','conversionClose'],['airbnbModal','airbnbClose'],['manualBookingModal','closeManualBooking'],['bookingModal','closeModal']]
      .find(([modal])=>$(modal).classList.contains('open'))?.[1]||null;
  },
  closeOverlay:button=>$(button).click()
});

async function authLogin(email,password){
  const r=await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password})});
  const j=await r.json(); if(!r.ok) throw new Error(j.error_description||j.msg||j.message||'No se pudo iniciar sesión');
  return j;
}
async function authUser(t){
  const r=await fetch(`${SUPABASE_URL}/auth/v1/user`,{headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${t}`}});
  const j=await r.json(); if(!r.ok) throw new Error(j.message||'No se pudo validar el usuario'); return j;
}
async function isCurrentAdmin(t){
  const r=await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_om_shanti_admin`,{
    method:'POST',
    headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${t}`,'Content-Type':'application/json'},
    body:'{}'
  });
  const j=await r.json();
  if(!r.ok) throw new Error(j.message||'No se pudo validar el permiso de administrador');
  return j===true;
}
async function authRecover(email){
  const r=await fetch(`${SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(RESET_URL)}`,{
    method:'POST',
    headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({email})
  });
  const j=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(j.msg||j.message||'No se pudo enviar el correo de recuperación');
  return j;
}
function isExpiredAuthMessage(message=''){
  return /jwt expired|token.*expired|expired.*jwt/i.test(String(message||''));
}
function handleExpiredAdminSession(){
  if(sessionExpiryHandled) return;
  sessionExpiryHandled=true;
  stopAutoRefresh();
  clearSession();
  alert('Tu sesión venció. Volvé a iniciar sesión para continuar.');
  location.reload();
}
async function rest(path,opts={}){
  const headers={apikey:SUPABASE_KEY,Authorization:`Bearer ${token}`,'Content-Type':'application/json',Prefer:'return=representation',...(opts.headers||{})};
  const r=await fetch(`${SUPABASE_URL}/rest/v1/${path}`,{...opts,headers});
  const text=await r.text();
  if(!r.ok){
    let m=text;
    try{const parsed=JSON.parse(text);m=parsed.message||parsed.msg||parsed.error_description||text}catch(e){}
    if(r.status===401 || isExpiredAuthMessage(m)){handleExpiredAdminSession();throw new Error('Tu sesión venció.');}
    throw new Error(m);
  }
  return text?JSON.parse(text):null;
}
function saveSession(data){localStorage.setItem('omAdminSession',JSON.stringify({access_token:data.access_token,refresh_token:data.refresh_token,expires_at:Date.now()+data.expires_in*1000}))}
function clearSession(){adminBack.reset();localStorage.removeItem('omAdminSession');token=null;user=null;attentionReadKeys.clear();attentionWriting.clear();attentionReadsReady=false;attentionReviewKeys=null;attentionReviewCount=null;attentionBookingCheckedAt=0;attentionReviewCheckedAt=0}
async function tryRestore(){
  const s=JSON.parse(localStorage.getItem('omAdminSession')||'null'); if(!s||!s.access_token)return false;if(s.expires_at<Date.now()){clearSession();return false;}
  token=s.access_token; try{user=await authUser(token); if(!(await isCurrentAdmin(token))) throw new Error('Usuario no autorizado'); return true}catch(e){clearSession();return false}
}
$('loginBtn').onclick=async()=>{$('loginMsg').innerHTML='';try{const data=await authLogin($('loginEmail').value.trim(),$('loginPassword').value);token=data.access_token;user=data.user;if(!(await isCurrentAdmin(token))){clearSession();throw new Error('Este usuario no tiene permisos de administrador.')}saveSession(data);showApp();await loadAll();startAutoRefresh();}catch(e){$('loginMsg').innerHTML=`<div class="notice error">${e.message}</div>`}};
$('forgotPasswordBtn').onclick=async()=>{
  const email=$('loginEmail').value.trim();
  $('loginMsg').innerHTML='';
  if(!email)return $('loginMsg').innerHTML='<div class="notice error">Escribí primero tu email de administrador.</div>';
  try{
    await authRecover(email);
    $('loginMsg').innerHTML='<div class="notice ok">Te enviamos un correo para crear una nueva contraseña. Revisá también Spam/Correo no deseado.</div>';
  }catch(e){
    $('loginMsg').innerHTML=`<div class="notice error">${e.message}</div>`;
  }
};

$('logoutBtn').onclick=async()=>{stopAutoRefresh();$('logoutBtn').disabled=true;try{if(typeof window.disableAdminPushBeforeLogout==='function')await window.disableAdminPushBeforeLogout();}finally{clearSession();location.reload()}};
async function showApp(){$('loginScreen').classList.add('hidden');$('app').classList.remove('hidden');$('adminEmail').textContent=user?.email||''}

async function getSignedProofUrl(path,bucket='booking-proofs'){
  if(!path) return null;
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`,{
    method:'POST',
    headers:{
      apikey:SUPABASE_KEY,
      Authorization:`Bearer ${token}`,
      'Content-Type':'application/json'
    },
    body:JSON.stringify({expiresIn:300})
  });
  const j = await r.json();
  if(!r.ok){
    const msg=j.message||j.msg||'No se pudo abrir el comprobante';
    if(r.status===401 || isExpiredAuthMessage(msg)){handleExpiredAdminSession();throw new Error('Tu sesión venció.');}
    throw new Error(msg);
  }
  return `${SUPABASE_URL}/storage/v1${j.signedURL}`;
}

async function openProof(path,bucket='booking-proofs'){
  try{
    const url = await getSignedProofUrl(path,bucket);
    if(!url) return alert('Esta reserva todavía no tiene comprobante.');
    window.open(url,'_blank','noopener');
  }catch(e){
    alert(e.message);
  }
}
window.openProof = openProof;

function statusLabel(s){return ({pending:'Pendiente',confirmed:'Confirmada',rejected:'Rechazada',cancelled:'Cancelada',completed:'Finalizada'})[s]||s}
function pendingStage(b){if(b.status!=='pending')return null;if(b.proof_path)return 'Pago enviado';if(b.expires_at&&new Date(b.expires_at)<=new Date())return 'Vencida';return 'Esperando pago'}
function bookingLabel(b){return pendingStage(b)||statusLabel(b.status)}
function active(b){if(b.status==='confirmed')return true;if(b.status==='pending'&&b.proof_path)return true;if(b.status==='pending')return !b.expires_at||new Date(b.expires_at)>new Date();return false}
function canRecoverWebBooking(b){return (b?.booking_channel||'web')==='web'&&isExpiredBooking(b)&&!b.confirmed_on&&!paymentsError&&bookingPayments(b.id).length===0}
function isExpiredBooking(b){return b?.status==='pending'&&!b?.proof_path&&new Date(b.expires_at||new Date(new Date(b.created_at).getTime()+7200000))<=new Date()}
function canRejectWaiting(b){return b?.status==='pending'&&(b.booking_channel||'web')==='web'&&!b.proof_path&&!b.confirmed_on&&!isExpiredBooking(b)}
function canCopyPendingLink(b){return canRejectWaiting(b)&&!!b.payment_recovery_token}
function canAttachAdminProof(b){return b?.status==='pending'&&(b.booking_channel||'web')==='web'&&!b.proof_path&&!b.confirmed_on&&!b.is_internal_test&&!paymentsError&&bookingPayments(b.id).length===0&&(!isExpiredBooking(b)||b.checkin>=localDate())}
async function copyPendingBookingLink(b){
  const btn=$('copyPendingLink');if(btn?.disabled)return;btn.disabled=true;
  try {
    const rows=await rest('bookings?id=eq.'+b.id+'&select=id,status,booking_channel,confirmed_on,proof_path,expires_at,created_at,payment_recovery_token');
    const fresh=rows?.[0];if(!canCopyPendingLink(fresh))throw Error('La solicitud dejó de estar vigente. Actualizá el panel.');
    const url='https://cabanasomshanti.com/reservar/?token='+encodeURIComponent(fresh.payment_recovery_token);
    try {await navigator.clipboard.writeText(url);btn.textContent='¡Enlace copiado!';}catch(_){window.prompt('Copiá este enlace para enviárselo al huésped:',url);}
  }catch(e){alert(e.message)}finally{btn.disabled=false}
}
async function rejectWaitingBooking(b){
  const reason=$('rejectReason').value.trim(),btn=$('doReject');
  if(btn.disabled)return;
  if(!reason||reason.length>500)return alert('Indicá un motivo interno (hasta 500 caracteres).');
  if(!confirm('¿Rechazar esta solicitud y liberar la cabaña ahora? El enlace de pago quedará invalidado.'))return;
  btn.disabled=true;
  try{
    await rest('rpc/om_reject_waiting_booking',{method:'POST',body:JSON.stringify({p_booking_id:b.id,p_reason:reason})});
  }catch(e){alert('No se pudo rechazar: '+e.message);btn.disabled=false;return}
  let warning='';
  try{await triggerBookingEmail(b.id,'booking_rejected')}catch(e){warning=' La solicitud quedó rechazada, pero no se pudo enviar el correo automático.'}
  try{await waitCommercialRefresh();if(current?.id===b.id){current=bookings.find(x=>x.id===b.id)||null;renderModal()}}catch(_){warning+=' Actualizá el panel para ver los cambios.'}
  alert('Solicitud rechazada. La cabaña y el enlace de pago quedaron liberados e invalidados, respectivamente.'+warning);
  btn.disabled=false;
}
async function loadAll(options={}){
  if(!token || refreshInProgress) return;
  refreshInProgress=true;
  const attentionSnapshotStarted=Date.now();
  attentionBookingCheckedAt=0;
  const currentId=current?.id||null;
  const modalWasOpen=$('bookingModal')?.classList.contains('open');
  try{
    [bookings,blocks,history,ratePeriods,stayDiscounts]=await Promise.all([
      allAdminRows('bookings?select=*&is_internal_test=eq.false&order=created_at.desc,id.desc'),
      rest('blocks?select=*&order=created_at.desc'),
      allAdminRows('booking_history?select=*&order=created_at.desc,id.desc'),
      rest('rate_periods?select=*&order=start_date.asc'),
      rest('stay_discounts?select=*&order=start_date.asc')
    ]);
    const rr=await rest('rates?select=*&id=eq.1');
    rates=rr[0]||null;
    const visibleBookingIds=new Set(bookings.map(b=>b.id));
    history=history.filter(h=>visibleBookingIds.has(h.booking_id));
    try{payments=(await allAdminRows('booking_payments?select=*&order=paid_on.desc,id.desc')).filter(p=>visibleBookingIds.has(p.booking_id));paymentsError='';}catch(e){payments=[];paymentsError='No se pudo cargar el registro de cobros: '+e.message;}
    try{[airbnbSummaries,payoneerConversions]=await Promise.all([allAdminRows('airbnb_monthly_summary?select=*&order=month.desc'),allAdminRows('payoneer_conversions?select=*&order=converted_on.desc,id.desc')]);airbnbDataError='';}catch(e){airbnbSummaries=[];payoneerConversions=[];airbnbDataError='No se pudieron consultar Airbnb y Payoneer: '+e.message;}
    await loadAttentionReads();
    attentionBookingReady=true;
    attentionBookingCheckedAt=attentionSnapshotStarted;
    renderAll();
    if(currentId){
      current=bookings.find(x=>x.id===currentId)||null;
      // En actualizaciones automáticas silenciosas no reconstruimos el modal abierto.
      // Así no se pierden textos que el administrador esté escribiendo (por ejemplo,
      // el motivo de rechazo) ni cambios aún no guardados en fechas/huéspedes/cabaña.
      if(modalWasOpen && current && !options.silent) renderModal();
      if(modalWasOpen && !current) $('bookingModal').classList.remove('open');
    }
    lastRefreshAt=new Date();
    updateRefreshStatus();
  }catch(e){
    attentionBookingReady=false;attentionBookingCheckedAt=0;
    renderAttentionBell();
    console.error('Error al actualizar panel:',e);
    updateRefreshStatus(true);
    if(!options.silent) throw e;
  }finally{
    refreshInProgress=false;
  }
}
function updateRefreshStatus(hasError=false){
  const el=$('refreshStatus');
  if(!el)return;
  if(hasError){el.textContent='Actualización pendiente';return;}
  if(!lastRefreshAt){el.textContent='Actualización automática activa';return;}
  el.textContent=`Actualizado ${fmtTime24(lastRefreshAt)}`;
}
function startAutoRefresh(){
  if(refreshTimer) clearInterval(refreshTimer);
  refreshTimer=setInterval(()=>{
    if(document.visibilityState==='visible') loadAll({silent:true});
  },15000);
}
function stopAutoRefresh(){if(refreshTimer){clearInterval(refreshTimer);refreshTimer=null;}}
function renderAll(){void loadGuestReviews();renderStats();renderRows();renderCalendar();renderBlocks();renderRates();renderStayDiscounts();renderSummary();renderClosureAlerts();renderCommercial();renderAttentionBell()}
function renderStats(){
  $('stPending').textContent=bookings.filter(x=>x.status==='pending'&&x.proof_path).length;
  $('stConfirmed').textContent=bookings.filter(x=>x.status==='confirmed').length;
  $('stFuture').textContent=bookings.filter(x=>active(x)&&new Date(x.checkout+'T12:00:00')>=new Date()).length;
  $('stRevenue').textContent=ARS(bookings.filter(x=>x.status==='confirmed').reduce((a,b)=>a+Number(b.total_amount||0),0));
}
function renderSummary(){
  const next=bookings.filter(x=>active(x)&&new Date(x.checkout+'T12:00:00')>=new Date()).sort((a,b)=>a.checkin.localeCompare(b.checkin)).slice(0,5);
  $('nextBookings').innerHTML=next.length?next.map(b=>`<div class="detail" style="margin-bottom:8px"><span>${bookingLabel(b)} · ${b.unit_id==='rustic'?'Rustic':'Zen'}</span><strong>${fmt(b.checkin)} → ${fmt(b.checkout)}</strong><div class="small">${safeHtml(b.guest_name)} · ${ARS(b.total_amount)}</div></div>`).join(''):'<p class="muted">Sin próximas reservas.</p>';
  $('activity').innerHTML=history.length?history.slice(0,8).map(h=>`<div class="history-item"><strong>${safeHtml(h.event)}</strong><span class="small">${fmtDateTime24(h.created_at)} · ${safeHtml(h.detail||'')}${h.actor_email?` · Por ${safeHtml(h.actor_email)}`:''}</span></div>`).join(''):'<p class="muted">Sin movimientos.</p>';
}
function commercialClosingBalance(b){if(paymentsError||b.is_internal_test||!['confirmed','completed'].includes(b.status))return null;const total=Number(b.total_amount),net=paymentNet(bookingPayments(b.id));if(!Number.isFinite(total)||!Number.isFinite(net))return null;return Math.max(0,total-net)}
function commercialClosingKind(b,today=localDate()){const balance=commercialClosingBalance(b);if(balance===null||balance<=0||!b.checkin||isoAddDays(b.checkin,1)>=today)return null;return b.checkin<'2026-12-23'?'historical_review':'closing_due'}
function renderClosureAlerts(){
 const due=bookings.filter(b=>commercialClosingKind(b)==='closing_due').sort((a,b)=>a.checkin.localeCompare(b.checkin)),old=bookings.filter(b=>commercialClosingKind(b)==='historical_review').sort((a,b)=>a.checkin.localeCompare(b.checkin));
 const alert=$('closingAlert'),panel=$('closingSummary');
 if(paymentsError){alert.classList.remove('hidden');alert.innerHTML='<strong>No se pueden verificar los cierres comerciales.</strong> Actualizá el panel para consultar el registro de cobros.';panel.innerHTML='<p class="small">No disponible hasta recuperar el registro de cobros.</p>';return}
 alert.classList.toggle('hidden',!due.length);
 if(due.length){const html=`<div><strong>${due.length===1?'1 reserva con cierre pendiente':`${due.length} reservas con cierre pendiente`}</strong><div class="small">Ya terminó el día siguiente al ingreso. Falta registrar ${ARS(due.reduce((n,b)=>n+commercialClosingBalance(b),0))} en cobros.</div></div><button class="btn warning" type="button" data-closing-filter="closing_due">Revisar</button>`;if(alert.innerHTML!==html)alert.innerHTML=html}else alert.innerHTML='';
 panel.innerHTML=(due.length?`<div class="closing-items">${due.map(b=>`<div class="closing-item"><div><strong>${safeHtml(b.guest_name)}</strong><div class="small">${b.unit_id==='rustic'?'Rustic':'Zen'} · Ingreso ${fmt(b.checkin)}</div><div class="small">Saldo por registrar: <strong>${ARS(commercialClosingBalance(b))}</strong></div></div><button class="btn secondary" type="button" data-commercial-booking="${b.id}">Abrir</button></div>`).join('')}</div>`:'<p class="small">No hay cierres pendientes de las reservas ingresadas desde el 23/12/2026.</p>')+(old.length?`<div class="closing-legacy"><div><strong>${old.length} reserva${old.length===1?'':'s'} histórica${old.length===1?'':'s'} por revisar</strong><p class="small">Anteriores al nuevo circuito. Verificá si fueron cobradas antes de registrar movimientos.</p></div><button class="btn secondary" type="button" data-closing-filter="historical_review">Ver históricas</button></div>`:'');
}
// Pendientes operativos: cada reserva pertenece a una sola categoría.
// Las históricas se mantienen en el circuito de revisión, sin contarlas como urgentes.
function attentionBookingCategory(b,now=Date.now()){
  if(!b||b.is_internal_test)return null;
  if(b.status==='pending'){
    if(b.proof_path)return 'payment_review';
    const expires=b.expires_at?Date.parse(b.expires_at):Date.parse(b.created_at)+7200000;
    if(b.expires_at==='infinity'||expires>now)return 'payment_waiting';
    return null;
  }
  if(commercialClosingKind(b)==='closing_due')return 'closing_due';
  return null;
}
function bookingAttentionKey(b,now=Date.now()){
  const category=attentionBookingCategory(b,now);
  return category&&b?.id?category+':'+b.id:null;
}
function attentionIsUnread(key){return !!key&&attentionReadsReady&&!attentionReadKeys.has(key)}
function attentionCounts(rows,bookingReady,closingAvailable,reviewKeys,readKeys,readsReady,now=Date.now()){
  const counts={payment_waiting:bookingReady?0:null,payment_review:bookingReady?0:null,closing_due:bookingReady&&closingAvailable?0:null,guest_reviews:reviewKeys===null?null:reviewKeys.length};
  const unread={};
  for(const [category,count] of Object.entries(counts))unread[category]=count===null||!readsReady?null:0;
  const seen=new Set();
  if(bookingReady)for(const b of rows){
    if(!b?.id||seen.has(b.id))continue;
    seen.add(b.id);
    const category=attentionBookingCategory(b,now);
    if(category&&counts[category]!==null){
      counts[category]++;
      if(unread[category]!==null&&!readKeys.has(category+':'+b.id))unread[category]++;
    }
  }
  if(unread.guest_reviews!==null)unread.guest_reviews=reviewKeys.filter(key=>!readKeys.has(key)).length;
  const known=Object.values(counts).filter(v=>v!==null), knownUnread=Object.values(unread).filter(v=>v!==null);
  return {counts,unread,total:known.reduce((n,v)=>n+v,0),complete:known.length===4,unreadTotal:knownUnread.reduce((n,v)=>n+v,0),unreadComplete:knownUnread.length===4};
}
async function loadAttentionReads(){
  const owner=user?.id;
  if(!owner||!token){attentionReadsReady=false;return}
  try{
    const rows=await allAdminRows('admin_attention_reads?select=item_key&order=item_key.asc',{cache:'no-store'});
    if(user?.id!==owner||!token)return;
    // Reads never regress because a refresh started just before a successful insert.
    for(const row of rows)if(row.item_key)attentionReadKeys.add(row.item_key);
    attentionReadsReady=true;
  }catch(e){
    if(user?.id===owner){attentionReadsReady=false;console.warn('No se pudo verificar la lectura de avisos.')}
  }
}
async function markAttentionRead(keys){
  const owner=user?.id;
  if(!owner||!token)return false;
  const pending=[...new Set(keys)].filter(k=>k&&!attentionReadKeys.has(k)&&!attentionWriting.has(k));
  if(!pending.length)return true;
  pending.forEach(k=>attentionWriting.add(k));
  try{
    await rest('admin_attention_reads?on_conflict=admin_user_id,item_key',{method:'POST',
      headers:{Prefer:'resolution=ignore-duplicates,return=minimal,missing=default'},
      body:JSON.stringify(pending.map(item_key=>({admin_user_id:owner,item_key})))});
    if(user?.id!==owner||!token)return false;
    pending.forEach(k=>attentionReadKeys.add(k));
    renderAttentionBell();renderRows();
    return true;
  }catch(e){
    if(user?.id===owner){console.warn('No se pudo guardar la lectura del aviso.');const status=$('attentionStatus');if(status)status.textContent='No se pudo guardar la lectura. Volvé a abrir el pendiente para reintentar.';}
    return false;
  }finally{pending.forEach(k=>attentionWriting.delete(k))}
}
// El icono del launcher depende de las notificaciones activas de Android.
// Descartar solo los avisos de este panel, cuando todas las novedades estén
// verificadas y leídas por el usuario conectado. Nunca descartar un push nuevo
// recibido después del inicio de la consulta de reservas/reseñas.
function attentionNotificationCutoff(){
  if(!token||!user?.id||document.visibilityState!=='visible'||!attentionBookingCheckedAt||!attentionReviewCheckedAt)return 0;
  const state=attentionCounts(bookings,attentionBookingReady,!paymentsError,attentionReviewKeys,attentionReadKeys,attentionReadsReady);
  return state.unreadComplete&&state.unreadTotal===0?Math.min(attentionBookingCheckedAt,attentionReviewCheckedAt):0;
}
async function syncAttentionSystemNotification(){
  if(attentionNotificationSyncRunning||!('serviceWorker' in navigator))return;
  const cutoff=attentionNotificationCutoff(),owner=user?.id;
  if(!cutoff)return;
  attentionNotificationSyncRunning=true;
  try{
    const registration=await navigator.serviceWorker.getRegistration('/admin.html');
    if(!registration||new URL(registration.scope).pathname!=='/admin'||typeof registration.getNotifications!=='function')return;
    const notifications=await registration.getNotifications({tag:'om-shanti-attention'});
    if(user?.id!==owner)return;
    const verifiedCutoff=Math.min(cutoff,attentionNotificationCutoff());
    if(!verifiedCutoff)return;
    for(const notification of notifications){
      if(notification.tag==='om-shanti-attention'&&Number.isFinite(notification.timestamp)&&notification.timestamp>0&&notification.timestamp<=verifiedCutoff)notification.close();
    }
  }catch(e){console.warn('No se pudo sincronizar el aviso de Android.');}
  finally{attentionNotificationSyncRunning=false;}
}
function renderAttentionBell(){
  const btn=$('attentionBtn'),badge=$('attentionBadge');
  if(!btn||!badge)return;
  const result=attentionCounts(bookings,attentionBookingReady,!paymentsError,attentionReviewKeys,attentionReadKeys,attentionReadsReady);
  const ids={payment_waiting:'attentionWaiting',payment_review:'attentionReview',closing_due:'attentionClosing',guest_reviews:'attentionReviews'};
  for(const [key,id] of Object.entries(ids)){
    const el=$(id);if(el)el.textContent=result.counts[key]===null?'—':String(result.counts[key]);
    const link=document.querySelector('[data-attention="'+key+'"]');
    if(link)link.disabled=result.counts[key]===null||result.counts[key]===0;
    const indicator=$(id+'Unread');
    if(indicator){const n=result.unread[key];indicator.hidden=n===null||n===0;indicator.textContent=n>0?n+' sin leer':'';}
  }
  badge.classList.toggle('hidden',result.unreadComplete&&result.unreadTotal===0);
  badge.classList.toggle('unknown',!result.unreadComplete);
  badge.textContent=result.unreadComplete?(result.unreadTotal>99?'99+':String(result.unreadTotal)):'?';
  const label=result.unreadComplete?result.unreadTotal+' novedades sin leer · '+result.total+' pendientes de atención':'Novedades sin verificar completamente';
  btn.setAttribute('aria-label',label);btn.title=label;
  const status=$('attentionStatus');
  if(status){
    const totalText=result.complete?(result.total===0?'Sin pendientes de atención.':result.total+(result.total===1?' pendiente de atención.':' pendientes de atención.')):'Pendientes sin verificar completamente.';
    const unreadText=result.unreadComplete?(result.unreadTotal===0?'Sin novedades sin leer.':result.unreadTotal+(result.unreadTotal===1?' novedad sin leer.':' novedades sin leer.')):'Lecturas por verificar.';
    const msg=totalText+' '+unreadText;
    if(status.textContent!==msg)status.textContent=msg;
  }
  if(result.unreadComplete&&result.unreadTotal===0)void syncAttentionSystemNotification();
}
function openAttentionCategory(category){
  $('attentionDialog').close();
  if(category==='guest_reviews'){
    document.querySelector('[data-section="resenas"]').click();
    return;
  }
  if(!['payment_waiting','payment_review','closing_due'].includes(category))return;
  document.querySelector('[data-section="reservas"]').click();
  $('statusFilter').value=category;
  renderRows();
}
$('attentionBtn').onclick=()=>{
  renderAttentionBell();
  const dialog=$('attentionDialog');if(!dialog.open){dialog.showModal();adminBack.arm();}
};
$('attentionClose').onclick=()=>$('attentionDialog').close();
document.querySelectorAll('[data-attention]').forEach(button=>button.onclick=()=>openAttentionCategory(button.dataset.attention));

function renderRows(){
  const f=$('statusFilter').value||'all',closingFilter=['closing_due','historical_review'].includes(f),attentionFilter=['payment_waiting','payment_review'].includes(f),arr=f==='all'?bookings:closingFilter?bookings.filter(x=>commercialClosingKind(x)===f):attentionFilter?bookings.filter(x=>attentionBookingCategory(x)===f):bookings.filter(x=>x.status===f);
  if(closingFilter&&paymentsError){$('rows').innerHTML='<tr><td colspan="7">No se puede verificar el estado de los cobros.</td></tr>';return}
  if((closingFilter||attentionFilter)&&!arr.length){$('rows').innerHTML='<tr><td colspan="7">Sin reservas para revisar.</td></tr>';return}
  $('rows').innerHTML=arr.map(b=>`<tr><td><strong>${safeHtml(b.guest_name)}</strong>${attentionIsUnread(bookingAttentionKey(b))?'<span class="attention-row-unread">Sin leer</span>':''}<br><span class="small">${safeHtml(b.guest_email||'—')}<br>${safeHtml(b.guest_phone||'—')}<br>${safeHtml(channelName(b.booking_channel))} · ${safeHtml(sourceName(b.commercial_source))}</span></td><td>${b.unit_id==='rustic'?'Rustic':'Zen'}</td><td>${fmt(b.checkin)}<br>${fmt(b.checkout)}</td><td>${ARS(b.total_amount)}</td><td>${ARS(b.deposit_amount)}</td><td><span class="badge ${b.status}">${bookingLabel(b)}</span>${commercialClosingKind(b)==='closing_due'?`<div class="closing-badge">Cierre pendiente · ${ARS(commercialClosingBalance(b))}</div>`:commercialClosingKind(b)==='historical_review'?'<div class="small">Registro histórico por revisar</div>':''}</td><td><button class="btn secondary" onclick="openBooking('${b.id}')">Abrir</button></td></tr>`).join('');
}
$('statusFilter').onchange=renderRows;
window.openBooking=id=>{if(adminProofBusy)return;current=bookings.find(x=>x.id===id);if(!current)return;webPaymentId=null;modalPaymentDraft=null;adminProofDraft=null;renderModal();$('bookingModal').classList.add('open');adminBack.arm();const key=bookingAttentionKey(current);if(key)void markAttentionRead([key])};
function renderModal(){
 const b=current;if(!b||adminProofBusy)return;
 const expired=isExpiredBooking(b);
 const editable=!expired&&!['rejected','cancelled','completed'].includes(b.status);
 const hist=history.filter(h=>h.booking_id===b.id);
 $('mTitle').textContent=`${b.guest_name} · ${b.unit_id==='rustic'?'Rustic':'Zen'}`;
 $('mBody').innerHTML=`
 ${expired?'<div class="notice" style="margin-bottom:14px"><strong>Reserva vencida.</strong> Las fechas ya fueron liberadas. Si la operación se cerró por otro canal, podés recuperar la solicitud sin duplicarla.</div>':''}
 <div class="detail-grid"><div class="detail"><span>Estado</span><strong>${bookingLabel(b)}</strong></div><div class="detail"><span>Importes</span><strong>${ARS(b.total_amount)}</strong><div class="small">Seña ${ARS(b.deposit_amount)}</div></div><div class="detail"><span>Contacto</span><strong>${safeHtml(b.guest_email||'—')}</strong><div class="small">${safeHtml(b.guest_phone||'—')}</div></div><div class="detail"><span>Comprobante</span>${b.proof_path?`<strong>Archivo recibido ✓</strong><div style="margin-top:8px"><button class="btn secondary" data-commercial-proof="${safeHtml(b.proof_path)}">Abrir comprobante</button></div>`:'<strong>Todavía no cargado</strong>'}</div></div>
 <h3>${expired?'Datos de la reserva':'Modificar reserva'}</h3><div class="detail-grid"><div class="field"><label>Ingreso</label><input id="eIn" type="date" value="${b.checkin}" ${editable?'':'disabled'}></div><div class="field"><label>Salida · ${b.late_checkout?'20:00':'11:00'} hs</label><input id="eOut" type="date" value="${b.checkout}" ${editable?'':'disabled'}></div><div class="field"><label>Huéspedes</label><select id="eGuests" ${editable?'':'disabled'}>${[1,2,3,4].map(n=>`<option ${n===b.guests?'selected':''}>${n}</option>`).join('')}</select></div><div class="field"><label>Cabaña</label><select id="eUnit" ${editable?'':'disabled'}><option value="rustic" ${b.unit_id==='rustic'?'selected':''}>Rustic</option><option value="zen" ${b.unit_id==='zen'?'selected':''}>Zen</option></select></div></div>
 ${(b.booking_channel||'web')!=='web'&&editable?`<div class="grid2" style="margin:12px 0"><div class="field"><label>Valor total acordado (ARS)</label><input type="number" id="eManualTotal" min="0" max="2147483647" step="1" value="${Number(b.total_amount)}"></div><label style="align-self:center"><input id="eManualLate" type="checkbox" ${b.late_checkout?'checked':''}> Late checkout</label></div>`:''}
  ${(b.booking_channel||'web')==='web'?`<label style="display:block;margin:12px 0"><input id="eWebLate" type="checkbox" ${b.late_checkout?'checked':''} ${editable?'':'disabled'}> Late checkout hasta las 20 hs</label>`:''}
  ${editable?'<button class="btn secondary" id="saveEdit" style="margin-top:12px">Guardar cambios</button>':''}
 <h3>Administración comercial</h3>${renderBookingCommercial(b)}<h3>Acciones</h3><div class="actions">${canAttachAdminProof(b)?`<button type="button" class="btn primary" id="attachAdminProofBtn">${expired?'Revalidar fechas y cargar comprobante web':'Cargar comprobante'}</button>`:''}${canRecoverWebBooking(b)?'<button class="btn primary" id="recoverExpiredBtn">Recuperar como reserva manual</button>':''}${b.status==='pending'&&b.proof_path?'<button class="btn primary" id="confirmBtn">Confirmar</button><button class="btn danger" id="rejectBtn">Rechazar</button>':''}${canCopyPendingLink(b)?'<button class="btn secondary" id="copyPendingLink">Copiar enlace de pago</button>':''}${canRejectWaiting(b)?'<button class="btn danger" id="rejectBtn">Rechazar solicitud</button>':''}${canCancelBooking(b)?'<button class="btn warning" id="cancelBtn">Cancelar reserva</button>':''}${b.status==='confirmed'?'<button class="btn secondary" id="completeBtn">Finalizar</button>':''}</div>
 ${canAttachAdminProof(b)?`<form id="adminProofForm" class="rate-period-form hidden" style="margin-top:12px"><h4>Cargar comprobante de la reserva web</h4><p class="small">${expired?'La solicitud está vencida. Solo continuá si recibiste el pago por esta solicitud original. El sistema volverá a verificar la disponibilidad.':'Adjuntá el comprobante que recibiste por otro medio.'} Se conservarán el canal web, el origen, el precio y las fechas originales. Después podrás verificar el cobro y confirmar.</p><div class="field"><label for="adminProofFile">Comprobante (JPG, PNG, WebP o PDF; hasta 10 MB)</label><input id="adminProofFile" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required></div><p id="adminProofMsg" class="small" role="status"></p><button type="submit" class="btn primary" id="saveAdminProof">Adjuntar comprobante</button></form>`:''}
  ${renderCancellationFields(b)}<div id="rejectBox" class="hidden"><div class="field" style="margin-top:12px"><label for="rejectReason">${canRejectWaiting(b)?'Motivo interno del rechazo':'Motivo del rechazo'}</label><textarea id="rejectReason" maxlength="500"></textarea>${canRejectWaiting(b)?'<p class="small">Este motivo queda en el historial interno. El huésped recibe un aviso neutral, sin el motivo.</p>':''}</div><button class="btn danger" id="doReject" style="margin-top:10px">${canRejectWaiting(b)?'Confirmar rechazo y liberar cabaña':'Rechazar reserva'}</button></div>
 <h3>Historial</h3><div class="history">${hist.length?hist.map(h=>`<div class="history-item"><strong>${safeHtml(h.event)}</strong><span class="small">${fmtDateTime24(h.created_at)} · ${safeHtml(h.detail||'')}${h.actor_email?` · Por ${safeHtml(h.actor_email)}`:''}</span></div>`).join(''):'<p class="muted">Sin historial.</p>'}</div>`;
 if($('confirmBtn'))$('confirmBtn').onclick=()=>confirmWebWithPayment(b);
 if($('attachAdminProofBtn')){$('attachAdminProofBtn').onclick=()=>{$('adminProofForm').classList.remove('hidden');$('adminProofFile').focus()};$('adminProofForm').onsubmit=e=>saveAdminBookingProof(e,b)}
 bindBookingCommercial(b);
 if($('copyPendingLink'))$('copyPendingLink').onclick=()=>copyPendingBookingLink(b);
 if($('rejectBtn'))$('rejectBtn').onclick=()=>{$('rejectBox').classList.remove('hidden');$('rejectReason').focus()};
 if($('doReject'))$('doReject').onclick=async()=>{if(canRejectWaiting(b)){await rejectWaitingBooking(b);return}if(b.status!=='pending'||!b.proof_path)return;const r=$('rejectReason').value.trim();if(!r)return alert('Escribí un motivo.');await patchBooking({status:'rejected',cancellation_reason:r},'Reserva rechazada',r)};
 if($('recoverExpiredBtn'))$('recoverExpiredBtn').onclick=()=>openManualBooking(null,b.id);
 bindCancellationFields(b);
 if($('completeBtn'))$('completeBtn').onclick=()=>changeStatus('completed','Estadía finalizada','');
 if($('saveEdit'))$('saveEdit').onclick=saveEdit;
 if($('eIn')&&$('eOut')&&editable){
   const syncEditCheckout=()=>{
     const a=$('eIn').value;if(!a)return;
     const minOut=isoAddDays(a,1);
     $('eOut').min=minOut;
     if(!$('eOut').value||$('eOut').value<minOut)$('eOut').value=minOut;
   };
   $('eOut').min=isoAddDays($('eIn').value,1);
   $('eIn').addEventListener('change',()=>{
     const a=$('eIn').value;if(!a)return;
     const next=isoAddDays(a,1);
     $('eOut').min=next;
     $('eOut').value=next;
   });
   $('eOut').addEventListener('change',syncEditCheckout);
 }
}

async function triggerBookingEmail(bookingId, event, emailToken=null){
  const r=await fetch(`${SUPABASE_URL}/functions/v1/send-booking-email`,{
    method:'POST',
    headers:{
      apikey:SUPABASE_KEY,
      Authorization:`Bearer ${token}`,
      'Content-Type':'application/json'
    },
    body:JSON.stringify({booking_id:bookingId,event,...(emailToken?{email_token:emailToken}:{})})
  });
  const text=await r.text();
  let data=null;try{data=text?JSON.parse(text):null}catch(e){}
  if(!r.ok){
    const msg=data?.error||data?.message||text||'No se pudo enviar el email automático.';
    if((r.status===401&&!emailToken) || isExpiredAuthMessage(msg)){handleExpiredAdminSession();throw new Error('Tu sesión venció.');}
    throw new Error(msg);
  }
  return data;
}

function emailEventForStatus(status){
  return ({
    confirmed:'booking_confirmed',
    rejected:'booking_rejected',
    cancelled:'booking_cancelled'
  })[status]||null;
}

async function insertHistory(booking_id,event,detail=''){await rest('rpc/add_admin_booking_history',{method:'POST',body:JSON.stringify({p_booking_id:booking_id,p_event:event,p_detail:detail})})}
// GA4: send only after the database confirms the booking. Analytics must never block the reservation.
async function sendConfirmedBookingAnalytics(bookingId){
  try{
    const r=await fetch(`${SUPABASE_URL}/functions/v1/om-ga4-booking`,{
      method:'POST',
      headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
      body:JSON.stringify({action:'send',booking_id:bookingId}),
      signal:AbortSignal.timeout(18000)
    });
    if(!r.ok)console.warn('GA4: conversión pendiente de envío.');
  }catch(e){console.warn('GA4: conversión pendiente de envío.');}
}
async function patchBooking(fields,event,detail=''){
  try{
    const bookingId=current.id;
    const savedBooking=await rest(`bookings?id=eq.${bookingId}`,{method:'PATCH',body:JSON.stringify(fields)});
    if(fields.status==='confirmed' && (current?.booking_channel||'web')==='web' && Array.isArray(savedBooking) && savedBooking.some(b=>b.id===bookingId && b.status==='confirmed')){
      void sendConfirmedBookingAnalytics(bookingId);
    }
    await insertHistory(bookingId,event,detail);

    // V5.4: si cambió a un estado que tiene correo asociado,
    // lo dispara automáticamente después de guardar el estado.
    const mailEvent = fields.status
      ? emailEventForStatus(fields.status)
      : (event==='Reserva modificada' && current?.status==='confirmed' ? 'booking_updated' : null);
    let emailWarning='';
    if(mailEvent && (current?.booking_channel||'web')==='web'){
      try{
        await triggerBookingEmail(bookingId,mailEvent);
      }catch(emailError){
        console.error('Reserva actualizada, pero falló el email automático:',emailError);
        emailWarning='La reserva se actualizó, pero no se pudo enviar el email automático. Revisá Resend/Supabase.';
      }
    }

    await waitCommercialRefresh();
    current=bookings.find(x=>x.id===bookingId);
    renderModal();
    if(emailWarning) alert(emailWarning);
  }catch(e){
    console.error('Error al actualizar reserva:',e);
    if(sessionExpiryHandled || isExpiredAuthMessage(e.message)) return;
    alert('No se pudo actualizar la reserva: '+e.message);
  }
}
async function changeStatus(status,event,detail){await patchBooking({status},event,detail)}
function nightsBetween(a,b){return Math.round((new Date(b+'T12:00:00')-new Date(a+'T12:00:00'))/86400000)}
function isoAddDays(iso,days){const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+days);return d.toISOString().slice(0,10)}
function isWeekendOneNight(a,b){return nightsBetween(a,b)===1&&[0,5,6].includes(new Date(a+'T12:00:00').getDay())}
function rateForDate(iso){
  const matches=(ratePeriods||[]).filter(p=>p.active!==false&&p.start_date<=iso&&iso<=p.end_date).sort((a,b)=>{
    const byStart=String(b.start_date).localeCompare(String(a.start_date));
    return byStart!==0?byStart:Number(b.id||0)-Number(a.id||0);
  });
  return matches[0]||rates;
}
function calc(a,b,g,optionalLate=false){
  const n=nightsBetween(a,b);
  let d=new Date(a+'T12:00:00'),base=0,extra=0;
  for(let i=0;i<n;i++){
    const iso=d.toISOString().slice(0,10),r=rateForDate(iso);
    base += [0,5,6].includes(d.getDay())?Number(r.weekend_package)/2:Number(r.weekday_rate);
    extra += Math.max(0,g-2)*Number(r.extra_guest_rate);
    d.setDate(d.getDate()+1);
  }
  const arrivalRate=rateForDate(a);
  const lateCheckout=isWeekendOneNight(a,b)||optionalLate;
  const lastNight=isoAddDays(b,-1), lateRate=rateForDate(lastNight);
  const lateWeekend=[0,4,5,6].includes(new Date(lastNight+'T12:00:00').getDay());
  const lateAmount=lateCheckout?Number((lateWeekend?lateRate.late_checkout_weekend:lateRate.late_checkout_weekday)||0):0;
  const originalAmount=base+extra+lateAmount;
  const discount=(stayDiscounts||[]).filter(d=>d.active!==false&&n>=Number(d.minimum_nights)&&a>=d.start_date&&lastNight<=d.end_date).sort((x,y)=>Number(y.discount_percent)-Number(x.discount_percent)||Number(y.minimum_nights)-Number(x.minimum_nights)||Number(y.id)-Number(x.id))[0];
  const discountPercent=Number(discount?.discount_percent||0),discountAmount=Math.round(originalAmount*discountPercent/100);
  const total=originalAmount-discountAmount;
  const depositPercent=Number(arrivalRate.deposit_percent??rates.deposit_percent);
  return{
    total,
    deposit:Math.round(total*depositPercent/100),
    lateCheckout,
    lateAmount,
    originalAmount,discountPercent,discountAmount,stayDiscountId:discount?.id||null,
    blockedUntil:lateCheckout?isoAddDays(b,1):null
  };
}
function conflicts(unit,a,b,id,manualLate){
  const requestedEnd=(manualLate===undefined?isWeekendOneNight(a,b):manualLate)?isoAddDays(b,1):b;
  return bookings.some(x=>{
    if(x.id===id||x.unit_id!==unit||!active(x))return false;
    const occupiedUntil=x.blocked_until||x.checkout;
    return a<occupiedUntil&&requestedEnd>x.checkin;
  })||blocks.some(x=>x.unit_id===unit&&a<x.checkout&&requestedEnd>x.checkin);
}
async function saveEdit(){
  if(isExpiredBooking(current))return alert('Esta reserva está vencida y es solo de consulta.');
  const a=$('eIn').value,b=$('eOut').value,g=+$('eGuests').value,u=$('eUnit').value;
  if(!a||!b||b<=a)return alert('Revisá las fechas.');
  const isManual=(current.booking_channel||'web')!=='web';
  const requestedLate=isManual?!!$('eManualLate').checked:!!$('eWebLate').checked;
  const q=isManual?null:calc(a,b,g,requestedLate);
  const finalLate=isManual?requestedLate:q.lateCheckout;
  if(conflicts(u,a,b,current.id,finalLate))return alert('Hay una superposición con otra reserva o bloqueo.');
  const sameWebQuote=!isManual&&a===current.checkin&&b===current.checkout&&g===Number(current.guests)&&finalLate===Boolean(current.late_checkout);
  const manualPrice=isManual?Number($('eManualTotal').value):sameWebQuote?current.total_amount:q.total;
  if(isManual&&(!$('eManualTotal').value||!Number.isInteger(manualPrice)||manualPrice<0||manualPrice>2147483647))return alert('Revisá el valor total acordado.');
  const detail=`${current.checkin}→${current.checkout} / ${current.unit_id} → ${a}→${b} / ${u}`;
  await patchBooking({
    checkin:a,
    checkout:b,
    guests:g,
    unit_id:u,
    total_amount:manualPrice,
    deposit_amount:isManual?Math.min(current.deposit_amount,manualPrice):sameWebQuote?current.deposit_amount:q.deposit,
    late_checkout:finalLate,
    blocked_until:finalLate?isoAddDays(b,1):null,
    ...(!isManual&&!sameWebQuote?{late_checkout_amount:q.lateAmount,original_amount:q.originalAmount,discount_percent:q.discountPercent,discount_amount:q.discountAmount,stay_discount_id:q.stayDiscountId}:{})
  },'Reserva modificada',detail)
}
$('closeModal').onclick=()=>{if(!adminProofBusy)$('bookingModal').classList.remove('open')};
$('bookingModal').onclick=e=>{if(!adminProofBusy&&e.target===$('bookingModal'))$('bookingModal').classList.remove('open')};

function calendarStateFor(unit,iso){
  // Las reservas finalizadas solo se incorporan a la vista histórica del
  // calendario. active() sigue sin incluirlas para disponibilidad y conflictos.
  const historical=iso<=localDate();
  const findFor=matches=>{
    const activeBooking=bookings.find(x=>x.unit_id===unit&&active(x)&&matches(x));
    const completed=historical&&bookings.find(x=>x.unit_id===unit&&x.status==='completed'&&matches(x));
    const confirmed=historical&&bookings.find(x=>x.unit_id===unit&&x.status==='confirmed'&&matches(x));
    return confirmed||completed||activeBooking;
  };
  const b=findFor(x=>iso>=x.checkin&&iso<x.checkout);
  const late=findFor(x=>x.late_checkout===true&&iso===x.checkout);
  const bl=blocks.find(x=>x.unit_id===unit&&iso>=x.checkin&&iso<x.checkout);

  // Las reservas propias tienen prioridad visual sobre bloqueos importados.
  // Un bloqueo de Airbnb puede reflejar la misma estadía bloqueada manualmente
  // en esa plataforma; no debe ocultar la reserva registrada en Om Shanti.
  if(b){
    return{
      cls:b.status==='completed'?'completed':b.status==='confirmed'?'confirmed':'pending',
      note:b.guest_name
    };
  }
  if(late){
    return{
      cls:late.status==='completed'?'completed':late.status==='confirmed'?'confirmed':'pending',
      note:'Late checkout'
    };
  }
  if(bl){
    return{
      cls:'blocked',
      note:bl.source==='airbnb'?'Airbnb':(bl.reason||'Bloqueado')
    };
  }
  return{cls:'free',note:'Libre'};
}

// Tarifa base de una noche para 2 huéspedes; usa las mismas reglas que calc() y el motor.
function calendarNightBaseRate(iso){
  const r=rateForDate(iso);
  if(!r) return null;
  const day=new Date(iso+'T12:00:00').getDay();
  const value=[0,5,6].includes(day) ? Number(r.weekend_package)/2 : Number(r.weekday_rate);
  return Number.isFinite(value) && value>=0 ? value : null;
}
function calendarPriceLabel(iso){
  const rate=calendarNightBaseRate(iso);
  return rate===null?'':ARS(rate);
}
function dualCalendarSlot(unit,iso){
  const s=calendarStateFor(unit,iso);
  const code=unit==='rustic'?'R':'Z';
  const name=unit==='rustic'?'Rustic':'Zen';
  const compact=s.note==='Late checkout'?'Late':s.note;
  const price=calendarPriceLabel(iso);
  return `<div class="dual-slot ${unit} ${s.cls}" title="${name}: ${safeHtml(s.note)}${s.cls==='completed'?' · Finalizada':''}${price?' · Tarifa base por noche: '+price:''}">
    <span class="dual-code">${code}</span>
    <span class="dual-text">${safeHtml(compact)}</span>
    ${price?`<span class="calendar-night-price dual-price" aria-label="Tarifa base de ${name}: ${price}">${price}</span>`:''}
  </div>`;
}

function renderCalendar(){
  const unit=$('calUnit').value,
        y=calDate.getFullYear(),
        m=calDate.getMonth(),
        first=new Date(y,m,1),
        last=new Date(y,m+1,0);

  $('calTitle').textContent=new Intl.DateTimeFormat('es-AR',{month:'long',year:'numeric'}).format(first);

  const calendar=$('calendar');
  calendar.classList.toggle('calendar-both',unit==='both');

  let html=['Lu','Ma','Mi','Ju','Vi','Sá','Do']
    .map(x=>`<div class="day head">${x}</div>`)
    .join('');

  for(let i=0;i<(first.getDay()+6)%7;i++)html+='<div></div>';

  for(let d=1;d<=last.getDate();d++){
    const dt=new Date(y,m,d,12),
          iso=dt.toISOString().slice(0,10);

    if(unit==='both'){
      html+=`<div class="day day-both">
        <strong>${d}</strong>
        <div class="dual-slots">
          ${dualCalendarSlot('rustic',iso)}
          ${dualCalendarSlot('zen',iso)}
        </div>
      </div>`;
      continue;
    }

    const s=calendarStateFor(unit,iso);
    const cls=s.cls==='free'?'':s.cls;
    const note=s.cls==='free'?'':s.note;

    const price=calendarPriceLabel(iso);
    html+=`<div class="day ${cls}" title="${safeHtml(note)}${s.cls==='completed'?' · Finalizada':''}${price?' · Tarifa base por noche: '+price:''}">
      <strong>${d}</strong>
      <div class="day-note small">${safeHtml(note)}</div>
      ${price?`<div class="calendar-night-price" aria-label="Tarifa base por noche: ${price}">${price}</div>`:''}
    </div>`;
  }

  calendar.innerHTML=html;
}
$('calUnit').onchange=renderCalendar;$('prevMonth').onclick=()=>{calDate=new Date(calDate.getFullYear(),calDate.getMonth()-1,1);renderCalendar()};$('nextMonth').onclick=()=>{calDate=new Date(calDate.getFullYear(),calDate.getMonth()+1,1);renderCalendar()};$('todayBtn').onclick=()=>{calDate=new Date();renderCalendar()};

function renderBlocks(){
  $('blockList').innerHTML=blocks.length?blocks.map(b=>{
    const imported=b.source==='airbnb';
    const sourceLabel=imported?'Airbnb':'Manual';
    return `<div class="detail" style="margin-bottom:8px"><span>${sourceLabel} · ${b.unit_id==='rustic'?'Rustic':'Zen'}</span><strong>${fmt(b.checkin)} → ${fmt(b.checkout)}</strong><div class="small">${safeHtml(b.reason||'')}</div>${imported?'':`<button class="btn secondary" onclick="openManualBooking('${b.id}')" style="margin:8px 6px 0 0">Convertir en reserva</button>`}${imported?'':'<button class="btn danger" onclick="deleteBlock(\''+b.id+'\')" style="margin-top:8px">Liberar</button>'}</div>`;
  }).join(''):'<p class="muted">Sin bloqueos activos.</p>'
}
window.deleteBlock=async id=>{await rest(`blocks?id=eq.${id}`,{method:'DELETE'});await loadAll()};
$('addBlock').onclick=async()=>{const u=$('blockUnit').value,a=$('blockIn').value,b=$('blockOut').value,r=$('blockReason').value.trim();$('blockMsg').innerHTML='';if(!a||!b||b<=a)return $('blockMsg').innerHTML='<div class="notice error">Revisá las fechas.</div>';if(conflicts(u,a,b,null))return $('blockMsg').innerHTML='<div class="notice error">Ese período ya está ocupado o bloqueado.</div>';await rest('blocks',{method:'POST',body:JSON.stringify({unit_id:u,checkin:a,checkout:b,reason:r||null})});$('blockMsg').innerHTML='<div class="notice ok">Bloqueo creado.</div>';await loadAll()};

async function syncAirbnb(unitId){
  const label=unitId==='rustic'?'Rustic':'Zen';
  const btn=$(unitId==='rustic'?'syncAirbnbRustic':'syncAirbnbZen'), msg=$('airbnbSyncMsg');
  if(!btn||!msg) return;
  btn.disabled=true; const original=btn.textContent; btn.textContent='Sincronizando…'; msg.textContent=`Consultando Airbnb · ${label}…`;
  try{
    if(!token) throw new Error('Tu sesión venció. Volvé a iniciar sesión.');
    const r=await fetch(`${SUPABASE_URL}/functions/v1/sync-airbnb-calendar`,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`,'apikey':SUPABASE_KEY},
      body:JSON.stringify({unit_id:unitId})
    });
    const text=await r.text(); let data={}; try{data=JSON.parse(text)}catch{}
    if(!r.ok) throw new Error(data?.error||text||'No se pudo sincronizar Airbnb');
    msg.textContent=`Airbnb sincronizado: ${data.imported} bloqueo${data.imported===1?'':'s'} importado${data.imported===1?'':'s'} para ${label}.`;
    msg.style.color='#50623d';
    await loadAll(); renderCalendar(); renderBlocks();
  }catch(e){
    msg.textContent=e?.message||String(e);
    msg.style.color='#a33';
  }finally{btn.disabled=false;btn.textContent=original}
}
async function syncAirbnbRustic(){return syncAirbnb('rustic')}
async function syncAirbnbZen(){return syncAirbnb('zen')}
if($('syncAirbnbRustic')) $('syncAirbnbRustic').onclick=syncAirbnbRustic;
if($('syncAirbnbZen')) $('syncAirbnbZen').onclick=syncAirbnbZen;


function renderRates(){
  if(!rates)return;
  $('rWeek').value=rates.weekday_rate;
  $('rWeekend').value=rates.weekend_package;
  $('rExtra').value=rates.extra_guest_rate;
  $('rLateWeek').value=rates.late_checkout_weekday;
  $('rLateWeekend').value=rates.late_checkout_weekend;
  if($('rDeposit'))$('rDeposit').value=rates.deposit_percent;
  renderRatePeriods();
}

function renderRatePeriods(){
  const list=$('ratePeriodList');
  if(!list)return;
  const rows=(ratePeriods||[]).filter(p=>p.active!==false).sort((a,b)=>a.start_date.localeCompare(b.start_date));
  if(!rows.length){
    list.innerHTML='<div class="rate-period-empty">Todavía no hay tarifas temporales creadas.</div>';
    return;
  }
  list.innerHTML=rows.map(p=>`
    <div class="rate-period-item">
      <div><span class="small">Período</span><strong>${p.label||'Sin nombre'}</strong></div>
      <div class="rate-period-dates">${fmt(p.start_date)} → ${fmt(p.end_date)}</div>
      <div class="rate-period-values">
        Lun-Jue ${ARS(p.weekday_rate)} · Finde ${ARS(p.weekend_package)}<br>
        Adicional ${ARS(p.extra_guest_rate)} · Late finde ${ARS(p.late_checkout_weekend)} · Seña ${p.deposit_percent}% · Mín. ${Number(p.minimum_nights||1)} noche${Number(p.minimum_nights||1)!==1?'s':''}
      </div>
      <div class="rate-period-actions">
        <button class="btn secondary" type="button" onclick="editRatePeriod(${Number(p.id)})">Editar</button>
        <button class="btn danger" type="button" onclick="deleteRatePeriod(${Number(p.id)})">Eliminar</button>
      </div>
    </div>`).join('');
}

function resetRatePeriodForm(){
  editingRatePeriodId=null;
  ['rpLabel','rpStart','rpEnd','rpWeek','rpWeekend','rpExtra','rpLateWeek','rpLateWeekend'].forEach(id=>{if($(id))$(id).value=''});
  if($('rpDeposit'))$('rpDeposit').value=rates?.deposit_percent??50;
  if($('rpMinNights'))$('rpMinNights').value=1;
  if($('saveRatePeriod'))$('saveRatePeriod').textContent='Guardar período';
  if($('ratePeriodMsg'))$('ratePeriodMsg').textContent='';
}

function showRatePeriodForm(){
  resetRatePeriodForm();
  const r=rates||{};
  $('rpWeek').value=r.weekday_rate??'';
  $('rpWeekend').value=r.weekend_package??'';
  $('rpExtra').value=r.extra_guest_rate??'';
  $('rpLateWeek').value=r.late_checkout_weekday??'';
  $('rpLateWeekend').value=r.late_checkout_weekend??'';
  $('rpDeposit').value=r.deposit_percent??50;
  $('rpMinNights').value=1;
  $('ratePeriodForm').classList.remove('hidden');
}

function periodValuesFromForm(){
  return{
    label:$('rpLabel').value.trim()||null,
    start_date:$('rpStart').value,
    end_date:$('rpEnd').value,
    weekday_rate:+$('rpWeek').value,
    weekend_package:+$('rpWeekend').value,
    extra_guest_rate:+$('rpExtra').value,
    late_checkout_weekday:+$('rpLateWeek').value,
    late_checkout_weekend:+$('rpLateWeekend').value,
    deposit_percent:+$('rpDeposit').value,
    minimum_nights:+$('rpMinNights').value,
    active:true
  };
}

function validatePeriodValues(v){
  if(!v.start_date||!v.end_date||v.end_date<v.start_date)return 'Revisá las fechas del período.';
  const nums=[v.weekday_rate,v.weekend_package,v.extra_guest_rate,v.late_checkout_weekday,v.late_checkout_weekend];
  if(nums.some(n=>!Number.isFinite(n)||n<0))return 'Revisá los importes: deben ser números iguales o mayores a 0.';
  if(!Number.isFinite(v.deposit_percent)||v.deposit_percent<0||v.deposit_percent>100)return 'La seña debe ser un porcentaje entre 0 y 100.';
  if(!Number.isInteger(v.minimum_nights)||v.minimum_nights<1||v.minimum_nights>30)return 'La estadía mínima debe ser un número entre 1 y 30 noches.';
  const overlap=(ratePeriods||[]).find(p=>p.active!==false&&Number(p.id)!==Number(editingRatePeriodId)&&v.start_date<=p.end_date&&v.end_date>=p.start_date);
  if(overlap)return `Ese período se superpone con "${overlap.label||'otro período'}" (${fmt(overlap.start_date)} → ${fmt(overlap.end_date)}).`;
  return null;
}

$('saveRates').onclick=async()=>{
  const values={
    weekday_rate:+$('rWeek').value,
    weekend_package:+$('rWeekend').value,
    extra_guest_rate:+$('rExtra').value,
    late_checkout_weekday:+$('rLateWeek').value,
    late_checkout_weekend:+$('rLateWeekend').value,
    deposit_percent:+$('rDeposit').value
  };
  const amounts=[values.weekday_rate,values.weekend_package,values.extra_guest_rate,values.late_checkout_weekday,values.late_checkout_weekend];
  if(amounts.some(v=>!Number.isFinite(v)||v<0)||!Number.isFinite(values.deposit_percent)||values.deposit_percent<0||values.deposit_percent>100){
    alert('Revisá las tarifas y el porcentaje de seña.');
    return;
  }
  $('saveRates').disabled=true;
  $('rateMsg').textContent=' Guardando…';
  try{
    await rest('rates?id=eq.1',{method:'PATCH',body:JSON.stringify(values)});
    await loadAll();
    $('rateMsg').textContent=' Guardado ✓';
    setTimeout(()=>$('rateMsg').textContent='',1800);
  }catch(e){
    $('rateMsg').textContent=' Error al guardar';
    alert('No pudimos guardar la tarifa general: '+e.message);
  }finally{
    $('saveRates').disabled=false;
  }
};

if($('newRatePeriod'))$('newRatePeriod').onclick=showRatePeriodForm;
if($('cancelRatePeriod'))$('cancelRatePeriod').onclick=()=>{$('ratePeriodForm').classList.add('hidden');resetRatePeriodForm()};

window.editRatePeriod=id=>{
  const p=(ratePeriods||[]).find(x=>Number(x.id)===Number(id));
  if(!p)return;
  editingRatePeriodId=Number(id);
  $('rpLabel').value=p.label||'';
  $('rpStart').value=p.start_date;
  $('rpEnd').value=p.end_date;
  $('rpWeek').value=p.weekday_rate;
  $('rpWeekend').value=p.weekend_package;
  $('rpExtra').value=p.extra_guest_rate;
  $('rpLateWeek').value=p.late_checkout_weekday;
  $('rpLateWeekend').value=p.late_checkout_weekend;
  $('rpDeposit').value=p.deposit_percent;
  $('rpMinNights').value=Number(p.minimum_nights||1);
  $('saveRatePeriod').textContent='Guardar cambios';
  $('ratePeriodMsg').textContent='';
  $('ratePeriodForm').classList.remove('hidden');
  $('ratePeriodForm').scrollIntoView({behavior:'smooth',block:'nearest'});
};

window.deleteRatePeriod=async id=>{
  const p=(ratePeriods||[]).find(x=>Number(x.id)===Number(id));
  if(!p)return;
  if(!confirm(`¿Eliminar la tarifa temporal "${p.label||'Sin nombre'}"?`))return;
  try{
    await rest(`rate_periods?id=eq.${Number(id)}`,{method:'DELETE'});
    await loadAll();
  }catch(e){
    alert('No pudimos eliminar el período: '+e.message);
  }
};

if($('saveRatePeriod'))$('saveRatePeriod').onclick=async()=>{
  const values=periodValuesFromForm();
  const error=validatePeriodValues(values);
  if(error){$('ratePeriodMsg').textContent=error;return;}
  $('saveRatePeriod').disabled=true;
  $('ratePeriodMsg').textContent=editingRatePeriodId?' Guardando cambios…':' Creando período…';
  try{
    if(editingRatePeriodId){
      await rest(`rate_periods?id=eq.${editingRatePeriodId}`,{method:'PATCH',body:JSON.stringify({...values,updated_at:new Date().toISOString()})});
    }else{
      await rest('rate_periods',{method:'POST',body:JSON.stringify(values)});
    }
    await loadAll();
    $('ratePeriodForm').classList.add('hidden');
    resetRatePeriodForm();
  }catch(e){
    $('ratePeriodMsg').textContent=' Error';
    alert('No pudimos guardar el período: '+e.message);
  }finally{
    $('saveRatePeriod').disabled=false;
  }
};

document.querySelectorAll('.sidebtn').forEach(b=>b.onclick=()=>{adminBack.sectionChanged(b.dataset.section);document.querySelectorAll('.sidebtn').forEach(x=>x.classList.remove('active'));b.classList.add('active');document.querySelectorAll('.section').forEach(x=>x.classList.remove('active'));$(b.dataset.section).classList.add('active');if(b.dataset.section==='resenas')void loadGuestReviews()});

document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&token)loadAll({silent:true});});
window.addEventListener('focus',()=>{if(token)loadAll({silent:true});});
window.addEventListener('beforeunload',stopAutoRefresh);

(async()=>{if(await tryRestore()){await showApp();await loadAll();startAutoRefresh();}})();

// DESCUENTOS POR ESTADÍA
function resetStayDiscountForm(){editingStayDiscountId=null;['sdLabel','sdStart','sdEnd'].forEach(id=>$(id).value='');$('sdNights').value=5;$('sdPercent').value=10;$('sdActive').checked=true;$('sdMsg').textContent='';}
function renderStayDiscounts(){const list=$('sdList');if(!list)return;const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));list.innerHTML=(stayDiscounts||[]).length?stayDiscounts.map(d=>`<div class="rate-period-item"><strong>${esc(d.label)}</strong><div>${Number(d.minimum_nights)} noches o más · ${Number(d.discount_percent)}% OFF</div><div>${esc(d.start_date)} → ${esc(d.end_date)} · ${d.active?'Activa':'Pausada'}</div><div class="rate-period-actions"><button class="btn secondary" onclick="editStayDiscount(${Number(d.id)})">Editar</button> <button class="btn danger" onclick="deleteStayDiscount(${Number(d.id)})">Eliminar</button></div></div>`).join(''):'<div class="rate-period-empty">Todavía no hay descuentos cargados.</div>';}
window.editStayDiscount=id=>{const d=stayDiscounts.find(x=>Number(x.id)===id);if(!d)return;editingStayDiscountId=id;$('sdLabel').value=d.label;$('sdNights').value=d.minimum_nights;$('sdPercent').value=d.discount_percent;$('sdStart').value=d.start_date;$('sdEnd').value=d.end_date;$('sdActive').checked=d.active;};
window.deleteStayDiscount=async id=>{if(!confirm('¿Eliminar esta promoción? Las reservas existentes conservarán su precio.'))return;try{await rest('stay_discounts?id=eq.'+id,{method:'DELETE'});await loadAll();}catch(e){alert('No se pudo eliminar: '+e.message)}};
$('sdCancel').onclick=resetStayDiscountForm;
$('sdSave').onclick=async()=>{const d={label:$('sdLabel').value.trim(),minimum_nights:Number($('sdNights').value),discount_percent:Number($('sdPercent').value),start_date:$('sdStart').value,end_date:$('sdEnd').value,active:$('sdActive').checked};if(!d.label||!Number.isInteger(d.minimum_nights)||d.minimum_nights<1||d.minimum_nights>365||!Number.isFinite(d.discount_percent)||d.discount_percent<=0||d.discount_percent>=100||!d.start_date||!d.end_date||d.end_date<d.start_date){$('sdMsg').textContent='Revisá los datos y fechas.';return;}const btn=$('sdSave');btn.disabled=true;try{await rest(editingStayDiscountId?'stay_discounts?id=eq.'+editingStayDiscountId:'stay_discounts',{method:editingStayDiscountId?'PATCH':'POST',body:JSON.stringify(d)});resetStayDiscountForm();await loadAll();}catch(e){$('sdMsg').textContent='Error: '+e.message;}finally{btn.disabled=false;}};

async function loadGuestReviews(){
 const list=$('guestReviewList');if(!list||!token)return;
 const request=++attentionReviewRequest, reviewSnapshotStarted=Date.now();
 attentionReviewCheckedAt=0;
 try{
 const rows=await rest('guest_reviews?select=*&order=received_at.desc');
 const suggestions=await rest('guest_review_suggestions?select=review_id,suggestion');
 if(request!==attentionReviewRequest)return;
 const privateByReview=new Map(suggestions.map(s=>[s.review_id,s.suggestion]));
 const pendingReviews=rows.filter(r=>r.publication_consent===true&&!r.approved);
 const pending=pendingReviews.length;
 attentionReviewKeys=pendingReviews.map(r=>'guest_reviews:'+r.id);
 attentionReviewCount=pending;attentionReviewCheckedAt=reviewSnapshotStarted;renderAttentionBell();
 $('guestReviewNav').textContent='Reseñas'+(pending?' ('+pending+')':'');
 $('guestReviewStats').textContent=rows.length+' recibidas · '+rows.filter(r=>r.approved).length+' aprobadas · '+pending+' pendientes · '+rows.filter(r=>r.publication_consent!==true).length+' sin autorización';
 list.replaceChildren();
 const places=new Map();let known=0;
 for(const r of rows){if(!r.locality)continue;known++;let key=r.locality.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');if(['caba','capital federal','ciudad autonoma de buenos aires','ciudad de buenos aires'].includes(key))key='caba';const item=places.get(key)||{name:key==='caba'?'CABA':r.locality,count:0};item.count++;places.set(key,item);}
 const geo=document.createElement('div');geo.className='rate-period-item';const heading=document.createElement('strong');heading.textContent='Procedencia de huéspedes · '+known+' de '+rows.length+' reseñas con localidad';geo.append(heading);for(const item of [...places.values()].sort((a,b)=>b.count-a.count)){const line=document.createElement('div');line.textContent=item.name+' · '+item.count+' ('+Math.round(item.count/known*100)+'%)';geo.append(line);}list.append(geo);
 for(const r of rows){
 const card=document.createElement('div');card.className='rate-period-item';
 const title=document.createElement('strong');title.textContent=r.guest_name+(r.locality?' · '+r.locality:'')+' · '+'★'.repeat(r.rating);
 const date=document.createElement('div');date.textContent='Recibida: '+r.received_at.slice(0,10);
 const comment=document.createElement('p');comment.textContent=r.comment;comment.style.whiteSpace='pre-wrap';
 const status=document.createElement('div');status.textContent=r.approved?'Aprobada':r.publication_consent===true?'Pendiente de aprobación':'Sin autorización de publicación';
 card.append(title,date,comment,status);
 if(r.publication_consent===true&&!r.approved&&attentionIsUnread('guest_reviews:'+r.id)){
   const readBtn=document.createElement('button');readBtn.type='button';readBtn.className='btn ghost';readBtn.textContent='Marcar como leída';
   readBtn.onclick=async()=>{readBtn.disabled=true;const ok=await markAttentionRead(['guest_reviews:'+r.id]);if(ok)readBtn.remove();else{readBtn.disabled=false;alert('No se pudo guardar la lectura. Volvé a intentarlo.')}};
   card.append(readBtn);
 }
 if(privateByReview.has(r.id)){const privateBox=document.createElement('div');privateBox.style.cssText='border-top:1px solid currentColor;margin-top:12px;padding-top:12px';const privateTitle=document.createElement('strong');privateTitle.textContent='🔒 Sugerencia privada · no se publica';const privateText=document.createElement('p');privateText.textContent=privateByReview.get(r.id);privateText.style.whiteSpace='pre-wrap';privateBox.append(privateTitle,privateText);card.append(privateBox);}
 if(r.publication_consent===true){const btn=document.createElement('button');btn.className='btn '+(r.approved?'secondary':'primary');btn.textContent=r.approved?'Retirar publicación':'Aprobar y publicar';btn.onclick=async()=>{btn.disabled=true;try{const changed=await rest('guest_reviews?id=eq.'+encodeURIComponent(r.id),{method:'PATCH',body:JSON.stringify({approved:!r.approved})});if(!changed?.length)throw new Error('No se actualizó la reseña');await loadGuestReviews();}catch(e){alert(e.message);btn.disabled=false;}};card.append(btn);}
 list.append(card);
 }
 }catch(e){if(request!==attentionReviewRequest)return;attentionReviewCount=null;attentionReviewKeys=null;attentionReviewCheckedAt=0;renderAttentionBell();list.textContent='No se pudieron cargar las reseñas: '+e.message;}
}

// Registro comercial v6.2 — acceso exclusivo de administradores.
const CHANNELS={"web":"Motor web","whatsapp":"WhatsApp","messenger":"Messenger","instagram":"Instagram","phone":"Teléfono","airbnb":"Airbnb","other":"Otro"};
const SOURCES={"unknown":"Desconocido","website":"Sitio web · origen publicitario sin confirmar","meta_messages":"Meta · anuncios de mensajes","meta_web":"Meta · anuncios web","google":"Google","organic_social":"Redes orgánicas","referral":"Recomendación","repeat":"Huésped recurrente","airbnb":"Airbnb","other":"Otro"};
const METHODS={"transfer":"Transferencia","cash":"Efectivo","card":"Tarjeta / pasarela","airbnb":"Airbnb","other":"Otro"};
const KINDS={"deposit":"Seña / pago inicial","balance":"Saldo","other":"Otro cobro","refund":"Devolución"};
function safeHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function localDate(value=new Date()){const a=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value);const p=Object.fromEntries(a.map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`}
function channelName(v){return CHANNELS[v||'web']||'Otro'}
function sourceName(v){return SOURCES[v||'unknown']||'Desconocido'}
function optMarkup(map,selected){return Object.entries(map).map(([k,v])=>`<option value="${k}" ${selected===k?'selected':''}>${safeHtml(v)}</option>`).join('')}
function isMoney(v,allowZero=false){return Number.isInteger(v)&&v>=(allowZero?0:1)&&v<=2147483647}
function paymentNet(rows){return rows.reduce((n,p)=>n+(p.kind==='refund'?-1:1)*Number(p.amount),0)}
function bookingPayments(id){return payments.filter(p=>p.booking_id===id)}
const DISPOSITIONS={pending:'Por definir',retained:'Retenida',refunded:'Devuelta (total o parcial)',credit:'Reprogramada / crédito'};
function canCancelBooking(b){return b.status==='confirmed'||(b.status==='completed'&&(b.booking_channel||'web')!=='web')}
function cancellationDate(b){if(b.cancelled_on)return b.cancelled_on;const dates=history.filter(h=>h.booking_id===b.id&&h.event==='Reserva cancelada').map(h=>h.created_at).sort();return dates.length?localDate(new Date(dates[0])):null}
function retentionAmount(b){if(b.status!=='cancelled'||paymentsError)return null;const rows=bookingPayments(b.id);if(!rows.length)return null;if(b.deposit_disposition==='retained')return Math.max(0,paymentNet(rows));if(b.deposit_disposition==='refunded'&&rows.some(p=>p.kind==='refund'))return Math.max(0,paymentNet(rows));if(b.deposit_disposition==='credit')return 0;return null}
function retentionDisplay(b){const n=retentionAmount(b);return n===null?'Pendiente de verificar':ARS(n)}
function dispositionHint(value){return ({retained:'El importe neto efectivamente cobrado se reconoce como ingreso por cancelación. No se genera otro cobro.',refunded:'Registrá cada devolución real en los movimientos de dinero. Hasta registrarla, no se reconoce una retención.',credit:'El importe queda como crédito, no como ingreso por cancelación. El traslado a otra reserva es manual; evitá cargarlo como un nuevo cobro.',pending:'Las fechas se liberan, pero el tratamiento del dinero queda pendiente de definir.'})[value]||''}
function renderCancellationFields(b){const already=b.status==='cancelled';if(!already&&!canCancelBooking(b))return '';const today=localDate(),date=cancellationDate(b)||today,conf=confirmationDate(b);return `<div id="cancelDetails" class="rate-period-form ${already?'':'hidden'}" style="margin-top:12px"><h4>${already?'Tratamiento de la cancelación':'Cancelar y liberar fechas'}</h4><p class="small">Los pagos y comprobantes registrados se conservan. La cancelación retira la reserva del calendario.</p><div class="grid2"><div class="field"><label for="cancelDate">Fecha real de cancelación</label><input id="cancelDate" type="date" value="${date}" max="${today}" ${conf?`min="${conf}"`:''}></div><div class="field"><label for="cancelDisposition">Tratamiento de la seña</label><select id="cancelDisposition">${optMarkup(DISPOSITIONS,b.deposit_disposition||'pending')}</select></div></div><div class="field" style="margin-top:10px"><label for="cancelReason">Motivo (opcional)</label><textarea id="cancelReason" maxlength="1000">${safeHtml(b.cancellation_reason||'')}</textarea></div><p class="small" id="cancelDispositionHint">${dispositionHint(b.deposit_disposition||'pending')}</p><button class="btn ${already?'secondary':'danger'}" type="button" id="saveCancellation">${already?'Guardar tratamiento':'Confirmar cancelación'}</button></div>`}
function bindCancellationFields(b){if(!$('cancelDetails'))return;const already=b.status==='cancelled',button=$('saveCancellation');if($('cancelBtn'))$('cancelBtn').onclick=()=>{$('cancelDetails').classList.remove('hidden');$('cancelDetails').scrollIntoView({block:'nearest',behavior:'smooth'})};$('cancelDisposition').onchange=()=>{$('cancelDispositionHint').textContent=dispositionHint($('cancelDisposition').value)};button.onclick=async()=>{const date=$('cancelDate').value,disposition=$('cancelDisposition').value,reason=$('cancelReason').value.trim(),confirmed=confirmationDate(b);if(!date||date>localDate()||(confirmed&&date<confirmed)){alert('Revisá la fecha real de cancelación.');return}if(!Object.hasOwn(DISPOSITIONS,disposition)){alert('Indicá el tratamiento de la seña.');return}button.disabled=true;try{const fields={cancelled_on:date,deposit_disposition:disposition,cancellation_reason:reason||null};if(!already)fields.status='cancelled';await patchBooking(fields,already?'Tratamiento de cancelación actualizado':'Reserva cancelada',`Fecha: ${date} · Seña: ${DISPOSITIONS[disposition]}${reason?' · '+reason:''}`)}finally{button.disabled=false}}}
function confirmationDate(b){if(b.confirmed_on)return b.confirmed_on;const dates=history.filter(h=>h.booking_id===b.id&&h.event==='Reserva confirmada').map(h=>h.created_at).sort();return dates.length?localDate(new Date(dates[0])):null}
async function allAdminRows(path,opts={}){const out=[];for(let offset=0;;offset+=500){const batch=await rest(`${path}&limit=500&offset=${offset}`,opts);if(!Array.isArray(batch))throw Error('Respuesta inesperada del servidor');out.push(...batch);if(batch.length<500)return out}}
async function waitCommercialRefresh(){for(let i=0;i<50&&refreshInProgress;i++)await new Promise(r=>setTimeout(r,100));await loadAll()}
function proofButton(path,label='Comprobante'){return path?`<button type="button" class="btn secondary" data-commercial-proof="${safeHtml(path)}">${safeHtml(label)}</button>`:''}
async function uploadCommercialProof(id,file,draft){if(!file)return null;const types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};const ext=types[file.type];if(!ext||file.size>10*1024*1024||file.size===0)throw Error('Usá un JPG, PNG, WebP o PDF de hasta 10 MB.');const fileKey=`${file.name}:${file.size}:${file.lastModified}`;if(draft.path&&draft.fileKey===fileKey)return draft.path;const path=`${id}/payments/${crypto.randomUUID()}.${ext}`;const response=await fetch(`${SUPABASE_URL}/storage/v1/object/booking-proofs/${path}`,{method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${token}`,'Content-Type':file.type,'x-upsert':'false'},body:file});if(!response.ok){let msg='No se pudo subir el comprobante';try{const j=await response.json();msg=j.message||j.error||msg}catch(_){}if(response.status===401||isExpiredAuthMessage(msg))handleExpiredAdminSession();throw Error(msg)}draft.path=path;draft.fileKey=fileKey;return path}
async function saveAdminBookingProof(e,b){
 e.preventDefault();
 if(adminProofBusy||current?.id!==b.id)return;
 const msg=$('adminProofMsg'),file=$('adminProofFile').files[0];
 if(!file){msg.textContent='Seleccioná un comprobante.';return}
 const allowExpired=isExpiredBooking(b);
 if(allowExpired&&!confirm('La solicitud venció. ¿El comprobante corresponde al pago de esta reserva web original? Se verificarán las fechas nuevamente antes de bloquearlas.'))return;
 if(!adminProofDraft||adminProofDraft.bookingId!==b.id)adminProofDraft={bookingId:b.id,emailToken:crypto.randomUUID()};
 const draft=adminProofDraft;
 const controls=[...$('bookingModal').querySelectorAll('button,input,select,textarea')].map(el=>[el,el.disabled]);
 adminProofBusy=true;controls.forEach(([el])=>el.disabled=true);msg.textContent='Subiendo comprobante…';
 try{
   const path=await uploadCommercialProof(b.id,file,draft);
   const shouldNotify=await rest('rpc/om_attach_admin_booking_proof',{method:'POST',body:JSON.stringify({p_booking_id:b.id,p_proof_path:path,p_email_token:draft.emailToken,p_allow_expired:allowExpired})});
   adminProofDraft=null;
   msg.textContent='Comprobante guardado. Actualizando reserva…';
   let warning='';
   if(shouldNotify===true){try{await triggerBookingEmail(b.id,'booking_created',draft.emailToken)}catch(_){warning=' El comprobante se guardó, pero no se pudo enviar el aviso automático.'}}
   adminProofBusy=false;
   try{
     await waitCommercialRefresh();
     if(current?.id===b.id&&current.proof_path){renderModal();const key=bookingAttentionKey(current);if(key)void markAttentionRead([key]);if(warning)alert(warning.trim())}
     else alert('Comprobante guardado. Actualizá el panel para confirmar la reserva.'+warning);
   }catch(_){alert('Comprobante guardado. Actualizá el panel para confirmar la reserva.'+warning)}
 }catch(err){msg.textContent='No se pudo adjuntar: '+err.message+' · Revisá el estado antes de reintentar.'}
 finally{adminProofBusy=false;controls.forEach(([el,disabled])=>el.disabled=disabled)}
}
function openManualBooking(blockId=null,recoveryId=null){
 const block=blocks.find(x=>x.id===blockId&&x.source==='manual'),recovery=bookings.find(x=>x.id===recoveryId);
 if(blockId&&!block)return alert('El bloqueo manual no está disponible.');
 if(recoveryId&&!canRecoverWebBooking(recovery))return alert('La solicitud ya no está disponible para recuperación.');
 const form=$('manualBookingForm');form.reset();manualBlockId=blockId;manualDraft={id:recoveryId||crypto.randomUUID(),paymentId:crypto.randomUUID(),recover:!!recoveryId};
 const today=localDate();$('manualConfirmed').value=recovery?'':today;$('manualConfirmed').min=recovery?localDate(new Date(recovery.created_at)):'';$('manualConfirmed').max=today;
 $('manualPaidOn').value=recovery?'':today;$('manualPaidOn').max=today;
 $('manualChannel').innerHTML=optMarkup(Object.fromEntries(Object.entries(CHANNELS).filter(([k])=>k!=='web')),'whatsapp');
 $('manualSource').innerHTML=optMarkup(SOURCES,recovery?(recovery.commercial_source&&recovery.commercial_source!=='unknown'?recovery.commercial_source:'website'):'unknown');
 $('manualMethod').innerHTML=optMarkup(METHODS,'transfer');$('manualMsg').textContent='';
 $('manualTitle').textContent=recovery?'Recuperar solicitud web vencida':blockId?'Convertir bloqueo en reserva':'Nueva reserva manual';
 $('manualRecoveryNotice').classList.toggle('hidden',!recovery);$('manualRecoveryNotice').textContent=recovery?`Solicitud web original: ${ARS(recovery.total_amount)} · Seña solicitada: ${ARS(recovery.deposit_amount)}. Registrá el precio efectivamente acordado, la seña cobrada y las fechas reales. La cotización original se conservará en el historial.`:'';
 $('manualUnit').disabled=!!(block||recovery);$('manualCheckin').readOnly=!!(block||recovery);$('manualCheckout').readOnly=!!recovery;
 if(recovery){$('manualUnit').value=recovery.unit_id;$('manualCheckin').value=recovery.checkin;$('manualCheckout').value=recovery.checkout;$('manualGuest').value=recovery.guest_name||'';$('manualPhone').value=recovery.guest_phone||'';$('manualEmail').value=recovery.guest_email||'';$('manualGuests').value=String(recovery.guests||2);$('manualPet').checked=!!recovery.pet;$('manualLate').checked=!!recovery.late_checkout;$('manualNotes').value=recovery.notes||'';$('manualTotal').value='';$('manualPaid').value='0';$('bookingModal').classList.remove('open')}
 else if(block){$('manualUnit').value=block.unit_id;$('manualCheckin').value=block.checkin;$('manualCheckout').value=block.checkout;$('manualNotes').value=block.reason||'';}
 else{$('manualCheckin').value=today;$('manualCheckout').value=isoAddDays(today,1)}
 $('manualCheckout').min=isoAddDays($('manualCheckin').value,1);$('manualStatus').disabled=!!block;$('manualStatus').value='confirmed';$('manualBookingModal').classList.add('open');adminBack.arm();
}
async function saveManualBooking(e){e.preventDefault();const btn=$('saveManualBooking'),msg=$('manualMsg');if(btn.disabled)return;const val=id=>$(id).value;const total=Number(val('manualTotal')),paid=Number(val('manualPaid')),file=$('manualProof').files[0];if(!isMoney(total,true)||!isMoney(paid,true)||paid>total||!val('manualGuest').trim()||!val('manualCheckin')||val('manualCheckout')<=val('manualCheckin')){msg.textContent='Revisá los datos, las fechas y los importes.';return}if((paid>0&&(!val('manualPaidOn')||val('manualPaidOn')>localDate()))||(file&&paid===0)){msg.textContent='Indicá el importe acreditado y su fecha real.';return}if(!manualDraft)return;btn.disabled=true;msg.textContent='Guardando…';try{const path=await uploadCommercialProof(manualDraft.id,file,manualDraft);const payload={p_id:manualDraft.id,p_unit_id:val('manualUnit'),p_guest_name:val('manualGuest').trim(),p_guest_email:val('manualEmail'),p_guest_phone:val('manualPhone'),p_checkin:val('manualCheckin'),p_checkout:val('manualCheckout'),p_guests:Number(val('manualGuests')),p_pet:$('manualPet').checked,p_notes:val('manualNotes'),p_total:total,p_deposit:paid,p_confirmed_on:val('manualConfirmed'),p_channel:val('manualChannel'),p_source:val('manualSource'),p_late_checkout:$('manualLate').checked,p_block_id:manualBlockId,p_payment_id:manualDraft.paymentId,p_paid_on:paid>0?val('manualPaidOn'):null,p_paid_amount:paid,p_payment_method:val('manualMethod'),p_proof_path:path};payload.p_keep_confirmed=val('manualStatus')==='confirmed';await rest(manualDraft.recover?'rpc/om_recover_expired_web_booking':'rpc/om_create_manual_booking_v2',{method:'POST',body:JSON.stringify(payload)});$('manualBookingModal').classList.remove('open');manualDraft=null;try{await waitCommercialRefresh();document.querySelector('[data-section="reservas"]').click();$('statusFilter').value='all';renderRows();if(bookings.some(b=>b.id===payload.p_id))window.openBooking(payload.p_id);else alert('Reserva guardada. Actualizá el panel para verla.')}catch(_){alert('Reserva guardada. Actualizá el panel para verla.')}}catch(err){msg.textContent=err.message+' · Si el archivo se subió, se conserva para reintentar.'}finally{btn.disabled=false}}
function renderBookingCommercial(b){const rows=bookingPayments(b.id),net=paymentNet(rows),confirmation=confirmationDate(b),isManual=(b.booking_channel||'web')!=='web',editable=!['completed','cancelled','rejected'].includes(b.status)&&!isExpiredBooking(b),canPay=['confirmed','completed','cancelled'].includes(b.status),existingProof=b.proof_path&&!rows.some(p=>p.proof_path===b.proof_path),today=localDate();return `
<div class="detail-grid"><div class="detail"><span>Canal</span><strong>${safeHtml(channelName(b.booking_channel))}</strong><div class="small">Confirmación: ${confirmation?fmt(confirmation):'Sin fecha registrada'}</div></div><div class="field"><label>Origen comercial</label><select id="editCommercialSource">${optMarkup(SOURCES,b.commercial_source||'unknown')}</select><button class="btn secondary" id="saveCommercialSource" type="button" style="margin-top:6px">Guardar origen</button></div></div>

${b.status==='pending'&&b.proof_path?`<div class="notice"><strong>Validá el cobro antes de confirmar.</strong><div class="grid2" style="margin-top:10px"><div class="field"><label>Importe efectivamente acreditado (ARS)</label><input type="number" min="1" max="${Number(b.total_amount)}" step="1" id="confirmPaid" value="${Number(b.deposit_amount)}"></div><div class="field"><label>Fecha de acreditación</label><input type="date" id="confirmPaidOn" value="${today}" max="${today}"></div><div class="field"><label>Medio</label><select id="confirmMethod">${optMarkup(METHODS,'transfer')}</select></div></div></div>`:''}
<h4>Cobros registrados</h4>
${commercialClosingKind(b)==='closing_due'?'<div class="notice" style="margin-bottom:10px"><strong>Cierre pendiente:</strong> ya terminó el día siguiente al ingreso. Registrá el saldo cobrado o verificá si todavía resta cobrarlo.</div>':''}
${paymentsError?`<p class="notice error">${safeHtml(paymentsError)}</p>`:rows.length?`<div class="detail-grid"><div class="detail"><span>Neto cobrado</span><strong>${ARS(net)}</strong></div><div class="detail"><span>${b.status==='cancelled'?'Ingreso por cancelación':'Saldo según registro'}</span><strong>${b.status==='cancelled'?retentionDisplay(b):ARS(Number(b.total_amount)-net)}</strong></div></div><div class="history" style="margin-top:10px">${rows.map(p=>`<div class="history-item"><strong>${fmt(p.paid_on)} · ${safeHtml(KINDS[p.kind])} · ${p.kind==='refund'?'−':''}${ARS(p.amount)}</strong><span class="small">${safeHtml(METHODS[p.method])}</span> ${proofButton(p.proof_path)}</div>`).join('')}</div>`:'<p class="small">Sin cobros registrados. Si es una reserva histórica, verificá la acreditación antes de cargarla.</p>'}
${canPay&&!paymentsError?`<form id="addPaymentForm" class="rate-period-form"><h4>Registrar cobro o devolución</h4><div class="grid2"><div class="field"><label for="newPaidAmount">Importe (ARS)</label><input id="newPaidAmount" type="number" min="1" max="2147483647" step="1" value="${existingProof?Number(b.deposit_amount):''}" required></div><div class="field"><label for="newPaidOn">Fecha real de acreditación</label><input id="newPaidOn" type="date" value="${existingProof?'':today}" max="${today}" required></div><div class="field"><label>Concepto</label><select id="newPaidKind">${optMarkup(KINDS,b.status==='cancelled'&&b.deposit_disposition==='refunded'&&rows.length?'refund':rows.length?'balance':'deposit')}</select></div><div class="field"><label>Medio</label><select id="newPaidMethod">${optMarkup(METHODS,'transfer')}</select></div></div>${existingProof?'<label style="display:block;margin:12px 0"><input id="reusePaymentProof" type="checkbox" checked> Usar comprobante original de la reserva</label>':''}<div class="field"><label>Adjuntar otro comprobante (opcional)</label><input id="newPaidProof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"></div><div id="paymentMsg" role="status"></div><button id="savePayment" class="btn primary" type="submit" style="margin-top:12px">Registrar movimiento</button></form>`:''}`}
function bindBookingCommercial(b){if($('saveCommercialSource'))$('saveCommercialSource').onclick=async()=>{const btn=$('saveCommercialSource');btn.disabled=true;try{const saved=await rest(`bookings?id=eq.${b.id}`,{method:'PATCH',body:JSON.stringify({commercial_source:$('editCommercialSource').value})});if(!saved?.length)throw Error('No se pudo guardar el origen');await waitCommercialRefresh();alert('Origen actualizado.')}catch(e){alert(e.message)}finally{btn.disabled=false}};if($('addPaymentForm')){$('addPaymentForm').onsubmit=e=>saveBookingPayment(e,b);$('newPaidProof').onchange=()=>{if($('reusePaymentProof')&&$('newPaidProof').files.length)$('reusePaymentProof').checked=false}}}
async function saveBookingPayment(e,b){e.preventDefault();const btn=$('savePayment'),msg=$('paymentMsg');if(btn.disabled)return;const amount=Number($('newPaidAmount').value),date=$('newPaidOn').value,kind=$('newPaidKind').value,method=$('newPaidMethod').value;if(!isMoney(amount)||!date||date>localDate()){msg.textContent='Revisá el importe y la fecha de acreditación.';return}btn.disabled=true;msg.textContent='Guardando…';if(!modalPaymentDraft)modalPaymentDraft={id:crypto.randomUUID()};try{const file=$('newPaidProof').files[0],path=file?await uploadCommercialProof(b.id,file,modalPaymentDraft):$('reusePaymentProof')?.checked?b.proof_path:null;await rest('rpc/om_add_booking_payment',{method:'POST',body:JSON.stringify({p_id:modalPaymentDraft.id,p_booking_id:b.id,p_paid_on:date,p_amount:amount,p_kind:kind,p_method:method,p_proof_path:path})});modalPaymentDraft=null;try{await waitCommercialRefresh();if($('paymentMsg'))$('paymentMsg').textContent='Movimiento registrado.';}catch(_){alert('Movimiento guardado. Actualizá el panel.')}}catch(err){msg.textContent=err.message}finally{btn.disabled=false}}
async function confirmWebWithPayment(b){const btn=$('confirmBtn'),amount=Number($('confirmPaid').value),date=$('confirmPaidOn').value,method=$('confirmMethod').value;if(btn.disabled)return;if(!isMoney(amount)||amount>Number(b.total_amount)||!date||date>localDate())return alert('Revisá el importe y la fecha de acreditación.');btn.disabled=true;if(!webPaymentId)webPaymentId=crypto.randomUUID();try{await rest('rpc/om_confirm_web_booking',{method:'POST',body:JSON.stringify({p_booking_id:b.id,p_payment_id:webPaymentId,p_paid_on:date,p_amount:amount,p_method:method})});void sendConfirmedBookingAnalytics(b.id);let mailWarning='';try{await triggerBookingEmail(b.id,'booking_confirmed')}catch(e){mailWarning='Reserva y cobro confirmados; no se pudo enviar el correo automático.'}try{await waitCommercialRefresh();if(mailWarning)alert(mailWarning)}catch(_){alert('Reserva y cobro confirmados. Actualizá el panel. '+mailWarning)}}catch(e){alert('No se pudo confirmar: '+e.message)}finally{btn.disabled=false}}
function commercialReceivables(month){
 if(paymentsError)return null;
 return bookings.filter(b=>b.checkin?.startsWith(month)).map(b=>({booking:b,balance:commercialClosingBalance(b)})).filter(r=>r.balance!==null&&r.balance>0).sort((a,b)=>a.booking.checkin.localeCompare(b.booking.checkin));
}
function renderCommercialReceivables(rows){
 const el=$('commercialReceivables');
 if(!el)return;
 if(rows===null){el.innerHTML='<p class="small">No se pudo calcular el saldo: revisá la carga de cobros.</p>';return}
 if(!rows.length){el.innerHTML='<p class="small">No quedan saldos registrados por cobrar para los ingresos de este mes.</p>';return}
 const today=localDate();
 el.innerHTML=rows.map(({booking:b,balance})=>{
  const due=b.status==='completed'?'Finalizada · revisar cobro':b.checkin<today?'Check-in pasado · revisar cobro':b.checkin===today?'A cobrar hoy':'Próximo check-in';
  return `<div class="receivable-row"><div><strong>${safeHtml(b.guest_name)}</strong><div class="small">${fmt(b.checkin)} · ${b.unit_id==='rustic'?'Rustic':'Zen'} · ${due}</div></div><div class="receivable-amount"><strong>${ARS(balance)}</strong><button type="button" class="btn secondary" data-commercial-booking="${b.id}">Abrir</button></div></div>`;
 }).join('');
}
function renderCommercial(){
 if(!$('commercialMonth'))return;
 const month=$('commercialMonth').value||localDate().slice(0,7),filter=$('commercialSourceFilter').value||'all';
 const eligible=bookings.filter(b=>['confirmed','completed','cancelled'].includes(b.status)),cohort=eligible.filter(b=>confirmationDate(b)?.startsWith(month)),arr=cohort.filter(b=>b.status!=='cancelled'),shown=cohort.filter(b=>filter==='all'||(b.commercial_source||'unknown')===filter),mov=payments.filter(p=>p.paid_on.startsWith(month)),cancelled=bookings.filter(b=>b.status==='cancelled'&&cancellationDate(b)?.startsWith(month));
 const gross=arr.reduce((s,b)=>s+Number(b.total_amount),0),paid=paymentNet(mov),retained=cancelled.reduce((s,b)=>s+(retentionAmount(b)??0),0),unverified=cancelled.filter(b=>retentionAmount(b)===null).length;
 const receivables=commercialReceivables(month),remaining=receivables===null?null:receivables.reduce((s,r)=>s+r.balance,0);
 const meta=cohort.filter(b=>['meta_messages','meta_web'].includes(b.commercial_source)).reduce((s,b)=>s+(b.status==='cancelled'?(retentionAmount(b)??0):Number(b.total_amount)),0);
 $('commercialSummary').innerHTML=[['Reservas generadas',cohort.length],['Valor de reservas no canceladas',ARS(gross)],['Cobros netos registrados',paymentsError?'No disponible':ARS(paid)],['Saldo por cobrar del mes (ARS)',remaining===null?'No disponible':ARS(remaining)],['Ingresos por cancelación',paymentsError?'No disponible':ARS(retained)],['Valor de reservas atribuidas a Meta',paymentsError?'No disponible':ARS(meta)]].map(([l,v])=>`<div class="card stat"><span class="small">${l}</span><strong>${v}</strong></div>`).join('');
 const missing=eligible.filter(b=>!confirmationDate(b)).length,missingCancellation=bookings.filter(b=>b.status==='cancelled'&&!cancellationDate(b)).length;
 $('commercialNotice').textContent=[paymentsError,'El mes de generación depende de la confirmación; los cobros, de su acreditación; las retenciones, de la cancelación. No sumes cobros y retenciones: corresponden al mismo dinero. El valor de reservas atribuidas a Meta corresponde al mes de confirmación, ajustado por cancelaciones: incluye solo la retención verificada de las canceladas. No equivale al ROAS de Meta. Canal y origen son independientes.',missing?`${missing} reserva(s) sin fecha de confirmación quedan fuera de la cohorte.`:'',missingCancellation?`${missingCancellation} cancelación(es) sin fecha quedan fuera del listado mensual.`:'',unverified?`${unverified} cancelación(es) del mes con importe pendiente de verificar.`:''].filter(Boolean).join(' ');
 $('commercialBookings').innerHTML=shown.length?`<table class="table" style="min-width:680px"><thead><tr><th>Huésped</th><th>Confirmación</th><th>Canal / origen</th><th>Estadía</th><th>Estado</th><th>Total original</th><th>Valor ajustado</th><th></th></tr></thead><tbody>${shown.sort((a,b)=>confirmationDate(b).localeCompare(confirmationDate(a))).map(b=>`<tr><td>${safeHtml(b.guest_name)}</td><td>${fmt(confirmationDate(b))}</td><td>${safeHtml(channelName(b.booking_channel))}<br>${safeHtml(sourceName(b.commercial_source))}</td><td>${fmt(b.checkin)} – ${fmt(b.checkout)}</td><td><span class="badge ${b.status}">${bookingLabel(b)}</span></td><td>${ARS(b.total_amount)}</td><td>${b.status==='cancelled'?retentionDisplay(b):ARS(b.total_amount)}</td><td><button class="btn secondary" data-commercial-booking="${b.id}">Abrir</button></td></tr>`).join('')}</tbody></table>`:'<p class="small">Sin reservas generadas en el período para este filtro.</p>';
 $('commercialCancellations').innerHTML=cancelled.length?`<table class="table" style="min-width:620px"><thead><tr><th>Huésped</th><th>Cancelación</th><th>Tratamiento de seña</th><th>Ingreso retenido</th><th></th></tr></thead><tbody>${cancelled.sort((a,b)=>cancellationDate(b).localeCompare(cancellationDate(a))).map(b=>`<tr><td>${safeHtml(b.guest_name)}</td><td>${fmt(cancellationDate(b))}</td><td>${safeHtml(DISPOSITIONS[b.deposit_disposition]||'Por definir')}</td><td>${retentionDisplay(b)}</td><td><button class="btn secondary" data-commercial-booking="${b.id}">Abrir</button></td></tr>`).join('')}</tbody></table>`:'<p class="small">Sin cancelaciones registradas en este mes.</p>';
 $('commercialPayments').innerHTML=paymentsError?`<p>${safeHtml(paymentsError)}</p>`:mov.length?`<table class="table" style="min-width:620px"><thead><tr><th>Fecha</th><th>Huésped</th><th>Concepto / medio</th><th>Importe</th><th>Comprobante</th></tr></thead><tbody>${mov.map(p=>`<tr><td>${fmt(p.paid_on)}</td><td><button class="btn ghost" data-commercial-booking="${p.booking_id}">${safeHtml(bookings.find(b=>b.id===p.booking_id)?.guest_name||'Reserva')}</button></td><td>${safeHtml(KINDS[p.kind])}<br>${safeHtml(METHODS[p.method])}</td><td>${p.kind==='refund'?'−':''}${ARS(p.amount)}</td><td>${proofButton(p.proof_path)||'—'}</td></tr>`).join('')}</tbody></table>`:'<p class="small">Sin movimientos registrados en el mes.</p>';
 renderCommercialReceivables(receivables);
 renderAirbnb(month,paid);
}
window.openManualBooking=openManualBooking;
$('newManualBooking').onclick=()=>openManualBooking();
$('closeManualBooking').onclick=()=>{if(!$('saveManualBooking').disabled)$('manualBookingModal').classList.remove('open')};
$('manualBookingForm').onsubmit=saveManualBooking;
$('manualCheckin').onchange=()=>{const a=$('manualCheckin').value;if(a){$('manualCheckout').min=isoAddDays(a,1);if($('manualCheckout').value<=a)$('manualCheckout').value=isoAddDays(a,1)}};
$('commercialMonth').value=localDate().slice(0,7);
$('commercialSourceFilter').innerHTML='<option value="all">Todos</option>'+optMarkup(SOURCES,'');
$('commercialMonth').onchange=renderCommercial;
$('commercialSourceFilter').onchange=renderCommercial;
document.addEventListener('click',event=>{const closing=event.target.closest('[data-closing-filter]');if(closing){document.querySelector('[data-section="reservas"]').click();$('statusFilter').value=closing.dataset.closingFilter;renderRows();return}const p=event.target.closest('[data-commercial-proof]');if(p)openProof(p.dataset.commercialProof);const b=event.target.closest('[data-commercial-booking]');if(b)window.openBooking(b.dataset.commercialBooking);});

function cashCents(value,{optional=false,signed=false,positive=false}={}){const s=String(value??'').trim();if(!s&&optional)return null;if(!s||!/^[-+]?\d+(?:\.\d{1,2})?$/.test(s))throw Error('Ingresá importes válidos, con hasta dos decimales.');const n=Math.round(Number(s)*100);if(!Number.isSafeInteger(n)||(!signed&&n<0)||(positive&&n<=0))throw Error('Revisá los importes.');return n}
function usd(n){return 'USD '+new Intl.NumberFormat('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n))}
function ars2(n){return 'ARS '+new Intl.NumberFormat('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n))}
function reportButton(path,label){return path?`<button class="btn secondary" type="button" data-airbnb-proof="${safeHtml(path)}">${safeHtml(label)}</button>`:''}
function renderAirbnb(month,directPaid){
 if(!$('airbnbSummary'))return;
 const ab=$('airbnbSummary'),cs=$('conversionSummary'),cr=$('conversionRows');
 const direct=paymentsError?'No disponible':ARS(directPaid);
 $('airbnbEdit').disabled=!!airbnbDataError;$('conversionNew').disabled=!!airbnbDataError;
 if(airbnbDataError){ab.innerHTML=`<p class="notice error">${safeHtml(airbnbDataError)}</p>`;cs.innerHTML='';cr.innerHTML='';return}
 const row=airbnbSummaries.find(r=>r.month===month+'-01'),conv=payoneerConversions.filter(r=>r.converted_on.startsWith(month));
 $('airbnbEdit').textContent=row?'Editar resumen':'Cargar resumen';
 ab.innerHTML=`<div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))"><div class="card stat"><span class="small">Cobros directos registrados (ARS)</span><strong>${direct}</strong></div><div class="card stat"><span class="small">Pagado por Airbnb (USD)</span><strong>${row?usd(row.paid_usd):'Sin registrar'}</strong></div><div class="card stat"><span class="small">Próximos pagos de Airbnb</span><strong>${row?usd(row.upcoming_usd):'Sin registrar'}</strong></div></div>${row?`<p><strong>Total mensual informado: ${usd(Number(row.paid_usd)+Number(row.upcoming_usd))}</strong></p>${row.gross_usd!=null?`<p class="small">Desglose de lo pagado: bruto ${usd(row.gross_usd)} · tarifa de servicio ${usd(row.fee_usd)} · ajustes ${usd(row.adjustment_usd)} · impuestos retenidos ${usd(row.withheld_usd)}.</p>`:''}<p class="small">Reporte al ${fmt(row.reported_on)} ${reportButton(row.report_path,'Ver reporte')}</p>`:'<p class="small">Todavía no cargaste el resumen de Airbnb para este período.</p>'}<p class="small">Los importes de ambas monedas se muestran separados. Los pagos informados por Airbnb no equivalen necesariamente a la fecha de acreditación en Payoneer.</p>`;
 const usdTotal=conv.reduce((s,r)=>s+Math.round(Number(r.usd_debited)*100),0)/100,arsTotal=conv.reduce((s,r)=>s+Math.round(Number(r.ars_received)*100),0)/100;
 cs.innerHTML=`<div class="detail-grid"><div class="detail"><span>Dólares debitados en el mes</span><strong>${usd(usdTotal)}</strong></div><div class="detail"><span>Pesos netos recibidos en el mes</span><strong>${ars2(arsTotal)}</strong></div></div><p class="small">Estas conversiones pueden corresponder a ingresos de meses anteriores. No se suman de nuevo a los cobros comerciales.</p>`;
 cr.innerHTML=conv.length?`<table class="table" style="min-width:620px"><thead><tr><th>Fecha</th><th>USD debitados</th><th>ARS recibidos</th><th>ARS por USD</th><th>Referencia</th><th></th></tr></thead><tbody>${conv.map(r=>`<tr><td>${fmt(r.converted_on)}</td><td>${usd(r.usd_debited)}</td><td>${ars2(r.ars_received)}</td><td>${ars2(Number(r.ars_received)/Number(r.usd_debited))}</td><td>${safeHtml(r.note||'—')}</td><td>${reportButton(r.report_path,'Comprobante')} <button type="button" class="btn secondary" data-conversion-edit="${safeHtml(r.id)}">Editar</button></td></tr>`).join('')}</tbody></table>`:'<p class="small">Sin conversiones registradas en este mes.</p>';
}
function previewAirbnb(){try{const paid=cashCents($('abPaid').value),upcoming=cashCents($('abUpcoming').value);$('abTotal').textContent='Total informado: '+usd((paid+upcoming)/100)}catch(_){$('abTotal').textContent=''}}
function openAirbnbEditor(){if(airbnbDataError)return;const month=$('commercialMonth').value||localDate().slice(0,7),row=airbnbSummaries.find(r=>r.month===month+'-01');airbnbDraft={month:month+'-01',existing:row?.report_path||null};$('airbnbForm').reset();$('airbnbTitle').textContent='Resumen Airbnb · '+month;$('abPaid').value=row?.paid_usd??'';$('abUpcoming').value=row?.upcoming_usd??0;$('abDate').value=row?.reported_on??localDate();$('abDate').max=localDate();$('abGross').value=row?.gross_usd??'';$('abFee').value=row?.fee_usd??'';$('abAdj').value=row?.adjustment_usd??'';$('abTax').value=row?.withheld_usd??'';$('abDetails').open=row?.gross_usd!=null;$('abExisting').innerHTML=reportButton(row?.report_path,'Ver reporte existente');$('abMsg').textContent='';previewAirbnb();$('airbnbModal').classList.add('open');adminBack.arm()}
async function uploadAirReport(prefix,file,draft){if(!file)return draft.existing||null;const types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf','text/csv':'csv','application/vnd.ms-excel':'csv'};const type=file.type||(/\.csv$/i.test(file.name)?'text/csv':''),ext=types[type];if(!ext||file.size>10*1024*1024||file.size===0)throw Error('Usá JPG, PNG, WebP, PDF o CSV de hasta 10 MB.');const key=file.name+':'+file.size+':'+file.lastModified;if(draft.path&&draft.fileKey===key)return draft.path;const path=prefix+'/'+crypto.randomUUID()+'.'+ext;const r=await fetch(`${SUPABASE_URL}/storage/v1/object/commercial-reports/${path}`,{method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${token}`,'Content-Type':type,'x-upsert':'false'},body:file});if(!r.ok){let message='No se pudo guardar el archivo';try{const j=await r.json();message=j.message||j.error||message}catch(_){}if(r.status===401||isExpiredAuthMessage(message))handleExpiredAdminSession();throw Error(message)}draft.path=path;draft.fileKey=key;return path}
async function saveAirbnb(e){e.preventDefault();const btn=$('abSave'),msg=$('abMsg'),draft=airbnbDraft;if(btn.disabled||!draft)return;btn.disabled=true;try{const paid=cashCents($('abPaid').value),upcoming=cashCents($('abUpcoming').value),date=$('abDate').value;const gross=cashCents($('abGross').value,{optional:true}),fee=cashCents($('abFee').value,{optional:true}),adj=cashCents($('abAdj').value,{optional:true,signed:true}),tax=cashCents($('abTax').value,{optional:true});if(!date||date>localDate())throw Error('Revisá la fecha del reporte.');if(gross===null&&[fee,adj,tax].some(n=>n!==null))throw Error('Completá el bruto para guardar el desglose.');if(gross!==null&&gross-(fee||0)+(adj||0)-(tax||0)!==paid)throw Error('El desglose no coincide con el importe pagado por Airbnb.');msg.textContent='Guardando…';const path=await uploadAirReport('airbnb/'+draft.month,$('abFile').files[0],draft);const payload={month:draft.month,paid_usd:paid/100,upcoming_usd:upcoming/100,gross_usd:gross===null?null:gross/100,fee_usd:gross===null?null:(fee||0)/100,adjustment_usd:gross===null?null:(adj||0)/100,withheld_usd:gross===null?null:(tax||0)/100,reported_on:date,report_path:path};const saved=await rest('airbnb_monthly_summary?on_conflict=month',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:JSON.stringify(payload)});if(!saved?.length)throw Error('No se pudo guardar el resumen.');airbnbDraft=null;$('airbnbModal').classList.remove('open');try{await waitCommercialRefresh()}catch(_){alert('Resumen guardado. Actualizá el panel.')}}catch(err){msg.textContent=err.message}finally{btn.disabled=false}}
function previewConversion(){try{const dollars=cashCents($('cvUSD').value,{positive:true}),pesos=cashCents($('cvARS').value,{positive:true});$('cvRate').textContent='Tipo de cambio efectivo: '+ars2(pesos/dollars)+' por USD'}catch(_){$('cvRate').textContent=''}}
function openConversionEditor(id=null){if(airbnbDataError)return;const row=payoneerConversions.find(r=>r.id===id);if(id&&!row)return alert('La conversión no está disponible.');const month=$('commercialMonth').value||localDate().slice(0,7),today=localDate();conversionDraft={id:row?.id||crypto.randomUUID(),existing:row?.report_path||null};$('conversionForm').reset();$('conversionTitle').textContent=row?'Editar conversión':'Registrar conversión';$('cvDate').value=row?.converted_on??(today.startsWith(month)?today:'');$('cvDate').max=today;$('cvUSD').value=row?.usd_debited??'';$('cvARS').value=row?.ars_received??'';$('cvNote').value=row?.note??'';$('cvExisting').innerHTML=reportButton(row?.report_path,'Ver comprobante existente');$('cvMsg').textContent='';previewConversion();$('conversionModal').classList.add('open');adminBack.arm()}
async function saveConversion(e){e.preventDefault();const btn=$('cvSave'),msg=$('cvMsg'),draft=conversionDraft;if(btn.disabled||!draft)return;btn.disabled=true;try{const dollars=cashCents($('cvUSD').value,{positive:true}),pesos=cashCents($('cvARS').value,{positive:true}),date=$('cvDate').value;if(!date||date>localDate())throw Error('Revisá la fecha real de conversión.');msg.textContent='Guardando…';const path=await uploadAirReport('payoneer/'+draft.id,$('cvFile').files[0],draft);const saved=await rest('payoneer_conversions?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=representation'},body:JSON.stringify({id:draft.id,converted_on:date,usd_debited:dollars/100,ars_received:pesos/100,note:$('cvNote').value.trim()||null,report_path:path})});if(!saved?.length)throw Error('No se pudo guardar la conversión.');conversionDraft=null;$('conversionModal').classList.remove('open');$('commercialMonth').value=date.slice(0,7);try{await waitCommercialRefresh()}catch(_){alert('Conversión guardada. Actualizá el panel.')}}catch(err){msg.textContent=err.message}finally{btn.disabled=false}}
$('airbnbEdit').onclick=openAirbnbEditor;
$('airbnbClose').onclick=()=>{if(!$('abSave').disabled)$('airbnbModal').classList.remove('open')};
$('airbnbForm').onsubmit=saveAirbnb;
$('abPaid').oninput=previewAirbnb;$('abUpcoming').oninput=previewAirbnb;
$('conversionNew').onclick=()=>openConversionEditor();
$('conversionClose').onclick=()=>{if(!$('cvSave').disabled)$('conversionModal').classList.remove('open')};
$('conversionForm').onsubmit=saveConversion;
$('cvUSD').oninput=previewConversion;$('cvARS').oninput=previewConversion;
document.addEventListener('click',event=>{const proof=event.target.closest('[data-airbnb-proof]');if(proof)openProof(proof.dataset.airbnbProof,'commercial-reports');const edit=event.target.closest('[data-conversion-edit]');if(edit)openConversionEditor(edit.dataset.conversionEdit);});
