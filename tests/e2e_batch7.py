# Batch 7 end to end: split payment, hold, sizes, loose items, wallet, vouchers,
# returns, printing, credit limit, insights, backup, public pages, feedback,
# tables, appointments, school fees, expiry, approvals. Runs against the live
# database with the test store, and puts the store's settings back afterwards.
import asyncio, os, re, json, urllib.parse, requests
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
U = 'https://fjznlfgioeerazdrxfky.supabase.co'; K = 'sb_publishable_ZEAlRUnbN5NyJvGmWz2vdQ_7mRJLSF6'
S = '1fdf1cd7-10fa-4e3d-a7d5-067d6d5c82bc'
tok = requests.post(f'{U}/auth/v1/token?grant_type=password', headers={'apikey': K}, json={'email': 'murali.kommasani+9999900008@gmail.com', 'password': 'testpass123'}).json()['access_token']
H = {'apikey': K, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json', 'Prefer': 'return=representation'}
def get(path): return requests.get(f'{U}/rest/v1/{path}', headers=H).json()
def patch(path, body): r = requests.patch(f'{U}/rest/v1/{path}', headers=H, json=body); assert r.ok, r.text; return r.json()
def post(path, body): r = requests.post(f'{U}/rest/v1/{path}', headers=H, json=body); assert r.ok, r.text; return r.json()
def rpc(fn, body): r = requests.post(f'{U}/rest/v1/rpc/{fn}', headers=H, json=body); return r.json() if r.ok else {'error': r.text}

passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)

import random
BOOK = '99999' + str(random.randint(30000, 99999))
before = get(f'stores?id=eq.{S}&select=settings,packs')[0]

# Clean test leftovers from earlier runs
for t in get(f'tabs?store_id=eq.{S}&select=id'): requests.delete(f'{U}/rest/v1/tabs?id=eq.{t["id"]}', headers=H)
patch(f'products?store_id=eq.{S}&name=like.B7*', {'active': False})
patch(f'customers?store_id=eq.{S}&phone=eq.9999922206', {'extra': {}})
patch(f'stores?id=eq.{S}', {'packs': list(set((before['packs'] or []) + ['tables', 'appointments', 'expiry', 'school'])),
                             'settings': {**before['settings'], 'credit_limit': None, 'staff_max_disc_pct': None, 'printer': '80', 'address': 'Shop 4, MG Road, Pune 411001', 'bill_terms': 'Exchange within 7 days.'}})
post('products', [{'store_id': S, 'name': 'B7 Rice loose', 'price': 60, 'gst_rate': 5, 'loose': True, 'unit': 'kg', 'stock': None},
                  {'store_id': S, 'name': 'B7 Shirt', 'price': 1000, 'gst_rate': 5, 'loose': False, 'unit': '', 'stock': 10}])

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True)
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en') } catch (e) {}; window.print = () => { window.__printed = (window.__printed||0) + 1 };")
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        async def new_bill(phone=None):
            await pg.goto(BASE + '/bill/new'); await has('Tap to add')
            if phone: await pg.get_by_label('Customer mobile').fill(phone)
        async def item(name, price):
            await pg.get_by_label('Item name').fill(name); await pg.get_by_label('Price incl. GST').fill(str(price))
            await pg.get_by_role('button', name='Add', exact=True).click()

        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)

        print('Split payment')
        await new_bill(); await item('B7 split item', 500)
        await pg.get_by_role('button', name='Split', exact=True).click()
        await pg.get_by_label('Cash (₹)').fill('200')
        ok(await pg.get_by_label('UPI (₹)').input_value() == '300', 'typing ₹200 cash fills ₹300 UPI')
        ok(await has('Adds up ✓'), 'the parts add up')
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('Scan to pay ₹300'), 'the UPI QR asks only for the UPI part')
        await pg.get_by_role('button', name='Not yet').click()
        ok(await has('Cash ₹200 + UPI ₹300'), 'the bill shows both parts')
        await pg.get_by_role('button', name='Payment received').click()
        ok(await has('UPI payment confirmed'), 'the UPI part is confirmed')
        split_bill = pg.url.split('/bill/')[1].split('?')[0]

        print('Hold a bill')
        await new_bill('9999922201'); await item('B7 held item', 120)
        await pg.get_by_role('button', name='Hold', exact=True).click()
        ok(await has('Bill put on hold'), 'bill put on hold')
        ok(await has('On hold:'), 'held bills show at the top')
        await pg.locator('.chips button', has_text='9999922201').first.click()
        ok(await has('B7 held item'), 'tapping it brings the bill back')
        await pg.get_by_role('button', name='Save bill').click()
        await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}'), timeout=15000); ok(True, 'the held bill is saved')
        ok(len(get(f'tabs?store_id=eq.{S}&kind=eq.hold')) == 0, 'and is no longer on hold')

        print('Sizes and colours')
        await pg.goto(BASE + '/settings/products'); await has('Products and prices')
        await pg.get_by_role('button', name='Add product').click()
        dlg = pg.get_by_role('dialog', name='Add product'); await dlg.get_by_label('Name', exact=True).fill('B7 Kurta')
        await dlg.get_by_label('Price incl. GST (₹)').fill('899')
        await dlg.get_by_label('Comes in sizes or colours').check()
        await dlg.get_by_label('Sizes (comma separated)').fill('M, L')
        await dlg.get_by_label('Colours (comma separated)').fill('Red')
        await dlg.get_by_role('button', name='Save', exact=True).click()
        ok(await has('2 options added'), 'one product in 2 sizes makes 2 options')
        await new_bill()
        await pg.locator('.chips button', has_text='B7 Kurta ▸').click()
        await pg.get_by_role('dialog').get_by_role('button', name=re.compile('^L · Red')).click()
        ok(await has('B7 Kurta L · Red'), 'picking a size adds that option')

        print('Loose items by weight')
        await pg.locator('.chips button', has_text='B7 Rice loose').click()
        await pg.get_by_label('Or amount (₹)').fill('30')
        ok(await has('0.5 kg = ₹30'), '₹30 of rice at ₹60/kg is 0.5 kg')
        await pg.get_by_role('dialog').get_by_role('button', name='Add', exact=True).click()
        ok(await pg.locator('.cart').get_by_text('0.5 kg').count() == 1, 'the line shows 0.5 kg')
        ok(await has('₹929'), 'bill total ₹899 + ₹30')
        await pg.get_by_role('button', name='Save bill').click(); await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}'), timeout=15000)

        print('Wallet')
        cust = get(f'customers?store_id=eq.{S}&phone=eq.9999922201&select=id')[0]['id']
        await pg.goto(BASE + f'/customers/{cust}'); await has('Wallet (advance) balance')
        await pg.get_by_role('button', name='Add money').click()
        await pg.get_by_label('Amount received (₹)').fill('300')
        await pg.get_by_role('button', name='Add to wallet').click()
        ok(await has('Added to wallet') and await has('₹300'), 'money added to the wallet')
        await new_bill('9999922201'); await item('B7 wallet item', 450)
        await pg.get_by_label(re.compile('Pay from wallet')).check()
        ok(await has('Wallet ₹300') and await has('Collect ₹150'), 'wallet pays ₹300, ₹150 to collect')
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('Paid from wallet'), 'the bill shows the wallet part')

        print('Gift vouchers')
        await pg.goto(BASE + '/vouchers'); await has('Sell a gift voucher')
        await pg.get_by_label('Value (₹)').fill('500'); await pg.get_by_label('Their mobile').fill('9999922202')
        await pg.get_by_role('button', name='Make voucher').click()
        ok(await has('Voucher GV'), 'a voucher is made')
        code = re.search(r'GV[0-9A-F]{8}', await pg.inner_text('body')).group(0)
        await new_bill(); await item('B7 voucher item', 800)
        await pg.get_by_label('Offer or referral code').fill(code)
        ok(await has('Gift voucher: ₹500 left'), 'the code is recognised as a voucher')
        ok(await has('Voucher ₹500') and await has('Collect ₹300'), 'voucher pays ₹500, ₹300 to collect')
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('Gift voucher'), 'the bill shows the voucher part')

        print('Returns and credit notes')
        shirt = get(f'products?store_id=eq.{S}&name=eq.B7 Shirt&active=eq.true&select=id,stock')[0]
        await new_bill('9999922203')
        await pg.get_by_label('Search products or type a barcode').fill('B7 Shirt')
        await pg.locator('.chips button', has_text='B7 Shirt').click(); await pg.locator('.chips button', has_text='B7 Shirt').click()
        await pg.get_by_role('button', name='Save bill').click(); await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}'), timeout=15000)
        await pg.get_by_role('button', name='Return items').click()
        await pg.get_by_label('How many B7 Shirt returned').fill('1')
        await pg.get_by_role('button', name='Store credit').click()
        ok(await has('Store credit: ₹1,000'), 'returning one shirt gives ₹1,000 store credit')
        await pg.get_by_role('button', name='Save return').click()
        ok(await has('added to wallet'), 'return saved')
        ok(await has('Credit note #'), 'a credit note is made')
        ok(get(f'products?id=eq.{shirt["id"]}&select=stock')[0]['stock'] == shirt['stock'] - 1, 'stock: 2 sold, 1 back')
        ok(await pg.get_by_role('button', name='Cancel bill').count() == 0, 'a bill with returns can\'t be cancelled')
        await pg.get_by_role('link', name=re.compile('Credit note #')).click()
        ok(await has('CREDIT NOTE'), 'the credit note opens to print')

        print('Printing')
        await pg.goto(BASE + f'/bill/{split_bill}'); await has('Print')
        await pg.get_by_role('button', name='Print', exact=True).click()
        await pg.get_by_role('button', name='A4 tax invoice').click()
        ok(await has('Amount in words') and await has('Rupees Five Hundred Only'), 'A4 invoice with amount in words')
        ok(await has('Shop 4, MG Road, Pune 411001') and await has('Exchange within 7 days.'), 'address and terms printed')
        await pg.wait_for_timeout(800)
        ok(await pg.evaluate('window.__printed') >= 1, 'the print screen opens by itself')
        await pg.goto(BASE + f'/print/bill/{split_bill}?f=r58&dup=1');
        ok(await has('DUPLICATE COPY') and await has('Cash ₹200 + UPI ₹300'), '58 mm receipt, duplicate copy')

        print('Credit limit (owner can go over, with a warning)')
        patch(f'stores?id=eq.{S}', {'settings': {**get(f'stores?id=eq.{S}&select=settings')[0]['settings'], 'credit_limit': 100}})
        await pg.goto(BASE + '/'); await pg.reload(); await has('Recent bills')
        await new_bill('9999922204'); await item('B7 credit item', 500)
        await pg.get_by_role('button', name='Credit', exact=True).click()
        ok(await has('Over the credit limit') and await has('You can still save'), 'over the limit is shown')

        print('Khata statement')
        await pg.goto(BASE + f'/print/khata/{cust}')
        ok(await has('ACCOUNT STATEMENT'), 'statement opens')

        print('Insights, day summary, backup')
        await pg.goto(BASE + '/summary')
        ok(await has('Average bill') and await has('Send this summary to my WhatsApp'), 'day summary')
        await pg.goto(BASE + '/insights')
        ok(await has('Busiest hours') and await has('Best sellers'), 'insights')
        await pg.goto(BASE + '/backup'); await has('Download backup')
        async with pg.expect_download(timeout=60000) as dl:
            await pg.get_by_role('button', name='Download backup').click()
        d = await dl.value
        path = await d.path()
        ok(d.suggested_filename.endswith('.xlsx') and os.path.getsize(path) > 3000, f'Excel backup downloaded ({os.path.getsize(path)} bytes)')
        async with pg.expect_download(timeout=60000) as dl:
            await pg.get_by_role('button', name='Download Tally file').click()
        d = await dl.value
        x = open(await d.path()).read()
        ok('<VOUCHER VCHTYPE="Sales"' in x and 'Output CGST' in x, 'Tally file has sales vouchers with GST')

        print('Online catalogue and booking')
        await pg.goto(BASE + '/settings/online'); await has('Online catalogue')
        await pg.get_by_label(re.compile('Online catalogue')).check()
        await pg.get_by_label(re.compile('Appointment booking')).check()
        await pg.get_by_label('Services (comma separated)').fill('Haircut, Facial')
        await pg.locator('.secpage form').first.get_by_role('button', name='Save').click()
        await has('Saved')
        slug = get(f'stores?id=eq.{S}&select=slug')[0]['slug']
        ok(bool(slug), f'the shop has a page address ({slug})')
        pub = await ctx.new_page()
        await pub.goto(BASE + f'/shop/{slug}')
        try: await pub.wait_for_selector('text=B7 Shirt', timeout=12000); ok(True, 'the shop page lists products')
        except Exception: ok(False, 'the shop page lists products')
        await pub.locator('.item', has_text='B7 Shirt').get_by_role('button', name='Add').click()
        await ctx.route('https://wa.me/**', lambda r: r.fulfill(status=200, content_type='text/html', body='wa'))
        await pub.get_by_label('Your name').fill('B7 Buyer'); await pub.get_by_label('Your mobile number').fill('9876500077')
        async with ctx.expect_page() as pop:
            await pub.get_by_role('button', name='Send order on WhatsApp').click()
        w = await pop.value
        try: await w.wait_for_url('https://wa.me/**', timeout=10000)
        except Exception: pass
        ok('B7 Shirt' in urllib.parse.unquote(w.url), 'the order goes to the shop\'s WhatsApp')
        await w.close()
        await pub.goto(BASE + f'/book/{slug}')
        await pub.wait_for_selector('text=Book an appointment', timeout=12000)
        await pub.locator('.chips').nth(0).locator('button').nth(1).click()
        await pub.locator('.chips').nth(1).locator('button').first.click()
        await pub.get_by_label('Your name').fill('B7 Booker'); await pub.get_by_label('Mobile').fill(BOOK)
        await pub.get_by_role('button', name='Ask for this time').click()
        try: await pub.wait_for_selector('text=Request sent', timeout=12000); ok(True, 'a customer can ask for an appointment online')
        except Exception: ok(False, 'a customer can ask for an appointment online')
        await pg.goto(BASE + '/appointments')
        ok(await has('Asked online') and await has('B7 Booker'), 'the shop sees the request')
        await pg.locator('.card', has_text='B7 Booker').get_by_role('button', name='Confirm', exact=True).click()
        await pg.wait_for_timeout(1500)
        ok(get(f'appointments?store_id=eq.{S}&phone=eq.{BOOK}&select=status')[0]['status'] == 'confirmed', 'the shop confirms it')

        print('Feedback')
        bl = get(f'bills?id=eq.{split_bill}&select=id,pay_token')[0]
        await pub.goto(BASE + f'/fb?b={bl["id"]}&k={bl["pay_token"]}')
        await pub.wait_for_selector('text=How was your visit', timeout=12000)
        await pub.get_by_role('radio', name='2 stars').click()
        await pub.get_by_label('Comment').fill('B7 slow billing')
        await pub.get_by_role('button', name='Send').click()
        try: await pub.wait_for_selector('text=Thank you', timeout=12000); ok(True, 'a customer can rate the visit')
        except Exception: ok(False, 'a customer can rate the visit')
        ok(len(get(f'alerts?store_id=eq.{S}&text=like.*B7 slow billing*&bill_id=eq.{split_bill}&select=id')) == 1, 'a low rating alerts the owner')

        print('Restaurant tables')
        await pg.goto(BASE + '/tables'); await has('Open a table')
        await pg.get_by_role('button', name='Table 3', exact=True).click()
        await has('Bill table'); await item('B7 Tea', 20)
        await pg.screenshot(path='/tmp/t1.png'); await pg.get_by_role('button', name='Save table').click()
        ok(await has('Table 3') and await has('new items not sent to kitchen'), 'table saved with items')
        await pg.locator('.card', has_text='Table 3').get_by_role('button', name='KOT', exact=True).click()
        ok(await has('KOT · Table 3') and await has('B7 Tea'), 'the kitchen ticket lists the new items')
        await pg.goto(BASE + '/tables'); await has('Table 3')
        await pg.locator('.card', has_text='Table 3').get_by_role('button', name='KOT', exact=True).click()
        ok(await has('Nothing new for the kitchen'), 'nothing new: no second ticket')
        await pg.locator('.card', has_text='Table 3').get_by_role('button', name='Add items / bill').click()
        await has('B7 Tea'); await pg.get_by_role('button', name='Save bill').click()
        await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}'), timeout=15000); ok(True, 'the table is billed')
        ok(len(get(f'tabs?store_id=eq.{S}&kind=eq.table')) == 0, 'and closed')

        print('School fees')
        await pg.goto(BASE + '/school'); await has('Raise fees')
        await pg.get_by_role('button', name='Add student').click()
        await pg.get_by_label('Student name').fill('B7 Asha'); await pg.get_by_label('Class / batch').fill('B7-5A')
        await pg.get_by_label("Parent's mobile").fill('9999922206'); await pg.get_by_label("Parent's name").fill('B7 Parent')
        await pg.get_by_role('button', name='Add', exact=True).click()
        ok(await has('Student added') and await has('B7 Asha'), 'a student is added')
        await pg.get_by_label('Fee name').fill('B7 Term fee'); await pg.get_by_label('Amount per student (₹)').fill('2500')
        await pg.get_by_role('button', name=re.compile(r'^B7-5A \(')).click()
        await pg.get_by_role('button', name='Make fee bills').click()
        ok(await has('1 fee bills made'), 'fee bills made for the class')
        fb = get(f'bills?store_id=eq.{S}&payment_mode=eq.Credit&select=total,bill_items(name)&order=created_at.desc&limit=1')[0]
        ok(fb['total'] == 2500 and 'B7 Asha' in fb['bill_items'][0]['name'], 'the parent owes ₹2,500 for Asha')

        print('Expiry dates')
        r = rpc('create_purchase', {'p_store': S, 'p_items': [{'product_id': shirt['id'], 'name': 'B7 Shirt', 'qty': 1, 'cost': 500, 'gst_rate': 5, 'batch': 'B7B', 'expiry': '2027-01-01'}]})
        await pg.goto(BASE + '/expiring')
        ok(await has('batch B7B'), 'goods expiring soon are listed')

        print('Approvals page and plan payment')
        await pg.goto(BASE + '/approvals')
        ok(await has('Discount requests'), 'discount requests page opens')
        await pg.goto(BASE + '/settings')
        ok(await has('Refer a shop') and await has('Bills and printing') and await has('Controls'), 'new settings cards show')
        ok(not errs, 'no page errors' + (f': {errs[:3]}' if errs else ''))
        await b.close()

asyncio.run(main())
# put the store back
patch(f'products?store_id=eq.{S}&name=like.B7*', {'active': False})
patch(f'stores?id=eq.{S}', {'settings': before['settings'], 'packs': before['packs']})
rpc('set_public_pages', {'p_store': S, 'p_catalogue': False, 'p_booking': False})
patch(f'stores?id=eq.{S}', {'settings': before['settings']})
print(f'\n{passed} passed, {failed} failed')
