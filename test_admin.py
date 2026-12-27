"""Run with the local StokIn server on port 8071. All external calls are mocked."""
from playwright.sync_api import sync_playwright

SDK = """
const customer={id:'c1',email:'toko@example.invalid',status:'pending',verified:true,until:null,created:'2026-11-01T00:00:00Z'};
const result={now:'2026-12-28T00:00:00Z',customers:[customer,
  {...customer,id:'c2',email:'lama@example.invalid',status:'active'}],payments:[]};
let authorized=false;
window.supabase={createClient:()=>({
  auth:{onAuthStateChange(){},async signOut(){return {}},async signInWithPassword(f){
    authorized=f.email==='admin@example.invalid';return {};
  }},
  async rpc(name,p){
    if(name!=='stokin_admin'||!authorized)return {error:{code:'42501'}};
    if(p.operation==='pay'){
      if(result.payments.some(x=>x.reference===p.receipt))return {error:{code:'23505'}};
      result.payments.push({email:customer.email,reference:p.receipt,time:result.now});
      customer.status='active';customer.until='2027-01-28T00:00:00Z';
    }
    if(p.operation==='suspend')customer.status='suspended';
    if(p.operation==='reject')customer.status='rejected';
    if(p.operation==='restore')customer.status=customer.until?'active':'pending';
    return {data:structuredClone(result)};
  }
})};
"""
with sync_playwright() as pw:
    b=pw.chromium.launch()
    page=b.new_page(viewport={'width':360,'height':800})
    page.set_default_timeout(3000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.context.route('https://**/*',lambda r:r.fulfill(body=SDK,content_type='application/javascript')
                       if r.request.url.startswith('https://cdn.jsdelivr.net/') else r.abort())
    page.goto('http://127.0.0.1:8071/')
    page.click('a[href="./admin.html"]')
    page.click('#adminTheme')
    page.reload()
    assert page.get_attribute('#adminTheme','aria-pressed')=='true'
    assert page.evaluate("getComputedStyle(document.body).backgroundColor")=='rgb(20, 21, 24)'
    def sign_in(name):
        page.fill('[name=email]',name+'@example.invalid')
        page.fill('[name=password]','dummy-test')
        page.click('#signin')
    def manage(action):
        page.click(f'[data-id=c1][data-action={action}]')
    def pay():
        manage('pay')
        assert page.evaluate("getComputedStyle(document.querySelector('#modal')).colorScheme")=='dark'
        page.fill('[name=receipt]','TEST-1')
        page.check('.verify input')
        page.click('#submit')
    sign_in('other')
    assert 'ditolak' in page.inner_text('#notice') and page.is_hidden('#panel')
    sign_in('admin')
    page.wait_for_selector('#panel')
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    manage('reject');page.click('#submit')
    manage('restore');page.click('#submit')
    pay()
    assert page.inner_text('#income')=='Rp49.000'
    pay()
    assert 'sudah tercatat' in page.inner_text('#error')
    page.click('#cancel')
    manage('suspend');page.click('#submit')
    manage('restore');page.click('#submit')
    manage('remind')
    page.fill('[name=phone]','081234567890')
    with page.context.expect_event('request',predicate=lambda r:r.url.startswith('https://wa.me/')) as req:
        page.click('#submit')
    assert req.value.url.startswith('https://wa.me/6281234567890?')
    page.select_option('#filter','active')
    page.fill('#search','toko')
    assert page.locator('#records .line').count()==1
    page.click('#payments')
    assert 'TEST-1' in page.inner_text('#records')
    page.fill('#month','2026-11')
    page.dispatch_event('#month','change')
    assert page.inner_text('#income')=='Rp0'
    page.set_viewport_size({'width':1280,'height':800})
    assert page.evaluate('document.body.scrollWidth<=innerWidth')
    assert page.evaluate("getComputedStyle(document.querySelector('.stat')).backgroundColor")=='rgb(29, 31, 35)'
    page.click('#adminTheme')
    assert page.get_attribute('#adminTheme','aria-pressed')=='false'
    assert page.evaluate("localStorage.getItem('stokin_theme')")=='light'
    page.click('#logout')
    assert page.is_hidden('#panel') and page.inner_text('#records')==''
    assert not errors,errors
    print('PASS admin login, permissions, payments, filters, reminders, logout')
    b.close()
