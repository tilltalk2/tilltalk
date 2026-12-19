# Online shop orders in the shop's app. The order table is answered by a stand-in here,
# so this runs before database script 16 is in Supabase; the database rules are tested in run.js.
import asyncio, os, json, urllib.parse
from datetime import datetime, timezone
from playwright.async_api import async_playwright
BASE = os.environ.get('APP', 'http://localhost:4173')
passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)
ORDER = {'id': '11111111-2222-3333-4444-555555555555', 'store_id': 'x', 'order_no': 7, 'name': 'Lakshmi Devi', 'phone': '9876543210',
         'items': [{'product_id': None, 'name': 'Toor dal', 'price': 140, 'qty': 2, 'unit': 'kg', 'loose': True, 'gst_rate': 5}, {'product_id': None, 'name': 'Soap', 'price': 40, 'qty': 3, 'gst_rate': 18}],
         'total': 400, 'note': '', 'status': 'new', 'seen_by': None, 'created_at': datetime.now(timezone.utc).isoformat(), 'bill_id': None}
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range'}
async def main():
    state = {'status': 'new', 'calls': []}
    async def orders(route):
        req = route.request
        if req.method == 'OPTIONS': await route.fulfill(status=204, headers=CORS); return
        o = dict(ORDER, status=state['status'], seen_by=None if state['status'] == 'new' else 'Test Owner')
        url = urllib.parse.unquote(req.url)
        rows = [o] if (f"status=eq.{state['status']}" in url or ('status=in.' in url and state['status'] in ('billed', 'declined')) or '?id=eq.' in url or '&id=eq.' in url) else []
        headers = {**CORS, 'content-range': f'0-{max(len(rows)-1,0)}/{len(rows)}', 'content-type': 'application/json'}
        if req.method == 'HEAD': await route.fulfill(status=200, headers=headers, body='')
        elif ('?id=eq.' in url or '&id=eq.' in url) and 'single' in (req.headers.get('accept') or ''): await route.fulfill(status=200, headers=headers, body=json.dumps(o))
        else: await route.fulfill(status=200, headers=headers, body=json.dumps(rows))
    async def setst(route):
        if route.request.method == 'OPTIONS': await route.fulfill(status=204, headers=CORS); return
        body = json.loads(route.request.post_data or '{}'); state['calls'].append(body); state['status'] = body['p_status']
        await route.fulfill(status=204, headers=CORS, body='')
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script("localStorage.setItem('tt_lang', 'en')")
        await ctx.route('**/rest/v1/web_orders*', orders)
        await ctx.route('**/rest/v1/rpc/web_order_set', setst)
        await ctx.route('https://wa.me/**', lambda r: r.fulfill(status=200, content_type='text/html', body='wa'))
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        ok(await has('1 new online order'), 'home shows the new online order')
        ok(await has('#7 from Lakshmi Devi'), 'with the order number and customer')
        ok(await pg.locator('a.tile', has_text='Online orders').count() == 1, 'Online orders tile with a badge')
        await pg.wait_for_timeout(500); await pg.screenshot(path='/tmp/wo_home.png')
        await pg.locator('a.neworder').click()
        ok(await has('#7 · Lakshmi Devi') and await has('Toor dal × 2 kg') and await has('₹400'), 'order page lists items and total')
        await pg.screenshot(path='/tmp/wo_list.png')
        async with ctx.expect_page() as pop:
            await pg.get_by_role('button', name='Got it · tell customer').click()
        w = await pop.value
        try: await w.wait_for_url('https://wa.me/**', timeout=8000)
        except Exception: pass
        msg = urllib.parse.unquote(w.url)
        ok('919876543210' in msg and 'we got your order #7' in msg, 'Got it opens WhatsApp with a "we got your order" message')
        await w.close()
        ok(state['calls'] and state['calls'][-1]['p_status'] == 'accepted', 'order marked as seen')
        await pg.get_by_role('tab', name='Got it').click()
        ok(await has('Make bill'), 'acknowledged orders move to "Got it" with Make bill')
        await pg.goto(BASE + '/')
        await has('Today ·'); await pg.wait_for_timeout(2500)
        await pg.screenshot(path='/tmp/wo_after.png')
        ok(await pg.locator('a.neworder').count() == 0, 'the home banner goes once someone taps Got it')
        await pg.goto(BASE + f"/bill/new?web={ORDER['id']}")
        ok(await has('Toor dal') and await has('Soap'), 'Make bill fills the bill with the order items')
        ok(await pg.locator('input[value="9876543210"]').count() >= 1 or await has('9876543210'), 'and the customer\'s mobile')
        ok(not errs, 'no page errors ' + '; '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed'); raise SystemExit(1 if failed else 0)
asyncio.run(main())
