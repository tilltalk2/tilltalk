# Free plan: days, bills and WhatsApp messages left, the WhatsApp limit, and low-message warnings.
# free_status, use_free_wa and store_usage are answered by stand-ins (database rules are in run.js).
import asyncio, os, json, urllib.parse
from playwright.async_api import async_playwright
BASE = os.environ.get('APP', 'http://localhost:4173')
passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json'}
async def main():
    st = {'limited': True, 'free_plan': True, 'trial': False, 'until': '2026-12-24', 'days_left': 5, 'ended': False, 'bills_used': 20, 'bills_max': 25, 'wa_used': 9, 'wa_max': 10}
    usage = None
    async def free(route):
        if route.request.method == 'OPTIONS': return await route.fulfill(status=204, headers=CORS)
        await route.fulfill(status=200, headers=CORS, body=json.dumps(st))
    async def use(route):
        if route.request.method == 'OPTIONS': return await route.fulfill(status=204, headers=CORS)
        await route.fulfill(status=200, headers=CORS, body=json.dumps(st['wa_max'] - st['wa_used']))
    async def usg(route):
        if route.request.method == 'OPTIONS': return await route.fulfill(status=204, headers=CORS)
        if usage is None: return await route.continue_()
        await route.fulfill(status=200, headers=CORS, body=json.dumps([usage]))
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script("localStorage.setItem('tt_lang', 'en')")
        await ctx.route('**/rest/v1/rpc/free_status', free)
        await ctx.route('**/rest/v1/rpc/use_free_wa', use)
        await ctx.route('**/rest/v1/rpc/store_usage', usg)
        await ctx.route('https://wa.me/**', lambda r: r.fulfill(status=200, content_type='text/html', body='wa'))
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        ok(await has('Free plan: 5 days left'), 'home shows days left on the Free plan')
        ok(await has('Bills: 5 of 25 left') and await has('WhatsApp: 1 of 10 left'), 'and bills and WhatsApp messages left')
        await pg.screenshot(path='/tmp/free_home.png')
        # WhatsApp limit: one message left, then blocked
        await pg.goto(BASE + '/bill/new'); await has('Tap to add')
        ok(await has('Bills: 5 of 25 left'), 'bill screen warns when 5 bills are left')
        await pg.get_by_label('Item name').fill('Free test'); await pg.get_by_label('Price incl. GST').fill('10')
        await pg.get_by_role('button', name='Add', exact=True).click(); await pg.get_by_role('button', name='Cash', exact=True).click()
        await pg.get_by_role('button', name='Save bill').click(); await has('Walk-in')
        await pg.get_by_role('button', name='Send bill on WhatsApp').click()
        await pg.get_by_label("Customer's WhatsApp number").fill('9876543210')
        async with ctx.expect_page() as pop:
            await pg.get_by_role('button', name='Send').click()
        w = await pop.value; await w.close()
        ok(True, 'the last free WhatsApp message goes out')
        n0 = len(ctx.pages)
        await pg.get_by_role('button', name='Send').click(); await pg.wait_for_timeout(800)
        ok(len(ctx.pages) == n0 and await has("You've used the 10 WhatsApp messages"), 'the next one is stopped with a message to choose a plan')
        # Ended
        st.update(ended=True, days_left=-1)
        await pg.goto(BASE + '/'); 
        ok(await has('Your free plan has ended') and await has('Choose a plan'), 'home says the free plan has ended')
        await pg.goto(BASE + '/bill/new')
        ok(await has('Your free plan has ended'), 'the bill screen says so too')
        # Paid plan with messages running low
        st.clear(); st.update(limited=False)
        usage = {'mkt_used': 280, 'util_used': 1520, 'bills_month': 10, 'customers': 5, 'staff': 0, 'mkt_included': 300, 'util_included': 2000, 'extra_mkt': 1.5, 'extra_util': 0.25, 'max_bills': 0, 'max_customers': 0, 'max_staff': 3, 'plan_price': 1999, 'amount_due': 1999}
        await pg.goto(BASE + '/')
        ok(await has('WhatsApp messages running low') and await has('Bill and reminder messages: 480 of 2000 left') and await has('Offer messages: 20 of 300 left'), 'owner sees messages running low')
        await pg.screenshot(path='/tmp/msg_low.png')
        usage['mkt_used'] = 300
        await pg.reload()
        ok(await has('WhatsApp messages used up') and await has('Extra ones cost ₹1.5 each'), 'and when offer messages are used up')
        ok(not errs, 'no page errors ' + '; '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed'); raise SystemExit(1 if failed else 0)
asyncio.run(main())
