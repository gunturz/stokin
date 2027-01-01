from playwright.sync_api import sync_playwright
import json
with sync_playwright() as pw:
    b=pw.chromium.launch()
    p=b.new_page(viewport={"width":360,"height":780})
    p.set_default_timeout(3000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.context.route('https://**/*',lambda route:route.abort())
    p.goto('http://127.0.0.1:8071/')
    def click(s): p.locator('[data-do="'+s+'"]:visible').first.click()
    def tab(i):
        p.locator('#tabs button').nth(i).click()
        assert p.evaluate('document.body.scrollWidth<=innerWidth'),i
    def field(k,v):p.locator('[name='+k+']:visible').fill(str(v))
    def submit():p.locator('dialog button[type=submit]').click()
    p.evaluate('''window.requests=[];window.ready=false;
        db={rpc:async()=>({data:window.ready}),auth:{
        signUp:async f=>{requests.push(f.options.emailRedirectTo);return {data:{}}},
        resetPasswordForEmail:async (email,opts)=>{requests.push(opts.redirectTo);return {data:{}}},
        signInWithPassword:async ()=>({error:{code:'invalid_credentials'}})
    }}''')
    popups=[]
    p.on('popup',lambda popup:popups.append(popup.url))
    click('signup')
    field('email','test@example.invalid')
    field('password','test12345')
    p.click('#reveal')
    assert p.input_value('#password')=='test12345' and p.get_attribute('#password','type')=='text'
    assert 'Harga langganan' in p.inner_text('.offer')
    assert 'Rp49.000 per pengguna per bulan' in p.inner_text('.offer')
    p.click('#auth button[type=submit]')
    assert 'Tidak perlu membayar' in p.inner_text('#authMessage')
    assert p.evaluate('requests.length')==0
    assert not popups
    p.evaluate('''window.ready=true;window.savedSignup=db.auth.signUp;
        db.auth.signUp=async()=>({error:{code:'over_email_send_rate_limit'}})''')
    p.click('#auth button[type=submit]')
    assert 'Tunggu sebentar' in p.inner_text('#authMessage')
    assert not popups and p.is_enabled('#auth button[type=submit]')
    p.evaluate('db.auth.signUp=window.savedSignup;void 0')
    with p.context.expect_event('request',predicate=lambda r:r.url.startswith('https://wa.me/')) as sent:
        p.click('#auth button[type=submit]')
    assert 'mengonfirmasi' in p.inner_text('#activation')
    url=p.get_attribute('#pay','href')
    assert sent.value.url==url and 'test12345' not in url and 'test%40example.invalid' in url
    assert 'rencana' not in url and 'rencana' not in p.inner_text('#activation')
    assert 'Rp49.000' in url and url.startswith('https://wa.me/6285773619792?')
    assert p.evaluate('document.body.scrollWidth<=innerWidth')
    click('backLogin')
    click('forgot')
    assert p.input_value('#authEmail')=='test@example.invalid'
    p.click('#auth button[type=submit]')
    assert p.evaluate('requests')==[p.url,p.url]
    field('password','invalid123')
    p.click('#auth button[type=submit]')
    assert 'salah' in p.inner_text('#authMessage')
    assert p.evaluate('''async ()=>{
      db={rpc:async()=>({error:{code:'PGRST202'}}),from:()=>({select:()=>({limit:async()=>({error:{code:'PGRST205'}})})})};
      return await getAccess()==='active';
    }''')
    click('demo')
    for i in range(5):tab(i)
    tab(1)
    click('out')
    field('amount',99);submit()
    assert 'cukup' in p.locator('#error').inner_text()
    field('amount',4);submit()
    assert p.evaluate('state.items[0].qty')==8
    tab(2);field('amount',3);p.locator('#transaction button').click()
    assert p.evaluate('state.items[0].qty')==11
    tab(3)
    with p.expect_download() as download:click('historycsv')
    assert 'Penjualan' in download.value.path().read_text(encoding='utf8')
    tab(4)
    with p.expect_download() as download:click('backup')
    backup=download.value.path()
    p.on('dialog',lambda d:d.accept())
    click('reset')
    assert p.evaluate('state.items[0].qty')==12
    p.locator('#file').set_input_files({'name':'data.json','mimeType':'application/json','buffer':backup.read_bytes()})
    p.wait_for_function('state.items[0].qty===11')
    click('exit');click('local')
    assert p.evaluate('state.items.length')==0
    click('item');field('name','Gula');field('cat','Sembako');field('qty',10);field('min',4);field('target',20);submit()
    p.evaluate('navigator.serviceWorker.ready.then(()=>true)')
    p.context.set_offline(True);p.reload();click('local')
    assert p.evaluate('state.items[0].qty')==10
    tab(4);click('erase');click('close')
    assert p.evaluate('state.items.length===1 && state.history.length===1')
    click('erase');field('confirmErase','hapus');submit()
    assert p.is_visible('#error') and p.evaluate('state.items.length===1')
    field('confirmErase','HAPUS');submit()
    p.reload();click('local')
    assert p.evaluate('!state.items.length && !state.cats.length && !state.history.length')
    tab(4);click('exit');click('demo')
    assert p.evaluate('state.items[0].qty')==11
    print('PASS local, demo, CSV, JSON, transaction, offline, mobile',errors)
    assert not errors
    p.context.set_offline(False)
    p.evaluate("""async ()=>{
      window.remote=null;
      window.fail=false;
      user={id:'test-1',email:'test@example.test'};
      window.approval='pending';
      leave();render();
      db={auth:{signInWithPassword:async()=>({data:{session:{},user}})},
        rpc:async()=>({data:window.approval}),channel(){return {on(){return this},subscribe(){return this}}},removeChannel(){},
        from(){return {select(){return this},eq(){return this},
         async maybeSingle(){return fail?{error:Error('offline')}:{data:structuredClone(remote)}},
         insert(v){this.next=v;return this},update(v){this.next=v;return this},
         async single(){remote=structuredClone(this.next);return {data:remote}}}}};
    }""")
    field('email','test@example.test')
    field('password','test12345')
    p.click('#auth button[type=submit]')
    p.wait_for_selector('#activation')
    assert p.evaluate("mode==='' && remote===null")
    p.evaluate("approval='expired'")
    click('checkAccess')
    assert 'berakhir' in p.inner_text('#activation')
    p.evaluate("approval='active'")
    click('checkAccess')
    p.wait_for_function("mode==='cloud' && !busy")
    print('PASS WhatsApp draft, pending, expiry, activation')
    click('item');field('name','Tepung');field('cat','Bahan');field('qty',8);submit()
    p.wait_for_function('remote?.revision===1 && !dirty')
    p.evaluate("fail=true")
    tab(1);click('out');submit()
    p.wait_for_function('dirty && !busy')
    p.evaluate("fail=false; window.dispatchEvent(new Event('online'))")
    p.wait_for_function('!dirty && remote.revision===2 && remote.payload.items[0].qty===7')
    p.evaluate("remote.revision++;remote.payload._version='other';remote.payload.items[0].qty=12")
    click('in');submit()
    p.wait_for_function('conflict')
    assert p.evaluate('state.items[0].qty===8 && remote.payload.items[0].qty===12')
    click('reload')
    p.wait_for_function('!conflict && state.items[0].qty===12')
    assert not errors,errors
    tab(4);click('erase');field('confirmErase','HAPUS');submit()
    p.wait_for_function('!busy && !dirty && remote.revision===4')
    assert p.evaluate("mode==='cloud' && !remote.payload.items.length && !remote.payload.history.length && !remote.payload.cats.length && !remote.payload.shop")
    print('PASS erase, cancellation, persistence and mode isolation')
    print('PASS simulated sync, reconnect, concurrent update conflict')
    b.close()
