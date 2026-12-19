# UPI: QR for the exact amount, cashier confirms, then the bill can be sent;
# credit bills carry a pay link that opens a public pay page.
import asyncio, os, re, urllib.parse
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
OWNER = os.environ.get('OWNER', '9999900008')
passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en') } catch (e) {}")
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        async def bill(mode, price, phone=None):
            await pg.goto(BASE + '/bill/new'); await has('Tap to add')
            if phone: await pg.get_by_label('Customer mobile').fill(phone)
            await pg.get_by_label('Item name').fill('UPI test item'); await pg.get_by_label('Price incl. GST').fill(str(price))
            await pg.get_by_role('button', name='Add', exact=True).click()
            await pg.get_by_role('button', name=mode, exact=True).click()
            await pg.get_by_role('button', name='Save bill').click()

        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill(OWNER); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)
        await pg.evaluate("""async () => {}""")

        print('UPI bill')
        await bill('UPI', 349, '9999911113')
        ok(await has('Scan to pay ₹349') and await has('Payment received'), 'saving a UPI bill opens the QR for ₹349')
        img = pg.locator('img[alt^="UPI QR code"]')
        ok(await img.count() == 1, 'QR code shown')
        await pg.get_by_role('button', name='Not yet').click()
        ok(await has('Waiting for ₹349 by UPI'), 'bill waits for payment')
        ok(await pg.get_by_text('Send bill on WhatsApp').count() == 0, 'bill can\'t be sent before payment is confirmed')
        url = pg.url
        await pg.goto(BASE + '/'); await has('Recent bills')
        ok(await has('waiting for payment confirmation') and await has('UPI to confirm'), 'home reminds about unconfirmed UPI bills')
        await pg.goto(url.split('?')[0]); await has('Waiting for ₹349 by UPI')
        await pg.get_by_role('button', name='Payment received').click()
        ok(await has('UPI payment confirmed') and await has('Paid ✓'), 'cashier confirms the payment')
        href = await pg.locator('a.wa').first.get_attribute('href')
        txt = urllib.parse.unquote(href.split('text=')[1])
        ok('Paid by UPI ✓' in txt, 'bill can now be sent, marked "Paid by UPI ✓"')
        ok(await has('UPI payment confirmed by'), 'who confirmed is recorded')

        print('Credit bill pay link')
        await bill('Credit', 500, '9999911113')
        await has('Pending')
        href = await pg.locator('a.wa').first.get_attribute('href')
        txt = urllib.parse.unquote(href.split('text=')[1])
        m = re.search(r'(http\S+/pay\?\S+)', txt)
        ok(bool(m), 'credit bill on WhatsApp has a UPI pay link')
        if m:
            p2 = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
            await p2.goto(m.group(1).replace('https://tilltalk2.vercel.app', BASE))
            await p2.wait_for_timeout(1500)
            t2 = await p2.locator('body').inner_text()
            ok('₹500' in t2 and 'Pay with a UPI app' in t2, 'pay page opens without logging in, for ₹500')
            up = await p2.get_by_role('link', name='Pay with a UPI app').get_attribute('href')
            ok(up.startswith('upi://pay?pa=') and 'am=500.00' in up, 'button opens the customer\'s UPI app with the amount filled in')
            await p2.screenshot(path='/tmp/e2e/pay.png')
        await pg.get_by_role('button', name=re.compile('Show UPI QR')).click()
        await pg.get_by_role('button', name='Payment received').click()
        ok(await has('Marked as paid') or await has('Paid '), 'credit bill marked paid from the QR')
        try:
            await pg.wait_for_function("decodeURIComponent((document.querySelector('a.wa')||{}).href||'').includes('by UPI ✓')", timeout=10000); sent_ok = True
        except Exception: sent_ok = False
        ok(sent_ok, 'paid credit bill says so when sent')
        ok(not errs, 'no errors in the browser ' + ' | '.join(errs[:3]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed')

asyncio.run(main())
