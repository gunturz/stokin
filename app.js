
'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const uid=()=>crypto.randomUUID();
const empty=()=>({items:[],cats:[],history:[],shop:''});
function demo(){
  const data={
  shop:'Warung Melati',cats:['Sembako','Minuman','Camilan'],history:[],
  items:[['Beras 5 kg',12,18,'pak',3,68000,74000],['Minyak goreng',8,18,'liter',4,17000,19000],
    ['Air mineral',4,24,'dus',5,32000,37000],['Biskuit cokelat',12,20,'bungkus',6,5500,7000],
    ['Gula pasir',0,15,'kg',3,16000,18000]].map(([name,qty,target,unit,min,cost,price],i)=>
      ({id:uid(),name,qty,target,unit,min,cost,price,cat:['Sembako','Sembako','Minuman','Camilan','Sembako'][i]}))
  };
  data.items.forEach((item,index)=>{
    record(data,item,item.qty,'Stok awal contoh');
    data.history[0].time=new Date(Date.now()-(6-index)*3600000).toISOString();
  });
  return data;
}
const number=n=>Number.isSafeInteger(n)&&n>=0&&n<=999999999;
const valid=s=>typeof s==='string'&&s.trim()&&s.length<=120;
function normalize(data){
  const fail=()=>{throw Error('Format atau isi data tidak valid. Periksa berkas cadangan.')};
  if(!data||!Array.isArray(data.cats)||!Array.isArray(data.items)) fail();
  data.history??=[]; data.shop??='';
  if(!Array.isArray(data.history)||typeof data.shop!=='string'||!data.cats.every(valid)
    || new Set(data.cats).size!==data.cats.length) fail();
  const ids=new Set(),names=new Set();
  for(const x of data.items){
    x.id=String(x.id??''); x.target??=x.min+1; x.cost??=0; x.price??=0;
    const key=JSON.stringify([x.cat,String(x.name).toLowerCase()]);
    if(!valid(x.name)||!valid(x.unit)||!data.cats.includes(x.cat)||!valid(x.id)||ids.has(x.id)
      ||names.has(key)||![x.qty,x.min,x.target,x.cost,x.price].every(number)||x.target<=x.min) fail();
    ids.add(x.id); names.add(key);
  }
  for(const h of data.history) if(!valid(h.name)||!valid(h.unit)||!valid(h.reason)||!number(h.after)
    || !number(Math.abs(h.delta))||!Number.isFinite(Date.parse(h.time))) fail();
  return data;
}
let mode='',key='',state=empty(),revision=0,dirty=false,conflict=false,busy=false;
let db,user,channel,epoch=0,page=0,query='',category='',from='',to='',install,timer;
const localKey='stokin_p5_v1';
const cfg=window.STOKIN_CONFIG;
function toast(msg){
  $('toast').textContent=msg;$('toast').hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3500);
}
function status(message=''){
  $('status').textContent=({demo:'Demo · Data contoh',local:'Lokal · Perangkat ini',
    cloud:conflict?'Konflik data':dirty?'Belum tersinkron':!navigator.onLine?'Offline':busy?'Menyinkronkan…':'Tersinkron'})[mode]||'';
  $('notice').innerHTML=conflict?`Ada perubahan di perangkat lain. Unduh cadangan lokal sebelum memuat versi server.
    <button data-do="backup">Unduh JSON</button><button data-do="reload">Muat versi server</button>`:
    message?`${esc(message)} <button data-do="retry">Coba lagi</button>`:'';
}
function save(data,rev,pending){
  const normalized=normalize(data);
  localStorage.setItem(key,JSON.stringify({...normalized,_revision:rev,_pending:pending}));
  state=normalized;revision=rev;dirty=pending;
}
function commit(change,successMessage){
  if(conflict||busy) throw Error('Tunggu sinkronisasi atau selesaikan konflik terlebih dahulu.');
  const old=localStorage.getItem(key);
  if(old&&JSON.parse(old)._version!==state._version) throw Error('Data di tab lain berubah. Muat ulang halaman.');
  const copy=structuredClone(state);
  change(copy);copy._version=uid();
  save(copy,revision,mode==='cloud');
  $('modal').close();render();toast(successMessage||(mode==='cloud'?'Tersimpan di perangkat':'Tersimpan'));
  if(dirty) sync();
}
async function sync(discard=false){
  if(mode!=='cloud'||busy||(conflict&&!discard)) return;
  const token=epoch,owner=user.id,base=localStorage.getItem(key);
  function unchanged(){
    if(token!==epoch)return false;
    if(localStorage.getItem(key)!==base){
      status('Stok di tab lain berubah. Muat ulang halaman untuk melanjutkan.');
      return false;
    }
    return true;
  }
  busy=true;status();
  try{
    const table=()=>db.from('stokin_inventory');
    const {data:remote,error}=await table().select('revision,payload').eq('owner_id',owner).maybeSingle();
    if(!unchanged())return;
    if(error)throw error;
    if(!remote){
      const access=await getAccess();
      if(!unchanged())return;
      if(access!=='active'){waiting(user.email,true,access);return}
    }
    if(dirty&&!discard&&remote?.payload._version!==state._version){
      if((remote?.revision||0)!==revision){conflict=true;return}
      const payload={...state};delete payload._pending;delete payload._revision;
      const next={owner_id:owner,revision:revision+1,payload};
      const request=revision?table().update(next).eq('owner_id',owner).eq('revision',revision):table().insert(next);
      const result=await request.select('revision').single();
      if(!unchanged())return;
      if(['PGRST116','23505'].includes(result.error?.code)){conflict=true;return}
      if(result.error)throw result.error;
      save(state,next.revision,false);
    }else{
      if(!dirty&&!discard&&(remote?.revision||0)===revision)return;
      if(($('modal').open||$('transaction')?.dataset.edited)&&!discard){
        status('Ada pembaruan. Tutup formulir dan sinkronkan lagi.');return;
      }
      save(remote?.payload||empty(),remote?.revision||0,false);
    }
    conflict=false;
    if(!$('modal').open)render();
  }catch(err){
    if(token===epoch)status(err.code==='PGRST205'?'Tabel StokIn belum tersedia. Jalankan SQL terbaru di Supabase.':
      'Sinkronisasi gagal. Periksa koneksi dan konfigurasi database. Salinan lokal tetap disimpan.');
  }finally{
    if(token===epoch){busy=false;if(!$('notice').textContent||conflict)status();else $('status').textContent='Belum tersinkron'}
  }
}
function leave(){
  epoch++;if(channel)db.removeChannel(channel);channel=null;
  busy=dirty=conflict=false;revision=0;mode=key=query=category=from=to='';page=0;
  state=empty();$('modal').close();status();
}
function start(kind){
  leave();mode=kind;
  key=kind==='local'?localKey:kind==='demo'?'stokin_demo_v3':'stokin_user_'+user.id;
  const stored=JSON.parse(localStorage.getItem(key)||'null');
  state=normalize(stored||(kind==='demo'?demo():empty()));
  revision=state._revision||0;dirty=kind==='cloud'&&!!state._pending;
  if(!stored)save(state,0,false);
  render();status();
  if(kind==='cloud'){
    channel=db.channel('inventory-'+user.id).on('postgres_changes',{event:'*',schema:'public',
      table:'stokin_inventory',filter:'owner_id=eq.'+user.id},()=>sync()).subscribe();
    sync();
  }
}


const btn=(action,title,cls='',id='')=>`<button type="button" class="${cls}" data-do="${action}" data-id="${esc(id)}">${title}</button>`;
const money=n=>'Rp'+n.toLocaleString('id-ID');
const low=()=>state.items.filter(x=>x.qty<=x.min).sort((a,b)=>a.qty-b.qty);
const date=t=>new Date(t).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'});
const day=t=>new Date(t).toLocaleDateString('sv-SE');
const activity=()=>state.history.filter(h=>(!from||day(h.time)>=from)&&(!to||day(h.time)<=to));
const options=(values,selected)=>values.map(s=>`<option ${s===selected?'selected':''} value="${esc(s)}">${esc(s)}</option>`).join('');
const field=(label,name,value='',type='text',extra='')=>`<label>${label}<input required name="${name}" type="${type}" value="${esc(value)}" ${type==='number'?'min="0" max="999999999" step="1"':'maxlength="120"'} ${extra}></label>`;
const info=`<details><summary>Tentang & kontak</summary><p>StokIn membantu pemilik usaha mencatat persediaan, memantau barang keluar dan menyusun daftar belanja.</p>
<a class="lite" href="https://wa.me/6285773619792" target="_blank" rel="noopener noreferrer">WhatsApp Guntur · 085773619792</a></details>
<details><summary>Privasi & ketentuan layanan</summary><p>Mode lokal dan demo menyimpan data di browser ini sampai dihapus. Akun menggunakan email untuk autentikasi Supabase dan menyimpan data usaha di database serta perangkat. Keluar dari akun menghapus salinan yang sudah tersinkron di perangkat ini. Hindari memasukkan data pribadi pelanggan. Berkas ekspor memuat data usaha.</p>
<p>Berbagi daftar belanja membuka WhatsApp dengan teks daftar. Periksa penerima sebelum mengirim. Langganan cloud diperpanjang secara manual. Anda bisa berhenti kapan saja dengan tidak memperpanjang. WhatsApp membuka draf berisi email akun untuk verifikasi pembayaran manual oleh Guntur. Periksa rincian sebelum membayar. Untuk pembatalan atau pengembalian dana, hubungi admin. Hubungi Guntur untuk bantuan atau permintaan penghapusan akun.</p></details>`;

function landing(){
  document.querySelector('nav').hidden=true;
  $('main').innerHTML=`<div class="welcome">
    <aside class="intro">
      <img src="icons/shop.svg" alt="" width="480" height="320">
      <h2>Stok terpantau,<br>belanja lebih terencana.</h2>
      <p>Catat barang masuk dan keluar, lalu lihat apa saja yang perlu dibeli untuk toko Anda.</p>
    </aside>
    <div class="access">
      <div class="switcher" role="group" aria-label="Akses akun">
        ${btn('login','Masuk')}${btn('signup','Daftar')}
      </div>
      <div id="authPanel"></div>
      <div class="divider">atau</div>
      ${btn('demo','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5-3.5z" fill="currentColor" stroke-linejoin="round"/></svg>Coba demo tanpa daftar','wide demoBtn')}
      ${btn('local','Buka stok lokal di perangkat ini','textBtn localBtn')}
    </div>
  </div><footer class="help">${info}<a href="./admin.html">Masuk admin</a></footer>`;
  authForm('login');
}
const navNames=['Beranda','Barang','Transaksi','Riwayat','Akun'];
const paths=['M3 10 12 3 21 10V21H15V14H9V21H3Z','M3 7 12 2 21 7V17L12 22 3 17Z M3 7 12 12 21 7 M12 12V22 M8 5 16 9','M3 3H21V21H3Z M7 12H17 M12 7V17','M3 12A9 9 0 1 0 6 5L3 8M3 3V8H8 M12 7V12L16 15','M8 7A4 4 0 1 0 16 7 4 4 0 1 0 8 7 M4 21V19Q4 14 12 14T20 19V21Z'];
function render(){
  if(!mode)return landing();
  document.querySelector('nav').hidden=false;
  $('tabs').innerHTML=navNames.map((n,i)=>btn('tab',`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[i]}"/></svg>${n}`,page===i?'lite':'',i)).join('');
  $('main').innerHTML=[dashboard,products,transactions,historyView,account][page]();
}
function dashboard(){
  const list=low(),items=state.items;
  const total=prop=>items.reduce((sum,x)=>sum+x.qty*x[prop],0);
  const gain=items.reduce((s,x)=>s+(x.price&&x.cost?(x.price-x.cost)*x.qty:0),0);
  return `<section class="hero row"><div><small>${mode==='demo'?'DEMO · DATA CONTOH':'RINGKASAN STOK'}</small>
    <h1>${esc(state.shop||'Persediaan saya')}</h1><p>${!items.length?'Mulai dengan menambahkan barang pertama.':list.length?`${list.length} jenis barang mencapai batas minimum.`:'Semua stok di atas batas minimum.'}</p></div>
    ${items.length?btn('move','＋ Catat transaksi'):btn('item','＋ Tambah barang')}</section>
    <div class="stats">${[['Jenis barang',items.length],['Kategori',state.cats.length],['Menipis',list.filter(x=>x.qty).length],['Habis',list.filter(x=>!x.qty).length]].map(([l,n])=>`<div class="stat"><small>${l}</small><b>${n}</b></div>`).join('')}</div>
    <div class="grid"><div><section><h2>Daftar belanja</h2><p class="mut">Saat stok mencapai batas minimum, saran beli dihitung dari target dikurangi sisa stok.</p>
    ${list.map(x=>`<div class="line row"><div><strong>${esc(x.name)}</strong><small>Sisa ${x.qty} · Target ${x.target}</small></div>
    ${btn('in',`＋ ${x.target-x.qty} ${esc(x.unit)}`,'lite',x.id)}</div>`).join('')||'<small>Belum ada barang yang perlu dibeli.</small>'}
    ${list.length?`<p></p><div class="actions">${btn('share','Bagikan via WhatsApp','primary')}${btn('lowcsv','Unduh CSV')}</div>`:''}</section>
    <section><h2>Nilai persediaan</h2><div class="row line">Modal <b>${money(total('cost'))}</b></div><div class="row line">Potensi laba kotor <b>${money(gain)}</b></div>
    <small>Perkiraan laba hanya untuk barang dengan kedua harga terisi dan di atas nol, jika seluruh stok terjual. Modal kosong dihitung nol.</small></section></div>
    <div><section><div class="row"><h2>Aktivitas terbaru</h2>${btn('tab','Lihat semua','lite',3)}</div>${logs(state.history.slice(0,5))}</section>
    <section><h2>Stok per kategori</h2>
    ${state.cats.map(cat=>{
      const count=items.filter(x=>x.cat===cat).length;
      const alert=list.filter(x=>x.cat===cat).length;
      return `<div class="line"><div class="row"><b>${esc(cat)}</b><small>${count} jenis ? ${alert} perlu diisi</small></div>
        <progress aria-label="Jumlah jenis barang" value="${count}" max="${items.length||1}"></progress></div>`;
    }).join('')||'<small>Belum ada kategori.</small>'}</section></div></div>`;
}
function products(){
  return `<h1>Barang</h1><section><div class="actions">${btn('item','＋ Tambah barang','primary')}${btn('cats','Kategori')}${btn('csv','Ekspor CSV')}${btn('print','Cetak / PDF')}</div><p></p>
    <div class="fields"><label>Cari barang<input id="search" type="search" placeholder="Ketik nama barang" value="${esc(query)}"></label>
    <label>Kategori<select id="filter"><option value="">Semua kategori</option>${options(state.cats,category)}</select></label></div>
    <div id="results">${rows()}</div></section>`;
}
function rows(){
  return state.items.filter(x=>(!category||x.cat===category)&&x.name.toLowerCase().includes(query.toLowerCase())).map(x=>
    `<div class="row line product"><div><strong>${esc(x.name)}</strong> <span class="pill ${x.qty<=x.min?'bad':'lite'}">${x.qty} ${esc(x.unit)}</span>
    <small>${esc(x.cat)} · Minimum ${x.min} · Target ${x.target}</small></div>
    <div class="actions">${btn('in','＋ Masuk','lite',x.id)}${btn('out','− Keluar','',x.id)}${btn('item','Edit','',x.id)}</div></div>`).join('')||'<p>Belum ada barang yang cocok.</p>';
}
function transactions(){
  return `<h1>Transaksi</h1><section>${state.items.length?`<form id="transaction">${moveFields()}<button class="primary">Simpan transaksi</button></form>`:btn('item','Tambah barang pertama','primary')}</section>`;
}
function logs(list){
  return list.map(h=>`<div class="row line"><div><strong>${esc(h.name)}</strong><small>${esc(h.reason)} · ${date(h.time)}</small></div>
    <div class="amount"><span class="pill ${h.delta<0?'bad':'lite'}">${h.delta>0?'+':''}${h.delta} ${esc(h.unit)}</span><small>Sisa ${h.after}</small></div></div>`).join('')||'<p class="mut">Belum ada transaksi pada periode ini.</p>';
}
function historyView(){
  return `<h1>Riwayat stok</h1><section><div class="fields"><label>Dari<input type="date" id="from" value="${from}"></label><label>Sampai<input type="date" id="to" value="${to}"></label></div>
    <div class="actions">${btn('historycsv','Ekspor CSV','primary')}${btn('print','Cetak / PDF')}${btn('clear','Semua tanggal')}</div><p></p>${logs(activity())}</section>`;
}
function account(){
  return `<h1>Akun & pengaturan</h1><div class="grid"><div><section><h2>${esc(state.shop||'Usaha saya')}</h2>
    <p>${mode==='cloud'?esc(user.email):mode==='demo'?'Demo dengan data contoh':'Penyimpanan lokal'}</p>
    <div class="actions">${btn('profile','Nama usaha')}${mode==='demo'?btn('reset','Reset demo'):mode==='cloud'?btn('retry','Sinkronkan'):''}${btn('exit',mode==='cloud'?'Keluar akun':'Ganti mode')}</div></section>
    <section><h2>Cadangan data</h2><div class="actions">${btn('backup','Unduh JSON')}${btn('import','Impor JSON')}</div><input hidden id="file" type="file" accept=".json"></section>
    <section><h2>Hapus data usaha</h2><p class="mut">Kosongkan semua barang, kategori, riwayat transaksi, dan nama usaha. Akun dan langganan tetap ada.</p>
    ${btn('erase','Hapus semua data','danger')}</section></div>
    <section><h2>Bantuan</h2><details open><summary>Cara menggunakan StokIn</summary><p>Di Barang, masukkan jumlah awal, batas minimum dan target. Gunakan Transaksi untuk mencatat perubahan. Buka Beranda untuk melihat saran belanja atau Riwayat untuk mengunduh laporan.</p></details>${info}${btn('install','Pasang aplikasi')}</section></div>`;
}


function confirmErase(){
  const scope=mode==='cloud'
    ?`Data akun <strong>${esc(user.email)}</strong> juga akan dihapus di perangkat lain setelah sinkronisasi.`
    :mode==='demo'?'Hanya data demo di browser ini yang dihapus.':'Hanya stok lokal di browser ini yang dihapus.';
  dialog('Hapus semua data?',`
    <p>${scope}</p>
    <p>Nama usaha, <strong>${state.items.length} barang, ${state.cats.length} kategori, dan ${state.history.length} catatan riwayat</strong> akan dihapus. Akun dan langganan tetap ada.</p>
    <p>Tindakan ini tidak bisa dibatalkan. Unduh cadangan terlebih dahulu jika diperlukan.</p>
    ${btn('backup','Unduh cadangan JSON','wide')}
    <label>Ketik <strong>HAPUS</strong> untuk melanjutkan
      <input name="confirmErase" required autocomplete="off" spellcheck="false">
    </label>`,f=>{
      if(f.confirmErase.trim()!=='HAPUS')throw Error('Ketik HAPUS dengan huruf besar.');
      commit(s=>{
        for(const k of Object.keys(s))delete s[k];
        Object.assign(s,empty());
        query=category=from=to='';
      },mode==='cloud'?'Data dihapus di perangkat ini. Periksa status sinkronisasi.':'Semua data usaha dihapus.');
    },'Hapus semua data');
  $('editor').querySelector('[type=submit]').className='danger wide';
  $('editor').querySelector('[data-do=close]').textContent='Batal';
}
function dialog(title,body,submit,action='Simpan'){
  $('editor').innerHTML=`<div class="row"><h2>${title}</h2>${btn('close','Tutup')}</div><p></p>${body}<p role="alert" id="error"></p>
    ${submit?`<button class="primary wide" type="submit">${action}</button>`:''}`;
  $('editor').onsubmit=async e=>{
    e.preventDefault();
    const b=e.submitter||$('editor').querySelector('[type=submit]');
    if(!submit||b.disabled)return;
    b.disabled=true;
    try{await submit(Object.fromEntries(new FormData(e.target)))}
    catch(err){$('error').textContent=err.message}
    finally{b.disabled=false}
  };
  $('modal').showModal();
}
function record(s,x,delta,reason){
  s.history.unshift({name:x.name,unit:x.unit,id:x.id,after:x.qty,delta,reason,time:new Date().toISOString()});
}
function itemForm(x){
  const isNew=!x;
  x??={name:'',unit:'pcs',qty:0,min:0,target:1,cat:category||state.cats[0]||''};
  dialog(isNew?'Tambah barang':'Edit barang',
    field('Nama barang','name',x.name)+field('Kategori (pilih atau ketik baru)','cat',x.cat,'text','list="categories"')+
    `<datalist id="categories">${options(state.cats)}</datalist><div class="fields">`+
    field(isNew?'Stok awal':'Stok (koreksi)','qty',x.qty,'number')+field('Satuan','unit',x.unit)+
    field('Stok minimum','min',x.min,'number')+field('Target stok','target',x.target,'number')+
    ['cost','price'].map((k,i)=>field(i?'Harga jual (Rp)':'Harga beli (Rp)',k,x[k]||'','number','placeholder="Opsional"').replace('required','')).join('')+
    `</div>${isNew?'':btn('delete','Hapus barang','bad',x.id)}`,f=>{
      const item={id:x.id||uid(),name:f.name.trim(),cat:f.cat.trim(),unit:f.unit.trim(),min:+f.min,target:+f.target,qty:+f.qty,cost:+f.cost,price:+f.price};
      if(!item.name||!item.cat||!item.unit)throw Error('Isi nama, kategori dan satuan.');
      if(item.min>=item.target)throw Error('Target harus lebih besar dari stok minimum.');
      if(state.items.some(y=>y.id!==item.id&&y.cat===item.cat&&y.name.toLowerCase()===item.name.toLowerCase()))throw Error('Barang sudah ada di kategori ini.');
      commit(s=>{
        if(!s.cats.includes(item.cat))s.cats.push(item.cat);
        if(isNew)s.items.push(item);else s.items[s.items.findIndex(y=>y.id===x.id)]=item;
        if(isNew||item.qty!==x.qty)record(s,item,item.qty-x.qty,isNew?'Stok awal':'Koreksi');
        query=category='';
      });
    });
}
function categories(){
  dialog('Kategori',state.cats.map(c=>`<div class="row line"><b>${esc(c)}</b>${btn('removeCat','Hapus','',c)}</div>`).join('')+
    field('Kategori baru','name'),f=>{
      if(!f.name.trim()||state.cats.includes(f.name.trim()))throw Error('Nama kosong atau sudah ada.');
      commit(s=>s.cats.push(f.name.trim()));
    },'Tambah kategori');
}
function moveFields(x=state.items[0],out=false,suggest=false){
  return `<label>Barang<select name="item">${state.items.map(y=>`<option ${y.id===x.id?'selected':''} value="${esc(y.id)}">${esc(y.name)} · ${esc(y.cat)} (${y.qty} ${esc(y.unit)})</option>`).join('')}</select></label>
    <label>Jenis transaksi<select name="reason">${options(['Masuk · Pembelian','Masuk · Retur','Keluar · Penjualan','Keluar · Rusak','Keluar · Kedaluwarsa'],out?'Keluar · Penjualan':'')}</select></label>
    ${field('Jumlah','amount',suggest?x.target-x.qty:1,'number').replace('min="0"','min="1"')}`;
}
function move(f){
  const delta=(f.reason.startsWith('Masuk')?1:-1)*Number(f.amount);
  if(!number(Math.abs(delta))||!delta)throw Error('Jumlah harus bilangan bulat positif.');
  commit(s=>{
    const x=s.items.find(y=>y.id===f.item);
    if(x.qty+delta<0)throw Error(`Stok tidak cukup. Tersedia ${x.qty} ${x.unit}.`);
    x.qty+=delta;record(s,x,delta,f.reason);
  });
}
function download(name,content,type){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([content],{type}));
  link.download=`${mode==='demo'?'contoh-':''}stokin-${day(Date.now())}-${name}`;
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
}
function csv(action){
  const hist=action==='historycsv',list=action==='lowcsv'?low():state.items;
  const rows=hist?[['Tanggal','Barang','Aktivitas','Perubahan','Satuan','Sisa'],...activity().map(h=>[date(h.time),h.name,h.reason,h.delta,h.unit,h.after])]:
    [['Barang','Kategori','Sisa','Satuan','Minimum','Target','Saran beli','Harga beli','Harga jual'],...list.map(x=>[x.name,x.cat,x.qty,x.unit,x.min,x.target,x.qty<=x.min?x.target-x.qty:0,x.cost,x.price])];
  const cell=v=>typeof v==='number'?v:`"${(/^\s*[=+@-]/.test(v)?"'":'')+String(v).replaceAll('"','""')}"`;
  download((hist?'riwayat':action==='csv'?'stok':'belanja')+'.csv','\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
}


const plan='Rp49.000 per pengguna per bulan';
const offer=`<div class="offer"><small>Harga langganan</small><strong>${plan}</strong><small>Aktif satu bulan sejak persetujuan admin. Perpanjangan manual.</small></div>`;
const adminPhone='6285773619792';
function paymentLink(email){
  const text=`Halo Guntur, saya ingin berlangganan StokIn untuk akun ${email}. Harga langganannya ${plan}. Mohon cek status akun saya dan informasikan cara pembayarannya. Terima kasih.`;
  return `https://wa.me/${adminPhone}?text=${encodeURIComponent(text)}`;
}
function waiting(email,signedIn,access='pending'){
  const failed=access==='error',expired=access==='expired';
  const restricted=access==='suspended'||access==='rejected';
  leave();
  document.querySelector('nav').hidden=true;
  $('main').innerHTML=`<section id="activation" class="access">
    <span class="pill ${failed?'bad':'lite'}">${failed?'Status belum tersedia':'Aktivasi akun'}</span>
    <h1>${restricted?(access==='suspended'?'Akses dinonaktifkan':'Permintaan ditolak'):failed?'Akses belum bisa diperiksa':expired?'Masa akses telah berakhir':'Menunggu konfirmasi admin'}</h1>
    <strong>${esc(email)}</strong>
    ${restricted?'<p>Hubungi Guntur untuk meninjau status akun Anda. Jangan melakukan pembayaran ulang.</p>':failed?'<p>Periksa koneksi dan coba lagi. Jika kendala berlanjut, hubungi Guntur. Jangan melakukan pembayaran ulang.</p>':`
    ${offer}<ol>
      ${signedIn?'':'<li>Periksa email untuk mengonfirmasi akun. Jika sudah punya akun, masuk untuk memeriksa statusnya.</li>'}
      <li>Jika WhatsApp tidak terbuka otomatis, tekan tombol WhatsApp di bawah untuk menghubungi Guntur.</li>
      <li>Setelah pembayaran diverifikasi, admin akan mengaktifkan akses toko Anda.</li>
    </ol>
    <p class="mut">Sudah membayar? Tunggu konfirmasi tanpa membayar lagi. Jangan bagikan kata sandi atau kode verifikasi.</p>`}
    <a class="wide ${failed?'':'primary'}" id="pay" href="${failed||restricted?'https://wa.me/'+adminPhone:esc(paymentLink(email))}" target="_blank" rel="noopener noreferrer">WhatsApp Guntur &middot; 085773619792</a>
    ${signedIn?btn('checkAccess','Cek status aktivasi','wide')+btn('exit','Keluar akun','textBtn localBtn'):btn('backLogin','Kembali ke halaman masuk','wide')}
    <p id="accessMessage" role="status"></p>
  </section>`;
  if(!signedIn)$('main').querySelector('[data-do=backLogin]').onclick=()=>{
    landing();$('authEmail').value=email;
  };
  window.scrollTo(0,0);
}
async function getAccess(){
  const {data,error}=await db.rpc('stokin_status');
  // Kompatibilitas hanya untuk skema lama sebelum migrasi, bukan kegagalan jaringan.
  if(error?.code==='PGRST202'){
    const probe=await db.from('stokin_access').select('active').limit(0);
    if(probe.error?.code==='PGRST205')return 'active';
  }
  if(error||!['active','expired','pending','suspended','rejected'].includes(data))throw Error('Tidak dapat membaca status akun.');
  return data;
}
async function checkAccess(){
  const token=epoch,account=user;
  if(!account)return;
  const check=document.querySelector('[data-do=checkAccess]');
  if(check)check.disabled=true;
  let access;
  try{access=await getAccess()}
  catch{
    if(token===epoch&&user?.id===account.id)waiting(account.email,true,'error');
    return;
  }
  if(token!==epoch||user?.id!==account.id)return;
  if(access==='active')start('cloud');
  else{
    waiting(account.email,true,access);
    if(check&&access==='pending')$('accessMessage').textContent='Admin belum mengaktifkan akun ini.';
  }
}
let recovering=false;
function authForm(type){
  const login=type==='login',signup=type==='signup',forgot=type==='forgot',recover=type==='recover';
  const email=$('authEmail')?.value||'';
  const [title,tip,submit]={
    login:['Selamat datang kembali','Masuk untuk mengelola stok toko Anda.','Masuk'],
    signup:['Buat akun StokIn','Setelah daftar, WhatsApp akan membuka pesan berisi email akun untuk konfirmasi pembayaran ke Guntur.','Daftar & lanjut ke WhatsApp'],
    forgot:['Lupa kata sandi?','Masukkan email akun Anda untuk menerima tautan pemulihan.','Kirim tautan pemulihan'],
    recover:['Atur kata sandi baru','Gunakan minimal 8 karakter.','Simpan kata sandi baru']
  }[type];
  const switcher=document.querySelector('.switcher');
  switcher.hidden=forgot||recover;
  switcher.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.do===type));
  $('authPanel').innerHTML=`<h1>${title}</h1><p class="mut">${tip}</p>
    ${signup?offer:''}<form id="auth" autocomplete="on">
    ${recover?'':`<label for="authEmail">Alamat email</label>
      <div class="control"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>
      <input type="email" id="authEmail" name="email" autocomplete="username" placeholder="nama@email.com" required value="${esc(email)}"></div>`}
    ${forgot?'':`<div class="row"><label for="password">Kata sandi${recover?' baru':''}</label>
      ${login?btn('forgot','Lupa kata sandi?','textBtn'):''}</div>
      <div class="control"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
      <input id="password" name="password" type="password" required ${login?'':'minlength="8"'} autocomplete="${login?'current':'new'}-password" placeholder="${login?'Masukkan kata sandi':'Minimal 8 karakter'}">
      <button type="button" id="reveal" aria-label="Tampilkan kata sandi"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path id="slash" d="M3 3l18 18"/></svg></button></div>`}
    <p id="authMessage" role="alert"></p>
    <button class="primary wide" type="submit">${submit}</button></form>
    ${forgot||recover?btn('login','Kembali ke halaman masuk','textBtn'):''}`;
  if(signup)$('authMessage').before(Object.assign(document.createElement('small'),{textContent:'Buat kata sandi sendiri. Jangan berikan kata sandi atau kode verifikasi kepada admin.'}));
  if(!forgot)$('reveal').onclick=()=>{
    const visible=$('password').type==='password';
    $('password').type=visible?'text':'password';
    $('reveal').setAttribute('aria-label',visible?'Sembunyikan kata sandi':'Tampilkan kata sandi');
    $('slash').style.display=visible?'block':'none';
  };
  const form=$('auth');
  form.onsubmit=async e=>{
    e.preventDefault();
    const button=form.querySelector('[type=submit]');
    if(button.disabled)return;
    const f=Object.fromEntries(new FormData(form));
    const message=$('authMessage');
    try{
      message.textContent='';button.disabled=true;button.textContent='Memproses...';
      document.querySelectorAll('.welcome [data-do]').forEach(b=>b.disabled=true);
      if(!db)throw Error('Layanan akun belum terhubung. Periksa internet atau gunakan mode demo.');
      if(signup){
        const ready=await db.rpc('stokin_registration_ready');
        if(ready.error||ready.data!==true)throw Error('Pendaftaran sementara belum tersedia. Silakan coba lagi nanti atau gunakan demo. Tidak perlu membayar.');
      }
      const redirectTo=location.origin+location.pathname;
      const result=await ({login:()=>db.auth.signInWithPassword(f),signup:()=>db.auth.signUp({...f,options:{emailRedirectTo:redirectTo}}),
        forgot:()=>db.auth.resetPasswordForEmail(f.email,{redirectTo}),recover:()=>db.auth.updateUser(f)})[type]();
      if(result.error)throw result.error;
      if(signup){
        const signedIn=!!result.data.session;
        if(signedIn)user=result.data.user;
        waiting(f.email,signedIn);
        // Jika browser memblokir tab baru, tautan di halaman aktivasi tetap tersedia.
        $('pay').click();
      }else if(result.data.session||recover){
        recovering=false;user=result.data.user;await checkAccess();
      }else{
        authForm('login');
        $('authMessage').className='success';
        $('authMessage').textContent='Jika email terdaftar, tautan pemulihan akan dikirim ke alamat tersebut.';
      }
    }catch(err){
      message.className='';
      message.textContent=({over_request_rate_limit:'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.',user_already_exists:'Email sudah terdaftar. Silakan masuk atau gunakan lupa kata sandi.',email_address_invalid:'Alamat email tidak valid. Periksa kembali email Anda.',email_address_not_authorized:'Layanan email belum dapat mengirim konfirmasi ke alamat ini. Hubungi Guntur.',unexpected_failure:'Server gagal memproses permintaan. Hubungi Guntur jika masalah berlanjut.',invalid_credentials:'Email atau kata sandi salah.',email_not_confirmed:'Konfirmasi email Anda sebelum masuk.',over_email_send_rate_limit:'Tunggu sebentar sebelum meminta email lagi.',weak_password:'Gunakan kata sandi yang lebih kuat.'})[err.code]||err.message;
      message.scrollIntoView({block:'nearest'});
    }finally{
      button.disabled=false;button.textContent=submit;
      document.querySelectorAll('.welcome [data-do]').forEach(b=>b.disabled=false);
    }
  };
}
async function act(action,id){
  const x=state.items.find(y=>y.id===id);
  switch(action){
    case 'tab':page=+id;render();window.scrollTo(0,0);break;
    case 'theme':setTheme(!document.documentElement.classList.contains('dark'));break;
    case 'login':case 'signup':case 'forgot':authForm(action);break;
    case 'demo':case 'local':start(action);break;
    case 'close':$('modal').close();break;
    case 'retry':sync();break;
    case 'reload':if(confirm('Buang perubahan lokal yang belum tersinkron dan gunakan data server?'))sync(true);break;
    case 'checkAccess':await checkAccess();break;
    case 'exit':
      if(mode==='cloud'||$('activation')){
        if(busy)throw Error('Tunggu proses sinkronisasi selesai.');
        if(dirty&&!confirm('Perubahan belum terkirim dan akan tetap tersimpan di browser ini. Keluar?'))return;
        const result=await db.auth.signOut({scope:'local'});
        if(result.error)throw result.error;
      }
      leave();render();break;
    case 'erase':confirmErase();break;
    case 'reset':if(confirm('Kembalikan semua data demo ke contoh awal?'))commit(s=>Object.assign(s,demo()));break;
    case 'profile':dialog('Nama usaha',field('Nama usaha','shop',state.shop),f=>commit(s=>s.shop=f.shop.trim()));break;
    case 'item':itemForm(x);break;
    case 'cats':categories();break;
    case 'removeCat':
      if(state.items.some(i=>i.cat===id))throw Error('Kategori masih digunakan.');
      if(confirm('Hapus kategori ini?'))commit(s=>{s.cats=s.cats.filter(c=>c!==id);category=''});
      break;
    case 'delete':
      if(confirm(`Hapus ${x.name}? Riwayat akan dipertahankan.`))commit(s=>{
        s.items=s.items.filter(i=>i.id!==id);record(s,{...x,qty:0},-x.qty,'Barang dihapus');
      });
      break;
    case 'in':case 'out':case 'move':dialog('Catat transaksi',moveFields(x,action==='out',page===0&&!!x),move,'Simpan transaksi');break;
    case 'share':{
      const msg=(mode==='demo'?'[CONTOH] ':'')+'Daftar belanja\n'+low().map(i=>`• ${i.name} — ${i.target-i.qty} ${i.unit}`).join('\n');
      window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');break;
    }
    case 'clear':from=to='';render();break;
    case 'print':window.print();break;
    case 'csv':case 'lowcsv':case 'historycsv':csv(action);break;
    case 'backup':{
      const {cats,items,shop,history}=state;
      download('backup.json',JSON.stringify({cats,items,shop,history},null,2),'application/json');break;
    }
    case 'import':$('file').click();break;
    case 'install':
      if(install){await install.prompt();install=null}
      else dialog('Pasang StokIn','<p>Di Chrome buka menu ⋮ lalu pilih Tambahkan ke layar utama. Di Safari pilih Bagikan lalu Tambah ke Layar Utama.</p>');
      break;
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-do]');
  if(b)act(b.dataset.do,b.dataset.id).catch(err=>{
    if($('modal').open)$('error').textContent=err.message;else toast(err.message);
  });
});
document.addEventListener('input',e=>{
  if(e.target.form?.id==='transaction')e.target.form.dataset.edited='true';
  if(e.target.id==='search'){query=e.target.value;$('results').innerHTML=rows()}
});
document.addEventListener('change',async e=>{
  const t=e.target;
  if(t.id==='filter'){category=t.value;$('results').innerHTML=rows()}
  if(t.id==='from'||t.id==='to'){
    from=$('from').value;to=$('to').value;render();
  }
  if(t.id==='file'&&t.files[0]){
    const token=epoch;
    try{
      const {items,cats,history,shop}=normalize(JSON.parse(await t.files[0].text()));
      if(token===epoch&&confirm(`Ganti seluruh data mode ini dengan ${items.length} barang dan ${history.length} catatan?`))
        commit(s=>{Object.assign(s,{items,cats,history,shop});category=query=from=to=''});
    }catch(err){toast(err.message)}
    t.value='';
  }
});
window.addEventListener('storage',e=>{
  if(e.key===key&&!e.newValue){leave();render();return}
  if(key&&e.key===key&&e.newValue){
    if($('modal').open||busy){status('Data tab lain berubah. Muat ulang sebelum melanjutkan.');return}
    const updated=normalize(JSON.parse(e.newValue));
    state=updated;revision=updated._revision||0;dirty=!!updated._pending;
    render();status();
  }
});
window.addEventListener('online',()=>sync());
window.addEventListener('offline',()=>status());
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e});
window.addEventListener('focus',()=>{if(!$('modal').open)sync()});
function setTheme(dark){
  document.documentElement.classList.toggle('dark',dark);
  document.querySelector('meta[name="theme-color"]').content=dark?'#1d1f23':'#ffffff';
  $('theme').setAttribute('aria-pressed',String(dark));
  localStorage.setItem('stokin_theme',dark?'dark':'light');
}
setTheme(localStorage.getItem('stokin_theme')==='dark');
render();
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js');
function initAuth(){
  db=window.supabase.createClient(cfg.supabaseUrl.replace(/\/(rest\/v1\/?)?$/,''),cfg.supabaseAnonKey);
  db.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||(mode==='cloud'&&session?.user.id!==user?.id)){
      if(mode==='cloud'||$('activation')){
        if(key&&!dirty)localStorage.removeItem(key);
        leave();render();
      }
      user=null;return;
    }
    if(!session)return;
    user=session.user;
    if(event==='PASSWORD_RECOVERY'){recovering=true;leave();landing();authForm('recover')}
    else if(event==='INITIAL_SESSION'&&!recovering&&!mode&&!$('modal').open)setTimeout(()=>{if(!mode&&!recovering)checkAccess()},0);
  });
}
if(cfg?.supabaseUrl&&cfg.supabaseAnonKey){
  const sdk=document.createElement('script');
  sdk.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  sdk.onload=initAuth;document.head.append(sdk);
}



document.addEventListener('submit',e=>{
  if(e.target.id!=='transaction')return;
  e.preventDefault();
  try{move(Object.fromEntries(new FormData(e.target)))}
  catch(err){toast(err.message)}
});
