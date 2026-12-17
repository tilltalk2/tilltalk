# End-to-end test: drives the built app in a phone-size browser against the
# real Supabase project. Uses test mobiles 99999000xx; remove them afterwards
# with tests/cleanup.sql.
import asyncio, os, sys, re
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
OWNER = os.environ.get('OWNER', '9999900002')
SHOTS = '/tmp/e2e'
os.makedirs(SHOTS, exist_ok=True)
passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and 'fonts.g' not in m.text and errs.append(m.text))
        async def shot(n): await pg.screenshot(path=f'{SHOTS}/{n}.png', full_page=True)
        async def onresp(r):
            if r.status >= 400 and 'supabase' in r.url:
                try: body = (await r.text())[:160]
                except Exception: body = ''
                print('    (request failed:', r.status, r.request.method, r.url.split('.co')[1][:80], body, ')')
        pg.on('response', lambda r: asyncio.ensure_future(onresp(r)))
        async def has(sel, text, t=10000):
            try:
                await pg.wait_for_function('([s,x]) => document.querySelector(s) && document.querySelector(s).innerText.includes(x)', arg=[sel, text], timeout=t); return True
            except Exception: return False

        print('Register a store')
        await pg.goto(BASE + '/register')
        await pg.wait_for_function("document.querySelectorAll('select')[1] && document.querySelectorAll('select')[1].options.length > 1", timeout=15000)
        plans = await pg.locator('select').nth(1).locator('option').all_inner_texts()
        ok(any('Growth' in x for x in plans), f'sign-up shows plans from the database ({len(plans)})')
        await pg.get_by_label('Store name').fill('TEST STORE (delete me)')
        await pg.get_by_label('Owner name').fill('Test Owner')
        await pg.get_by_label('City').fill('Pune')
        await pg.get_by_label('Mobile (your login)').fill(OWNER)
        await pg.get_by_label('UPI ID (optional)').fill('teststore@okaxis')
        await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Create store').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)
        ok(await pg.locator('.top h1').inner_text() == 'TEST STORE (delete me)', 'store created and owner logged in')
        await shot('1-home')

        print('Make a credit bill')
        await pg.get_by_role('link', name='New bill').click(); await pg.wait_for_timeout(1500)
        chips = pg.locator('.chips .chip')
        ok(await chips.count() >= 5, 'grocery starter products are there')
        await chips.nth(0).click(); await chips.nth(0).click(); await chips.nth(1).click()
        await pg.get_by_label('Customer mobile').fill('9999911111'); await pg.wait_for_timeout(1200)
        ok('New customer' in await pg.locator('main').inner_text(), 'recognises a new customer')
        await pg.get_by_label('Name', exact=True).fill('Test Customer')
        await pg.get_by_role('button', name='Credit').click()
        total_ui = await pg.locator('.big').inner_text()
        await shot('2-newbill')
        await pg.get_by_role('button', name='Save bill').click()
        await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}$'), timeout=15000); await pg.wait_for_timeout(1200)
        rc = await pg.locator('.rcpt').inner_text()
        ok(total_ui.replace('₹', '') in rc, f'saved bill total matches screen ({total_ui})')
        ok('Pending' in rc, 'credit bill shows Pending')
        wa = await pg.locator('a.wa').get_attribute('href')
        ok(wa.startswith('https://wa.me/919999911111?text='), 'WhatsApp link goes to +91 number')
        await pg.get_by_role('button', name=re.compile('Show UPI QR')).click(); await pg.wait_for_timeout(800)
        ok(await pg.locator('.modal img').count() == 1, 'UPI QR code shows')
        await shot('3-qr')
        await pg.get_by_role('button', name='Done').click()
        await pg.get_by_role('button', name='Paid by UPI').click()
        ok(await has('.rcpt', 'by UPI'), 'marked as paid by UPI')

        print('Edit and cancel')
        await pg.get_by_role('button', name='Edit bill').click(); await pg.wait_for_timeout(1500)
        await pg.get_by_label('Discount (₹)').fill('10')
        await pg.get_by_role('button', name='Save changes').click(); await pg.wait_for_timeout(2000)
        ok('Edited by' in await pg.locator('main').inner_text(), 'owner edited the bill')
        await pg.get_by_role('link', name='Start a new bill').click(); await pg.wait_for_timeout(1200)
        await pg.locator('.chips .chip').nth(2).click()
        await pg.get_by_role('button', name='Save bill').click()
        await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}$'), timeout=15000); await pg.wait_for_timeout(1000)
        await pg.get_by_role('button', name='Cancel bill').click()
        await pg.locator('.modal').get_by_role('button', name='Cancel bill').click(); await pg.wait_for_timeout(1500)
        ok('Cancelled on' in await pg.locator('main').inner_text(), 'walk-in bill cancelled')

        print('Customers')
        await pg.get_by_role('link', name='Customers').click(); await pg.wait_for_timeout(2000)
        lst = await pg.locator('.list').inner_text()
        ok('Test Customer' in lst and '1 visit' in lst, 'customer list shows Test Customer with 1 visit')
        await pg.get_by_role('link', name=re.compile('Test Customer')).click(); await pg.wait_for_timeout(1500)
        await pg.get_by_label('Birthday month').select_option(label='Mar')
        await pg.get_by_label('Birthday day').fill('14')
        await pg.get_by_role('button', name='Save changes').click(); await pg.wait_for_timeout(1500)
        ok(await pg.get_by_label('Birthday day').input_value() == '14', 'birthday saved')
        await shot('4-customer')

        print('Home, settings and login')
        await pg.get_by_role('link', name='Home').click(); await pg.wait_for_timeout(2000)
        home = await pg.locator('main').inner_text()
        ok('from 1 bill' in home, 'home counts today\'s bill (cancelled one left out)')
        await shot('5-home')
        await pg.get_by_role('link', name='Settings').click(); await pg.wait_for_timeout(2000)
        st = await pg.locator('main').inner_text()
        ok('Your plan: Starter' in st and 'Products and prices' in st, 'settings shows plan and products')
        await pg.get_by_role('button', name='Switch to Growth').click()
        ok(await has('main', 'You asked to move to Growth'), 'plan change requested')
        await shot('6-settings')
        await pg.get_by_role('button', name='Log out').click(); await pg.wait_for_timeout(1500)
        await pg.get_by_label('Mobile number').fill('+91 ' + OWNER)
        errs.clear()  # the wrong-password attempt below logs an expected 400
        await pg.get_by_label('Password').fill('wrongpass')
        await pg.get_by_role('button', name='Log in').click(); await pg.wait_for_timeout(2000)
        ok('don\'t match' in await pg.locator('form').inner_text(), 'wrong password gives a plain message')
        errs.clear()
        await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=15000)
        ok(True, 'owner logs back in with +91 mobile number')

        ok(not errs, 'no errors in the browser' + ('' if not errs else ': ' + ' | '.join(errs[:3])))
        await b.close()
    print(f'\n{passed} passed, {failed} failed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
