# Continuous barcode scanning on the bill screen: two products shown to the
# camera one after another, with gaps (fake camera feed); the scanner stays
# open, counts each showing once (not again while held), counts repeats and
# shows the bill so far.
import asyncio, os, re, requests
from playwright.async_api import async_playwright
BASE = os.environ.get('APP', 'http://localhost:4173')
K='sb_publishable_ZEAlRUnbN5NyJvGmWz2vdQ_7mRJLSF6'; U='https://fjznlfgioeerazdrxfky.supabase.co'; S='1fdf1cd7-10fa-4e3d-a7d5-067d6d5c82bc'
passed = failed = 0
def ok(c, n):
    global passed, failed
    if c: passed += 1; print('  ✓', n)
    else: failed += 1; print('  ✗', n)
tok=requests.post(f'{U}/auth/v1/token?grant_type=password',headers={'apikey':K},json={'email':'murali.kommasani+9999900008@gmail.com','password':'testpass123'}).json()['access_token']
H={'apikey':K,'Authorization':'Bearer '+tok,'Content-Type':'application/json','Prefer':'return=representation'}
for name,code,price in [('Scan Soap','8901234567890',45),('Scan Pen','4006381333931',20)]:
    requests.patch(f'{U}/rest/v1/products?store_id=eq.{S}&barcode=eq.{code}',headers=H,json={'barcode':None})
    requests.post(f'{U}/rest/v1/products',headers=H,json={'store_id':S,'name':name,'price':price,'gst_rate':18,'barcode':code})
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'},
            args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture=/tmp/e2e/two.y4m'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, permissions=['camera'])
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang','en') } catch(e){}")
        pg = await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + '/login'); await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click(); await pg.wait_for_selector('nav.tabs', timeout=20000)
        await pg.goto(BASE + '/bill/new'); await pg.wait_for_timeout(2500)
        await pg.get_by_role('button', name='Scan', exact=True).click()
        await pg.wait_for_timeout(16000)          # the feed alternates soap / pen every 2.5 s
        d = pg.get_by_role('dialog', name='Scan items')
        txt = await d.inner_text()
        await pg.screenshot(path='/tmp/e2e/scan-continuous.png')
        print('   scanner shows:', ' | '.join(l for l in txt.split('\n') if l.strip())[:300])
        ok(await d.count() == 1, 'scanner stays open after each item')
        ok('Scan Soap' in txt and 'Scan Pen' in txt, 'both products added while scanning')
        m = re.search(r'Done · (\d+) items', txt)
        n = int(m.group(1)) if m else 0
        ok(3 <= n <= 6, f'each showing counted once, repeats counted again ({n} items from about 5 showings)')
        await d.get_by_role('button', name=re.compile('^Done')).click()
        cart = await pg.locator('main').inner_text()
        ok('Scan Soap' in cart and 'Scan Pen' in cart, 'items are on the bill after closing the scanner')
        ok(not errs, 'no errors ' + ' | '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed')
asyncio.run(main())
