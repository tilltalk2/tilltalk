# Admin console tiles and sections. Pretends to be admin by answering is_admin = true
# (the database still applies its own rules, so only the test store's data shows).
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
        await ctx.route('**/rest/v1/rpc/is_admin*', lambda r: r.fulfill(status=200, content_type='application/json', body='true'))
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await has('Today ·')
        await pg.goto(BASE + '/admin')
        ok(await has('admin') and await has('Due this month'), 'admin opens on the summary')
        for t in ['New shops', 'Payments', 'Stores', 'Plan requests', 'Add-on prices', 'Plans', 'Website', 'Setup sheet']:
            ok(await pg.locator('a.tile', has_text=t).count() >= 1, f'tile: {t}')
        ok(await pg.locator('table').count() == 0, 'no long store table on the front')
        await pg.screenshot(path='/tmp/a1.png', full_page=True)
        await pg.locator('a.tile', has_text='Stores').first.click()
        ok(await has('Reset owner password') and await pg.locator('table').count() == 1, 'Stores section lists shops')
        await pg.screenshot(path='/tmp/a2.png')
        await pg.get_by_label('Back to admin').click()
        ok(await has('Due this month'), 'back arrow returns to the tiles')
        await pg.goto(BASE + '/admin/addons'); ok(await pg.get_by_label('Price of', exact=False).first.is_visible(timeout=10000) if await pg.wait_for_selector('[aria-label^="Price of"]', timeout=10000) else False, 'Add-on prices section')
        await pg.goto(BASE + '/admin/plans'); ok(await has('Starter'), 'Plans section')
        await pg.goto(BASE + '/admin/payments'); ok(await has('UPI'), 'Payments section')
        await pg.goto(BASE + '/admin/approvals'); ok(await has('No shops waiting') or await has('Approve: free trial'), 'New shops section')
        await pg.goto(BASE + '/admin/requests'); ok(await has('No plan change requests') or await has('Approve'), 'Plan requests section')
        await pg.goto(BASE + '/admin/website'); ok(await has('WhatsApp chat button') and await has('Shop owner stories'), 'Website section')
        ok(not errs, 'no page errors ' + '; '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed'); raise SystemExit(1 if failed else 0)
asyncio.run(main())
