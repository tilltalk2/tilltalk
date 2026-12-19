# Simple or professional screens.
import asyncio, os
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
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        simple = lambda: pg.evaluate("document.documentElement.classList.contains('simple')")
        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click(); await has('Today')
        await pg.goto(BASE + '/settings/style')
        ok(await has('My screens') and await has('Shop default'), 'Simple or professional settings page')
        await pg.get_by_role('radio', name='Simple').first.click()
        ok(await simple(), 'picking Simple switches straight away')
        await pg.goto(BASE + '/')
        await pg.locator('.snew').wait_for(timeout=10000)
        ok(await pg.locator('.stile').count() == 6 and await pg.locator('.hero3').count() == 0, 'simple home: big New bill and 6 picture buttons, no charts')
        ok(await pg.get_by_label("Hear today's sales").count() == 1, 'speaker button for today\'s sales')
        await pg.screenshot(path='/tmp/simple_home.png')
        await pg.locator('.snew').click(); await has('Tap to add')
        ok(not await pg.get_by_role('button', name='Split').is_visible() and not await pg.get_by_label('Discount (₹)').is_visible(), 'bill screen hides split payment and discount')
        ok(await pg.get_by_role('button', name='Cash').is_visible() and await pg.get_by_role('button', name='Credit').is_visible(), 'cash, UPI and credit stay')
        await pg.screenshot(path='/tmp/simple_bill.png')
        await pg.get_by_role('button', name='▾ Discount and more').click()
        ok(await pg.get_by_label('Discount (₹)').is_visible() and await pg.get_by_role('button', name='Split').is_visible(), '"Discount and more" shows them when needed')
        # Shop default as owner, with personal back to "same as shop"
        await pg.goto(BASE + '/settings/style')
        await pg.get_by_role('radio', name='Same as shop').click()
        ok(not await simple(), 'back to the shop default (professional)')
        await pg.locator('.stylecard', has_text='Simple').click(); await has('Saved for the whole shop')
        ok(await simple(), 'owner can make Simple the default for the whole shop')
        await pg.locator('.stylecard', has_text='Professional').click(); await has('Saved for the whole shop')
        await pg.goto(BASE + '/'); await has('Today ·')
        ok(not await simple() and await pg.locator('.hero3').count() == 1, 'professional home is unchanged')
        ok(not errs, 'no page errors ' + '; '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed'); raise SystemExit(1 if failed else 0)
asyncio.run(main())
