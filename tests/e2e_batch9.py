# Batch 9 end to end: profit and loss, counter check-in QR, margin warnings,
# UPI/bank matching, stock transfers screen. Live database, test store.
import asyncio, os, re, random, requests, csv
from datetime import date
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
U = 'https://fjznlfgioeerazdrxfky.supabase.co'; K = 'sb_publishable_ZEAlRUnbN5NyJvGmWz2vdQ_7mRJLSF6'
S = '1fdf1cd7-10fa-4e3d-a7d5-067d6d5c82bc'
tok = requests.post(f'{U}/auth/v1/token?grant_type=password', headers={'apikey': K}, json={'email': 'murali.kommasani+9999900008@gmail.com', 'password': 'testpass123'}).json()['access_token']
H = {'apikey': K, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json', 'Prefer': 'return=representation'}
def get(path): return requests.get(f'{U}/rest/v1/{path}', headers=H).json()
def patch(path, body): r = requests.patch(f'{U}/rest/v1/{path}', headers=H, json=body); assert r.ok, r.text; return r.json()
def post(path, body): r = requests.post(f'{U}/rest/v1/{path}', headers=H, json=body); assert r.ok, r.text; return r.json()
def rpc(fn, body): r = requests.post(f'{U}/rest/v1/rpc/{fn}', headers=H, json=body); assert r.ok, r.text; return r.json() if r.text else None

passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)

R = str(random.randint(1000, 9999))
PH = f'98{R}7{R[:3]}'
mp = post('products', {'store_id': S, 'name': f'B9 Margin {R}', 'price': 100, 'cost': 70, 'gst_rate': 5})[0]
# two UPI bills: one paid into the bank, one not
amt_in, amt_miss = 300 + random.randint(1, 99), 600 + random.randint(1, 99)
b1 = rpc('create_bill', {'p_store': S, 'p_items': [{'name': 'B9 UPI in', 'price': amt_in, 'qty': 1, 'gst_rate': 5}], 'p_mode': 'UPI'})[0]
b2 = rpc('create_bill', {'p_store': S, 'p_items': [{'name': 'B9 UPI missing', 'price': amt_miss, 'qty': 1, 'gst_rate': 5}], 'p_mode': 'UPI'})[0]
stmt = f'/tmp/b9_{R}.csv'
with open(stmt, 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['Txn Date', 'Description', 'Debit', 'Credit', 'Balance'])
    d = date.today().strftime('%d/%m/%Y')
    w.writerow([d, f'UPI/412345/{R}/payer@okicici', '', f'{amt_in}.00', '10000'])
    w.writerow([d, 'NEFT from someone', '', '1234.00', '11234'])
    w.writerow([d, 'ATM withdrawal', '500.00', '', '10734'])

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en') } catch (e) {}; window.print = () => { window.__printed = (window.__printed||0) + 1 };")
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000, page=None):
            try: await (page or pg).wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)

        print('Profit and loss')
        await pg.goto(BASE + '/pnl')
        ok(await has('Gross profit') and await has('GST to pay about'), 'monthly profit and loss shows')
        await pg.get_by_role('button', name='12 months').click()
        ok(await has('Download for my accountant'), '12-month view')

        print('Margin warnings')
        patch(f'products?id=eq.{mp["id"]}', {'cost': 98})
        ok(len(get(f'alerts?store_id=eq.{S}&text=like.Low margin: B9 Margin {R}*&select=id')) == 1, 'cost rise to ₹98 on a ₹100 item warns the owner')
        await pg.goto(BASE + '/insights')
        ok(await has('Low or no profit') and await has(f'B9 Margin {R}'), 'insights list low-profit items')

        print('Scan for your bill')
        await pg.goto(BASE + '/settings'); await has('Scan for your bill')
        card = pg.locator('section', has_text='“Scan for your bill” QR')
        if await card.get_by_role('button', name='Make my counter QR').count():
            await card.get_by_role('button', name='Make my counter QR').click()
        await card.get_by_role('button', name='Print the counter poster').click()
        ok(await has('Scan to get your bill on WhatsApp'), 'counter poster with QR')
        slug = get(f'stores?id=eq.{S}&select=slug')[0]['slug']
        pub = await ctx.new_page()
        await pub.goto(BASE + f'/join/{slug}')
        await pub.wait_for_selector('text=Get your bill on WhatsApp', timeout=12000)
        await pub.get_by_label('Mobile number').fill(PH); await pub.get_by_label('Name').fill(f'B9 Scanner {R}')
        await pub.get_by_role('button', name='Continue').click()
        ok(await has('The cashier can see you now', page=pub), 'customer checks in from their phone')
        await pg.goto(BASE + '/bill/new')
        ok(await has('Scanned at counter:') and await has(f'B9 Scanner {R}'), 'the cashier sees them on the bill screen')
        await pg.locator('.chips button', has_text=f'B9 Scanner {R}').click()
        ok(await pg.get_by_label('Customer mobile').input_value() == PH, 'tapping fills their number')
        await pg.get_by_label('Item name').fill('B9 scanned item'); await pg.get_by_label('Price incl. GST').fill('150')
        await pg.get_by_role('button', name='Add', exact=True).click()
        await pg.get_by_role('button', name='Save bill').click()
        await pg.wait_for_url(re.compile(r'/bill/[0-9a-f-]{36}'), timeout=15000)
        ok(await has('Your bill #', t=20000, page=pub) and await has('₹150', page=pub), 'their phone shows the bill a few seconds later')
        c = get(f'customers?store_id=eq.{S}&phone=eq.{PH}&select=consent_via')[0]
        ok(c['consent_via'] == 'QR', 'their yes to offers is saved')

        print('UPI and bank matching')
        await pg.goto(BASE + '/upi-match'); await has('Choose statement')
        await pg.locator('input[type=file]').set_input_files(stmt)
        ok(await has('Not found in bank'), 'statement read')
        body = await pg.inner_text('body')
        ok(f'Bill #{b2["bill_no"]}' in body, f'the unpaid UPI bill #{b2["bill_no"]} is flagged')
        ok('NEFT from someone' in body, 'other money in is listed')
        await pg.get_by_text(re.compile(r'^Matched \(')).click()
        ok(f'Bill #{b1["bill_no"]}' in await pg.inner_text('body'), f'the paid UPI bill #{b1["bill_no"]} is matched')

        print('Stock transfers')
        await pg.goto(BASE + '/transfers')
        ok(await has('second branch') or await has('Send stock'), 'transfers screen opens')
        ok(not errs, 'no page errors' + (f': {errs[:3]}' if errs else ''))
        await b.close()

asyncio.run(main())
patch(f'products?store_id=eq.{S}&name=like.B9*', {'active': False})
for bid in (b1['bill_id'], b2['bill_id']): rpc('cancel_bill', {'p_bill': bid})
print(f'\n{passed} passed, {failed} failed')
