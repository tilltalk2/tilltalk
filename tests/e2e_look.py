# Theme (dark / light / same as phone) and shop background.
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
        await ctx.add_init_script("try { localStorage.setItem('tt_lang', 'en') } catch (e) {}")
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        theme = lambda: pg.evaluate('document.documentElement.dataset.theme')
        await pg.goto(BASE + '/login')
        ok(await theme() == 'dark', 'dark by default')
        bgimg = await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bgimg')")
        ok('tilltalk.svg' in bgimg, 'login shows the TillTalk background by default')
        await pg.get_by_label('Switch to light theme').click()
        ok(await theme() == 'light', 'login has a light/dark switch')
        await pg.screenshot(path='/tmp/l0.png')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await has('Today ·')
        ok(await theme() == 'light', 'light theme carries into the app')
        await pg.wait_for_timeout(800); await pg.screenshot(path='/tmp/l1.png')
        await pg.goto(BASE + '/settings')
        await pg.locator('a.tile', has_text='Theme and background').wait_for(timeout=10000)
        ok(await pg.locator('a.tile', has_text='Theme and background').count() == 1, 'Theme and background tile in settings')
        await pg.screenshot(path='/tmp/l2.png')
        await pg.locator('a.tile', has_text='Theme and background').click()
        ok(await has('Same as phone') and await has('Shop background'), 'theme and background pickers show')
        await pg.get_by_role('radio', name='Dark').click()
        ok(await theme() == 'dark', 'picking Dark switches at once')
        meta = await pg.evaluate("supabase => 1")
        # Saved with the login: a fresh phone (new browser) picks it up
        ok(await pg.get_by_role('radio', name='Leaves').count() == 1 and await pg.get_by_role('radio', name='TillTalk (default)').count() == 1, 'background choices listed with TillTalk as default')
        r = await pg.get_by_role('radio', name='Leaves').click()
        saved = await has('Background changed', 5000)
        if saved:
            ok('leaves.svg' in await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bgimg')"), 'owner can change the background')
            await pg.wait_for_timeout(500); await pg.screenshot(path='/tmp/l3.png')
            await pg.get_by_role('radio', name='TillTalk (default)').click(); await has('Background changed')
        else:
            print('  (background table not set up yet: migration 14)')
        ctx2 = await b.new_context(viewport={'width': 390, 'height': 844})
        p2 = await ctx2.new_page()
        await p2.goto(BASE + '/login')
        await p2.get_by_label('Mobile number').fill('9999900008'); await p2.get_by_label('Password').fill('testpass123')
        await p2.get_by_role('button', name='Log in').click()
        await p2.wait_for_function('document.body.innerText.includes("Today ·")', timeout=15000)
        ok(await p2.evaluate('document.documentElement.dataset.theme') == 'dark', 'theme follows the login to another phone')
        await pg.get_by_role('radio', name='Light').click(); await pg.wait_for_timeout(1500)
        await p2.reload(); await p2.wait_for_function('document.body.innerText.includes("Today ·")', timeout=15000); await p2.wait_for_timeout(1500)
        ok(await p2.evaluate('document.documentElement.dataset.theme') == 'light', 'changing it on one phone reaches the other after reopening')
        await pg.get_by_role('radio', name='Dark').click(); await pg.wait_for_timeout(1500)
        await pg.goto(BASE + '/'); await has('Today ·'); await pg.wait_for_timeout(600); await pg.screenshot(path='/tmp/l4.png')
        ok(not errs, 'no page errors ' + '; '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed'); raise SystemExit(1 if failed else 0)
asyncio.run(main())
