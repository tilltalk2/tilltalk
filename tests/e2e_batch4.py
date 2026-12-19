# Batch 1 of the extra features, end to end against the real database:
# products with barcode/HSN/stock, search-by-barcode billing, stock, purchases,
# customer import, customer GSTIN, GST report and downloads, low-stock alert.
# Needs an approved test store on Growth or above (OWNER, password testpass123).
import asyncio, os, re, time
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
OWNER = os.environ.get('OWNER', '9999900008')
TAG = str(int(time.time()))[-5:]
TEA = f'Test Tea {TAG}'
CODE = '89' + TAG + '00001'
passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'},
                                    args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/tmp/e2e/fake.y4m'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True, permissions=['camera'])
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en') } catch (e) {}")
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        async def shot(n): await pg.screenshot(path=f'/tmp/e2e/b1-{n}.png', full_page=True)
        main_text = lambda: pg.locator('main').inner_text()

        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill(OWNER); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)
        ok(await has('Stock') and await has('GST report'), 'home shows Stock and GST report')

        print('Products')
        await pg.goto(BASE + '/settings/products'); await has('Products and prices')
        await pg.get_by_role('button', name='Add product').click()
        d = pg.get_by_role('dialog', name='Add product')
        await d.get_by_label('Name').fill(TEA); await d.get_by_label('Price incl. GST (₹)').fill('120')
        await d.get_by_label('HSN code').fill('0902')
        await d.get_by_label('Keep count of stock').check()
        await d.get_by_label('Stock you have now').fill('10'); await d.get_by_label('Warn me at').fill('3'); await d.get_by_label('Unit').fill('packs')
        await d.get_by_role('button', name='Scan').click()
        try:
            await pg.wait_for_function("document.querySelector('[role=dialog] input[placeholder=\"Scan or type\"]').value.startsWith('890123456789')", timeout=20000); read = True
        except Exception: read = False
        ok(read, 'camera scanner read a real EAN-13 barcode (890123456789x)')
        if not read: await pg.get_by_role('button', name='Cancel').click()
        ok(await pg.get_by_role('dialog', name='Add product').count() == 1, 'the product form stays open after scanning')
        await d.get_by_label('Barcode').fill(CODE)
        await d.get_by_role('button', name='Save').click()
        ok(await has('Product added') and await has('10 packs'), 'product saved with barcode, HSN and stock')
        await shot('products')

        print('Billing with a barcode')
        await pg.goto(BASE + '/bill/new'); await has('Tap to add')
        ok(await has('10 left'), 'bill screen shows stock left')
        box = pg.get_by_label('Search products or type a barcode')
        for _ in range(8):
            await box.fill(CODE); await box.press('Enter')
        ok((await pg.locator('.cart .qty span').first.inner_text()) == '8', 'typing/scanning the barcode adds the item (8 times)')
        await pg.get_by_label('Customer mobile').fill('9999911114'); await pg.get_by_label('Name', exact=True).fill('Stock Customer')
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('Bill #'), 'bill saved')

        print('Stock')
        await pg.goto(BASE + '/stock'); await has('Items counted')
        t = await main_text()
        ok(TEA in t and 'Low' in t, 'stock shows the tea as low')
        await pg.get_by_role('link', name=re.compile(TEA)).click()
        ok(await has('2 packs') and await has('Sold'), 'item page: 2 left, sale in history')
        await shot('item')

        print('Purchases')
        await pg.goto(BASE + '/stock/purchase/new'); await has('Items')
        await pg.get_by_label('Supplier').select_option('__new'); await pg.get_by_label("New supplier's name").fill(f'Test Supplier {TAG}')
        await pg.get_by_label('Their invoice number').fill('INV-' + TAG)
        await pg.get_by_label('Add an item').select_option(label=TEA)
        await pg.get_by_label('Quantity').fill('24'); await pg.get_by_label('Cost each, incl. GST').fill('84')
        await pg.get_by_role('button', name='Not paid yet').click()
        await pg.get_by_role('button', name='Save purchase').click()
        ok(await has('Purchase saved') and await has('₹2,016') and await has('Not paid yet'), 'purchase saved: ₹2,016, unpaid')
        await pg.get_by_role('button', name='Mark as paid').click()
        ok(await has('Paid '), 'purchase marked paid')
        await pg.goto(BASE + '/stock'); await has('Items counted')
        ok('26 packs' in await main_text(), 'purchase added stock (2 → 26)')
        await pg.get_by_role('button', name='Suppliers').click()
        ok(await has(f'Test Supplier {TAG}'), 'new supplier listed')

        print('Import customers')
        csv = '/tmp/e2e/import.csv'
        open(csv, 'w').write('Customer Name,Mobile No,DOB,Total Purchase\nImport One,+91 99999 22221,12/05/1990,"4,500"\nImport Two,9999922222,,\nLandline,020 2612 3456,,\n')
        await pg.goto(BASE + '/customers'); await has('Import')
        await pg.get_by_role('link', name='Import', exact=True).click(); await has('Bring in your old customers')
        await pg.locator('input[type=file]').set_input_files(csv)
        ok(await has('2 customers ready to import') and await has('1 row without a valid mobile'), 'file read: 2 ready, 1 left out')
        await shot('import')
        await pg.get_by_role('button', name='Import 2 customers').click()
        ok(await has('Import finished'), 'import finished')
        t = await main_text()
        ok('2 new customers added' in t or 'already here were filled in' in t, 'customers added (or filled in on a re-run)')
        await pg.get_by_role('link', name='See customers').click(); await has('Import One')
        await pg.get_by_role('link', name=re.compile('Import One')).click()
        ok(await has('₹4,500') and await has('history from before TillTalk'), 'imported spending shows on the customer')

        print('Customer GSTIN and GST report')
        await pg.goto(BASE + '/customers'); await has('Stock Customer')
        await pg.get_by_role('link', name=re.compile('Stock Customer')).first.click()
        await pg.get_by_label('GSTIN (businesses only)').fill('27ABCDE1234F1Z5'); await pg.get_by_role('button', name='Save changes').click()
        ok(await has('Saved'), 'customer GSTIN saved')
        await pg.goto(BASE + '/gst'); await has('By GST rate', 20000)
        await pg.locator('.seg button').nth(1).click(); await has('By GST rate')
        await pg.wait_for_timeout(1500)
        t = await main_text()
        ok('0902' in t, 'HSN summary includes the tea')
        ok('Bills to businesses (B2B)' in t and '27ABCDE1234F1Z5' in t, 'B2B section lists the business customer')
        ok('GST paid on purchases' in t, 'purchase GST shown')
        await shot('gst')
        for name in ['Sales to consumers (B2CS)', 'HSN summary', 'All bills (sales register)']:
            async with pg.expect_download() as dl: await pg.get_by_role('button', name=name).click()
            dv = await dl.value; path = await dv.path(); body = open(path, encoding='utf-8-sig').read()
            ok(len(body.splitlines()) >= 2, f'download “{name}”: {dv.suggested_filename}, {len(body.splitlines())} lines')
            if 'HSN' in name: print('     ', body.splitlines()[1][:120])

        print('Alerts')
        await pg.goto(BASE + '/alerts')
        ok(await has(f'Low stock: {TEA}'), 'owner got a low-stock alert')
        ok(not errs, 'no errors in the browser ' + ' | '.join(errs[:3]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed')

asyncio.run(main())
