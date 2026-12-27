
'use strict';
const $=id=>document.getElementById(id);
function applyTheme(dark){
  document.documentElement.classList.toggle('dark',dark);
  document.querySelector('meta[name="theme-color"]').content=dark?'#1d1f23':'#ffffff';
  $('adminTheme').setAttribute('aria-pressed',String(dark));
  $('adminTheme').title=dark?'Gunakan mode terang':'Gunakan mode gelap';
}
applyTheme(document.documentElement.classList.contains('dark'));
$('adminTheme').onclick=()=>{
  const dark=!document.documentElement.classList.contains('dark');
  applyTheme(dark);
  try{localStorage.setItem('stokin_admin_theme',dark?'dark':'light')}catch{}
};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const labels={pending:'Menunggu',active:'Aktif',expired:'Kedaluwarsa',suspended:'Dinonaktifkan',rejected:'Ditolak'};
const amount=49000;
const rupiah=n=>'Rp'+n.toLocaleString('id-ID');
const monthKey=t=>new Date(new Date(t).getTime()+7*3600000).toISOString().slice(0,7);
const format=t=>new Date(t).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'})+' WIB';
let client,report,view='customers',busy=false,selected,timer,version=0;
function reset(){
  version++;
  report=selected=null;
  $('panel').hidden=$('logout').hidden=true;
  $('login').hidden=false;
  $('toast').textContent='';
  $('credentials').reset();
  $('modal').close();
  $('toast').hidden=true;
  for(const id of ['metrics','income','calculation','identity','records','body','target','count','notice','error'])$(id).textContent='';
  $('search').value=$('filter').value=$('month').value='';
  view='customers';
}
function flash(text){
  $('toast').textContent=text;
  $('toast').hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>$('toast').hidden=true,3500);
}
function render(){
  const clients=report.customers;
  $('metrics').innerHTML=[['','Total pelanggan'],['pending','Menunggu'],['active','Aktif'],['expired','Kedaluwarsa']]
    .map(([key,name])=>`<div class="stat"><small>${name}</small><b>${clients.filter(c=>!key||c.status===key).length}</b></div>`).join('');
  if(!$('month').value)$('month').value=monthKey(report.now);
  renderList();
}
function actions(c){
  const button=(action,text,cls='')=>`<button class="${cls}" data-action="${action}" data-id="${esc(c.id)}">${text}</button>`;
  if(['suspended','rejected'].includes(c.status))return button('restore',c.status==='rejected'?'Tinjau kembali':'Pulihkan','lite');
  const pending=c.status==='pending';
  const payable=c.verified&&(pending||c.until);
  return (payable?button('pay',pending?'Konfirmasi':'Perpanjang','primary'):'')+
    (c.until?button('remind','Ingatkan','lite'):'')+
    (pending?button('reject','Tolak'):button('suspend','Nonaktifkan'));
}
function renderList(){
  if(!report)return;
  const q=$('search').value.trim().toLowerCase(),filter=$('filter').value;
  const payments=report.payments.filter(p=>monthKey(p.time)===$('month').value);
  $('income').textContent=rupiah(payments.length*amount);
  $('calculation').textContent=`${payments.length} pembayaran tercatat × ${rupiah(amount)}`;
  $('filterLabel').hidden=view==='payments';
  $('search').placeholder=view==='payments'?'Email atau referensi':'Email';
  for(const id of ['customers','payments'])$(id).setAttribute('aria-pressed',id===view);
  const rows=view==='payments'
    ?payments.filter(p=>`${p.email} ${p.reference}`.toLowerCase().includes(q)).map(p=>
      `<div class="row line"><div><strong>${esc(p.email)}</strong><small>Ref. ${esc(p.reference)} · ${format(p.time)}</small></div><b>${rupiah(amount)}</b></div>`)
    :report.customers.filter(c=>(!filter||c.status===filter)&&String(c.email).toLowerCase().includes(q)).map(c=>{
      const detail=!c.verified?'Email belum dikonfirmasi':c.until?'Akhir masa akses '+format(c.until):
        c.status==='active'?'Akun lama · Tanpa batas waktu':'Terdaftar '+format(c.created);
      return `<div class="row line"><div><strong>${esc(c.email)}</strong><br>
        <span class="pill ${c.status==='active'?'lite':'bad'}">${labels[c.status]}</span><small>${detail}</small></div>
        <div class="actions">${actions(c)}</div></div>`;
    });
  $('records').innerHTML=rows.join('');
  $('count').textContent=rows.length?`${rows.length} ${view==='payments'?'pembayaran':'pelanggan'} ditampilkan`:'Tidak ada data yang cocok.';
}
function openAction(action,c){
  selected={action,c};
  const title={pay:c.status==='pending'?'Konfirmasi pembayaran':'Perpanjang satu bulan',
    reject:'Tolak permintaan',suspend:'Nonaktifkan akses',restore:c.status==='rejected'?'Kembalikan ke antrean':'Pulihkan akses',
    remind:'Pengingat WhatsApp'}[action];
  const content={
    pay:`<p>${rupiah(amount)} untuk satu bulan. Sisa masa aktif tetap dihitung.</p>
      <label>Referensi transaksi<input name="receipt" required maxlength="100" autocomplete="off" placeholder="Kode unik dari mutasi rekening"></label>
      <label class="verify"><input type="checkbox" required>Saya sudah memeriksa bahwa pembayaran masuk untuk akun ini.</label>`,
    reject:'<p>Permintaan ditolak. Anda dapat mengembalikannya ke antrean untuk ditinjau kembali.</p>',
    suspend:'<p>Akses cloud akan dihentikan. Data stok tetap tersimpan dan masa langganan tetap berjalan.</p>',
    restore:'<p>Pembatasan dicabut tanpa tambahan masa aktif. Akun yang belum membayar tetap menunggu pembayaran.</p>',
    remind:`<label>Nomor WhatsApp pelanggan<input name="phone" type="tel" inputmode="tel" required autocomplete="off" placeholder="08… atau +62…"></label>
      <p>Periksa nomor penerima sebelum mengirim. Nomor hanya dipakai untuk membuka draf ini.</p>`};
  $('title').textContent=title;
  $('target').textContent=c.email;
  $('body').innerHTML=content[action];
  $('submit').textContent=action==='remind'?'Buka WhatsApp':title;
  $('error').textContent='';
  $('modal').showModal();
}
async function request(params={}){
  const {data,error}=await client.rpc('stokin_admin',params);
  if(error)throw error;
  return data;
}
async function run(task){
  if(busy)return;
  busy=true;
  const token=version;
  $('notice').textContent=$('error').textContent='';
  for(const id of ['signin','refresh','submit','cancel','logout'])$(id).disabled=true;
  try{
    const result=await task();
    if(token!==version)return;
    report=result;
    $('login').hidden=true;
    $('panel').hidden=$('logout').hidden=false;
    render();
    if($('modal').open){$('modal').close();flash('Perubahan tersimpan.')}
  }catch(err){
    if(token!==version)return;
    const msg=({invalid_credentials:'Email atau kata sandi salah.',PGRST202:'Fungsi admin belum tersedia. Jalankan skema Supabase terbaru.',
      '42501':'Akses ditolak. Gunakan akun admin terverifikasi.','23505':'Referensi sudah tercatat. Periksa riwayat sebelum mencoba lagi.'})[err.code]||err.message;
    if(!report||err.code==='42501'||err.code==='PGRST301'){
      reset();
      await client.auth.signOut({scope:'local'}).catch(()=>{});
    }
    $($('modal').open?'error':'notice').textContent=msg;
  }finally{
    busy=false;
    for(const id of ['signin','refresh','submit','cancel','logout'])$(id).disabled=false;
  }
}
$('credentials').onsubmit=e=>{
  e.preventDefault();
  run(async()=>{
    const f=Object.fromEntries(new FormData(e.target));
    const {error}=await client.auth.signInWithPassword(f);
    if(error)throw error;
    $('credentials').reset();
    $('identity').textContent=f.email;
    return request();
  });
};
$('records').onclick=e=>{
  const b=e.target.closest('[data-action]');
  if(!b||busy||!report)return;
  const c=report.customers.find(c=>c.id===b.dataset.id);
  if(c)openAction(b.dataset.action,c);
};
$('actionForm').onsubmit=e=>{
  e.preventDefault();
  const {action,c}=selected;
  const form=new FormData(e.target);
  if(action==='remind'){
    const phone=form.get('phone').replace(/[\s()+-]/g,'').replace(/^0/,'62');
    if(!/^628\d{7,12}$/.test(phone))return $('error').textContent='Periksa nomor WhatsApp Indonesia.';
    const msg=`Halo, masa langganan StokIn Anda ${c.status==='expired'?'telah berakhir':'akan berakhir'} pada ${format(c.until)}. Biaya perpanjangan Rp49.000 per bulan. Silakan balas jika ingin melanjutkan.`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`,'_blank','noopener,noreferrer');
    $('modal').close();
    return;
  }
  run(()=>request({operation:action,customer_id:c.id,receipt:form.get('receipt')?.trim()||null,expected_until:c.until}));
};
$('cancel').onclick=()=>$('modal').close();
$('modal').oncancel=e=>{if(busy)e.preventDefault()};
$('modal').onclose=()=>{$('body').textContent='';selected=null};
$('search').oninput=$('filter').onchange=$('month').onchange=renderList;
for(const id of ['customers','payments'])$(id).onclick=()=>{view=id;renderList()};
$('refresh').onclick=()=>run(()=>request());
$('logout').onclick=async()=>{
  reset();
  const {error}=await client.auth.signOut({scope:'local'});
  if(error)location.reload();
};
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
try{
  const cfg=window.STOKIN_CONFIG;
  client=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{
    auth:{storageKey:'stokin-admin',persistSession:false,detectSessionInUrl:false}
  });
  client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'&&report)reset()});
}catch{
  $('signin').disabled=true;
  $('notice').textContent='Koneksi Supabase tidak tersedia. Periksa jaringan dan muat ulang.';
}
