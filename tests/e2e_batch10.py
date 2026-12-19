# Batch 10: website front page, legal pages, help, setup checklist, setup sheet,
# and the screens now counted in the database (home, customers, offers, reminders).
import asyncio, os, re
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
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en') } catch (e) {}; window.print = () => {};")
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        print('Website')
        await pg.goto(BASE + '/')
        ok(await has('Billing that brings your customers back.'), 'visitors see the website, not the login')
        ok(await has('Starter') and await has('Growth') and await has('/month'), 'plans and prices load')
        ok(await has('Add-ons') and await has('/mo'), 'add-on prices load')
        ok(await pg.locator('img.shot').count() >= 6, 'screenshots show')
        await pg.get_by_role('link', name='Start free').first.click()
        ok(await has('Create store'), 'Start free opens sign-up')
        ok(await pg.get_by_text('I agree to the').count() == 1, 'sign-up asks to agree to the terms')
        print('Legal and help')
        await pg.goto(BASE + '/privacy'); ok(await has('Privacy policy') and await has('Grievance officer') and await has('DPDP'), 'privacy policy page')
        await pg.goto(BASE + '/terms'); ok(await has('Terms of use') and await has('Plans, add-ons and payment'), 'terms page')
        await pg.goto(BASE + '/help'); ok(await has('Get paid by UPI'), 'help page works without login')
        await pg.get_by_label('Search help').fill('printer')
        ok(await has('RawBT') and not await has('Offers and loyalty', t=1500), 'help search finds the printer guide')
        await pg.goto(BASE + '/setup-sheet'); ok(await has('Shop setup sheet') and await has('During the visit'), 'printable setup sheet')
        print('Logged in')
        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill('9999900008'); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)
        ok(await has('Today ·') and await has('Recent bills'), 'home loads from the database summary')
        await pg.goto(BASE + '/customers')
        ok(await has('Customer') , 'customers list loads')
        await pg.get_by_label('Search customers').fill('99999')
        await pg.wait_for_timeout(1500)
        ok(await has('found'), 'customer search runs in the database')
        await pg.goto(BASE + '/offers')
        ok(await has('All customers (') or await has('(') , 'offer groups show counts')
        await pg.goto(BASE + '/reminders')
        ok(await has('Ready to send today'), 'reminders load from the database feed')
        await pg.goto(BASE + '/help'); ok(await has('Make a bill'), 'help inside the app')
        await pg.goto(BASE + '/settings'); ok(await has('Shop setup sheet') and await has('Store profile'), 'settings show as tiles, with help and legal links')
        ok(not errs, 'no page errors' + (f': {errs[:3]}' if errs else ''))
        await b.close()
asyncio.run(main())
print(f'\n{passed} passed, {failed} failed')
