# Website front page: demo, trade picker, calculator, FAQ, WhatsApp button, languages.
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
        await ctx.add_init_script("if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en')")
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=10000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        await pg.goto(BASE + '/')
        ok(await has('Billing that brings your customers back.'), 'front page loads')
        ok(await pg.evaluate("document.documentElement.classList.contains('brandsite')"), 'website uses the logo colours')
        ok(await pg.locator('.wademo').count() == 1 and await has('Send on WhatsApp'), 'WhatsApp bill demo shows')
        ok(await has('Data kept in India') and await has('Works offline'), 'trust strip')
        ok(await has('Paper book or TillTalk?') and await has('Udhaar forgotten'), 'before and after')
        await pg.get_by_role('tab', name='Medical').click()
        ok(await has('Batch and expiry for every medicine'), 'trade picker shows features for the shop picked')
        out = pg.locator('.calc-out b')
        before = await out.inner_text()
        await pg.get_by_label('Customers a day').fill('100')
        ok(await out.inner_text() != before and '39,000' in await out.inner_text(), 'calculator updates (100 × ₹300 × 26 × 5%)')
        await pg.get_by_text('Is my data safe?').click()
        ok(await has('kept in India, each shop'), 'FAQ opens')
        wa = pg.locator('a.wafloat')
        try: await wa.wait_for(timeout=8000)
        except Exception: pass
        print('   href:', await wa.get_attribute('href') if await wa.count() else None)
        ok(await wa.count() == 1 and '919698899996' in (await wa.get_attribute('href')), 'WhatsApp chat button uses 9698899996')
        ok(await pg.locator('.story').count() == 0, 'stories stay hidden until the admin adds real ones')
        await pg.get_by_label('Language').select_option('te')
        ok(await has('కస్టమర్లను మళ్లీ తీసుకొచ్చే బిల్లింగ్.'), 'website switches to Telugu')
        ok(await has('ఉచితంగా ప్రారంభించండి'), 'buttons in Telugu too')
        await pg.get_by_label('భాష').select_option('en'); await has('Billing that brings')
        await pg.goto(BASE + '/privacy'); ok(await pg.evaluate("document.documentElement.classList.contains('brandsite')"), 'privacy page uses the logo colours')
        await pg.goto(BASE + '/login'); await pg.wait_for_timeout(300)
        ok(not await pg.evaluate("document.documentElement.classList.contains('brandsite')"), 'app screens keep their own colours')
        ok(not errs, 'no page errors ' + '; '.join(errs[:2]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed'); raise SystemExit(1 if failed else 0)
asyncio.run(main())
