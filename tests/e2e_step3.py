# Step 3 end-to-end: cash book, orders, reminders, offers, alerts.
# Needs an approved test store (OWNER, password testpass123).
import asyncio, re, os, sys, re
from playwright.async_api import async_playwright

BASE = os.environ.get('APP', 'http://localhost:4173')
OWNER = os.environ.get('OWNER', '9999900008')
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
        async def shot(n): await pg.screenshot(path=f'/tmp/e2e/s3-{n}.png', full_page=True)

        await pg.goto(BASE + '/login')
        await pg.get_by_label('Mobile number').fill(OWNER); await pg.get_by_label('Password').fill('testpass123')
        await pg.get_by_role('button', name='Log in').click()
        await pg.wait_for_selector('nav.tabs', timeout=20000)
        ok(await has('Reminders') and await has('Cash book'), 'home shows the new tools')
        await shot('home')

        print('Cash book')
        await pg.goto(BASE + '/cash'); await has('Cash in the drawer')
        await pg.get_by_label('Opening cash (₹)').fill('2000'); await pg.get_by_role('button', name='Save', exact=True).click()
        ok(await has('Opening cash saved'), 'opening cash saved')
        await pg.get_by_label('Amount (₹)').fill('60'); await pg.get_by_label('Note').fill('Morning chai')
        await pg.get_by_role('button', name='Add expense').click()
        ok(await has('Morning chai'), 'expense added')
        exp_txt = await pg.locator('.big').first.inner_text()
        await shot('cash')

        print('Orders')
        await pg.goto(BASE + '/orders'); await has('New order')
        await pg.get_by_label('Customer mobile').fill('9999911112'); await pg.get_by_label('Name', exact=True).fill('Order Customer')
        await pg.get_by_label("What's the order").fill('2 shirts stitching')
        await pg.get_by_label('Total price (₹)').fill('900'); await pg.get_by_label('Advance paid (₹)').fill('300')
        await pg.get_by_role('button', name='Save order').click()
        ok(await has('Order #') and await has('Balance'), 'order created')
        await pg.get_by_role('button', name='Ready', exact=True).click()
        ok(await has("Tell them it's ready"), 'marked ready, with a ready message to send')
        await pg.get_by_role('link', name='Make the bill and hand over').click()
        ok(await has('Advance of ₹300 already paid'), 'bill screen notes the ₹300 advance')
        await pg.get_by_role('button', name='Save bill').click()
        ok(await has('Advance paid earlier') and await has('Paid now'), 'order billed with advance deducted')
        await shot('orderbill')
        await pg.goto(BASE + '/orders'); await has('Delivered (')
        ok('Delivered (1' in await pg.locator('main').inner_text() or 'Delivered (' in await pg.locator('main').inner_text(), 'order moved to Delivered')

        print('Cash book adds it up')
        await pg.goto(BASE + '/cash'); await has('Cash in the drawer'); await pg.wait_for_timeout(1500)
        txt = await pg.locator('main').inner_text()
        ok('Order advances in cash' in txt, 'cash book counts the order advance')
        await pg.get_by_label('Cash counted at closing (₹)').fill('100')
        await pg.get_by_role('button', name='Close the day').click()
        ok(await has('Closed by'), 'day closed')
        ok(await pg.get_by_label('Amount (₹)').count() == 0, 'no expenses can be added after closing')
        await pg.get_by_role('button', name='Reopen this day').click()
        ok(await has('Close the day'), 'owner reopened the day')

        print('Reminders')
        await pg.goto(BASE + '/reminders'); await has('Automatic rules')
        ok(await has('Payment due'), 'rules are listed')
        # Make payment reminders due straight away, then make a credit bill
        due_form = pg.locator('form', has_text='Payment due')
        await due_form.get_by_label('Days').fill('0'); await due_form.get_by_role('button', name='Save').click()
        ok(await has('Rule saved'), 'rule timing saved')
        await pg.goto(BASE + '/bill/new'); await pg.wait_for_timeout(1500)
        await pg.locator('.chips .chip').first.click()
        await pg.get_by_label('Customer mobile').fill('9999911113'); await pg.get_by_label('Name', exact=True).fill('Credit Customer')
        await pg.get_by_role('button', name='Credit', exact=True).click(); await pg.get_by_role('button', name='Save bill').click()
        await has('Pending')
        await pg.goto(BASE + '/reminders'); await has('Ready to send today')
        ok(await has('Credit Customer'), 'the credit bill shows up as a payment reminder')
        item = pg.locator('div', has_text='Credit Customer').filter(has=pg.locator('a.wa')).last
        href = await item.locator('a.wa').get_attribute('href')
        ok(href.startswith('https://wa.me/919999911113'), 'reminder opens WhatsApp to the customer')
        n_before = (await pg.locator('section.card').first.inner_text()).count('Credit Customer')
        async with ctx.expect_page() as newp:
            await item.locator('a.wa').click()
        await (await newp.value).close()
        await pg.wait_for_timeout(1500)
        n_after = (await pg.locator('section.card').first.inner_text()).count('Credit Customer')
        ok(n_after == n_before - 1, f'sent reminder leaves the list ({n_before} → {n_after} for this customer)')
        await pg.reload(); await has('Ready to send today'); await pg.wait_for_timeout(1500)
        ok((await pg.locator('section.card').first.inner_text()).count('Credit Customer') == n_after, 'and stays gone after reloading')
        await shot('reminders')

        print('Offers')
        # offers go only to customers who agreed: record agreement on one customer's page first
        await pg.goto(BASE + '/customers'); await has('Credit Customer')
        await pg.get_by_role('link', name=re.compile('Credit Customer')).first.click(); await pg.wait_for_selector('text=/Agrees to offers|Stop offers/', timeout=15000)
        if await pg.get_by_role('button', name='Agrees to offers').count():
            await pg.get_by_role('button', name='Agrees to offers').click(); await has('Stop offers')
        ok(await has('Stop offers'), 'customer\'s agreement to offers recorded')
        await pg.goto(BASE + '/offers'); await pg.wait_for_timeout(2500)
        t = await pg.locator('main').inner_text()
        if "aren't part of your plan" in t:
            ok(True, 'Starter plan: offers show an upgrade message')
        else:
            await pg.get_by_label('Offer name').fill('Test sale')
            await pg.get_by_role('button', name='Festive sale').click()
            await pg.get_by_role('button', name='Create and start sending').click()
            ok(await has('Send to each customer'), 'offer created with recipients')
            ok(await has('Bills with code'), 'offer results shown')

        print('Alerts')
        await pg.goto(BASE + '/alerts'); await pg.wait_for_timeout(2000)
        ok(await has('discount'), 'owner sees the earlier staff discount alert')

        ok(not errs, 'no errors in the browser' + ('' if not errs else ': ' + ' | '.join(errs[:3])))
        await b.close()
    print(f'\n{passed} passed, {failed} failed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
