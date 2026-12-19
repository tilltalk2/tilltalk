# Batch 3 end to end: trade tools (measurements, eye tests, gold), branches,
# offline bills and the app working without internet, languages.
import asyncio, os, re, time, random, urllib.parse
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
OWNER = os.environ.get('OWNER', '9999900008')
T = str(int(time.time()))[-4:]
PC = '99999' + T + '5'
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
        async def shot(n): await pg.screenshot(path=f'/tmp/e2e/b3-{n}.png', full_page=True)
        main_text = lambda: pg.locator('main').inner_text()

        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill(OWNER); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)

        print('Trade tools')
        await pg.goto(BASE + '/settings'); await has('Tools for your trade')
        sec = pg.locator('form', has_text='Tools for your trade')
        for name in ['Measurements', 'Eye prescriptions', 'Gold and jewellery']:
            cb = sec.locator('label.sw', has_text=name).locator('input')
            if not await cb.is_checked(): await cb.check()
        await sec.get_by_label('22K rate (₹ per gram)').fill('7000'); await sec.get_by_label('Making charges (%)').fill('12'); await sec.get_by_label('Old-gold deduction (%)').fill('2')
        await sec.get_by_role('button', name='Save').click(); ok(await has('Saved'), 'trade tools and gold rate saved')
        await pg.wait_for_timeout(1500)

        await pg.goto(BASE + '/bill/new'); await has('Tap to add')
        await pg.get_by_role('button', name='Gold item or old-gold exchange').click()
        d = pg.get_by_role('dialog', name='Gold item')
        await d.get_by_label('Item').fill('Chain'); await d.get_by_label('Weight (grams)').fill('10')
        ok(await has('₹80,752'), 'gold price: 10 g × ₹7,000 + 12% making + 3% GST = ₹80,752')
        await d.get_by_role('button', name='Add to bill').click()
        await pg.get_by_role('button', name='Gold item or old-gold exchange').click()
        await d.get_by_role('button', name='Old gold in exchange').click()
        await d.get_by_label('Weight (grams)').fill('5')
        ok(await has('₹34,300'), 'old gold: 5 g × ₹7,000 less 2% = ₹34,300 off')
        await d.get_by_role('button', name='Add to bill').click()
        ok(await has('₹46,452'), 'bill total ₹46,452 after the exchange')
        await pg.get_by_label('Customer mobile').fill(PC); await pg.get_by_label('Name', exact=True).fill('Pack Customer')
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('Bill #') and await has('Old gold exchange'), 'jewellery bill saved with the exchange line')

        await pg.goto(BASE + '/customers'); await has(PC)
        await pg.locator(f'a.item:has-text("{PC}")').first.click(); await has('Measurements')
        await pg.get_by_label('Chest').fill('40'); await pg.get_by_label('Sleeve').fill('24')
        await pg.get_by_role('button', name='Save measurements').click()
        ok(await has('Measurements saved'), 'measurements saved')
        await pg.get_by_role('button', name='Add eye test').click()
        await pg.get_by_label('Right SPH').fill('-1.25'); await pg.get_by_label('Left SPH').fill('-1.00'); await pg.get_by_label('PD').fill('62')
        await pg.get_by_role('button', name='Save', exact=True).click()
        ok(await has('Prescription saved') and await has('SPH -1.25'), 'eye test saved')
        await pg.reload(); await has('Measurements')
        ok(await pg.get_by_label('Chest').input_value() == '40', 'measurements kept after reloading')
        await shot('customer')
        await pg.goto(BASE + '/reminders'); await has('Automatic rules')
        ok(await has('Yearly eye-test reminder'), 'eye-test reminder rule listed for opticians')

        print('Branches')
        await pg.goto(BASE + '/branches'); await has('Add a branch')
        await pg.get_by_role('button', name='Add a branch').click()
        bphone = '99999000' + str(random.randint(30, 99))
        await pg.get_by_label('Branch name').fill('TEST BRANCH (delete me)'); await pg.get_by_label('City or area').fill('Pune')
        await pg.get_by_label('Branch phone').fill(bphone)
        await pg.get_by_role('button', name='Add branch').click()
        ok(await has('TEST BRANCH (delete me)') and await has('Waiting for approval'), 'branch added and waiting for approval')
        ok(await pg.locator('select.storepick').count() == 0, 'no branch switcher until the branch is approved')
        await shot('branches')

        print('Offline')
        await pg.goto(BASE + '/'); await has('Recent bills')
        await pg.evaluate('navigator.serviceWorker && navigator.serviceWorker.ready')
        await pg.reload(); await has('Recent bills'); await pg.wait_for_timeout(1500)
        await pg.goto(BASE + '/bill/new'); await has('Tap to add')   # products saved on the phone
        await ctx.set_offline(True)
        await pg.reload(); 
        ok(await has('Tap to add', 15000) and await has('No internet'), 'app opens without internet (shows the offline bar)')
        await pg.get_by_label('Item name').fill('Offline item'); await pg.get_by_label('Price incl. GST').fill('99')
        await pg.get_by_role('button', name='Add', exact=True).click()
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('1 bill waiting to be sent'), 'bill saved on the phone while offline')
        await shot('offline')
        await ctx.set_offline(False)
        await pg.evaluate("window.dispatchEvent(new Event('online'))")
        ok(await has('made offline was sent', 20000), 'bill sent once back online')
        await pg.goto(BASE + '/'); await has('Recent bills')
        ok(await has('₹99'), 'offline bill shows in recent bills')

        print('Languages')
        await pg.goto(BASE + '/settings'); await has('Language')
        await pg.get_by_label('Language of WhatsApp bills').select_option('hi'); await has('Saved')
        await pg.get_by_label('App language on this phone').select_option('ta')
        await pg.wait_for_timeout(3000); await pg.wait_for_selector('nav.tabs')
        ok(await has('புதிய பில்'), 'app switches to Tamil')
        await pg.goto(BASE + '/bill/new'); await has('சேர்க்க தட்டவும்'); await pg.wait_for_timeout(1500)
        await pg.get_by_label('Item name').fill('Soap'); await pg.get_by_label('Price incl. GST').fill('45')
        await pg.get_by_role('button', name='சேர்', exact=True).click()
        await pg.get_by_label('வாடிக்கையாளர் மொபைல்').fill(PC)
        await pg.get_by_role('button', name='பில்லைச் சேமி').click(); await has('#')
        href = await pg.locator('a.wa').first.get_attribute('href')
        txt = urllib.parse.unquote(href.split('text=')[1])
        ok('कुल' in txt and 'बिल #' in txt, 'WhatsApp bill written in Hindi')
        await shot('tamil')
        await pg.goto(BASE + '/settings'); await pg.wait_for_timeout(1500)
        await pg.locator('select').filter(has=pg.locator('option[value=ta]')).first.select_option('en')
        await pg.wait_for_timeout(3000); await pg.wait_for_selector('nav.tabs')
        await pg.get_by_label('Language of WhatsApp bills').select_option('en'); await has('Saved')
        ok(await has('New bill'), 'back to English')
        ok(not errs, 'no errors in the browser ' + ' | '.join(errs[:3]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed')

asyncio.run(main())
