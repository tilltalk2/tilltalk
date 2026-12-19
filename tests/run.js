// Runs the TillTalk migration on a real Postgres (PGlite) with a stand-in
// for Supabase's auth layer, then checks the security rules and functions.
// Usage: node tests/run.js
const { PGlite } = require('@electric-sql/pglite');
const fs = require('fs');
const path = require('path');

const U = {
  ravi:   '11111111-1111-1111-1111-111111111111', // owner, store A
  anita:  '22222222-2222-2222-2222-222222222222', // owner, store B
  suresh: '33333333-3333-3333-3333-333333333333', // cashier, store A
  meena:  '44444444-4444-4444-4444-444444444444', // manager, store A
  admin:  '55555555-5555-5555-5555-555555555555', // TillTalk admin
};

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name); } };

(async () => {
  const db = new PGlite();
  // --- stand-in for Supabase ---
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
  `);
  for (const id of Object.values(U)) await db.query('insert into auth.users(id) values ($1)', [id]);

  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261217000001_core.sql'), 'utf8');
  await db.exec(sql);
  for (const f of fs.readdirSync(path.join(__dirname, '../supabase/migrations')).sort().slice(1))
    await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations', f), 'utf8'));
  console.log('Migrations applied.\n');

  // Run a query as a signed-in person (or as the server when who = null).
  async function as(who, q, params = []) {
    if (who) await db.exec(`set request.jwt.claim.sub = '${U[who]}'; set role authenticated;`);
    try { return (await db.query(q, params)).rows; }
    finally { await db.exec(`reset role; reset request.jwt.claim.sub;`); }
  }
  async function fails(who, q, params = [], match) {
    try { await as(who, q, params); return false; }
    catch (e) { return match ? new RegExp(match, 'i').test(e.message) : true; }
  }

  await db.query('insert into platform_admins values ($1)', [U.admin]);

  console.log('Stores and staff');
  const A = (await as('ravi', `select public.create_store('Sharma General Store','Ravi Sharma','Grocery','Pune','98765 43210','', '', 'sharma@okaxis','growth','[{"name":"Rice 5 kg","price":350,"gst_rate":5},{"name":"Soap","price":45,"gst_rate":5}]') id`))[0].id;
  const B = (await as('anita', `select public.create_store('Anita Tailors','Anita Rao','Tailor','Mumbai','+91 9123456780') id`))[0].id;
  ok(!!A && !!B, 'two owners can each create a store');
  console.log('\nApproval');
  ok((await as('ravi', 'select status from public.my_stores()'))[0].status === 'pending', 'a new store waits for approval');
  ok((await as('ravi', 'select * from stores')).length === 0, 'a waiting store\'s owner can\'t read store data yet');
  ok(await fails('ravi', `select * from public.create_bill($1,'[{"name":"x","price":10,"qty":1,"gst_rate":5}]')`, [A]), 'a waiting store can\'t make bills');
  ok(await fails('ravi', `insert into customers(store_id,name,phone) values ($1,'X','9000000009')`, [A]), 'a waiting store can\'t add customers');
  ok(await fails('ravi', `select public.admin_set_plan($1,null,'active')`, [A]), 'an owner can\'t approve their own store');
  await as('admin', `select public.admin_set_plan($1,null,'trial')`, [A]);
  await as('admin', `select public.admin_set_plan($1,null,'trial')`, [B]);
  ok((await as('ravi', 'select count(*)::int n from products'))[0].n === 2, 'after approval the store has its starter products');
  ok((await as('ravi', 'select * from stores')).length === 1, 'after approval the owner can use the store');
  ok((await as('ravi', 'select phone from stores'))[0].phone === '9876543210', 'mobile number is cleaned to 10 digits');
  ok((await as('anita', 'select packs from stores'))[0].packs.join() === 'jobs,measure', 'tailor store gets order + measurement packs');
  ok((await as('ravi', 'select count(*)::int n from reminder_rules'))[0].n === 7, 'new store gets 7 reminder rules');
  ok(await fails('ravi', `select public.create_store('X','X','Grocery','','9876543210')`), 'the same mobile cannot open two stores');
  // server adds staff (what the staff edge function will do)
  await as(null, `insert into members(store_id,user_id,role,name,phone) values ($1,$2,'cashier','Suresh','9111111111'),($1,$3,'manager','Meena','9222222222')`, [A, U.suresh, U.meena]);

  console.log('\nStores cannot see each other');
  ok((await as('anita', 'select id from stores')).length === 1, 'Anita sees only her own store');
  ok(await fails('anita', `insert into customers(store_id,name,phone) values ($1,'Spy','9000000000')`, [A]), 'Anita cannot add customers to Ravi\'s store');
  ok(await fails('anita', `select * from public.create_bill($1,'[{"name":"x","price":1,"qty":1,"gst_rate":5}]')`, [A]), 'Anita cannot make bills in Ravi\'s store');
  ok(await fails('anita', `select * from public.store_usage($1)`, [A]), 'Anita cannot read Ravi\'s usage');
  ok((await as('anita', 'select * from members')).every(m => m.store_id === B), 'Anita cannot see Ravi\'s staff');

  console.log('\nBills');
  const items = JSON.stringify([{ name: 'Rice 5 kg', price: 350, qty: 2, gst_rate: 5, cost: 290 }, { name: 'Soap', price: 45, qty: 1, gst_rate: 18 }]);
  const b1 = (await as('suresh', `select * from public.create_bill($1,$2,112,'Cash','9000010101','Priya Nair')`, [A, items]))[0];
  ok(b1.bill_no === 1, 'cashier makes bill #1');
  const bill = (await as('ravi', 'select * from bills where id=$1', [b1.bill_id]))[0];
  ok(+bill.subtotal === 745 && +bill.total === 633, 'server works out subtotal ₹745 and total ₹633');
  const expGst = (633 / 745) * (700 * 5 / 105 + 45 * 18 / 118);
  ok(Math.abs(+bill.gst_total - expGst) < 0.01, `GST worked out server-side (₹${bill.gst_total})`);
  ok(bill.created_by_name === 'Suresh (Cashier)', 'bill records who made it');
  ok((await as('ravi', 'select count(*)::int n from customers'))[0].n === 1, 'new customer saved from the bill');
  ok((await as('ravi', 'select text from alerts'))[0]?.text.includes('discount (15%)'), 'owner alerted about cashier\'s 15% discount');
  ok((await as('suresh', 'select * from alerts')).length === 0, 'cashier cannot read the owner\'s alerts');
  ok((await as('meena', 'select * from alerts')).length === 0, 'manager cannot read the owner\'s alerts');
  ok(await fails('suresh', `select * from public.create_bill($1,'[{"name":"x","price":100,"qty":1,"gst_rate":12}]')`, [A], 'GST rate'), 'old 12% GST rate is refused');
  ok(await fails('suresh', `select * from public.create_bill($1,'[{"name":"x","price":100,"qty":1,"gst_rate":5}]',0,'Credit')`, [A], 'Credit'), 'credit bill needs a mobile number');
  await as('suresh', `update bills set total = 1 where id=$1`, [b1.bill_id]);
  ok(+(await as('ravi', 'select total from bills where id=$1', [b1.bill_id]))[0].total === 633, 'cashier cannot change a bill total directly');
  ok(await fails('suresh', 'select public.cancel_bill($1)', [b1.bill_id], 'owner or a manager'), 'cashier cannot cancel a bill');
  ok(await fails('suresh', `select public.edit_bill($1,$2,0,'Cash')`, [b1.bill_id, items]), 'cashier cannot edit a bill');
  await as('meena', `select public.edit_bill($1,$2,0,'UPI')`, [b1.bill_id, items]);
  ok(+(await as('ravi', 'select total from bills where id=$1', [b1.bill_id]))[0].total === 745, 'manager can edit a bill');
  await as('meena', 'select public.cancel_bill($1)', [b1.bill_id]);
  const alerts = (await as('ravi', 'select text from alerts order by created_at')).map(a => a.text).join(' | ');
  ok(/edited bill #1/.test(alerts) && /cancelled bill #1/.test(alerts), 'owner alerted about the edit and the cancel');
  const b2 = (await as('ravi', `select * from public.create_bill($1,$2,500,'Cash')`, [A, items]))[0];
  ok((await as('ravi', 'select count(*)::int n from alerts'))[0].n === 3, 'owner\'s own discounts don\'t create alerts');

  console.log('\nOffers');
  ok(await fails('suresh', `insert into campaigns(store_id,name,audience,code,message,created_by) values ($1,'Sale','all','FEST10','Hi',$2)`, [A, U.suresh]), 'cashier cannot create offers');
  await as('meena', `insert into campaigns(store_id,name,audience,code,message,created_by) values ($1,'Festive sale','all','FEST10','Hi {name}',$2)`, [A, U.meena]);
  const b3 = (await as('suresh', `select * from public.create_bill($1,$2,0,'UPI','9000010101',null,'fest10')`, [A, items]))[0];
  ok(!!(await as('ravi', 'select offer_id from bills where id=$1', [b3.bill_id]))[0].offer_id, 'offer code typed in lowercase still links the bill to the offer');

  console.log('\nOrders, quotes and the cash book');
  const cust = (await as('ravi', `select id from customers limit 1`))[0].id;
  const job = (await as('suresh', `insert into jobs(store_id,customer_id,title,due_on,total,advance,created_by) values ($1,$2,'2 shirts',current_date+3,900,300,$3) returning id, job_no`, [A, cust, U.suresh]))[0];
  ok(job.job_no === 1, 'order gets number #1');
  ok(await fails('anita', `insert into jobs(store_id,customer_id,title,due_on,created_by) values ($1,$2,'x',current_date,$3)`, [B, cust, U.anita], 'Customer not found'), 'an order cannot point at another store\'s customer');
  const b4 = (await as('suresh', `select * from public.create_bill($1,'[{"name":"Order 1","price":900,"qty":1,"gst_rate":5}]',0,'Cash',null,null,null,$2)`, [A, job.id]))[0];
  const j2 = (await as('ravi', 'select status,bill_id from jobs where id=$1', [job.id]))[0];
  ok(j2.status === 'Delivered' && j2.bill_id === b4.bill_id, 'billing an order marks it delivered');
  ok(+(await as('ravi', 'select advance from bills where id=$1', [b4.bill_id]))[0].advance === 300, 'bill remembers the ₹300 advance');
  ok(await fails('suresh', `update jobs set total=1 where id=$1`, [job.id], 'already billed'), 'a billed order cannot be changed');
  const q = (await as('suresh', `select * from public.create_quote($1,'[{"name":"Paint 1 L","price":380,"qty":3,"gst_rate":18}]',0,'9000010101')`, [A]))[0];
  ok(q.quote_no === 1, 'quote gets number #1');
  ok(await fails('suresh', `update quotes set total=1 where id=$1`, [q.quote_id]), 'quote total cannot be changed');
  await as('suresh', `select * from public.create_bill($1,'[{"name":"Paint 1 L","price":380,"qty":3,"gst_rate":18}]',0,'Card',null,null,null,null,$2)`, [A, q.quote_id]);
  ok((await as('ravi', 'select status from quotes where id=$1', [q.quote_id]))[0].status === 'Billed', 'turning a quote into a bill marks it billed');

  const today = (await as('ravi', 'select public.store_today($1) d', [A]))[0].d;
  await as('suresh', 'select public.set_opening_cash($1,$2,5000)', [A, today]);
  await as('suresh', `insert into expenses(store_id,spent_on,amount,category,created_by) values ($1,$2,60,'Tea and snacks',$3)`, [A, today, U.suresh]);
  const cs = (await as('suresh', 'select * from public.cash_summary($1,$2)', [A, today]))[0];
  // cash bills today: b2 (745-500=245) + order bill (900-300 advance = 600); advance 300 in cash; tea 60
  ok(+cs.expected === 5000 + 245 + 600 + 300 - 60, `drawer should hold ₹${cs.expected} (opening + cash sales + advance − tea)`);
  ok(+cs.cost_of_goods === 290 * 2 * 2 && +cs.items_without_cost > 0, 'profit uses cost prices (2 bills of rice) and flags items without one');
  await as('suresh', 'select public.close_day($1,$2,$3)', [A, today, +cs.expected - 200]);
  ok((await as('ravi', `select count(*)::int n from alerts where text like '%cash short by ₹200.00%'`))[0].n === 1, 'owner alerted that cash was ₹200 short');
  ok(await fails('suresh', `insert into expenses(store_id,spent_on,amount,category,created_by) values ($1,$2,10,'Other',$3)`, [A, today, U.suresh]), 'no expenses can be added after the day is closed');
  ok(await fails('suresh', 'select public.reopen_day($1,$2)', [A, today]), 'cashier cannot reopen a closed day');
  await as('meena', 'select public.reopen_day($1,$2)', [A, today]);
  ok((await as('ravi', 'select closed_at from cash_days where store_id=$1 and day=$2', [A, today]))[0].closed_at === null, 'manager can reopen the day');

  console.log('\nCustomers');
  ok(await fails('suresh', 'select public.delete_customer($1)', [cust]), 'cashier cannot delete a customer');
  await as('meena', 'select public.delete_customer($1)', [cust]);
  ok((await as('ravi', 'select count(*)::int n from bills where customer_id is not null'))[0].n === 0, 'deleting a customer keeps bills but removes the link');
  ok((await as('ravi', `select count(*)::int n from alerts where text like '%deleted customer Priya Nair%'`))[0].n === 1, 'owner alerted about the deletion');

  console.log('\nCustomer totals');
  await as('suresh', `select * from public.create_bill($1,'[{"name":"Tea","price":140,"qty":1,"gst_rate":5}]',0,'Credit','9000020202','Kiran')`, [A]);
  const cs1 = await as('ravi', 'select * from customer_stats');
  ok(cs1.find(r => +r.credit_due === 140 && r.visits === 1), 'Kiran shows 1 visit and ₹140 credit due');
  ok(cs1.length >= 1 && cs1.every(r => r.store_id === A), 'Ravi sees totals for his own customers only');
  ok((await as('anita', 'select * from customer_stats')).every(r => r.store_id === B), 'Anita cannot see Ravi\'s customer totals');

  console.log('\nPlans and limits');
  ok(await fails('ravi', `update stores set plan_id='pro' where id=$1`, [A], 'Only TillTalk'), 'owner cannot change their own plan');
  await as('ravi', `update stores set name='Sharma Stores' where id=$1`, [A]);
  ok((await as('ravi', 'select name from stores'))[0].name === 'Sharma Stores', 'owner can rename the store');
  await as('suresh', `update stores set name='Hacked' where id=$1`, [A]);
  ok((await as('ravi', 'select name from stores'))[0].name === 'Sharma Stores', 'cashier cannot change store settings');
  await as('ravi', `select public.request_plan($1,'pro')`, [A]);
  ok((await as('ravi', 'select requested_plan_id r from stores'))[0].r === 'pro', 'owner can request the Pro plan');
  ok(await fails('ravi', `select public.admin_set_plan($1,'pro')`, [A]), 'owner cannot approve their own request');
  await as('admin', `update stores set requested_plan_id = null where id=$1`, [A]);
  ok((await as('ravi', 'select requested_plan_id r from stores'))[0].r === null, 'admin can decline a plan request');
  await as('ravi', `select public.request_plan($1,'pro')`, [A]);
  await as('admin', `update plans set price = 899 where id='starter'`);
  ok(+(await as('ravi', `select price from plans where id='starter'`))[0].price === 899, 'admin can change a plan price');
  await as('ravi', `update plans set price = 1 where id='starter'`);
  ok(+(await as('ravi', `select price from plans where id='starter'`))[0].price === 899, 'store owner cannot change plan prices');
  await as('admin', `select public.admin_set_plan($1,'pro','active')`, [A]);
  ok((await as('ravi', 'select plan_id, status from stores'))[0].plan_id === 'pro', 'admin approves: store is on Pro');
  await as('admin', `update plans set max_customers = 2 where id='free'`);
  await as('admin', `select public.admin_set_plan($1,'free')`, [B]);
  await as('anita', `insert into customers(store_id,name,phone) values ($1,'A','9000000001'),($1,'B','9000000002')`, [B]);
  ok(await fails('anita', `insert into customers(store_id,name,phone) values ($1,'C','9000000003')`, [B], 'Customer limit'), 'Free plan stops the 3rd customer when the limit is 2');
  await as('anita', `insert into customers(store_id,name,phone) values ($1,'A renamed','9000000001') on conflict (store_id,phone) do update set name=excluded.name`, [B]);
  ok((await as('anita', `select name from customers where phone='9000000001'`))[0].name === 'A renamed', 're-importing an existing customer still works at the limit');
  // messages and usage
  ok(await fails('suresh', `insert into messages(store_id,kind,category,channel,created_by) values ($1,'bill','util','api',$2)`, [A, U.suresh]), 'phones cannot fake automatic (paid) messages');
  await as('suresh', `insert into messages(store_id,kind,category,channel,created_by) values ($1,'bill','util','manual',$2)`, [A, U.suresh]);
  await as(null, `insert into messages(store_id,kind,category,channel,status) select $1,'camp','mkt','api','sent' from generate_series(1,3)`, [A]);
  const u = (await as('ravi', 'select * from public.store_usage($1)', [A]))[0];
  ok(u.mkt_used === 3 && u.util_used === 0, 'usage counts only automatic messages (3 offer, 0 bill)');
  await as('admin', `update plans set util_msgs = 0, extra_util = 0 where id='free'`);
  ok((await as('anita', `select public.can_send($1,'util') c`, [B]))[0].c === false, 'sending stops when a Free store runs out of messages');

  console.log('\nStaff and suspension');
  ok(await fails('ravi', `update members set role='manager' where user_id=$1`, [U.ravi], 'owner login'), 'owner row cannot be changed');
  await as('suresh', `update members set role='manager' where user_id=$1`, [U.suresh]);
  ok((await as('ravi', 'select role from members where user_id=$1', [U.suresh]))[0].role === 'cashier', 'cashier cannot promote themselves');
  await as('ravi', `update members set active=false where user_id=$1`, [U.suresh]);
  ok((await as('suresh', 'select * from stores')).length === 0, 'blocked staff lose access at once');
  await as('admin', `select public.admin_set_plan($1,null,'suspended')`, [B]);
  ok((await as('anita', 'select * from customers')).length === 0, 'suspended store\'s owner is locked out');
  ok((await as('admin', 'select * from stores')).length === 2, 'admin still sees every store');

  console.log('\nStock, purchases and GST');
  await as('ravi', `update members set active=true where user_id=$1`, [U.suresh]);
  const P = (await as('meena', `insert into products(store_id,name,price,gst_rate,hsn,barcode,stock,low_at) values ($1,'Tea 250g',120,5,'0902','8901234567890',10,3) returning id`, [A]))[0].id;
  const P2 = (await as('meena', `insert into products(store_id,name,price,gst_rate,hsn) values ($1,'Shampoo',236,18,'3305') returning id`, [A]))[0].id;
  ok((await as('ravi', `select qty,kind from stock_moves where product_id=$1`, [P]))[0]?.kind === 'count', 'opening stock is logged');
  const stockOf = async (id) => +(await as('ravi', 'select stock from products where id=$1', [id]))[0].stock;
  const sb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9811111111','Kiran')`, [A, JSON.stringify([
    { name: 'Tea 250g', price: 120, qty: 4, gst_rate: 5, product_id: P }, { name: 'Shampoo', price: 236, qty: 1, gst_rate: 18, product_id: P2 }])]))[0];
  ok(await stockOf(P) === 6, 'a sale takes stock out (10 → 6)');
  ok((await as('ravi', `select hsn from bill_items where bill_id=$1 and product_id=$2`, [sb.bill_id, P]))[0].hsn === '0902', 'bill line picks up the HSN code');
  ok((await as('ravi', `select stock from products where id=$1`, [P2]))[0].stock === null, 'untracked products stay untracked');
  await as('meena', `select public.edit_bill($1,$2::jsonb,0,'Cash')`, [sb.bill_id, JSON.stringify([{ name: 'Tea 250g', price: 120, qty: 8, gst_rate: 5, product_id: P }])]);
  ok(await stockOf(P) === 2, 'editing a bill adjusts stock (6 → 2)');
  ok((await as('ravi', `select count(*)::int n from alerts where store_id=$1 and text like 'Low stock: Tea%'`, [A]))[0].n === 1, 'owner is warned once when stock runs low');
  await as('meena', `select public.cancel_bill($1)`, [sb.bill_id]);
  ok(await stockOf(P) === 10, 'cancelling a bill puts the stock back');
  // another store's product id is ignored
  const PB = (await as(null, `insert into products(store_id,name,price,gst_rate,stock) values ($1,'B item',10,5,5) returning id`, [B]))[0].id;
  await as('suresh', `select * from public.create_bill($1,$2::jsonb)`, [A, JSON.stringify([{ name: 'Sneaky', price: 10, qty: 2, gst_rate: 5, product_id: PB }])]);
  ok(+(await as(null, 'select stock from products where id=$1', [PB]))[0].stock === 5, 'a bill can\'t touch another store\'s stock');
  // purchases
  ok(await fails('suresh', `select public.create_purchase($1,'[{"name":"Tea 250g","qty":5,"cost":80,"gst_rate":5}]'::jsonb)`, [A]), 'cashiers can\'t record purchases');
  const pu = (await as('meena', `select public.create_purchase($1,$2::jsonb,null,'Krishna Traders','98200 11111','INV-77',null,false) id`, [A,
    JSON.stringify([{ product_id: P, name: 'Tea 250g', qty: 24, cost: 84, gst_rate: 5 }])]))[0].id;
  ok(await stockOf(P) === 34, 'a purchase adds stock (10 → 34)');
  const pr = (await as('ravi', 'select * from purchases where id=$1', [pu]))[0];
  ok(+pr.total === 2016 && +pr.gst_total === 96 && pr.paid_at === null, 'purchase totals and GST worked out (₹2,016, GST ₹96, unpaid)');
  ok(+(await as('ravi', 'select cost from products where id=$1', [P]))[0].cost === 84, 'cost price updated from the purchase');
  ok((await as('ravi', `select count(*)::int n from suppliers where store_id=$1 and name='Krishna Traders'`, [A]))[0].n === 1, 'new supplier saved');
  await as('meena', `select public.create_purchase($1,'[{"name":"Misc","qty":1,"cost":10,"gst_rate":0}]'::jsonb,null,'krishna traders')`, [A]);
  ok((await as('ravi', `select count(*)::int n from suppliers where store_id=$1`, [A]))[0].n === 1, 'same supplier reused (name in any case)');
  ok((await as('suresh', 'select * from purchases')).length === 0, 'cashiers can\'t see purchase costs');
  ok(await fails('suresh', `insert into stock_moves(store_id,product_id,qty,kind) values ($1,$2,100,'count')`, [A, P]), 'no one can write the stock ledger directly');
  await as('meena', 'select public.delete_purchase($1)', [pu]);
  ok(await stockOf(P) === 10, 'deleting a purchase takes its stock back out');
  await as('meena', 'update products set stock=7 where id=$1', [P]);
  ok((await as('ravi', `select qty from stock_moves where product_id=$1 order by id desc limit 1`, [P]))[0].qty == -3, 'a stock count is logged as the difference (-3)');
  ok(await fails('suresh', 'update products set stock=100 where id=$1', [P]) || await stockOf(P) === 7, 'cashiers can\'t change stock counts');

  // GST report
  const gday = (await as('ravi', 'select public.store_today($1) d', [A]))[0].d;
  await as('ravi', `update customers set gstin='27ABCDE1234F1Z5' where store_id=$1 and phone='9811111111'`, [A]);
  await as('suresh', `select * from public.create_bill($1,$2::jsonb,30,'UPI','9811111111')`, [A, JSON.stringify([
    { name: 'Tea 250g', price: 120, qty: 1, gst_rate: 5, product_id: P }, { name: 'Shampoo', price: 236, qty: 1, gst_rate: 18, product_id: P2 }])]);
  ok(await fails('suresh', 'select public.gst_report($1,$2,$2)', [A, gday]), 'cashiers can\'t see GST reports');
  const g = (await as('ravi', 'select public.gst_report($1,$2,$2) r', [A, gday]))[0].r;
  const sumRates = g.rates.reduce((a, r) => a + +r.value, 0);
  ok(Math.abs(sumRates - g.value) < 0.05, 'GST rate totals add up to the sales value');
  const billGst = +(await as('ravi', `select coalesce(sum(gst_total),0) s from bills where store_id=$1 and cancelled_at is null and public.store_date(store_id,created_at)=$2`, [A, gday]))[0].s;
  ok(Math.abs(g.tax - billGst) < 0.1, `report GST matches the bills (${g.tax} vs ${billGst})`);
  ok(g.b2b.length === 2 && g.b2b[0].gstin === '27ABCDE1234F1Z5', 'bills to a business with a GSTIN are listed as B2B');
  ok(g.hsn.some((h) => h.hsn === '0902'), 'HSN summary lists the tea');
  ok(g.cancelled >= 1, 'cancelled bills are counted separately');
  ok(g.purchases.count === 1, 'purchases in the period are summed for input tax');

  console.log('\nImporting customers');
  const before = (await as('ravi', 'select count(*)::int n from customers where store_id=$1', [A]))[0].n;
  const imp = (await as('meena', 'select public.import_customers($1,$2::jsonb) r', [A, JSON.stringify([
    { name: 'Imported One', phone: '+91 98222 33344', birth_month: 5, birth_day: 12, prev_spend: '4500', prev_visits: '6', prev_last_visit: '2026-10-01' },
    { name: 'Landline', phone: '020 2612 3456' },
    { name: 'Kiran Full', phone: '9811111111' },
    { name: 'Zero lead', phone: '09822233355' },
    { name: 'Bad', phone: '12345' }])]))[0].r;
  ok(imp.added === 2 && imp.updated === 1 && imp.skipped === 2, `import adds new, updates existing, skips bad numbers (${JSON.stringify(imp)})`);
  const io = (await as('ravi', `select * from customers where store_id=$1 and phone='9822233344'`, [A]))[0];
  ok(io && io.birth_month === 5 && +io.prev_spend === 4500 && io.prev_visits === 6 && io.source === 'import', 'imported birthday and past spending kept');
  ok((await as('ravi', `select name from customers where store_id=$1 and phone='9811111111'`, [A]))[0].name === 'Kiran', 'import doesn\'t overwrite a name the store already has');
  ok(await fails('suresh', `select public.import_customers($1,'[]'::jsonb)`, [A]), 'cashiers can\'t import');
  await as('admin', `update plans set max_customers = $1 where id='pro'`, [before + 3]);
  const lim = (await as('ravi', 'select public.import_customers($1,$2::jsonb) r', [A, JSON.stringify([{ phone: '9650000001' }, { phone: '9650000002' }])]))[0].r;
  ok(lim.added === 1 && lim.over_limit === 1, 'import stops at the plan\'s customer limit');
  await as('admin', `update plans set max_customers = 0 where id='pro'`);
  ok(await fails('anita', `select public.import_customers($1,$2::jsonb)`, [A, '[{"phone":"9650000009"}]']), 'another store can\'t import into this one');

  console.log('\nLoyalty points and referrals');
  await as('ravi', `update stores set settings = settings || '{"loyalty":{"on":true,"earn_per":100,"point_value":1,"min_redeem":50},"referral":{"on":true,"new_discount":100,"referrer_points":200},"alert_discount_pct":10}'::jsonb where id=$1`, [A]);
  const pts = async (ph) => (await as('ravi', `select points, ref_code, referred_by from customers where store_id=$1 and phone=$2`, [A, ph]))[0];
  const mkBill = (who, items, extra = {}) => as(who, `select * from public.create_bill($1,$2::jsonb,$3,$4,$5,$6,$7,null,null,$8)`,
    [A, JSON.stringify(items), extra.disc || 0, extra.mode || 'Cash', extra.phone || null, extra.name || null, extra.code || null, extra.redeem || 0]);
  const L1 = [{ name: 'Saree', price: 2550, qty: 1, gst_rate: 5 }];
  const lb = (await mkBill('suresh', L1, { phone: '9833300001', name: 'Lata Points' }))[0];
  let c1 = await pts('9833300001');
  ok(c1.points === 25, 'a ₹2,550 bill earns 25 points (1 per ₹100)');
  ok(/^LATA\d{3}$/.test(c1.ref_code), `customer gets a referral code (${c1.ref_code})`);
  ok(await fails('suresh', `update customers set points=9999 where store_id=$1 and phone='9833300001'`, [A]) || (await pts('9833300001')).points === 25, 'staff can\'t edit points directly');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9833300001',null,null,null,null,20)`, [A, JSON.stringify(L1)]), 'redeeming below the minimum (50) is refused');
  await as('ravi', 'select public.adjust_points(id, 100, $2) from customers where store_id=$1 and phone=$3', [A, 'Opening balance', '9833300001']);
  ok((await pts('9833300001')).points === 125, 'owner can add points (25 + 100)');
  ok(await fails('suresh', `select public.adjust_points(id, 100) from customers where store_id=$1 and phone='9833300001'`, [A]), 'cashiers can\'t add points');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9833300001',null,null,null,null,500)`, [A, JSON.stringify(L1)]), 'can\'t redeem more points than the customer has');
  const rb = (await mkBill('suresh', [{ name: 'Blouse', price: 500, qty: 1, gst_rate: 5 }], { phone: '9833300001', redeem: 100 }))[0];
  const rbr = (await as('ravi', 'select * from bills where id=$1', [rb.bill_id]))[0];
  ok(+rbr.total === 400 && rbr.points_used === 100 && rbr.points_earned === 4, 'redeeming 100 points takes ₹100 off; ₹400 earns 4');
  ok((await pts('9833300001')).points === 29, 'balance after redeeming: 125 − 100 + 4 = 29');
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1`, [rb.bill_id]))[0].n === 0, 'redeeming points doesn\'t raise a discount alert');
  await as('meena', 'select public.cancel_bill($1)', [rb.bill_id]);
  ok((await pts('9833300001')).points === 125, 'cancelling gives the points back and removes those earned');
  await as('meena', `select public.edit_bill($1,$2::jsonb,0,'Cash','9833300001')`, [lb.bill_id, JSON.stringify([{ name: 'Saree', price: 1050, qty: 1, gst_rate: 5 }])]);
  ok((await pts('9833300001')).points === 110 && (await as('ravi', 'select points_earned from bills where id=$1', [lb.bill_id]))[0].points_earned === 10, 'editing a bill re-works its points (25 → 10)');

  const code = c1.ref_code;
  let cc = (await as('suresh', 'select public.check_code($1,$2,$3) r', [A, code.toLowerCase(), '9833300002']))[0].r;
  ok(cc.kind === 'referral' && cc.ok && +cc.discount === 100 && cc.from === 'Lata', 'check_code recognises a referral code for a new customer');
  cc = (await as('suresh', 'select public.check_code($1,$2,$3) r', [A, code, '9833300001']))[0].r;
  ok(cc.kind === 'referral' && cc.ok === false, 'check_code: own code not allowed');
  const nb = (await mkBill('suresh', [{ name: 'Kurta', price: 1200, qty: 1, gst_rate: 5 }], { phone: '9833300002', name: 'Neha New', code }))[0];
  const nbr = (await as('ravi', 'select * from bills where id=$1', [nb.bill_id]))[0];
  ok(+nbr.total === 1100 && nbr.referral_of, 'new customer gets ₹100 off with the referral code');
  ok((await pts('9833300001')).points === 310, 'the referrer gets 200 points');
  ok((await pts('9833300002')).referred_by !== null, 'new customer is marked as referred');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9833300002',null,$3)`, [A, JSON.stringify(L1), code]), 'a referral code works only on the first bill');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9833300001',null,$3)`, [A, JSON.stringify(L1), code]), 'customers can\'t use their own code');
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1`, [nb.bill_id]))[0].n === 0, 'referral discount doesn\'t raise a discount alert');
  const ab = (await mkBill('suresh', L1, { disc: 500 }))[0];
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1`, [ab.bill_id]))[0].n === 1, 'a big typed discount still raises an alert');
  await as('ravi', `update stores set settings = settings || '{"referral":{"on":false}}'::jsonb where id=$1`, [A]);
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9833300003',null,$3)`, [A, JSON.stringify(L1), code]), 'referral codes stop working when switched off');
  const cu = (await as('suresh', `insert into customers(store_id,name,phone,points) values ($1,'Sneaky','9833300004',5000) returning points, ref_code`, [A]))[0];
  ok(cu.points === 0 && cu.ref_code, 'new customers can\'t be created with points');
  ok((await as('suresh', `select count(*)::int n from loyalty_moves where store_id=$1`, [A]))[0].n >= 6, 'points history is recorded');

  console.log('\nStaff commission and attendance');
  await as('ravi', `update members set commission_pct=2 where store_id=$1 and user_id=$2`, [A, U.suresh]);
  ok(await fails('suresh', `update members set commission_pct=20 where store_id=$1 and user_id=$2`, [A, U.suresh]) ||
     +(await as('ravi', 'select commission_pct from members where store_id=$1 and user_id=$2', [A, U.suresh]))[0].commission_pct === 2, 'staff can\'t set their own commission');
  const c_in = (await as('suresh', 'select public.clock($1) r', [A]))[0].r;
  const c_out = (await as('suresh', 'select public.clock($1) r', [A]))[0].r;
  ok(c_in.state === 'in' && c_out.state === 'out', 'staff clock in and out');
  ok((await as('suresh', 'select * from attendance')).length === 1, 'staff see their own attendance');
  const tday2 = (await as('ravi', 'select public.store_today($1) d', [A]))[0].d;
  ok(await fails('suresh', 'select * from public.staff_report($1,$2,$2)', [A, tday2]), 'cashiers can\'t see the staff report');
  const rep = await as('ravi', 'select * from public.staff_report($1,$2,$2)', [A, tday2]);
  const sr = rep.find((r) => r.user_id === U.suresh);
  const exp = +(await as('ravi', `select round(sum(total-gst_total)*0.02,2) s from bills where store_id=$1 and created_by=$2 and cancelled_at is null and public.store_date(store_id,created_at)=$3`, [A, U.suresh, tday2]))[0].s;
  ok(sr && sr.bills > 0 && +sr.commission === exp && sr.days === 1, `staff report: ${sr?.bills} bills, commission ₹${sr?.commission} (2% of sales before GST), 1 day present`);
  ok(rep.length >= 3, 'report lists every member');

  console.log('\nBills made offline');
  const ref = 'off-' + Date.now().toString(36) + 'abc';
  const made = new Date(Date.now() - 26 * 3600e3).toISOString();
  const o1 = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash',null,null,null,null,null,0,$3,$4)`, [A, JSON.stringify(L1), ref, made]))[0];
  const o2 = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash',null,null,null,null,null,0,$3,$4)`, [A, JSON.stringify(L1), ref, made]))[0];
  ok(o1.bill_id === o2.bill_id && o1.bill_no === o2.bill_no, 'sending the same offline bill twice makes one bill');
  const ob = (await as('ravi', 'select created_at from bills where id=$1', [o1.bill_id]))[0];
  ok(Math.abs(new Date(ob.created_at) - new Date(made)) < 1000, 'offline bill keeps the time it was made');
  const old = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash',null,null,null,null,null,0,$3,$4)`, [A, JSON.stringify(L1), ref + 'x', new Date(Date.now() - 10 * 864e5).toISOString()]))[0];
  ok(Date.now() - new Date((await as('ravi', 'select created_at from bills where id=$1', [old.bill_id]))[0].created_at) < 60000, 'a bill can\'t be back-dated more than 3 days');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash',null,null,null,null,null,0,'bad ref!')`, [A, JSON.stringify(L1)]), 'odd offline references are refused');

  console.log('\nConfirming UPI payments');
  const ub = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'UPI')`, [A, JSON.stringify(L1)]))[0];
  ok((await as('ravi', 'select upi_confirmed_at from bills where id=$1', [ub.bill_id]))[0].upi_confirmed_at === null, 'a new UPI bill waits for confirmation');
  await as('suresh', 'select public.confirm_upi($1)', [ub.bill_id]);
  const uc = (await as('ravi', 'select upi_confirmed_at, upi_confirmed_by from bills where id=$1', [ub.bill_id]))[0];
  ok(uc.upi_confirmed_at && uc.upi_confirmed_by, `cashier confirms the money arrived (${uc.upi_confirmed_by})`);
  const cb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash')`, [A, JSON.stringify(L1)]))[0];
  ok(await fails('suresh', 'select public.confirm_upi($1)', [cb.bill_id]), 'only UPI bills can be confirmed');
  ok(await fails('anita', 'select public.confirm_upi($1)', [ub.bill_id]), 'another store can\'t confirm');
  await as('meena', `select public.edit_bill($1,$2::jsonb,0,'Cash')`, [ub.bill_id, JSON.stringify(L1)]);
  await as('meena', `select public.edit_bill($1,$2::jsonb,0,'UPI')`, [ub.bill_id, JSON.stringify(L1)]);
  ok((await as('ravi', 'select upi_confirmed_at from bills where id=$1', [ub.bill_id]))[0].upi_confirmed_at === null, 'changing a bill to UPI needs confirming again');

  console.log('\nSecurity fixes');
  await as('ravi', `update members set role='manager' where store_id=$1 and user_id=$2`, [A, U.meena]).catch(() => {});
  ok(await fails('meena', `update stores set upi_id='meena@upi' where id=$1`, [A]), 'a manager can\'t change the UPI ID');
  ok(await fails('meena', `update stores set settings = settings || '{"loyalty":{"on":true,"point_value":1000}}'::jsonb where id=$1`, [A]), 'a manager can\'t change loyalty values');
  ok(await fails('meena', `update stores set settings = settings || '{"alert_discount_pct":100}'::jsonb where id=$1`, [A]), 'a manager can\'t switch off discount alerts');
  await as('meena', `update stores set settings = settings || '{"review_url":"https://g.page/r/x"}'::jsonb where id=$1`, [A]);
  ok((await as('ravi', 'select settings->>\'review_url\' u from stores where id=$1', [A]))[0].u === 'https://g.page/r/x', 'a manager can still change everyday settings');
  await as('ravi', `update stores set upi_id='ravi.new@okicici' where id=$1`, [A]);
  ok((await as('ravi', `select count(*)::int n from alerts where store_id=$1 and text like 'The UPI ID for payments was changed%'`, [A]))[0].n === 1, 'owner is alerted when the UPI ID changes');
  const prod = (await as('meena', `insert into products(store_id,name,price,gst_rate) values ($1,'Watch',2000,18) returning id`, [A]))[0].id;
  const lb2 = (await as('suresh', `select * from public.create_bill($1,$2::jsonb)`, [A, JSON.stringify([{ name: 'Watch', price: 100, qty: 1, gst_rate: 18, product_id: prod }])]))[0];
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1 and text like '%below list prices%'`, [lb2.bill_id]))[0].n === 1, 'selling far below the list price alerts the owner');
  const nb2 = (await as('suresh', `select * from public.create_bill($1,$2::jsonb)`, [A, JSON.stringify([{ name: 'Saree', price: 1000, qty: 1, gst_rate: 5 }, { name: 'Adjust', price: -900, qty: 1, gst_rate: 0 }])]))[0];
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1 and text like '%below list prices%'`, [nb2.bill_id]))[0].n === 1, 'a minus line alerts the owner');
  const okb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb)`, [A, JSON.stringify([{ name: 'Watch', price: 2000, qty: 1, gst_rate: 18, product_id: prod }])]))[0];
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1`, [okb.bill_id]))[0].n === 0, 'a normal bill raises no alert');
  const cust9 = (await as('suresh', `select id from customers where store_id=$1 limit 1`, [A]))[0].id;
  const job9 = (await as('suresh', `insert into jobs(store_id,customer_id,title,total,advance,advance_via,due_on,created_by) values ($1,$2,'Suit',900,300,'Cash',current_date+3,$3) returning id`, [A, cust9, U.suresh]))[0].id;
  ok(await fails('suresh', `update jobs set advance=800 where id=$1`, [job9]), 'a cashier can\'t change an order\'s advance afterwards');
  await as('suresh', `update jobs set status='Ready' where id=$1`, [job9]);
  ok((await as('ravi', 'select status from jobs where id=$1', [job9]))[0].status === 'Ready', 'a cashier can still move an order along');
  const cb2 = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Credit','9811111111')`, [A, JSON.stringify([{ name: 'X', price: 500, qty: 1, gst_rate: 5 }])]))[0];
  const tok = (await as('ravi', 'select pay_token from bills where id=$1', [cb2.bill_id]))[0].pay_token;
  const pi = (await as(null, 'select public.pay_info($1,$2) r', [cb2.bill_id, tok]))[0].r;
  ok(pi && +pi.amount === 500 && pi.state === 'due' && pi.upi === 'ravi.new@okicici', 'pay page gets the shop, UPI ID and amount with the bill\'s secret');
  ok((await as(null, 'select public.pay_info($1,$2) r', [cb2.bill_id, 'f'.repeat(32)]))[0].r === null, 'a wrong secret shows nothing');

  {
  console.log('\nBatch 7: counter, owner and growth');
  const anon = async (q, params = []) => { await db.exec('set role anon;'); try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role;'); } };
  const L = (price, qty = 1, extra = {}) => JSON.stringify([{ name: 'Item', price, qty, gst_rate: 5, ...extra }]);
  // split payment
  const sp = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Split',null,null,null,null,null,0,null,null,'{"Cash":200,"UPI":300}'::jsonb)`, [A, L(500)]))[0];
  ok(!!sp.bill_id, 'a bill can be paid partly in cash and partly by UPI');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Split',null,null,null,null,null,0,null,null,'{"Cash":100,"UPI":300}'::jsonb)`, [A, L(500)], 'add up'), 'split parts must add up to the bill');
  await as('suresh', 'select public.confirm_upi($1)', [sp.bill_id]);
  ok(!!(await as('ravi', 'select upi_confirmed_at from bills where id=$1', [sp.bill_id]))[0].upi_confirmed_at, 'the UPI part of a split bill can be confirmed');
  // wallet
  const wc = (await as('suresh', `insert into customers(store_id,name,phone) values ($1,'Wallet Wala','9640000001') returning id`, [A]))[0].id;
  ok(await fails('suresh', `update customers set wallet=99999 where id=$1`, [wc]), 'staff can\'t type a wallet balance');
  ok(+(await as('suresh', `select public.wallet_add($1,$2,500,'Cash','advance') v`, [A, wc]))[0].v === 500, 'money can be added to a customer\'s wallet');
  const wb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9640000001',null,null,null,null,0,null,null,null,200)`, [A, L(450)]))[0];
  const wbr = (await as('ravi', 'select advance, wallet_used from bills where id=$1', [wb.bill_id]))[0];
  ok(+wbr.wallet_used === 200 && +wbr.advance === 200, 'a bill can be paid partly from the wallet');
  ok(+(await as('ravi', 'select wallet from customers where id=$1', [wc]))[0].wallet === 300, 'the wallet goes down by what was used');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9640000001',null,null,null,null,0,null,null,null,400)`, [A, L(450)], 'only'), 'can\'t use more than the wallet has');
  await as('meena', 'select public.cancel_bill($1)', [wb.bill_id]);
  ok(+(await as('ravi', 'select wallet from customers where id=$1', [wc]))[0].wallet === 500, 'cancelling the bill puts the wallet money back');
  ok(await fails('suresh', `select public.wallet_refund($1,$2,100,'Cash')`, [A, wc]), 'a cashier can\'t give wallet money back');
  // gift vouchers
  const vcode = (await as('suresh', `select public.sell_voucher($1,1000,'UPI','Ravi K','9640000002','Priya') c`, [A]))[0].c;
  ok(/^GV[0-9A-F]{8}$/.test(vcode), `a gift voucher can be sold (${vcode})`);
  ok(await fails('suresh', `select public.sell_voucher($1,1000,'Free')`, [A]), 'a cashier can\'t give free vouchers');
  const vb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash',null,null,null,null,null,0,null,null,null,0,$3,300)`, [A, L(500), vcode]))[0];
  ok(+(await as('suresh', 'select public.check_voucher($1,$2) v', [A, vcode]))[0].v.balance === 700, 'using a voucher lowers its balance');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash',null,null,null,null,null,0,null,null,null,0,$3,800)`, [A, L(900), vcode]), 'can\'t use more than the voucher has');
  await as('meena', 'select public.cancel_bill($1)', [vb.bill_id]);
  ok(+(await as('suresh', 'select public.check_voucher($1,$2) v', [A, vcode]))[0].v.balance === 1000, 'cancelling puts the voucher balance back');
  // credit limit
  ok(await fails('meena', `update stores set settings = settings || '{"credit_limit":1000}'::jsonb where id=$1`, [A]), 'a manager can\'t change the credit limit');
  await as('ravi', `update stores set settings = settings || '{"credit_limit":1000}'::jsonb where id=$1`, [A]);
  await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Credit','9640000003')`, [A, L(800)]);
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Credit','9640000003')`, [A, L(500)], 'Credit limit'), 'credit over the limit is stopped for a cashier');
  await as('meena', `select * from public.create_bill($1,$2::jsonb,0,'Credit','9640000003')`, [A, L(500)]);
  ok((await as('ravi', `select count(*)::int n from alerts where store_id=$1 and text like '%over the limit%'`, [A]))[0].n === 1, 'a manager can go over the limit, and the owner is told');
  // discount approval
  await as('ravi', `update stores set settings = settings || '{"staff_max_disc_pct":10}'::jsonb where id=$1`, [A]);
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,200)`, [A, L(1000)], 'owner'), 'a big discount by a cashier needs the owner\'s yes');
  const ask = (await as('suresh', `select public.ask_discount($1,200,1000,'old customer') id`, [A]))[0].id;
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,200,'Cash',null,null,null,null,null,0,null,null,null,0,null,0,$3)`, [A, L(1000), ask]), 'a request waiting for an answer doesn\'t count');
  ok(await fails('suresh', 'select public.decide_discount($1,true)', [ask]), 'a cashier can\'t approve their own request');
  await as('ravi', 'select public.decide_discount($1,true)', [ask]);
  const ab = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,200,'Cash',null,null,null,null,null,0,null,null,null,0,null,0,$3)`, [A, L(1000), ask]))[0];
  ok(!!ab.bill_id, 'after the owner says yes the discount goes through');
  ok(await fails('suresh', `select * from public.create_bill($1,$2::jsonb,200,'Cash',null,null,null,null,null,0,null,null,null,0,null,0,$3)`, [A, L(1000), ask]), 'an approval can be used only once');
  ok(!!(await as('suresh', `select * from public.create_bill($1,$2::jsonb,50)`, [A, L(1000)]))[0].bill_id, 'small discounts don\'t need approval');
  // returns
  const rp = (await as('meena', `insert into products(store_id,name,price,gst_rate,stock) values ($1,'Shirt',1000,5,10) returning id`, [A]))[0].id;
  const rb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9640000004')`, [A, JSON.stringify([{ name: 'Shirt', price: 1000, qty: 3, gst_rate: 5, product_id: rp }])]))[0];
  const ri = (await as('suresh', 'select id from bill_items where bill_id=$1', [rb.bill_id]))[0].id;
  const r1 = (await as('suresh', `select * from public.create_return($1,$2::jsonb,'Cash','size')`, [rb.bill_id, JSON.stringify([{ item: ri, qty: 1 }])]))[0];
  ok(r1.return_no === 1 && +r1.amount === 1000, 'goods can be returned with money back (credit note #1)');
  ok(+(await as('ravi', 'select stock from products where id=$1', [rp]))[0].stock === 8, 'returned goods go back into stock');
  ok(await fails('suresh', `select * from public.create_return($1,$2::jsonb,'Cash')`, [rb.bill_id, JSON.stringify([{ item: ri, qty: 3 }])], 'Only'), 'can\'t return more than was sold');
  ok(await fails('meena', 'select public.cancel_bill($1)', [rb.bill_id]), 'a bill with returns can\'t be cancelled');
  ok(await fails('meena', `select public.edit_bill($1,$2::jsonb,0,'Cash')`, [rb.bill_id, L(10)]), 'a bill with returns can\'t be edited');
  await as('suresh', `select * from public.create_return($1,$2::jsonb,'Wallet')`, [rb.bill_id, JSON.stringify([{ item: ri, qty: 1 }])]);
  ok(+(await as('ravi', `select wallet from customers where store_id=$1 and phone='9640000004'`, [A]))[0].wallet === 1000, 'a return can be kept as store credit in the wallet');
  const db1 = (await as('meena', `select * from public.create_bill($1,$2::jsonb,0,'Credit','9640000005')`, [A, JSON.stringify([{ name: 'Shirt', price: 1000, qty: 2, gst_rate: 5, product_id: rp }])]))[0];
  const di = (await as('suresh', 'select id from bill_items where bill_id=$1', [db1.bill_id]))[0].id;
  await as('suresh', `select * from public.create_return($1,$2::jsonb,'Dues')`, [db1.bill_id, JSON.stringify([{ item: di, qty: 1 }])]);
  ok(+(await as('ravi', `select credit_due from customer_stats s join customers c on c.id=s.customer_id where c.store_id=$1 and c.phone='9640000005'`, [A]))[0].credit_due === 1000, 'a return on an unpaid credit bill lowers what they owe');
  const today7 = (await as('ravi', 'select public.store_today($1) d', [A]))[0].d;
  const cs7 = (await as('ravi', 'select * from public.cash_summary($1,$2)', [A, today7]))[0];
  ok(+cs7.refunds_cash === 1000 && +cs7.returns_total === 3000, 'the cash book counts cash refunds and all returns');
  ok(+cs7.wallet_cash >= 500, 'the cash book counts wallet money taken in cash');
  const g7 = (await as('ravi', 'select public.gst_report($1,$2,$2) g', [A, today7]))[0].g;
  ok(g7.returns.count === 3 && +g7.returns.value === 3000, 'the GST report lists returns as credit notes');
  // held bills / tables
  await as('suresh', `insert into tabs(store_id,kind,label,items) values ($1,'table','Table 4','[{"name":"Tea","price":20,"qty":2,"gst_rate":5}]')`, [A]);
  ok((await as('meena', 'select count(*)::int n from tabs'))[0].n === 1 && (await as('anita', 'select count(*)::int n from tabs'))[0].n === 0, 'held bills and tables are shared in the store only');
  // packages
  const pk = (await as('meena', `insert into packages(store_id,name,price,visits,days,discount_pct) values ($1,'10 haircuts',1500,10,180,5) returning id`, [A]))[0].id;
  const pb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9640000006')`, [A, JSON.stringify([{ name: 'Package: 10 haircuts', price: 1500, qty: 1, gst_rate: 18 }])]))[0];
  const cp = (await as('suresh', 'select public.give_package($1,$2) id', [pb.bill_id, pk]))[0].id;
  ok(+(await as('suresh', 'select public.use_package_visit($1) n', [cp]))[0].n === 9, 'a package is sold with a bill and visits are counted down');
  ok(await fails('suresh', 'select public.give_package($1,$2)', [pb.bill_id, pk]), 'one bill gives one package');
  // feedback
  const tk = (await as('ravi', 'select pay_token from bills where id=$1', [pb.bill_id]))[0].pay_token;
  ok((await anon('select public.feedback_info($1,$2) f', [pb.bill_id, tk]))[0].f.bill_no > 0, 'the feedback page opens with the bill\'s secret');
  ok((await anon('select public.feedback_info($1,$2) f', [pb.bill_id, 'a'.repeat(32)]))[0].f === null, 'the feedback page shows nothing with a wrong secret');
  await anon(`select public.give_feedback($1,$2,2,'slow service')`, [pb.bill_id, tk]);
  ok((await as('ravi', `select count(*)::int n from alerts where text like '2-star feedback%slow service%'`))[0].n === 1, 'low ratings alert the owner');
  ok(await fails(null, `select public.give_feedback($1,$2,5)`, [pb.bill_id, tk]), 'feedback can be given once per bill');
  // insights
  const ins = (await as('ravi', 'select public.insights($1,$2,$2) i', [A, today7]))[0].i;
  ok(+ins.sales > 0 && ins.top_products.length > 0 && ins.by_hour.length > 0, 'insights show sales, top products and busy hours');
  ok(await fails('suresh', 'select public.insights($1,$2,$2)', [A, today7]), 'cashiers can\'t see insights');
  // public pages
  const slug = (await as('meena', 'select public.set_public_pages($1,true,true) s', [A]))[0].s;
  ok(/^[a-z0-9-]+-pune$/.test(slug), `the shop gets a public page address (${slug})`);
  const cat = (await anon('select public.catalogue($1) c', [slug]))[0].c;
  ok(cat && cat.products.length > 0 && !('cost' in cat.products[0]), 'anyone can see the online catalogue, without cost prices');
  ok((await anon('select public.catalogue($1) c', ['anita-tailors-mumbai']))[0].c === null, 'shops that haven\'t switched it on show nothing');
  const at = new Date(Date.now() + 2 * 864e5).toISOString();
  await anon(`select public.book_slot($1,'Kiran','9640000007','Haircut',$2)`, [slug, at]);
  ok((await as('suresh', `select status from appointments where phone='9640000007'`))[0].status === 'requested', 'customers can ask for an appointment online');
  ok(await fails(null, `select public.book_slot($1,'Kiran','9640000008','Haircut',$2)`, [slug, at], 'taken'), 'a taken time can\'t be booked twice');
  ok(await fails(null, `select public.book_slot('anita-tailors-mumbai','Kiran','9640000008','x',$1)`, [at]), 'booking needs the shop to switch it on');
  ok(await fails('meena', `update stores set slug='hack' where id=$1`, [A]), 'the page address can\'t be typed in');
  // store referrals
  await as('admin', `select public.admin_set_plan($1,null,'active')`, [B]);
  const rc = (await as('ravi', 'select ref_code from stores where id=$1', [A]))[0].ref_code;
  ok(/^TT[0-9A-F]{5}$/.test(rc), `every shop gets a referral code (${rc})`);
  ok((await as('anita', 'select public.set_store_referrer($1,$2) n', [B, rc]))[0].n.length > 0, 'a new shop can say who referred it');
  ok(await fails('anita', 'select public.set_store_referrer($1,$2)', [B, rc]), 'the referral can be saved only once');
  // plan fees
  const pay = (await as('ravi', `select public.submit_plan_payment($1,'growth',12,'412345678901') id`, [A]))[0].id;
  ok(await fails('suresh', `select public.submit_plan_payment($1,'growth',1,'412345678902')`, [A]), 'only the owner sends plan payments');
  ok(await fails('ravi', 'select public.admin_decide_payment($1,true)', [pay]), 'an owner can\'t confirm their own payment');
  await as('admin', 'select public.admin_decide_payment($1,true)', [pay]);
  ok(!!(await as('ravi', 'select paid_until from stores where id=$1', [A]))[0].paid_until, 'when TillTalk confirms the payment the plan runs for a year');
  // expiry
  await as('meena', `select public.create_purchase($1,$2::jsonb)`, [A, JSON.stringify([{ name: 'Shirt', product_id: rp, qty: 5, cost: 600, gst_rate: 5, batch: 'B12', expiry: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10) }])]);
  const ex = await as('suresh', 'select * from public.expiring($1,30)', [A]);
  ok(ex.length === 1 && ex[0].batch === 'B12' && ex[0].days_left >= 9, 'goods expiring soon are listed with their batch');
  }
  {
  console.log('\nBatch 8: add-ons, wholesale, warranty, orders, delivery, salary');
  const anon = async (q, params = []) => { await db.exec('set role anon;'); try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role;'); } };
  // add-ons
  ok((await as('suresh', `select public.has_addon($1,'school') v`, [A]))[0].v === true, 'existing shops get add-ons free for 30 days');
  await as(null, `delete from store_addons where store_id=$1`, [A]);
  await as(null, `update plans set addons='{}' where id=(select plan_id from stores where id=$1)`, [A]);
  ok(+(await as('ravi', `select public.addon_price($1,'online') p`, [A]))[0].p === 199, 'online shop costs ₹199 a month');
  ok(await fails('ravi', `update stores set addon_discount_pct=100 where id=$1`, [A]), 'an owner can\'t give themselves a discount');
  await as('admin', `update stores set addon_discount_pct=50 where id=$1`, [A]);
  ok(+(await as('ravi', `select public.addon_price($1,'online') p`, [A]))[0].p === 100, 'TillTalk can give a shop 50% off add-ons (₹100)');
  await as('admin', `insert into store_addon_prices(store_id,addon_id,price) values ($1,'backup',0)`, [A]);
  ok((await as('suresh', `select public.has_addon($1,'backup') v`, [A]))[0].v === true, 'a special price of ₹0 opens an add-on for that shop');
  await as('admin', `update stores set addon_discount_pct=0 where id=$1`, [A]);
  ok((await as('suresh', `select public.has_addon($1,'online') v`, [A]))[0].v === false, 'a priced add-on is locked until paid');
  const slug = (await as('ravi', 'select slug from stores where id=$1', [A]))[0].slug;
  ok((await anon('select public.catalogue($1) c', [slug]))[0].c === null, 'the online shop page closes without the add-on');
  ok(await fails('suresh', `insert into tabs(store_id,kind,label) values ($1,'table','T9')`, [A]), 'restaurant tables need their add-on');
  await as('suresh', `insert into tabs(store_id,kind,label) values ($1,'hold','H1')`, [A]);
  ok(true, 'held bills still work without it');
  ok(await fails('ravi', `insert into store_addons(store_id,addon_id) values ($1,'online')`, [A]), 'an owner can\'t unlock an add-on themselves');
  const ap = (await as('ravi', `select public.submit_addon_payment($1,'online',1,'ADD0N12345') id`, [A]))[0].id;
  ok(+(await as('admin', 'select amount from plan_payments where id=$1', [ap]))[0].amount === 199, 'owner pays for an add-on by UPI');
  await as('admin', 'select public.admin_decide_payment($1,true)', [ap]);
  ok((await as('suresh', `select public.has_addon($1,'online') v`, [A]))[0].v === true && (await anon('select public.catalogue($1) c', [slug]))[0].c !== null, 'after TillTalk confirms, the add-on opens for a month');
  await as(null, `update plans set addons = '{tables}' where id = (select plan_id from stores where id=$1)`, [A]);
  ok((await as('suresh', `select public.has_addon($1,'tables') v`, [A]))[0].v === true, 'a plan can include an add-on');
  // wholesale
  const wp = (await as('meena', `insert into products(store_id,name,price,wholesale_price,gst_rate) values ($1,'Oil tin',2000,1700,5) returning id`, [A]))[0].id;
  const wc = (await as('suresh', `insert into customers(store_id,name,phone,price_list) values ($1,'Kirana','9630000001','wholesale') returning price_list`, [A]))[0];
  ok(wc.price_list === 'retail', 'a cashier can\'t make a wholesale customer');
  await as('meena', `update customers set price_list='wholesale' where store_id=$1 and phone='9630000001'`, [A]);
  const wb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9630000001')`, [A, JSON.stringify([{ name: 'Oil tin', price: 1700, qty: 2, gst_rate: 5, product_id: wp }])]))[0];
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1`, [wb.bill_id]))[0].n === 0, 'wholesale price to a wholesale customer raises no alert');
  const rb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9630000002')`, [A, JSON.stringify([{ name: 'Oil tin', price: 1700, qty: 2, gst_rate: 5, product_id: wp }])]))[0];
  ok((await as('ravi', `select count(*)::int n from alerts where bill_id=$1`, [rb.bill_id]))[0].n === 1, 'wholesale price to a retail customer alerts the owner');
  // serial + warranty
  const sb = (await as('suresh', `select * from public.create_bill($1,$2::jsonb,0,'Cash','9630000003')`, [A, JSON.stringify([{ name: 'Phone', price: 15000, qty: 1, gst_rate: 18, serial: '356938035643809', warranty_months: 12 }])]))[0];
  const si = (await as('suresh', `select serial, warranty_months from bill_items where bill_id=$1`, [sb.bill_id]))[0];
  ok(si.serial === '356938035643809' && si.warranty_months === 12, 'bills keep the IMEI/serial and warranty');
  // purchase order
  const po = (await as('meena', `select * from public.create_po($1,null,$2::jsonb,'urgent')`, [A, JSON.stringify([{ product_id: wp, name: 'Oil tin', qty: 10, cost: 1500 }])]))[0];
  ok(po.po_no === 1, 'a purchase order gets number #1');
  ok(await fails('suresh', `select * from public.create_po($1,null,'[{"name":"x","qty":1}]'::jsonb)`, [A]), 'cashiers can\'t order from suppliers');
  // delivery
  ok(await fails('suresh', `select * from public.create_delivery($1,'9630000004','Raj','12 MG Road','[{"name":"Rice","price":350,"qty":1}]'::jsonb)`, [A], 'add-on'), 'home delivery needs its add-on');
  await as(null, `insert into store_addons(store_id,addon_id) values ($1,'delivery')`, [A]);
  const dv = (await as('suresh', `select * from public.create_delivery($1,'9630000004','Raj','12 MG Road','[{"name":"Rice","price":350,"qty":2}]'::jsonb)`, [A]))[0];
  ok(dv.order_no === 1 && +(await as('suresh', 'select total from deliveries where id=$1', [dv.delivery_id]))[0].total === 700, 'a delivery order is made with its total');
  ok((await as('suresh', `select address from customers where store_id=$1 and phone='9630000004'`, [A]))[0].address === '12 MG Road', 'the address is saved on the customer');
  // customer page
  const cu = (await as('ravi', `select id, access_token from customers where store_id=$1 and phone='9630000003'`, [A]))[0];
  const acc = (await anon('select public.my_account($1,$2) a', [cu.id, cu.access_token]))[0].a;
  ok(acc && acc.bills.length === 1 && acc.warranty.length === 1, 'the customer\'s own page shows bills and warranty');
  ok((await anon('select public.my_account($1,$2) a', [cu.id, 'b'.repeat(32)]))[0].a === null, 'a wrong secret shows nothing');
  // salary
  await as('ravi', `insert into staff_pay(store_id,user_id,monthly) values ($1,$2,15000)`, [A, U.suresh]);
  ok((await as('suresh', 'select * from staff_pay')).length === 0, 'staff can\'t see salaries');
  ok(await fails('meena', `insert into salary_moves(store_id,user_id,month,kind,amount) values ($1,$2,current_date,'bonus',5000)`, [A, U.meena]), 'only the owner records salary');
  await as(null, `update addons set price = 0`); await as(null, `update plans set addons='{}'`);
  }
  {
  console.log('\nBatch 9: profit and loss, counter check-in, margins, transfers');
  const anon = async (q, params = []) => { await db.exec('set role anon;'); try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role;'); } };
  const today = (await as('ravi', 'select public.store_today($1) d', [A]))[0].d;
  const pl = (await as('ravi', 'select public.pnl($1,$2,1) p', [A, today]))[0].p;
  ok(pl.length === 1 && +pl[0].sales > 0 && 'cogs' in pl[0] && 'gst_out' in pl[0], 'profit and loss for this month');
  ok(await fails('suresh', 'select public.pnl($1,$2,1)', [A, today]), 'cashiers can\'t see profit and loss');
  const slug = (await as('meena', 'select public.counter_slug($1) s', [A]))[0].s;
  const j = (await anon(`select public.counter_join($1,'9620000001','Scan Sita',true) j`, [slug]))[0].j;
  ok(j.c && /^[0-9a-f]{32}$/.test(j.k), 'a customer checks in by scanning the counter QR');
  const sc = (await as('suresh', `select c.consent_via, k.phone from checkins k join customers c on c.id=k.customer_id where k.store_id=$1`, [A]))[0];
  ok(sc.phone === '9620000001' && sc.consent_via === 'QR', 'the cashier sees them, and their yes to offers is saved');
  ok(await fails(null, `select public.counter_join($1,'12345','x')`, [slug]), 'a wrong mobile number is refused');
  const mp = (await as('meena', `insert into products(store_id,name,price,cost,gst_rate) values ($1,'Margin test',100,80,5) returning id`, [A]))[0].id;
  await as('meena', 'update products set cost=97 where id=$1', [mp]);
  ok((await as('ravi', `select count(*)::int n from alerts where text like 'Low margin: Margin test%'`))[0].n === 1, 'a cost rise leaving 3% profit warns the owner');
  await as('meena', 'update products set cost=110 where id=$1', [mp]);
  ok((await as('ravi', `select count(*)::int n from alerts where text like 'Selling below cost: Margin test%'`))[0].n === 1, 'selling below cost warns the owner');
  // a second branch owned by Ravi
  const A2 = (await as('ravi', `select public.create_store('Sharma Branch 2','Ravi Sharma','Grocery','Pune','9876500077','','','','growth') id`).catch((e) => { console.log(e.message); return [{}]; }))[0].id;
  if (A2) {
    await as('admin', `select public.admin_set_plan($1,null,'active')`, [A2]);
    const tp = (await as('meena', `insert into products(store_id,name,price,gst_rate,stock,barcode) values ($1,'Transfer item',50,5,20,'7770001') returning id`, [A]))[0].id;
    await as('ravi', `select public.transfer_stock($1,$2,$3::jsonb,'weekly')`, [A, A2, JSON.stringify([{ product_id: tp, qty: 8 }])]);
    ok(+(await as('ravi', 'select stock from products where id=$1', [tp]))[0].stock === 12 && +(await as('ravi', `select stock from products where store_id=$1 and barcode='7770001'`, [A2]))[0].stock === 8, 'stock moves from one branch to the other (20 → 12 and 8)');
    ok(await fails('ravi', `select public.transfer_stock($1,$2,$3::jsonb)`, [A, A2, JSON.stringify([{ product_id: tp, qty: 50 }])], 'Only'), 'can\'t send more than is in stock');
    ok(await fails('suresh', `select public.transfer_stock($1,$2,$3::jsonb)`, [A, A2, JSON.stringify([{ product_id: tp, qty: 1 }])]), 'cashiers can\'t transfer stock');
  } else ok(false, 'second branch for transfer test');
  }
  {
  console.log('\nBatch 10: database-side counting');
  const h = (await as('suresh', 'select public.home_summary($1) h', [A]))[0].h;
  const today = (await as('ravi', `select coalesce(sum(total),0) s, count(*)::int n from bills where store_id=$1 and cancelled_at is null and public.store_date($1, created_at)=public.store_today($1)`, [A]))[0];
  ok(+h.today === +today.s && h.today_bills === today.n && h.days.length === 14 && h.recent.length > 0, 'home summary matches today\'s bills');
  const due = (await as('ravi', `select coalesce(sum(credit_due),0) s from customer_stats where store_id=$1`, [A]))[0].s;
  ok(+h.credit_due === +due, 'home summary credit due matches customers');
  ok(await fails('anita', 'select public.home_summary($1)', [A]), 'another shop can\'t read the summary');
  const cp = (await as('suresh', `select public.customer_page($1,'',5,0) p`, [A]))[0].p;
  const cnt = (await as('ravi', 'select count(*)::int n from customers where store_id=$1', [A]))[0].n;
  ok(cp.total === cnt && cp.rows.length === Math.min(5, cnt), 'customer list pages through all customers');
  const one = (await as('ravi', `select phone from customers where store_id=$1 limit 1`, [A]))[0].phone;
  ok((await as('suresh', `select public.customer_page($1,$2,50,0) p`, [A, one.slice(-6)]))[0].p.rows.some((r) => r.phone === one), 'search by part of a mobile number');
  const au = (await as('suresh', `select public.audience($1,'all') a`, [A]))[0].a;
  const agreed = (await as('ravi', `select count(*)::int n from customers where store_id=$1 and not opted_out and consent_at is not null and phone<>''`, [A]))[0].n;
  ok(au.counts.all === agreed && au.ids.length === agreed, 'offer groups count only customers who agreed');
  const rf = (await as('suresh', 'select public.reminder_feed($1) r', [A]))[0].r;
  ok(Array.isArray(rf.bills) && Array.isArray(rf.cycles), 'reminder feed returns bills and buying cycles');
  }
  {
  console.log('\nShop background');
  await as('ravi', `insert into store_look(store_id, bg) values ($1,'leaves') on conflict (store_id) do update set bg=excluded.bg`, [A]);
  ok((await as('suresh', 'select bg from store_look where store_id=$1', [A]))[0]?.bg === 'leaves', 'staff see the owner\'s background');
  ok(await fails('suresh', `update store_look set bg='ocean' where store_id=$1 returning 1`, [A]) || (await as('suresh', `update store_look set bg='ocean' where store_id=$1 returning 1`, [A])).length === 0, 'staff can\'t change it');
  ok(await fails('meena', `insert into store_look(store_id,bg) values ($1,'ocean') on conflict (store_id) do update set bg=excluded.bg`, [A]), 'managers can\'t change it either');
  ok((await as('anita', 'select bg from store_look where store_id=$1', [A])).length === 0, 'another shop can\'t see it');
  ok(await fails('ravi', `update store_look set bg='javascript:alert(1)' where store_id=$1`, [A]), 'only pictures or built-in names are allowed');
  await as('ravi', `update store_look set bg='data:image/jpeg;base64,AAAA' where store_id=$1`, [A]);
  ok((await as('ravi', 'select bg from store_look where store_id=$1', [A]))[0].bg.startsWith('data:image/'), 'owner can upload a photo');
  }
  {
  console.log('\nWebsite settings');
  ok((await as(null, 'select public.site_info() i'))[0].i.whatsapp === '919698899996', 'starts with the TillTalk WhatsApp number');
  ok(await fails('ravi', `select public.admin_set_site('site_whatsapp', '{"number":"919876543210"}')`), 'a shop owner can\'t change the website');
  await as('admin', `select public.admin_set_site('site_whatsapp', '{"number":"919876543210"}')`);
  await as('admin', `select public.admin_set_site('site_stories', '[{"name":"Ravi","shop":"Ravi Stores","city":"Guntur","quote":"Udhaar comes back on time now."}]')`);
  const si = (await as(null, 'select public.site_info() i'))[0].i;
  ok((await as(null, `select has_function_privilege('anon','public.site_info()','execute') x`))[0].x, 'visitors who aren\'t logged in can read it');
  ok(si.whatsapp === '919876543210' && si.stories.length === 1, 'visitors see the number and stories');
  ok(await fails('admin', `select public.admin_set_site('site_whatsapp', '{"number":"12345"}')`), 'a wrong number is refused');
  ok(await fails('admin', `select public.admin_set_site('upi', '{"id":"x@y"}')`), 'only website settings can be changed this way');
  }
  {
  console.log('\nOnline shop orders');
  const anon = async (q, params = []) => { await db.exec('set role anon;'); try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role;'); } };
  const anonFails = async (q, params = []) => { try { await anon(q, params); return false; } catch { return true; } };
  const slug = (await as(null, 'select slug from stores where id=$1', [A]))[0].slug;
  const cat = (await anon('select public.catalogue($1) c', [slug]))[0].c;
  const p0 = cat.products[0];
  const o = (await anon(`select * from public.place_web_order($1,'Lakshmi','98765 43210',$2::jsonb,'Deliver after 6')`, [slug, JSON.stringify([{ id: p0.id, qty: 2, price: 1 }])]))[0];
  ok(o && o.order_no >= 1 && +o.total === +(p0.price * 2).toFixed(2), 'a visitor can place an order, priced from the shop\'s own list');
  const row = (await as('suresh', 'select * from web_orders where id=$1', [o.order_id]))[0];
  ok(row && row.status === 'new' && row.phone === '9876543210', 'staff see the new order');
  ok((await as('anita', 'select * from web_orders where id=$1', [o.order_id])).length === 0, 'another shop can\'t see it');
  ok(await anonFails(`select * from public.place_web_order($1,'X','12345',$2::jsonb)`, [slug, JSON.stringify([{ id: p0.id, qty: 1 }])]), 'a wrong mobile number is refused');
  ok(await anonFails(`select * from public.place_web_order('no-such-shop','X','9876543210',$1::jsonb)`, [JSON.stringify([{ id: p0.id, qty: 1 }])]), 'unknown shop is refused');
  ok(await anonFails(`select * from public.place_web_order($1,'X','9876543210','[]'::jsonb)`, [slug]), 'an empty order is refused');
  ok(await anonFails('update web_orders set status=\'declined\''), 'visitors can\'t change orders');
  ok(await fails('anita', `select public.web_order_set($1,'accepted')`, [o.order_id]), 'another shop can\'t acknowledge it');
  await as('suresh', `select public.web_order_set($1,'accepted')`, [o.order_id]);
  const r2 = (await as('ravi', 'select status, seen_by from web_orders where id=$1', [o.order_id]))[0];
  ok(r2.status === 'accepted' && r2.seen_by, 'acknowledging records who did it');
  for (let i = 0; i < 10; i++) await anon(`select * from public.place_web_order($1,'Spam','9000000001',$2::jsonb)`, [slug, JSON.stringify([{ id: p0.id, qty: 1 }])]).catch(() => {});
  ok(await anonFails(`select * from public.place_web_order($1,'Spam','9000000001',$2::jsonb)`, [slug, JSON.stringify([{ id: p0.id, qty: 1 }])]), 'one number can\'t flood the shop with orders');
  }
  {
  console.log('\nFree period');
  const st = (await as(null, 'select free_until, status, plan_id from stores where id=$1', [A]))[0];
  ok(st.free_until !== null, 'approved shops get a free period end date');
  ok(await fails('ravi', `update stores set free_until = current_date + 999 where id=$1`, [A]), 'a shop can\'t extend its own free period');
  await as(null, `update stores set plan_id='free', status='active', free_until = current_date - 1 where id=$1`, [A]);
  ok((await as('ravi', 'select public.free_ended($1) e', [A]))[0].e === true, 'a free shop past its end date is marked as ended');
  ok(await fails('suresh', `select * from public.create_bill($1, '[{"name":"After free","price":50,"qty":1,"gst_rate":5}]'::jsonb, 0, 'Cash', '', '')`, [A]), 'no new bills after the free period');
  ok((await as('ravi', 'select count(*)::int n from bills where store_id=$1', [A]))[0].n > 0, 'old bills are still there to see');
  await as('admin', `select public.admin_set_free_until($1, current_date + 7)`, [A]);
  ok((await as('ravi', 'select public.free_ended($1) e', [A]))[0].e === false, 'the admin can extend the free period');
  await as(null, `update stores set free_until = current_date - 5 where id=$1`, [A]);
  await as('admin', `select public.admin_set_plan($1, 'growth', 'active')`, [A]);
  ok((await as('ravi', 'select public.free_ended($1) e', [A]))[0].e === false, 'a paying shop is never blocked');
  await as('admin', 'select public.admin_set_free_days(14)');
  ok((await as(null, 'select public.free_days() d'))[0].d === 14, 'the admin can set the free days for new shops');
  ok(await fails('ravi', 'select public.admin_set_free_days(365)'), 'shops can\'t change the free days');
  await as(null, `update stores set free_until = current_date + 30 where id=$1`, [A]);
  ok((await as(null, `select max_bills, util_msgs, mkt_msgs from plans where id='free'`))[0].max_bills === 25, 'Free plan: 25 bills and 10 WhatsApp messages');
  // Free plan limits on a fresh shop (B)
  await as(null, `update plans set max_bills=25, util_msgs=10, mkt_msgs=0, max_customers=0 where id='free'`);
  await as(null, `update stores set plan_id='free', status='active', free_until = current_date + 7 where id=$1`, [B]);
  const fs0 = (await as('anita', 'select public.free_status($1) f', [B]))[0].f;
  ok(fs0.limited && fs0.free_plan && fs0.days_left === 7 && fs0.wa_max === 10, 'the shop sees days, bills and messages left');
  for (let i = fs0.wa_used; i < 10; i++) await as('anita', 'select public.use_free_wa($1)', [B]);
  ok(await fails('anita', 'select public.use_free_wa($1)', [B], 'WhatsApp messages in the Free plan'), 'the 11th WhatsApp message is refused');
  ok(await fails('anita', `update stores set free_wa_used = 0 where id=$1`, [B]), 'a shop can\'t reset its own message count');
  const have = (await as(null, 'select count(*)::int n from bills where store_id=$1', [B]))[0].n;
  for (let i = have; i < 25; i++) await as(null, `insert into bills(store_id, bill_no, subtotal, total, payment_mode) values ($1, 90000+${'$'}2, 1, 1, 'Cash')`, [B, i]);
  ok(await fails('anita', `select * from public.create_bill($1, '[{"name":"26th","price":10,"qty":1,"gst_rate":5}]'::jsonb, 0, 'Cash', '', '')`, [B]), 'the 26th bill on the Free plan is refused');
  const fa = (await as(null, `select text from alerts where store_id=$1 order by created_at`, [B])).map((r) => r.text).join(' | ');
  ok(/3 WhatsApp messages left/.test(fa) && /1 WhatsApp message left/.test(fa) && /All 10 free WhatsApp messages/.test(fa), 'owner is warned at 3, 1 and 0 free messages left');
  ok(/only 5 bills left/.test(fa) && /only 1 bill left/.test(fa) && /All 25 bills in the Free plan/.test(fa), 'owner is warned at 5, 1 and 0 free bills left');
  await as('admin', `select public.admin_set_plan($1, 'starter', 'active')`, [B]);
  await as(null, `update plans set util_msgs=20 where id='starter'`);
  await as(null, 'delete from alerts where store_id=$1', [B]);
  for (let i = 0; i < 20; i++) await as(null, `insert into messages(store_id, kind, category, channel, status) values ($1,'bill','util','api','sent')`, [B]);
  const ua = (await as(null, `select text from alerts where store_id=$1 order by created_at`, [B])).map((r) => r.text);
  ok(ua.length === 3 && /running low: 15 of 20/.test(ua[0]) && /almost used up: 18 of 20/.test(ua[1]) && /All 20 bill and reminder messages/.test(ua[2]), 'paid plans warn at 75%, 90% and 100% of messages');
  ok((await as('anita', 'select public.free_status($1) f', [B]))[0].f.limited === false, 'after paying, no free limits');
  ok((await as('anita', 'select public.use_free_wa($1) n', [B]))[0].n === null, 'paid shops aren\'t counted');
  }
  await as(null, 'delete from stores where id=$1', [A]);
  ok((await as(null, 'select count(*)::int n from stock_moves')).length === 1, 'deleting a whole store still works');

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
