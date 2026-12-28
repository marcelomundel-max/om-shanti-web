
const SUPABASE_URL = 'https://gptevruejeluzmnrfkks.supabase.co';
const SUPABASE_KEY = 'sb_publishable_msDkHKMUawuS-S6uqn5FbA_vsoaK3mJ';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = id => document.getElementById(id);
const ARS = n => new Intl.NumberFormat('es-AR', {style:'currency',currency:'ARS',maximumFractionDigits:0}).format(n);
const fmt = d => new Intl.DateTimeFormat('es-AR', {day:'numeric',month:'long',year:'numeric'}).format(new Date(d+'T12:00:00'));
function fmtDateRange(startIso, endIso) {
  const start = new Date(startIso + 'T12:00:00');
  const end = new Date(endIso + 'T12:00:00');
  const day = d => new Intl.DateTimeFormat('es-AR', {day:'numeric'}).format(d);
  const month = d => new Intl.DateTimeFormat('es-AR', {month:'long'}).format(d);
  const year = d => d.getFullYear();
  if (year(start) === year(end) && month(start) === month(end))
    return `${day(start)} al ${day(end)} de ${month(end)} de ${year(end)}`;
  if (year(start) === year(end))
    return `${day(start)} de ${month(start)} al ${day(end)} de ${month(end)} de ${year(end)}`;
  return `${fmt(startIso)} al ${fmt(endIso)}`;
}

let config = null;
let selectedUnit = null;
let selectedQuote = null;
let currentPreBooking = null;
// Portadas distintas, tomadas de la galería real de cada unidad.
const imageMap = {rustic:'assets/galeria/rustic/deck.webp', zen:'assets/galeria/zen/deck.webp'};
const galleryLabels = {deck:'Deck',living:'Living',cocina:'Cocina',dormitorio:'Dormitorio',bano:'Baño'};
const galleryDescriptions = {
  zen:'Conocé los espacios de la cabaña Zen: deck, ambiente interior, cocina, sector de descanso y baño. Un lugar para disfrutar Tigre a tu ritmo.',
  rustic:'Conocé los espacios de la cabaña Rustic: deck, ambiente interior, cocina, sector de descanso y baño. Comodidad y tranquilidad cerca de todo.'
};
const galleryKeys = ['deck','living','cocina','dormitorio','bano'];
let galleryUnitId = null;
let galleryIndex = 0;
let galleryReturnFocus = null;
let availableGalleryUnits = new Set();
// Cada ambiente tiene dos fotos nuevas. Las portadas existentes se mantienen.
const galleryPhotosPerSpace=2;
const galleryPhotoCount=galleryKeys.length*galleryPhotosPerSpace;
function galleryRender() {
  const key=galleryKeys[Math.floor(galleryIndex/galleryPhotosPerSpace)];
  const photo=(galleryIndex%galleryPhotosPerSpace)+1;
  $('galleryPhoto').src=`assets/galeria/${galleryUnitId}/${key}-${photo}.webp`;
  document.querySelectorAll('#gallerySpaces [data-gallery-space]').forEach(btn=>{
    const selected=btn.dataset.gallerySpace===key;
    btn.classList.toggle('active',selected);
    btn.setAttribute('aria-pressed',String(selected));
  });
  $('galleryPhoto').alt=`${galleryLabels[key]}, foto ${photo} de 2, cabaña ${galleryUnitId==='zen'?'Zen':'Rustic'}`;
  $('galleryCaption').textContent=`${galleryLabels[key]} · foto ${photo} de ${galleryPhotosPerSpace}`;
  $('galleryDescription').textContent=galleryDescriptions[galleryUnitId];
  $('galleryTitle').textContent=`Cabaña ${galleryUnitId==='zen'?'Zen':'Rustic'}`;
}
function openGallery(id, trigger) {
  if(!['zen','rustic'].includes(id))return;
  galleryUnitId=id;galleryIndex=0;galleryReturnFocus=trigger;
  galleryRender();
  const canChoose = availableGalleryUnits.has(id);
  $('galleryChoose').disabled = !canChoose;
  $('galleryChoose').textContent = canChoose ? 'Elegir esta cabaña' : 'No disponible para estas fechas';
  $('galleryModal').classList.add('open');
  $('galleryModal').setAttribute('aria-hidden','false');
  document.body.classList.add('gallery-open');
  $('galleryClose').focus();
}
function closeGallery(){
  $('galleryModal').classList.remove('open');
  $('galleryModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('gallery-open');
  if(galleryReturnFocus?.isConnected)galleryReturnFocus.focus();
}
document.querySelectorAll('#gallerySpaces [data-gallery-space]').forEach(button=>{
  button.addEventListener('click',()=>{
    const index=galleryKeys.indexOf(button.dataset.gallerySpace);
    if(index<0||!galleryUnitId)return;
    galleryIndex=index*galleryPhotosPerSpace;
    galleryRender();
  });
});
$('galleryClose').onclick=closeGallery;
$('galleryDismiss').onclick=closeGallery;
$('galleryPrev').onclick=()=>{galleryIndex=(galleryIndex+galleryPhotoCount-1)%galleryPhotoCount;galleryRender()};
$('galleryNext').onclick=()=>{galleryIndex=(galleryIndex+1)%galleryPhotoCount;galleryRender()};
$('galleryModal').addEventListener('click',e=>{if(e.target===$('galleryModal'))closeGallery()});
document.addEventListener('keydown',e=>{
  if(!$('galleryModal').classList.contains('open'))return;
  if(e.key==='Escape')closeGallery();
  if(e.key==='ArrowLeft')$('galleryPrev').click();
  if(e.key==='ArrowRight')$('galleryNext').click();
});
$('galleryChoose').onclick=()=>{
  const id=galleryUnitId;
  if(!selectedQuote || !availableGalleryUnits.has(id)) return;
  closeGallery();
  selectUnit(id);
};


async function refreshConfig() {
  const {data,error} = await db.rpc('get_booking_config');
  if(error) throw error;
  config = data;
  return config;
}

function nightsBetween(a,b) {
  return Math.round((new Date(b+'T12:00:00') - new Date(a+'T12:00:00')) / 86400000);
}

function periodForDate(iso) {
  const periods = Array.isArray(config?.rate_periods) ? config.rate_periods : [];

  const matches = periods
    .filter(p => p.start_date <= iso && iso <= p.end_date)
    .sort((a,b) => {
      const byStart = String(b.start_date).localeCompare(String(a.start_date));
      if(byStart !== 0) return byStart;
      return Number(b.id || 0) - Number(a.id || 0);
    });

  return matches[0] || null;
}

function rateForDate(iso) {
  return periodForDate(iso) || config.rates;
}

function minimumNightsForCheckin(iso) {
  const period = periodForDate(iso);
  return Math.max(1, Number(period?.minimum_nights || 1));
}

function isWeekendOneNight(a,b) {
  const nights = nightsBetween(a,b);
  const dow = new Date(a+'T12:00:00').getDay();
  const minimumNights = minimumNightsForCheckin(a);
  return minimumNights === 1 && nights === 1 && [0,5,6].includes(dow);
}


function bestStayDiscount(a,b,nights) {
  const discounts=Array.isArray(config?.stay_discounts)?config.stay_discounts:[];
  const lastNight=new Date(b+'T12:00:00');lastNight.setDate(lastNight.getDate()-1);
  const lastIso=lastNight.getFullYear()+'-'+String(lastNight.getMonth()+1).padStart(2,'0')+'-'+String(lastNight.getDate()).padStart(2,'0');
  return discounts.filter(d=>d.active!==false&&nights>=Number(d.minimum_nights)&&a>=d.start_date&&lastIso<=d.end_date)
    .sort((x,y)=>Number(y.discount_percent)-Number(x.discount_percent)||Number(y.minimum_nights)-Number(x.minimum_nights)||Number(y.id)-Number(x.id))[0]||null;
}

function localEstimate(a,b,g,optionalLateCheckout=false) {
  const nights = nightsBetween(a,b);
  let d = new Date(a+'T12:00:00');
  let base = 0;
  let extra = 0;

  for(let i=0;i<nights;i++) {
    const iso = d.toISOString().slice(0,10);
    const r = rateForDate(iso);

    base += [0,5,6].includes(d.getDay())
      ? r.weekend_package/2
      : r.weekday_rate;

    extra += Math.max(0,g-2) * r.extra_guest_rate;
    d.setDate(d.getDate()+1);
  }

  const arrivalRate = rateForDate(a);
  const lateCheckout = isWeekendOneNight(a,b) || optionalLateCheckout;
  const lastNight = isoAddDays(b,-1);
  const lateRate = rateForDate(lastNight);
  const lateWeekend = [0,4,5,6].includes(new Date(lastNight+'T12:00:00').getDay());
  const lateCheckoutAmount = lateCheckout
    ? Number((lateWeekend ? lateRate.late_checkout_weekend : lateRate.late_checkout_weekday) || 0)
    : 0;

  const originalAmount=base+extra+lateCheckoutAmount;
  const discount=bestStayDiscount(a,b,nights);
  const discountPercent=Number(discount?.discount_percent||0);
  const discountAmount=Math.round(originalAmount*discountPercent/100);
  const total=originalAmount-discountAmount;
  const depositPercent = Number(arrivalRate.deposit_percent ?? config.rates.deposit_percent);

  return {
    nights,
    base,
    extra,
    lateCheckout,
    lateCheckoutAmount,
    originalAmount,discountPercent,discountAmount,stayDiscountId:discount?.id||null,
    total,
    depositPercent,
    deposit: Math.round(total * depositPercent / 100)
  };
}

function renderSummary() {
  if(!selectedQuote) return;
  const depositPercent = Number(selectedQuote.depositPercent ?? config.rates.deposit_percent);

  $('summary').innerHTML = `
    <div class="summary-row"><span>Ingreso</span><strong>${fmt(selectedQuote.checkin)}</strong></div>
    <div class="summary-row"><span>Salida</span><strong>${fmt(selectedQuote.checkout)} · ${selectedQuote.lateCheckout?"20:00":"11:00"} hs</strong></div>
    <div class="summary-row"><span>Noches</span><strong>${selectedQuote.nights}</strong></div>
    ${selectedQuote.lateCheckout ? `<div class="summary-row"><span>Modalidad</span><strong>Late checkout hasta las 20:00 hs</strong></div>` : ''}
    <div class="summary-row"><span>Huéspedes</span><strong>${selectedQuote.guests}</strong></div>
    <div class="summary-row"><span>Tarifa base</span><strong>${ARS(selectedQuote.base)}</strong></div>
    ${selectedQuote.extra ? `<div class="summary-row"><span>Huéspedes adicionales</span><strong>${ARS(selectedQuote.extra)}</strong></div>` : ''}
    ${selectedQuote.lateCheckout ? `<div class="summary-row"><span>Late checkout</span><strong>${ARS(selectedQuote.lateCheckoutAmount)}</strong></div>` : ''}
    ${selectedQuote.discountAmount>0 ? `<div class="summary-row"><span>Subtotal</span><strong>${ARS(selectedQuote.originalAmount)}</strong></div><div class="summary-row"><span>Descuento por estadía (${selectedQuote.discountPercent}%)</span><strong>−${ARS(selectedQuote.discountAmount)}</strong></div>` : ''}
    <div class="summary-row total"><span>Precio final</span><span>${ARS(selectedQuote.total)}</span></div>
    <div class="deposit">Seña para reservar (${depositPercent}%)<strong>${ARS(selectedQuote.deposit)}</strong></div>
    <div class="summary-row"><span>Saldo restante</span><strong>${ARS(selectedQuote.total - selectedQuote.deposit)}</strong></div><p class="small">Precio final, sin cargos adicionales.</p>`;
}


async function uploadProof(bookingId, file, emailToken) {
  if(!file) throw new Error('Seleccioná un comprobante.');
  if(file.size > 5 * 1024 * 1024) throw new Error('El comprobante supera los 5 MB.');
  const allowed = ['image/jpeg','image/png','application/pdf'];
  if(!allowed.includes(file.type)) throw new Error('Formato no permitido. Usá JPG, PNG o PDF.');

  const ext = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : 'bin';
  const safeName = `${bookingId}/${crypto.randomUUID()}.${ext}`;

  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/booking-proofs/${safeName}`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': file.type,
      'x-upsert': 'false'
    },
    body: file
  });

  const text = await res.text();
  if(!res.ok) {
    let message = text;
    try { message = JSON.parse(text).message || text; } catch(e) {}
    throw new Error('No pudimos subir el comprobante: ' + message);
  }

  const { error: attachError } = await db.rpc('attach_booking_proof_secure', {
    p_booking_id: bookingId,
    p_proof_path: safeName,
    p_email_token: emailToken
  });

  if(attachError) {
    throw new Error('El comprobante se subió, pero no se pudo vincular a la reserva: ' + attachError.message);
  }

  return safeName;
}


async function triggerBookingEmail(bookingId, event, emailToken = null, recoveryToken = null) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/send-booking-email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_KEY
    },
    body: JSON.stringify({
      booking_id: bookingId,
      event,
      ...(emailToken ? { email_token: emailToken } : {}),
      ...(recoveryToken ? { recovery_token: recoveryToken } : {})
    })
  });

  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch(e) {}

  if(!response.ok) {
    throw new Error(data?.error || text || 'No se pudo enviar el email automático.');
  }
  return data;
}

async function restorePendingBookingFromUrl() {
  const token = typeof window.omBookingRecoveryToken==='function' ? window.omBookingRecoveryToken() : new URLSearchParams(window.location.search).get('token');
  if(!token) return false;

  $('searchMessage').innerHTML = '<div class="notice">Recuperando tu reserva pendiente…</div>';

  const { data: recovered, error } = await db.rpc('get_pending_booking_by_token', {
    p_token: token
  });
  if(error) throw error;

  if(!recovered?.ok) {
    const message = recovered?.status === 'expired'
      ? 'El plazo de 2 horas de esta reserva ya venció. Podés consultar nuevamente la disponibilidad.'
      : recovered?.status === 'pending'
        ? 'No pudimos recuperar esta reserva pendiente.'
        : recovered?.status && recovered.status !== 'not_found'
          ? 'Esta reserva ya no está pendiente de pago.'
          : 'El enlace de recuperación no es válido o ya no está disponible.';

    $('searchMessage').innerHTML = `<div class="notice error"><strong>No pudimos retomar la reserva.</strong><br>${message}</div>`;
    return true;
  }

  currentPreBooking = {
    ...recovered,
    payment_recovery_token: token
  };

  selectedUnit = (config.units || []).find(u => u.id === recovered.unit_id) || {
    id: recovered.unit_id,
    name: recovered.unit || 'Cabaña'
  };

  const est = localEstimate(recovered.checkin, recovered.checkout, Number(recovered.guests),Boolean(recovered.late_checkout));
  if(recovered.late_checkout_amount!=null) est.lateCheckoutAmount=Number(recovered.late_checkout_amount);
  if(recovered.original_amount!=null) {est.extra=0;est.base=Number(recovered.original_amount)-est.lateCheckoutAmount;}
  selectedQuote = {
    checkin: recovered.checkin,
    checkout: recovered.checkout,
    guests: Number(recovered.guests),
    ...est,
    originalAmount: Number(recovered.original_amount??recovered.total_amount),
    discountPercent:Number(recovered.discount_percent||0),
    discountAmount:Number(recovered.discount_amount||0),
    total: Number(recovered.total_amount),
    deposit: Number(recovered.deposit_amount)
  };

  $('summaryUnit').textContent = selectedUnit.name;
  renderSummary();
  $('paymentAmount').textContent = ARS(Number(recovered.deposit_amount));
  showPaymentStage(recovered.expires_at);

  $('availability').classList.add('hidden');
  $('bookingFlow').classList.remove('hidden');
  $('formStage').classList.add('hidden');
  $('paymentStage').classList.remove('hidden');
  $('successStage').classList.add('hidden');
  $('step3').classList.add('active');
  $('searchMessage').innerHTML = '<div class="notice"><strong>Recuperamos tu reserva pendiente.</strong></div>';
  if(recovered.proof_path){hidePaymentInstructions('Ya recibimos un comprobante para esta solicitud. Está pendiente de verificación.',true)}
  else {openPaymentGuide();startPaymentWatch()}
  return true;
}

// Guía de pago: se abre solo tras crear o recuperar exitosamente una pre-reserva.
let guidePreviousFocus = null;
function openPaymentGuide() {
  guidePreviousFocus = document.activeElement;
  const overlay = $('paymentGuide');
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  document.body.classList.add('guide-open');
  $('guideContinue').focus({preventScroll:true});
}
function closePaymentGuide() {
  const overlay = $('paymentGuide');
  if(overlay.classList.contains('hidden')) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('guide-open');
  const target = $('paymentHeading');
  // Scroll luego de cerrar, cuando el documento vuelve a ser desplazable.
  requestAnimationFrame(() => target.scrollIntoView({behavior:'smooth',block:'start'}));
}
$('guideContinue').addEventListener('click', closePaymentGuide);
$('paymentGuide').addEventListener('keydown', (event) => {
  if(event.key === 'Escape') {event.preventDefault();closePaymentGuide();}
  // Un único control interactivo: retener el foco dentro del diálogo.
  if(event.key === 'Tab') {event.preventDefault();$('guideContinue').focus();}
});

// Interfaz de pago: el vencimiento real siempre proviene de Supabase.
let paymentCountdownInterval = null;
let paymentExpiry = null;

let paymentWatchTimer=null,paymentCheckPromise=null,paymentWatchGeneration=0,paymentWatchActive=false,paymentPermanentlyStopped=false,checkingPaymentHidden=false;
function stopPaymentWatch(){
  if(paymentWatchTimer!==null)clearInterval(paymentWatchTimer);
  paymentWatchTimer=null;paymentWatchGeneration++;paymentCheckPromise=null;paymentWatchActive=false;
  if(paymentCountdownInterval)clearInterval(paymentCountdownInterval);
}
function paymentStatusNotice(){
  let el=$('paymentStatusNotice');
  if(!el){
    el=document.createElement('div');el.id='paymentStatusNotice';el.className='notice hidden';el.setAttribute('role','status');el.setAttribute('aria-live','polite');
    el.innerHTML='<strong data-payment-status></strong><p class="small">Si ya realizaste una transferencia o necesitás ayuda, comunicate con nosotros antes de realizar otro pago.</p><p><a href="/mensajeriawhatsapp/" target="_blank" rel="noopener noreferrer">Contactanos por WhatsApp</a> · <a href="/reservar/">Consultar disponibilidad</a></p>';
    $('paymentStage').after(el);
  }
  return el;
}
function closeGuideForPaymentStatus(){
  $('paymentGuide').classList.add('hidden');$('paymentGuide').setAttribute('aria-hidden','true');document.body.classList.remove('guide-open');
}
function hidePaymentInstructions(message,permanent){
  closeGuideForPaymentStatus();
  $('paymentStage').classList.add('hidden');
  const notice=paymentStatusNotice();notice.classList.remove('hidden');notice.querySelector('[data-payment-status]').textContent=message;
  checkingPaymentHidden=true;
  if(permanent){paymentPermanentlyStopped=true;stopPaymentWatch();}
}
function showPaymentInstructions(){
  if(paymentPermanentlyStopped||!checkingPaymentHidden)return;
  checkingPaymentHidden=false;paymentStatusNotice().classList.add('hidden');$('paymentStage').classList.remove('hidden');
}
async function verifyPaymentStillAllowed(){
  if(!paymentWatchActive||paymentPermanentlyStopped||!currentPreBooking?.payment_recovery_token)return false;
  if(paymentCheckPromise)return paymentCheckPromise;
  const generation=paymentWatchGeneration;
  const token=currentPreBooking.payment_recovery_token;
  const task=Promise.resolve().then(async()=>{
    try{
      let request=db.rpc('get_pending_booking_by_token',{p_token:token});
      if(typeof request.abortSignal==='function'&&typeof AbortSignal.timeout==='function')request=request.abortSignal(AbortSignal.timeout(7000));
      const {data,error}=await request;
      if(generation!==paymentWatchGeneration)return false;
      if(error)throw error;
      if(!data?.ok||data.proof_path){
        hidePaymentInstructions(data?.proof_path?'Ya recibimos un comprobante para esta solicitud. Está pendiente de verificación.':data?.status==='confirmed'?'Tu reserva ya está confirmada.':'Esta solicitud ya no está vigente. No realices la transferencia.',true);
        return false;
      }
      showPaymentInstructions();return true;
    }catch(_){
      if(generation===paymentWatchGeneration)hidePaymentInstructions('No pudimos verificar si tu solicitud sigue vigente. Estamos reintentando; aguardá antes de transferir.',false);
      return false;
    }finally{
      if(generation===paymentWatchGeneration)paymentCheckPromise=null;
    }
  });
  paymentCheckPromise=task;return task;
}
function startPaymentWatch(){
  // Stop any previous watcher, but keep the countdown just initialized by showPaymentStage.
  if(paymentWatchTimer!==null)clearInterval(paymentWatchTimer);
  paymentWatchGeneration++;paymentCheckPromise=null;paymentWatchActive=true;paymentPermanentlyStopped=false;checkingPaymentHidden=false;
  paymentStatusNotice().classList.add('hidden');
  paymentWatchTimer=setInterval(()=>{void verifyPaymentStillAllowed()},10000);
  void verifyPaymentStillAllowed();
}
window.addEventListener('focus',()=>{if(paymentWatchActive)void verifyPaymentStillAllowed()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&paymentWatchActive)void verifyPaymentStillAllowed()});

function setPaymentDeadline(expiresAt) {
  paymentExpiry = Date.parse(expiresAt);
  if (paymentCountdownInterval) clearInterval(paymentCountdownInterval);
  if (!Number.isFinite(paymentExpiry)) return;
  const end = new Date(paymentExpiry).toLocaleString('es-AR', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  $('deadlineText').textContent = `Vence el ${end} hs.`;
  const update = () => {
    const left = Math.max(0, Math.ceil((paymentExpiry-Date.now())/1000));
    const hh=String(Math.floor(left/3600)).padStart(2,'0');
    const mm=String(Math.floor((left%3600)/60)).padStart(2,'0');
    const ss=String(left%60).padStart(2,'0');
    $('countdownTime').textContent=`${hh}:${mm}:${ss}`;
    $('paymentHold').classList.toggle('expired',left===0);
    if(left===0){
      $('deadlineText').textContent='El plazo venció. Consultá nuevamente la disponibilidad.';
      $('submitBtn').disabled=true;
      clearInterval(paymentCountdownInterval);
      if(paymentWatchActive)hidePaymentInstructions('El plazo de pago venció. Consultá nuevamente la disponibilidad antes de transferir.',true);
    }
  };
  update();
  paymentCountdownInterval=setInterval(update,1000);
}
function showPaymentFeedback(message,isError=true){
  const el=$('paymentFeedback'); el.textContent=message;
  el.classList.remove('hidden'); el.classList.toggle('error',isError);
  el.classList.toggle('ok',!isError);
}
$('summaryToggle').addEventListener('click', () => {
  const expanded = $('bookingFlow').classList.toggle('summary-expanded');
  $('summaryToggle').setAttribute('aria-expanded', String(expanded));
  $('summaryToggle').textContent = expanded ? 'Ocultar detalle' : 'Ver detalle del precio';
});
$('copyAlias').addEventListener('click', async () => {
  if(!await verifyPaymentStillAllowed())return;
  try {
    await navigator.clipboard.writeText('YESO.NIDO.VIENTO');
    $('copyAlias').textContent='¡Copiado!';
    setTimeout(()=>$('copyAlias').textContent='Copiar alias',1800);
  } catch(e) { showPaymentFeedback('No se pudo copiar automáticamente. Mantené presionado el alias para copiarlo.'); }
});
$('proofFile').addEventListener('change',()=>{
  const f=$('proofFile').files[0];
  $('proofSelected').textContent=f ? `Archivo seleccionado: ${f.name}` : '';
  $('paymentFeedback').classList.add('hidden');
});
function showPaymentStage(expiresAt){
  $('bookingFlow').classList.add('payment-active');
  const flow = $('bookingFlow').querySelector('.flow');
  const aside = flow.querySelector('aside');
  if (flow.firstElementChild !== aside) flow.insertBefore(aside, flow.firstElementChild);
  // Solo presentación: foto real y datos de la estadía, también al retomar por email.
  const cabinId = selectedUnit?.id === 'rustic' ? 'rustic' : selectedUnit?.id === 'zen' ? 'zen' : null;
  $('checkoutPhotoWrap').classList.toggle('hidden', !cabinId);
  if(cabinId) {
    $('checkoutPhoto').src = imageMap[cabinId];
    $('checkoutPhoto').alt = `Fotografía real de ${selectedUnit.name}`;
    $('checkoutPhotoBadge').textContent = selectedUnit.name;
  }
  $('checkoutDatesText').textContent = fmtDateRange(selectedQuote.checkin, selectedQuote.checkout);
  $('checkoutDates').classList.remove('hidden');
  $('checkoutStayMeta').textContent = `${selectedQuote.nights} noche${selectedQuote.nights===1?'':'s'} · ${selectedQuote.guests} huésped${selectedQuote.guests===1?'':'es'}${selectedQuote.lateCheckout?' · Late checkout':''}`;
  $('checkoutStayMeta').classList.remove('hidden');
  $('paymentSummaryBrief').classList.add('hidden');
  $('summaryToggle').classList.remove('hidden');
  $('summaryToggle').setAttribute('aria-expanded','false');
  $('summaryToggle').textContent='Ver detalle del precio';
  $('bookingFlow').classList.remove('summary-expanded');
  $('submitBtn').disabled=false;
  setPaymentDeadline(expiresAt);
  $('paymentFeedback').classList.add('hidden');
}
async function init() {
  try {
    const {data,error} = await db.rpc('get_booking_config');
    if(error) throw error;
    config = data;
    $('connText').textContent = 'Supabase conectado ✓';
    $('searchBtn').disabled = false;

    const handledRecovery = await restorePendingBookingFromUrl();
    if(handledRecovery) return;
  } catch(e) {
    $('connText').textContent = 'Error de conexión';
    $('searchMessage').innerHTML = `<div class="notice error"><strong>No pudimos conectar con Supabase.</strong><br>${e.message}</div>`;
  }

  const d = new Date();
  d.setDate(d.getDate()+7);
  $('checkin').value = d.toISOString().slice(0,10);
  setCheckoutDayAfterCheckin();
  // Restore only the search fields when returning from the public website.
  const resume = new URLSearchParams(location.search);
  if (resume.get('resume') === '1') {
    const a = resume.get('checkin') || '', b = resume.get('checkout') || '', g = resume.get('guests') || '';
    const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
    if (validDate(a) && validDate(b) && b > a) {
      $('checkin').value = a;
      setCheckoutDayAfterCheckin();
      $('checkout').value = b;
    }
    if (/^[1-4]$/.test(g)) $('guests').value = g;
  }
}

function isoAddDays(iso, days) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0,10);
}

function setCheckoutDayAfterCheckin() {
  const checkin = $('checkin').value;
  if(!checkin) return;
  const nextDay = isoAddDays(checkin, 1);
  $('checkout').min = nextDay;
  $('checkout').value = nextDay;
}

$('checkin').addEventListener('change', setCheckoutDayAfterCheckin);
$('checkout').addEventListener('change', () => {
  const a = $('checkin').value;
  if(!a) return;
  const minOut = isoAddDays(a, 1);
  $('checkout').min = minOut;
  if($('checkout').value < minOut) $('checkout').value = minOut;
});

function validateSearch() {
  const a=$('checkin').value,b=$('checkout').value;
  $('searchMessage').innerHTML='';

  if(!a||!b||b<=a) {
    $('searchMessage').innerHTML='<div class="notice error">Elegí una fecha de ingreso y una salida posterior.</div>';
    return false;
  }

  const nights = nightsBetween(a,b);
  const minimumNights = minimumNightsForCheckin(a);

  if(nights < minimumNights) {
    $('searchMessage').innerHTML =
      `<div class="notice error"><strong>Para estas fechas la estadía mínima es de ${minimumNights} noche${minimumNights!==1?'s':''}.</strong> Elegí una fecha de salida posterior para continuar.</div>`;
    return false;
  }

  return true;
}

$('searchBtn').onclick = async () => {
  $('searchBtn').disabled=true;
  $('searchBtn').textContent='Actualizando tarifas…';
  $('searchMessage').innerHTML='';

  try {
    // V4.1: siempre vuelve a leer unidades y tarifas desde Supabase
    // antes de calcular y mostrar disponibilidad.
    await refreshConfig();

    if(!validateSearch()) return;

    const a=$('checkin').value,b=$('checkout').value,g=+$('guests').value;
    $('searchBtn').textContent='Consultando disponibilidad…';

    const est=localEstimate(a,b,g);
    const args={p_checkin:a,p_checkout:b};
    const [regular,late]=await Promise.all([
      db.rpc('check_availability_with_late_checkout',{...args,p_late_checkout:false}),
      est.lateCheckout ? Promise.resolve({data:[],error:null}) : db.rpc('check_availability_with_late_checkout',{...args,p_late_checkout:true})
    ]);
    if(regular.error) throw regular.error;
    if(late.error) console.warn('No pudimos consultar late checkout:',late.error);
    const data=regular.data||[];
    const baseQuote={checkin:a,checkout:b,guests:g,...est};
    const lateQuote={checkin:a,checkout:b,guests:g,...localEstimate(a,b,g,true)};
    const lateUnits=new Set((late.data||[]).filter(x=>x.available).map(x=>x.unit_id));
    selectedQuote=baseQuote;

    $('stayLabel').textContent = est.lateCheckout
      ? `${fmt(a)} → ${fmt(b)} · 1 noche + late checkout · ${g} huésped${g!==1?'es':''}`
      : `${fmt(a)} → ${fmt(b)} · ${est.nights} noche${est.nights!==1?'s':''} · ${g} huésped${g!==1?'es':''}`;

    if(est.lateCheckout) {
      $('searchMessage').innerHTML = `<div class="notice"><strong>Modalidad 1 noche + late checkout.</strong> Para estadías de una sola noche con ingreso viernes, sábado o domingo se suma un late checkout de <strong>${ARS(est.lateCheckoutAmount)}</strong>. El total que ves abajo ya lo incluye.</div>`;
    }

    availableGalleryUnits = new Set((data || []).filter(x => x.available).map(x => x.unit_id));
    window.omBookingAnalytics?.('search_availability',{available_units:availableGalleryUnits.size,nights:est.nights});
    $('unitList').innerHTML=(config.units||[]).map(u=>{
      const av=data.find(x=>x.unit_id===u.id), ok=av&&av.available;
      const optionalLate=ok&&!est.lateCheckout&&lateUnits.has(u.id);
      const lateOption=optionalLate?'<div style="margin-top:12px;padding-top:12px;border-top:1px solid #ddd"><strong>¿Querés disfrutar hasta las 20 hs?</strong><p class="small">Late checkout '+ARS(lateQuote.lateCheckoutAmount)+(lateQuote.discountAmount>est.discountAmount?' · descuento aplicado al total':'')+'</p><button type="button" class="btn secondary selectLateUnit" data-unit="'+u.id+'">Elegir con late checkout · '+ARS(lateQuote.total)+'</button></div>':(ok&&!est.lateCheckout?'<p class="small">Salida a las 11 hs · Late checkout no disponible.</p>':'');
      return `<article class="card unit"><button type="button" class="unit-photo-button" data-gallery="${u.id}" aria-label="Ver fotos de ${u.name}"><img src="${imageMap[u.id]||'assets/exterior.jpg'}" alt="Foto real de ${u.name}"><span class="photo-hint">Ver fotos de la cabaña ↗</span></button><div class="unit-body"><h3>${u.name}</h3><p class="meta">Hasta ${u.capacity} huéspedes · Om Shanti Tigre</p><div class="price">${est.discountAmount>0?`<div class="small" style="color:#777;font-weight:400;margin-bottom:3px">Precio original: <s>${ARS(est.originalAmount)}</s></div>`:""}${ARS(est.total)} <span class="small">Total de la estadía</span>${est.discountAmount>0?`<div class="small" style="color:#287a50">${est.discountPercent}% de descuento por estadía incluido · Ahorrás ${ARS(est.discountAmount)}</div>`:""}</div>${ok?`<button class="btn primary selectUnit" data-unit="${u.id}">Elegir ${u.name.replace('Cabaña ','')}</button>`:'<div class="notice error">No disponible para estas fechas.</div>'}${lateOption}</div></article>`;
    }).join('');

    stopPaymentWatch();paymentStatusNotice().classList.add('hidden');
    $('availability').classList.remove('hidden');
    $('bookingFlow').classList.add('hidden');
    document.querySelectorAll('.selectUnit').forEach(btn=>btn.onclick=()=>selectUnit(btn.dataset.unit,baseQuote));
    document.querySelectorAll('.selectLateUnit').forEach(btn=>btn.onclick=()=>selectUnit(btn.dataset.unit,lateQuote));
    document.querySelectorAll('[data-gallery]').forEach(btn=>btn.onclick=()=>openGallery(btn.dataset.gallery,btn));
    $('availability').scrollIntoView({behavior:'smooth'});
  } catch(e) {
    $('searchMessage').innerHTML=`<div class="notice error">No pudimos actualizar tarifas/disponibilidad: ${e.message}</div>`;
  } finally {
    $('searchBtn').disabled=false;
    $('searchBtn').textContent='Ver disponibilidad';
  }
};

function selectUnit(id,quote=selectedQuote) {
  stopPaymentWatch();currentPreBooking=null;paymentStatusNotice().classList.add('hidden');
  $('bookingFlow').classList.remove('payment-active','summary-expanded');$('summaryToggle').classList.add('hidden');
  selectedQuote={...quote};
  selectedUnit=config.units.find(u=>u.id===id);
  if(typeof window.fbq === 'function') window.fbq('track', 'InitiateCheckout', {content_category:'alojamiento',currency:'ARS'});
  window.omBookingAnalytics?.('begin_checkout',{currency:'ARS',value:Number(selectedQuote?.total||0),items:[{item_id:String(id),item_name:selectedUnit.name,quantity:1}]});
  $('summaryUnit').textContent=selectedUnit.name;
  renderSummary();
  $('checkoutPhotoWrap').classList.add('hidden');
  $('checkoutDates').classList.add('hidden');
  $('checkoutStayMeta').classList.add('hidden');
  $('bookingFlow').classList.remove('hidden');
  $('formStage').classList.remove('hidden');
  $('paymentStage').classList.add('hidden');
  $('successStage').classList.add('hidden');
  $('bookingFlow').scrollIntoView({behavior:'smooth'});
}

// Validación internacional de contacto: normalizar siempre a E.164.
function parseGuestPhone(){
  const raw=$('phone').value.trim();
  const country=$('phoneCountry').value;
  if(!raw) throw new Error('Ingresá un teléfono de contacto.');
  if(!/^[+0-9 () .-]+$/.test(raw) || (raw.includes('+') && !raw.startsWith('+')) || (raw.match(/\+/g)||[]).length>1)
    throw new Error('El número solo puede contener cifras, espacios, guiones y un + al comienzo.');
  if(country==='OTHER' && !raw.startsWith('+'))
    throw new Error('Para otro país, ingresá el prefijo internacional con +. Ej.: +44…');
  if(!window.libphonenumber || !window.libphonenumber.parsePhoneNumberFromString){
    throw new Error('No se pudo cargar la verificación de teléfonos. Actualizá la página e intentá nuevamente.');
  }
  const parsed=window.libphonenumber.parsePhoneNumberFromString(raw,country==='OTHER'?undefined:country);
  if(!parsed || !parsed.isPossible() || !/^\+[1-9][0-9]{7,14}$/.test(parsed.number)){
    throw new Error('Revisá el prefijo y la cantidad de cifras del teléfono.');
  }
  // En Argentina, un teléfono móvil internacional incluye el 9 después del +54.
  // Los teléfonos fijos siguen siendo válidos como número de contacto.
  if(parsed.number.startsWith('+54') && !/^\+54(?:9)?[1-9][0-9]{9}$/.test(parsed.number)){
    throw new Error('Revisá el código de área y el número argentino.');
  }
  return parsed.number;
}
$('phone').addEventListener('input',()=>{ $('phoneError').style.display='none'; $('phone').removeAttribute('aria-invalid'); });
$('phoneCountry').addEventListener('change',()=>{
  const hints={AR:'Ej.: 11 15 1234 5678',UY:'Ej.: 099 123 456',BR:'Ej.: 11 91234 5678',CL:'Ej.: 9 1234 5678',PY:'Ej.: 0981 123456',US:'Ej.: 415 555 2671',ES:'Ej.: 612 345 678',OTHER:'Ej.: +44 7700 900123'};
  $('phone').placeholder=hints[$('phoneCountry').value];
  $('phoneError').style.display='none';
});

$('acceptTerms').addEventListener('change',()=>{ if($('acceptTerms').checked) $('termsError').style.display='none'; });


function confirmAdditionalBooking(args){
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.style.cssText='width:min(92vw,440px);max-height:85vh;overflow:auto;border:1px solid #dedfd4;border-radius:18px;padding:24px;background:#fffdf8;color:#263529;box-shadow:0 12px 45px #0003';
    dialog.setAttribute('aria-labelledby','duplicateTitle');
    dialog.innerHTML='<h2 id="duplicateTitle" style="margin-top:0">Ya tenés una solicitud vigente</h2><p>Encontramos una solicitud pendiente para fechas que coinciden con las que elegiste.</p><p>Si querés retomar la anterior, podés usar el enlace que te enviamos por correo. Si querés reservar ambas cabañas, podés seguir con esta nueva solicitud.</p><div style="display:grid;gap:10px;margin-top:18px"><button type="button" class="btn secondary" data-action="recover">Recuperar mi solicitud anterior</button><button type="button" class="btn primary" data-action="continue">Continuar con la nueva reserva</button><button type="button" class="btn ghost" data-action="close">Volver</button></div><div data-help hidden style="margin-top:16px;padding:14px;background:#f3f1e9;border-radius:12px"><strong>Buscá el correo de Om Shanti</strong><p class="small">Usá el botón «Continuar mi reserva» del email de pago pendiente. Revisá también correo no deseado. Si necesitás que te reenviemos el enlace, escribinos por WhatsApp.</p><a class="btn secondary" style="display:inline-block;margin-top:8px" href="https://cabanasomshanti.com/mensajeriawhatsapp/" target="_blank" rel="noopener noreferrer">Pedir ayuda por WhatsApp</a><div data-saved></div></div>';
    document.body.appendChild(dialog);
    let finished=false;
    const finish=value=>{if(finished)return;finished=true;dialog.close();dialog.remove();resolve(value)};
    dialog.querySelector('[data-action=continue]').onclick=()=>finish(true);
    dialog.querySelector('[data-action=close]').onclick=()=>finish(false);
    dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false)});
    dialog.querySelector('[data-action=recover]').onclick=async()=>{
      const help=dialog.querySelector('[data-help]');help.hidden=false;
      const saved=dialog.querySelector('[data-saved]');
      const token=typeof window.omBookingRecoveryToken==='function'?window.omBookingRecoveryToken():null;
      if(!token||!saved)return;
      try{
        const {data,error}=await db.rpc('get_pending_booking_by_token',{p_token:token});
        if(!error&&data?.ok&&!data.proof_path&&data.checkin<args.p_checkout&&data.checkout>args.p_checkin&&
          (String(data.guest_email).toLowerCase()===args.p_guest_email.toLowerCase()||data.guest_phone===args.p_guest_phone)){
          const link=document.createElement('a');link.className='btn primary';link.style.cssText='display:block;margin-top:12px';
          link.textContent='Abrir enlace guardado en este navegador';link.href='/reservar/?token='+encodeURIComponent(token);
          saved.replaceChildren(link);
        }
      }catch(_){}
    };
    dialog.showModal();
  });
}

$('continueBtn').onclick=async()=>{
  if(!$('acceptTerms').checked){
    $('termsError').style.display='block';
    $('acceptTerms').focus();
    return;
  }
  if(!$('name').value.trim()||!$('email').value.trim()||!$('phone').value.trim()) {
    alert('Completá nombre, email y teléfono.'); return;
  }
  const email=$('email').value.trim();
  if(!$('email').checkValidity() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
    alert('Revisá el correo electrónico antes de continuar.'); $('email').focus(); return;
  }
  let normalizedPhone;
  try {
    normalizedPhone=parseGuestPhone();
    $('phoneError').style.display='none';
    $('phone').removeAttribute('aria-invalid');
  } catch(phoneError){
    $('phoneError').textContent=phoneError.message;
    $('phoneError').style.display='block';
    $('phone').setAttribute('aria-invalid','true');
    $('phone').focus();
    return;
  }
  if(!selectedUnit || !selectedQuote) return;

  $('continueBtn').disabled=true;
  $('continueBtn').textContent='Reservando las fechas…';
  try {
    const requestArgs = {
      p_unit_id: selectedUnit.id,
      p_guest_name: $('name').value.trim(),
      p_guest_email: $('email').value.trim(),
      p_guest_phone: normalizedPhone,
      p_checkin: selectedQuote.checkin,
      p_checkout: selectedQuote.checkout,
      p_guests: selectedQuote.guests,
      p_late_checkout: selectedQuote.lateCheckout,
      p_pet: $('pet').value === 'true',
      p_notes: $('notes').value.trim() || null,
      p_duplicate_acknowledged:false
    };
    let {data:result,error:createError}=await db.rpc('om_create_booking_request_checked',requestArgs);
    if(createError) throw new Error(createError.message);
    if(result?.duplicate_pending){
      if(!await confirmAdditionalBooking(requestArgs))return;
      ({data:result,error:createError}=await db.rpc('om_create_booking_request_checked',{...requestArgs,p_duplicate_acknowledged:true}));
      if(createError)throw new Error(createError.message);
    }
    if(!result?.booking_id||!result.payment_recovery_token)throw new Error('No se pudo obtener la solicitud.');

    currentPreBooking = result;
        // Meta CAPI - captura de atribucion; respeta la preferencia global de privacidad del navegador.
    if (
      result.payment_recovery_token &&
      result.booking_id &&
      navigator.globalPrivacyControl !== true
    ) {
      void (async () => {
        try {
          function getMetaCookie(name) {
            const cookie = document.cookie
              .split('; ')
              .find(item => item.startsWith(name + '='));

            return cookie
              ? decodeURIComponent(cookie.slice(name.length + 1))
              : null;
          }

          const fbp = getMetaCookie('_fbp');
          const fbc = getMetaCookie('_fbc');

          if (!fbp && !fbc) return;

          await fetch(
            SUPABASE_URL + '/functions/v1/om-meta-capi',
            {
              method: 'POST',
              headers: {
                apikey: SUPABASE_KEY,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                action: 'capture',
                booking_id: result.booking_id,
                recovery_token: result.payment_recovery_token,
                fbp: fbp,
                fbc: fbc
              }),
              keepalive: true,
              signal: AbortSignal.timeout(5000)
            }
          );
        } catch {
          // La medicion nunca interrumpe la reserva.
        }
      })();
    }
    // Analytics is best-effort; a tracking failure must not stop the booking.
    if(result.payment_recovery_token && typeof window.omBookingAnalyticsIdentity==='function'){
      void (async()=>{
        try{
          const identity=await window.omBookingAnalyticsIdentity();
          if(!identity)return;
          await fetch(SUPABASE_URL+'/functions/v1/om-ga4-booking',{
            method:'POST',headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},
            body:JSON.stringify({action:'capture',booking_id:result.booking_id,recovery_token:result.payment_recovery_token,...identity}),
            signal:AbortSignal.timeout(5000)
          });
        }catch(e){}
      })();
    }
    window.omBookingAnalytics?.('booking_request_created',{currency:'ARS',value:Number(result.total_amount||0)});

    if(result.payment_recovery_token) {
      const recoveryUrl = `${window.location.pathname}?token=${encodeURIComponent(result.payment_recovery_token)}`;
      if(typeof window.omSetBookingRecoveryToken==='function') window.omSetBookingRecoveryToken(result.payment_recovery_token);
      else window.history.replaceState(null, '', recoveryUrl);

      try {
        await triggerBookingEmail(
          result.booking_id,
          'booking_payment_pending',
          null,
          result.payment_recovery_token
        );
      } catch(emailError) {
        console.warn('La pre-reserva se creó, pero falló el email para retomarla:', emailError);
      }
    }

    const previousTotal = Number(selectedQuote.total);
    const previousDeposit = Number(selectedQuote.deposit);
    selectedQuote.originalAmount=Number(result.original_amount??result.total_amount);
    selectedQuote.discountPercent=Number(result.discount_percent||0);
    selectedQuote.discountAmount=Number(result.discount_amount||0);
    selectedQuote.stayDiscountId=result.stay_discount_id||null;
    selectedQuote.total = Number(result.total_amount);
    selectedQuote.deposit = Number(result.deposit_amount);
    selectedQuote.base = Number(result.base_amount);
    selectedQuote.extra = Number(result.extra_guest_amount);
    selectedQuote.lateCheckout = Boolean(result.late_checkout);
    selectedQuote.lateCheckoutAmount = Number(result.late_checkout_amount || 0);
    selectedQuote.depositPercent = Number(result.deposit_percent ?? selectedQuote.depositPercent ?? config.rates.deposit_percent);
    renderSummary();
    $('paymentAmount').textContent = ARS(result.deposit_amount);

    showPaymentStage(result.expires_at);
    $('formStage').classList.add('hidden');
    $('paymentStage').classList.remove('hidden');
    $('step3').classList.add('active');
    if(previousTotal !== selectedQuote.total || previousDeposit !== selectedQuote.deposit) {
      alert(`La tarifa se actualizó mientras realizabas la consulta. Total anterior: ${ARS(previousTotal)}. Nuevo total: ${ARS(selectedQuote.total)}. Nueva seña: ${ARS(selectedQuote.deposit)}. Revisá los importes antes de realizar la transferencia. Si preferís no continuar, podés dejar vencer la solicitud sin pagar.`);
    }
    openPaymentGuide();
    startPaymentWatch();
  } catch(err) {
    alert('No pudimos reservar temporalmente las fechas: ' + err.message);
  } finally {
    $('continueBtn').disabled=false;
    $('continueBtn').textContent='Continuar';
  }
};

$('submitBtn').onclick = async () => {
  if(!currentPreBooking) {
    alert('No encontramos la pre-reserva. Volvé a consultar disponibilidad.');
    return;
  }

  const proof = $('proofFile').files[0];
  if(!proof){
    showPaymentFeedback('Seleccioná un comprobante antes de continuar.');
    return;
  }

  $('submitBtn').disabled=true;
  $('submitBtn').textContent='Subiendo comprobante…';

  try {
    if(!await verifyPaymentStillAllowed())return;
    const emailToken = crypto.randomUUID();
    await uploadProof(currentPreBooking.booking_id, proof, emailToken);
    stopPaymentWatch();paymentStatusNotice().classList.add('hidden');
    window.omBookingAnalytics?.('payment_receipt_submitted',{booking_status:'pending_verification'});

    // El email se dispara recién cuando ya recibimos el comprobante.
    // Desde este momento la reserva queda pendiente de verificación, sin vencimiento automático.
    try {
      await triggerBookingEmail(currentPreBooking.booking_id, 'booking_created', emailToken);
    } catch(emailError) {
      console.warn('El comprobante se recibió, pero falló el email automático:', emailError);
    }

    $('bookingId').textContent = currentPreBooking.booking_id;
    if(typeof window.omClearBookingRecoveryToken==='function') window.omClearBookingRecoveryToken();
    else window.history.replaceState(null, '', window.location.pathname);
    if(paymentCountdownInterval) clearInterval(paymentCountdownInterval);
    $('bookingFlow').classList.remove('payment-active');
    $('checkoutPhotoWrap').classList.add('hidden');
    $('checkoutDates').classList.add('hidden');
    $('checkoutStayMeta').classList.add('hidden');
    $('paymentSummaryBrief').classList.add('hidden');
    $('summaryToggle').classList.add('hidden');
    $('paymentStage').classList.add('hidden');
    $('successStage').classList.remove('hidden');
    $('step4').classList.add('active');
    requestAnimationFrame(() => $('successStage').scrollIntoView({behavior:'smooth',block:'start'}));
    // El comprobante NO equivale a pago confirmado: no enviar Purchase aquí.
    if(typeof window.fbq === 'function') window.fbq('trackCustom', 'BookingProofSubmitted', {booking_status:'pending_verification'});
  } catch(err) {
    showPaymentFeedback('No pudimos completar la solicitud: ' + err.message);
    if(paymentWatchActive)void verifyPaymentStillAllowed();
  } finally {
    $('submitBtn').disabled=false;
    $('submitBtn').textContent='Enviar comprobante';
  }
};

init();
