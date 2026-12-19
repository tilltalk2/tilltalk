# A walk-in bill (no customer mobile) can still be sent on WhatsApp by typing a number.
import asyncio, os, urllib.parse
from playwright.async_api import async_playwright
BASE = os.environ.get('APP', 'http://localhost:4173')
passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script("localStorage.setItem('tt_lang', 'en')")
        await ctx.route('https://wa.me/**', lambda r: r.fulfill(status=200, content_type='text/html', body='wa'))
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click(); await has('Today ·')
        await pg.goto(BASE + '/bill/new'); await has('Tap to add')
        await pg.get_by_label('Item name').fill('Walk-in test item'); await pg.get_by_label('Price incl. GST').fill('120')
        await pg.get_by_role('button', name='Add', exact=True).click()
        await pg.get_by_role('button', name='Cash', exact=True).click()
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('Walk-in'), 'walk-in bill saved')
        btn = pg.get_by_role('button', name='Send bill on WhatsApp')
        await btn.wait_for(timeout=10000)
        ok(await btn.count() == 1, 'walk-in bill shows "Send bill on WhatsApp"')
        await btn.click()
        await pg.get_by_label("Customer's WhatsApp number").fill('98765 43210')
        async with ctx.expect_page() as pop:
            await pg.get_by_role('button', name='Send').click()
        w = await pop.value
        try: await w.wait_for_url('https://wa.me/**', timeout=8000)
        except Exception: pass
        u = urllib.parse.unquote(w.url)
        ok('919876543210' in u and 'Walk-in test item' in u, 'WhatsApp opens to that number with the bill')
        await pg.screenshot(path='/tmp/walkin.png')
        ok(not errs, 'no page errors ' + '; '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed'); raise SystemExit(1 if failed else 0)
asyncio.run(main())
