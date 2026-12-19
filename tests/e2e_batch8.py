# Batch 8 end to end: add-ons card, labels, reorder + purchase orders, wholesale prices,
# serial numbers + warranty, Excel product upload, customer's own page, home delivery,
# salary book. Live database, test store; settings put back afterwards.
import asyncio, os, re, json, random, urllib.parse, requests, openpyxl
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
U = 'https://fjznlfgioeerazdrxfky.supabase.co'; K = 'sb_publishable_ZEAlRUnbN5NyJvGmWz2vdQ_7mRJLSF6'
S = '1fdf1cd7-10fa-4e3d-a7d5-067d6d5c82bc'
tok = requests.post(f'{U}/auth/v1/token?grant_type=password', headers={'apikey': K}, json={'email': 'murali.kommasani+9999900008@gmail.com', 'password': 'testpass123'}).json()['access_token']
H = {'apikey': K, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json', 'Prefer': 'return=representation'}
def get(path): return requests.get(f'{U}/rest/v1/{path}', headers=H).json()
def patch(path, body): r = requests.patch(f'{U}/rest/v1/{path}', headers=H, json=body); assert r.ok, r.text; return r.json()
def post(path, body): r = requests.post(f'{U}/rest/v1/{path}', headers=H, json=body); assert r.ok, r.text; return r.json()

passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)

R = str(random.randint(1000, 9999))
before = get(f'stores?id=eq.{S}&select=settings,packs')[0]
patch(f'products?store_id=eq.{S}&name=like.B8*', {'active': False})
sup = post('suppliers', {'store_id': S, 'name': f'B8 Supplier {R}', 'phone': '9999933301'})[0]
P = post('products', [
  {'store_id': S, 'name': f'B8 Oil {R}', 'price': 2000, 'wholesale_price': 1700, 'gst_rate': 5, 'stock': 2, 'low_at': 5, 'reorder_qty': 12, 'supplier_id': sup['id'], 'track_serial': False, 'warranty_months': None},
  {'store_id': S, 'name': f'B8 Phone {R}', 'price': 15000, 'wholesale_price': None, 'gst_rate': 18, 'stock': None, 'low_at': None, 'reorder_qty': None, 'supplier_id': None, 'track_serial': True, 'warranty_months': 12},
])
oil, phone = P[0], P[1]
IMEI = '3569380' + R + '0001'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True)
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en') } catch (e) {}; window.print = () => { window.__printed = (window.__printed||0) + 1 };")
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept('Ramu') if d.type == 'prompt' else d.accept()))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        async def billed():
            await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}$'), timeout=15000)
            return pg.url.split('/bill/')[1]

        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)

        print('Add-ons')
        await pg.goto(BASE + '/settings/plan')
        ok(await has('Add-ons') and await has('Free trial till'), 'settings list add-ons, on free trial')

        print('Labels')
        await pg.goto(BASE + '/labels'); await has('Print')
        await pg.get_by_label('Search products').fill(f'B8 Oil {R}')
        await pg.get_by_label(f'How many labels for B8 Oil {R}').fill('3')
        ok(await has('has no barcode'), 'warns that the product has no barcode')
        await pg.get_by_role('button', name='Make barcodes for them').click()
        await has('products got barcodes')
        bc = get(f'products?id=eq.{oil["id"]}&select=barcode')[0]['barcode']
        ok(bool(re.fullmatch(r'2\d{12}', bc or '')), f'a shop barcode is made ({bc})')
        await pg.get_by_role('button', name='Print 3 labels').click()
        await pg.wait_for_timeout(900)
        ok(await pg.locator('.lab svg').count() == 3 and await pg.evaluate('window.__printed') >= 1, '3 labels with barcodes go to print')

        print('Reorder and purchase orders')
        await pg.goto(BASE + '/reorder')
        ok(await has(f'B8 Oil {R}') and await has(f'B8 Supplier {R}'), 'low stock listed under its supplier')
        ok(await pg.get_by_label(f'Order quantity for B8 Oil {R}').input_value() == '12', 'suggests the usual order quantity (12)')
        card = pg.locator('.card', has_text=f'B8 Supplier {R}').first
        await card.get_by_role('button', name='Order on WhatsApp').click()
        ok(await has('made') and await pg.get_by_text(f'Send to B8 Supplier {R} on WhatsApp').count() == 1, 'purchase order made, ready to send on WhatsApp')
        href = await pg.get_by_text(f'Send to B8 Supplier {R} on WhatsApp').get_attribute('href')
        ok('9999933301' in href and 'B8%20Oil' in href, 'the WhatsApp message lists the items')
        await pg.locator('.card', has_text='PO #').filter(has_text=f'B8 Supplier {R}').first.get_by_role('button', name='Goods arrived').click()
        await has('Save purchase')
        ok(await has(f'B8 Oil {R}'), 'the purchase starts from what was ordered')
        await pg.get_by_label('Cost each, incl. GST').first.fill('1500')
        await pg.get_by_role('button', name='Save purchase').click()
        await has('Purchase saved')
        po = get(f'purchase_orders?store_id=eq.{S}&supplier_id=eq.{sup["id"]}&select=status')[0]
        ok(po['status'] == 'received' and get(f'products?id=eq.{oil["id"]}&select=stock')[0]['stock'] == 14, 'order marked received, stock 2 + 12 = 14')

        print('Wholesale prices')
        wcust = f'99999{R}1'
        post('customers', {'store_id': S, 'name': 'B8 Kirana', 'phone': wcust})
        c = get(f'customers?store_id=eq.{S}&phone=eq.{wcust}&select=id')[0]
        await pg.goto(BASE + f'/customers/{c["id"]}')
        await pg.get_by_label('Wholesale customer (gets wholesale prices)').check()
        await pg.get_by_role('button', name='Save changes').click(); await has('Saved')
        await pg.goto(BASE + '/bill/new'); await has('Tap to add')
        await pg.get_by_label('Customer mobile').fill(wcust)
        ok(await has('wholesale customer'), 'wholesale customer recognised on the bill')
        await pg.get_by_label('Search products or type a barcode').fill(f'B8 Oil {R}')
        await pg.locator('.chips button', has_text=f'B8 Oil {R}').click()
        ok(await has('₹1,700'), 'oil billed at the wholesale price ₹1,700')
        await pg.get_by_role('button', name='Save bill').click(); await billed()

        print('Serial numbers and warranty')
        await pg.goto(BASE + '/bill/new'); await has('Tap to add')
        await pg.get_by_label('Customer mobile').fill(f'99999{R}2')
        await pg.get_by_label('Search products or type a barcode').fill(f'B8 Phone {R}')
        await pg.locator('.chips button', has_text=f'B8 Phone {R}').click()
        ok(await has('Warranty: 12 months'), 'asks for the IMEI, shows 12 months warranty')
        await pg.get_by_label('IMEI / serial number').fill(IMEI)
        await pg.get_by_role('dialog').get_by_role('button', name='Add', exact=True).click()
        await pg.get_by_role('dialog').get_by_role('button', name='Done').click()
        ok(await has(f'SN {IMEI}'), 'the bill line shows the serial number')
        await pg.get_by_role('button', name='Save bill').click(); bid = await billed()
        ok(await has('warranty 12 months'), 'bill shows serial and warranty')
        href = await pg.locator('a.wa').first.get_attribute('href')
        txt = urllib.parse.unquote(href.split('text=')[1])
        ok(f'SN {IMEI}' in txt and '/me?c=' in txt, 'WhatsApp bill has the serial and the customer\'s own page link')
        await pg.goto(BASE + '/warranty'); await has('IMEI or serial number')
        await pg.get_by_label('IMEI or serial number').fill(IMEI[-8:])
        await pg.get_by_role('button', name='Find').click()
        ok(await has('Warranty till') and await has(f'B8 Phone {R}'), 'serial search finds the sale and warranty')

        print("Customer's own page")
        me = re.search(r'(/me\?c=[^\s]+)', txt).group(1)
        pub = await ctx.new_page()
        await pub.goto(BASE + me)
        try: await pub.wait_for_selector('text=Your bills', timeout=12000); ok(True, 'the customer page opens without login')
        except Exception: ok(False, 'the customer page opens without login')
        body = await pub.inner_text('body')
        ok(f'B8 Phone {R}' in body and 'Warranty' in body, 'it shows their bill and warranty')
        await pub.goto(BASE + me[:-4] + 'ffff')
        try: await pub.wait_for_selector('text=Link not valid', timeout=12000); ok(True, 'a changed link shows nothing')
        except Exception: ok(False, 'a changed link shows nothing')

        print('Excel product upload')
        wb = openpyxl.Workbook(); ws = wb.active
        ws.append(['Item Name', 'MRP', 'GST %', 'HSN', 'Barcode', 'Stock'])
        ws.append([f'B8 Import A {R}', 120, 5, '1006', f'89{R}0000011', 10])
        ws.append([f'B8 Import B {R}', 80.5, 18, '', '', None])
        ws.append([f'B8 Oil {R}', 2100, 5, '', '', None])
        ws.append(['B8 Bad row', None, 5, '', '', None])
        path = f'/tmp/b8_{R}.xlsx'; wb.save(path)
        await pg.goto(BASE + '/products/import'); await has('Choose file')
        await pg.locator('input[type=file]').set_input_files(path)
        ok(await has('3 ready · 1 will be updated') and await has('1 rows skipped'), 'file read: 3 good rows, 1 update, 1 skipped')
        await pg.get_by_role('button', name='Save 3 products').click()
        ok(await has('2 added, 1 updated'), '2 products added, 1 updated')
        ok(get(f'products?id=eq.{oil["id"]}&select=price')[0]['price'] == 2100, 'existing product price updated to ₹2,100')
        ok(len(get(f'products?store_id=eq.{S}&name=eq.B8 Import A {R}&stock=eq.10&select=id')) == 1, 'new product added with stock')

        print('Home delivery')
        await pg.goto(BASE + '/deliveries'); await has('New order')
        await pg.get_by_role('button', name='New order').click()
        await pg.get_by_label('Customer mobile').fill(f'99999{R}3'); await pg.get_by_label('Name', exact=True).fill('B8 Home')
        await pg.get_by_label('Address').fill('Flat 2, Lake View, Pune')
        await pg.get_by_label('Search products to add').fill(f'B8 Import A {R}')
        await pg.locator('.chips button', has_text=f'B8 Import A {R}').click()
        await pg.get_by_role('button', name='Save order').click()
        ok(await has('Delivery order #') and await has('Flat 2, Lake View'), 'delivery order saved with address')
        dcard = pg.locator('.card', has_text='B8 Home').first
        await dcard.get_by_role('button', name='Mark packed').click(); await pg.wait_for_timeout(1200)
        await dcard.get_by_role('button', name='Send out').click(); await pg.wait_for_timeout(1500)
        ok(await has('Out for delivery') and await has('Ramu'), 'sent out with the delivery person')
        wa = urllib.parse.unquote(await dcard.get_by_role('link', name='WhatsApp update').get_attribute('href'))
        ok('on the way with Ramu' in wa, 'WhatsApp update says it\'s on the way')
        await dcard.get_by_role('button', name='Make bill').click()
        await has(f'B8 Import A {R}')
        await pg.get_by_role('button', name='Save bill').click(); dbid = await billed()
        ok(get(f'deliveries?store_id=eq.{S}&phone=eq.99999{R}3&select=bill_id')[0]['bill_id'] == dbid, 'the delivery is linked to its bill')

        print('Staff salary')
        await pg.goto(BASE + '/salary')
        ok(await has('Staff salary') and (await has('Still to pay') or await has('No staff yet')), 'salary book opens')

        ok(not errs, 'no page errors' + (f': {errs[:3]}' if errs else ''))
        await b.close()

asyncio.run(main())
patch(f'products?store_id=eq.{S}&name=like.B8*', {'active': False})
patch(f'stores?id=eq.{S}', {'settings': before['settings'], 'packs': before['packs']})
print(f'\n{passed} passed, {failed} failed')
