# Batch 2 end to end: loyalty points, referrals, quotes, review reminders, staff report.
import asyncio, os, re, time, urllib.parse
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
OWNER = os.environ.get('OWNER', '9999900008')
T = str(int(time.time()))[-4:]
P1, P2, P3 = '99999' + T + '1', '99999' + T + '2', '99999' + T + '3'
passed = failed = 0
def ok(c, name):
    global passed, failed
    if c: passed += 1; print('  ✓', name)
    else: failed += 1; print('  ✗', name)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(proxy={'server': os.environ['HTTPS_PROXY'], 'bypass': 'localhost,127.0.0.1'})
        ctx = await b.new_context(viewport={'width': 390, 'height': 844})
        await ctx.add_init_script("try { if (!localStorage.getItem('tt_lang')) localStorage.setItem('tt_lang', 'en') } catch (e) {}")
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def has(text, t=12000):
            try: await pg.wait_for_function('x => document.body.innerText.includes(x)', arg=text, timeout=t); return True
            except Exception: return False
        async def shot(n): await pg.screenshot(path=f'/tmp/e2e/b2-{n}.png', full_page=True)
        async def wa_text():
            href = await pg.locator('a.wa').first.get_attribute('href')
            return urllib.parse.unquote(href.split('text=')[1])
        async def bill(phone, name, item, price, code=None, use_pts=False):
            await pg.goto(BASE + '/bill/new'); await has('Tap to add')
            await pg.get_by_label('Customer mobile').fill(phone)
            if name: await pg.get_by_label('Name', exact=True).fill(name)
            await pg.get_by_label('Item name').fill(item); await pg.get_by_label('Price incl. GST').fill(str(price))
            await pg.get_by_role('button', name='Add', exact=True).click()
            if code: await pg.get_by_label('Offer or referral code').fill(code)
            if use_pts:
                await pg.locator('label.sw', has_text=re.compile(r'Use \d+ points')).locator('input').check()

        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill(OWNER); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)
        ok(await has('Quotes') and await has('Staff report'), 'home shows Quotes and Staff report')

        print('Settings')
        await pg.goto(BASE + '/settings'); await has('Loyalty, referrals and reviews')
        sec = pg.locator('form', has_text='Loyalty, referrals and reviews')
        if not await sec.get_by_label('Loyalty points').is_checked(): await sec.get_by_label('Loyalty points').check()
        await sec.get_by_label('1 point for every (₹)').fill('100'); await sec.get_by_label('Each point is worth (₹)').fill('1'); await sec.get_by_label('Points needed to redeem').fill('50')
        if not await sec.get_by_label('Referral rewards').is_checked(): await sec.get_by_label('Referral rewards').check()
        await sec.get_by_label('New customer gets (₹ off first bill)').fill('100'); await sec.get_by_label('Customer who referred gets (points)').fill('200')
        await sec.get_by_label('Google review link').fill('https://g.page/r/test-review')
        ok(await has('back about 1.0%'), 'settings explain the reward rate')
        await sec.get_by_role('button', name='Save').click()
        ok(await has('Saved'), 'loyalty, referral and review settings saved')
        await pg.wait_for_timeout(1500)

        print('Earning points')
        await bill(P1, 'Loyal Lata', 'Saree', 2550)
        ok(await has('Earns 25 points'), 'bill screen shows points to be earned')
        await pg.get_by_role('button', name='Save bill').click(); await has('Bill #')
        t = await wa_text()
        ok('Points earned: 25' in t and 'Your points: 25' in t, 'WhatsApp bill shows points earned and balance')
        m = re.search(r'share your code \*([A-Z]+\d+)\*', t)
        ok(bool(m) and '₹100 off' in t, f'WhatsApp bill carries the referral code ({m.group(1) if m else "-"})')
        code = m.group(1) if m else ''

        print('Customer page')
        await pg.goto(BASE + '/customers'); await has(P1)
        await pg.locator(f'a.item:has-text("{P1}")').first.click(); await has('Loyalty points')
        await pg.get_by_label('Points to add or take away').fill('100'); await pg.get_by_label('Reason').fill('Welcome gift')
        await pg.get_by_role('button', name='Change', exact=True).click()
        ok(await has('Points updated') and await has('125'), 'owner added 100 points (25 → 125)')
        await pg.get_by_role('button', name='Points history').click()
        ok(await has('Welcome gift') and await has('+25'), 'points history listed')
        await shot('customer')

        print('Using points')
        await bill(P1, None, 'Blouse', 500, use_pts=True)
        ok(await has('₹375'), 'using 125 points takes ₹125 off (₹500 → ₹375)')
        await pg.get_by_role('button', name='Save bill').click(); await has('Bill #')
        t = await wa_text()
        ok('Points used: 125' in t and 'Your points: 3' in t, 'bill shows points used; balance 0 + 3 earned')

        print('Referral')
        await bill(P2, 'Neha Ref', 'Kurta', 1200, code=code)
        ok(await has('Referred by Loyal: ₹100 off'), 'referral code recognised on the bill screen')
        ok(await has('₹1,100'), 'new customer total after ₹100 off')
        await pg.get_by_role('button', name='Save bill').click(); await has('Bill #')
        await pg.goto(BASE + '/customers'); await has(P1)
        await pg.locator(f'a.item:has-text("{P1}")').first.click(); await has('Loyalty points')
        ok(await has('203'), 'referrer got 200 points (3 → 203)')
        await bill(P2, None, 'Dupatta', 300, code=code)
        ok(await has('first bill'), 'second use of a referral code is refused')

        print('Quotes')
        await pg.goto(BASE + '/bill/new?quote=new'); await has('New quote')
        await pg.get_by_label('Customer mobile').fill(P3); await pg.get_by_label('Name', exact=True).fill('Quote Customer')
        await pg.get_by_label('Item name').fill('Sofa set'); await pg.get_by_label('Price incl. GST').fill('30000')
        await pg.get_by_role('button', name='Add', exact=True).click()
        await pg.get_by_role('button', name='Save quote').click()
        ok(await has('Quote #') and await has('Open'), 'quote saved')
        t = await wa_text()
        ok('Quote #' in t and 'Valid until' in t and '₹30,000' in t, 'quote can be sent on WhatsApp')
        await shot('quote')
        await pg.get_by_role('link', name='Customer is buying: make the bill').click()
        ok(await has('Bill quote #') and await has('Sofa set'), 'bill screen loads the quote')
        await pg.get_by_role('button', name='Save bill').click(); await has('Bill #')
        await pg.goto(BASE + '/quotes'); await has('New quote')
        await pg.get_by_role('button', name='Billed or cancelled').click()
        ok(await has('Quote Customer') and await has('Billed'), 'quote marked as billed')

        print('Review reminders')
        await pg.goto(BASE + '/reminders'); await has('Ask for a Google review')
        form = pg.locator('form', has_text='Ask for a Google review')
        await form.get_by_label('Days').fill('0')
        await form.get_by_role('button', name='Save').click(); await has('Rule saved')
        await pg.wait_for_timeout(1000)
        if not await form.get_by_label('Ask for a Google review').is_checked():
            await form.get_by_label('Ask for a Google review').check(); await has('Rule saved')
        await pg.reload(); await has('Automatic rules')
        hrefs = [await a.get_attribute('href') for a in await pg.locator('a.wa').all()]
        ok(any('g.page' in urllib.parse.unquote(h or '') for h in hrefs), 'review requests appear in today\'s reminders with the link')
        await shot('reminders')

        print('Staff report')
        await pg.goto(BASE + '/staff-report'); await has('Commission to pay')
        await pg.get_by_role('button', name='Today').click(); await pg.wait_for_timeout(1500)
        t = await pg.locator('main').inner_text()
        ok('Test Owner' in t and 'Average bill' in t, 'staff report lists the owner\'s sales today')
        await shot('staff')
        ok(not errs, 'no errors in the browser ' + ' | '.join(errs[:3]))
        await b.close()
    print(f'\n{passed} passed, {failed} failed')

asyncio.run(main())
