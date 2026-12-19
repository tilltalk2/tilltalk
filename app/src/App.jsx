import { installWaGate } from './lib/freeplan.jsx';
import { AppIcon, AuthTop } from './lib/brand.jsx';
import { ThemeButton } from './lib/lookui.jsx';
import { logOut } from './lib/session.jsx';
import { t as tr } from './lib/i18n.js';
import { Routes, Route, NavLink, Navigate, Link, useNavigate } from 'react-router-dom';
import { useSession } from './lib/session.jsx';
import { Icon } from './lib/ui.jsx';
import { supabase, mobileFromEmail } from './lib/supabase.js';
import Login from './pages/Login.jsx';
import WebOrders from './pages/WebOrders.jsx';
import Landing from './pages/Landing.jsx';
import { Privacy, Terms } from './pages/Legal.jsx';
import Help, { SetupSheet } from './pages/Help.jsx';
import Register from './pages/Register.jsx';
import Home from './pages/Home.jsx';
import NewBill from './pages/NewBill.jsx';
import BillView from './pages/BillView.jsx';
import Customers from './pages/Customers.jsx';
import CustomerView from './pages/CustomerView.jsx';
import Settings from './pages/Settings.jsx';
import Admin from './pages/Admin.jsx';
import Reminders from './pages/Reminders.jsx';
import Offers, { OfferView } from './pages/Offers.jsx';
import Orders, { OrderView } from './pages/Orders.jsx';
import CashBook from './pages/CashBook.jsx';
import Alerts from './pages/Alerts.jsx';
import ImportCustomers from './pages/ImportCustomers.jsx';
import Stock, { StockItem, NewPurchase, PurchaseView } from './pages/Stock.jsx';
import GstReport from './pages/GstReport.jsx';
import Branches from './pages/Branches.jsx';
import Pay from './pages/Pay.jsx';
import { PrintDoc, PrintKot, PrintKhata } from './pages/Print.jsx';
import Approvals from './pages/Approvals.jsx';
import { DaySummary, Insights } from './pages/Insights.jsx';
const Backup = lazy(() => import('./pages/Backup.jsx'));
import Vouchers from './pages/Vouchers.jsx';
import Tables from './pages/Tables.jsx';
import Appointments from './pages/Appointments.jsx';
import Expiring from './pages/Expiring.jsx';
import School from './pages/School.jsx';
import { Shop, Book, Feedback, MyAccount, Join } from './pages/Public.jsx';
import Pnl from './pages/Pnl.jsx';
import Transfers from './pages/Transfers.jsx';
import UpiMatch from './pages/UpiMatch.jsx';
import Labels from './pages/Labels.jsx';
import Reorder from './pages/Reorder.jsx';
import ProductImport from './pages/ProductImport.jsx';
import Deliveries from './pages/Deliveries.jsx';
import Salary from './pages/Salary.jsx';
import Warranty from './pages/Warranty.jsx';
import OfflineBar from './lib/OfflineBar.jsx';
import { LANGS, langChosen, setLang } from './lib/i18n.js';
import { useState, lazy, Suspense } from 'react';

// First time on this phone after logging in: pick the app's language.
function PickLanguage() {
  const [open, setOpen] = useState(!langChosen());
  if (!open) return null;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Choose your language">
      <div className="card">
        <h3>Choose your language · भाषा चुनें</h3>
        <div className="tools">
          {LANGS.map(([k, l]) => <button key={k} className="btn ghost" onClick={() => { setLang(k); setOpen(false); }}>{l}</button>)}
        </div>
        <p className="small mut" style={{ margin: 0 }}>You can change it any time in Settings → Language.</p>
      </div>
    </div>
  );
}
import Quotes, { QuoteView } from './pages/Quotes.jsx';
import StaffReport from './pages/StaffReport.jsx';

export default function App() {
  const s = useSession();
  const nav = useNavigate();
  if (location.pathname === '/pay') return <Pay />;
  if (location.pathname === '/fb') return <Feedback />;
  if (location.pathname === '/me') return <MyAccount />;
  if (location.pathname === '/privacy') return <Privacy />;
  if (location.pathname === '/terms') return <Terms />;
  if (location.pathname === '/setup-sheet') return <SetupSheet />;
  if (location.pathname.startsWith('/join/')) return <Join />;
  if (location.pathname.startsWith('/shop/')) return <Shop />;
  if (location.pathname.startsWith('/book/')) return <Book />;
  if (s.loading) return <div className="center"><p className="mut">Loading TillTalk…</p></div>;

  if (!s.user) {
    return (
      <Routes>
        <Route path="/register" element={<Register />} />
        <Route path="/login" element={<Login />} />
        <Route path="/help" element={<Help standalone />} />
        {/* the installed app opens straight to login; a browser visitor sees the website */}
        <Route path="/" element={window.matchMedia?.('(display-mode: standalone)').matches ? <Login /> : <Landing />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  if (s.locked && !s.isAdmin) {
    return (
      <div className="center">
        <AuthTop home={false} />
        <div className="card" style={{ maxWidth: 440, textAlign: 'left' }}>
          {s.locked.why === 'pending' ? <>
            <h2>Waiting for approval</h2>
            <p className="mut" style={{ margin: 0 }}>Thanks for registering{s.locked.name ? ` ${s.locked.name}` : ''}. TillTalk checks every new store before it goes live, usually within one working day.</p>
            <p className="small mut" style={{ margin: 0 }}>Once approved you can start billing straight away. Tap Check again any time.</p>
          </> : s.locked.why === 'blocked' ? <>
            <h2>Login switched off</h2>
            <p className="mut" style={{ margin: 0 }}>Your store owner has switched off this login{s.locked.name ? ` for ${s.locked.name}` : ''}. Please ask them to switch it back on.</p>
          </> : <>
            <h2>Account on hold</h2>
            <p className="mut" style={{ margin: 0 }}>{s.locked.name || 'This store'}'s TillTalk account is on hold, so it can't be used right now. Your data is safe.</p>
            <p className="small mut" style={{ margin: 0 }}>Store owners: please contact TillTalk support. Staff: please ask your store owner.</p>
          </>}
          <button className="btn" onClick={() => s.refresh()}>Check again</button>
          <button className="btn ghost" onClick={logOut}>{tr('Log out')}</button>
        </div>
      </div>
    );
  }
  if (!s.store && !s.isAdmin && !mobileFromEmail(s.user.email)) {
    // Signed in with an email (meant for the TillTalk admin) but no admin rights.
    return (
      <div className="center">
        <AuthTop home={false} />
        <div className="card" style={{ maxWidth: 440, textAlign: 'left' }}>
          <h2>No admin access yet</h2>
          <p className="mut" style={{ margin: 0 }}>You're logged in as {s.user.email}, but this login isn't a TillTalk admin, and it isn't linked to a store.</p>
          <p className="small mut" style={{ margin: 0 }}>Add it to the platform_admins table in Supabase (see SETUP.md, step 4), then tap Check again.</p>
          <button className="btn" onClick={() => s.refresh()}>Check again</button>
          <button className="btn ghost" onClick={logOut}>{tr('Log out')}</button>
        </div>
      </div>
    );
  }
  if (!s.store) {
    return (
      <Routes>
        <Route path="/admin" element={s.isAdmin ? <Admin /> : <Navigate to="/" />} />
        <Route path="/admin/:section" element={s.isAdmin ? <Admin /> : <Navigate to="/" />} />
        <Route path="*" element={s.isAdmin ? <Navigate to="/admin" /> : <Register finishing />} />
      </Routes>
    );
  }
  if (s.store) installWaGate();
  if (location.pathname.startsWith('/print/')) {
    return (
      <Routes>
        <Route path="/print/kot/:id" element={<PrintKot />} />
        <Route path="/print/khata/:id" element={<PrintKhata />} />
        <Route path="/print/:kind/:id" element={<PrintDoc />} />
      </Routes>
    );
  }
  return (
    <>
      <OfflineBar />
      <PickLanguage />
      <header className="top">
        <Link to="/" aria-label="Home" className="toplogo"><AppIcon size={36} /></Link>
        <div className="grow">
          <div className="small mut">{s.me?.name || 'You'} · {s.role === 'owner' ? 'Owner' : s.role === 'manager' ? 'Manager' : 'Cashier'}</div>
          {s.stores?.length > 1
            ? <select className="storepick" value={s.store.id} aria-label="Switch branch" onChange={(e) => { s.switchStore(e.target.value); nav('/'); }}>
                {s.stores.map((x) => <option key={x.id} value={x.id}>{x.name}{x.city ? ` (${x.city})` : ''}</option>)}
              </select>
            : <h1>{s.store.name}</h1>}
        </div>
        <ThemeButton />
        {s.isAdmin && <Link className="btn ghost fixed" to="/admin">Admin</Link>}
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/bill/new" element={<NewBill key="new" />} />
          <Route path="/bill/:id/edit" element={<NewBill key="edit" />} />
          <Route path="/bill/:id" element={<BillView />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/import" element={s.can('settings') ? <ImportCustomers /> : <Navigate to="/customers" />} />
          <Route path="/customers/:id" element={<CustomerView />} />
          <Route path="/stock" element={<Stock />} />
          <Route path="/stock/item/:id" element={<StockItem />} />
          <Route path="/stock/purchase/new" element={s.can('settings') ? <NewPurchase /> : <Navigate to="/stock" />} />
          <Route path="/stock/purchase/:id" element={s.can('settings') ? <PurchaseView /> : <Navigate to="/stock" />} />
          <Route path="/quotes" element={<Quotes />} />
          <Route path="/branches" element={s.role === 'owner' ? <Branches /> : <Navigate to="/" />} />
          <Route path="/quotes/:id" element={<QuoteView />} />
          <Route path="/staff-report" element={s.can('settings') ? <StaffReport /> : <Navigate to="/" />} />
          <Route path="/gst" element={s.can('settings') ? <GstReport /> : <Navigate to="/" />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/:section" element={<Settings />} />
          <Route path="/reminders" element={<Reminders />} />
          <Route path="/offers" element={<Offers />} />
          <Route path="/offers/:id" element={<OfferView />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/:id" element={<OrderView />} />
          <Route path="/cash" element={<CashBook />} />
          <Route path="/alerts" element={s.role === 'owner' ? <Alerts /> : <Navigate to="/" />} />
          <Route path="/admin" element={s.isAdmin ? <Admin /> : <Navigate to="/" />} />
        <Route path="/admin/:section" element={s.isAdmin ? <Admin /> : <Navigate to="/" />} />
          <Route path="/approvals" element={s.can('settings') ? <Approvals /> : <Navigate to="/" />} />
          <Route path="/summary" element={s.can('settings') ? <DaySummary /> : <Navigate to="/" />} />
          <Route path="/insights" element={s.can('settings') ? <Insights /> : <Navigate to="/" />} />
          <Route path="/backup" element={s.role === 'owner' ? <Suspense fallback={<p className="mut">Loading…</p>}><Backup /></Suspense> : <Navigate to="/" />} />
          <Route path="/vouchers" element={<Vouchers />} />
          <Route path="/tables" element={<Tables />} />
          <Route path="/appointments" element={<Appointments />} />
          <Route path="/expiring" element={<Expiring />} />
          <Route path="/school" element={<School />} />
          <Route path="/labels" element={s.can('settings') ? <Labels /> : <Navigate to="/" />} />
          <Route path="/reorder" element={<Reorder />} />
          <Route path="/products/import" element={s.can('settings') ? <ProductImport /> : <Navigate to="/" />} />
          <Route path="/deliveries" element={<Deliveries />} />
          <Route path="/online-orders" element={<WebOrders />} />
          <Route path="/salary" element={s.role === 'owner' ? <Salary /> : <Navigate to="/" />} />
          <Route path="/warranty" element={<Warranty />} />
          <Route path="/help" element={<Help />} />
          <Route path="/login" element={<Navigate to="/" />} />
          <Route path="/pnl" element={s.can('settings') ? <Pnl /> : <Navigate to="/" />} />
          <Route path="/transfers" element={s.can('settings') ? <Transfers /> : <Navigate to="/" />} />
          <Route path="/upi-match" element={s.can('settings') ? <UpiMatch /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      <nav className="tabs">
        <NavLink to="/" end><Icon.home /><span>{tr('Home')}</span></NavLink>
        <NavLink to="/bill/new"><Icon.bill /><span>{tr('New bill')}</span></NavLink>
        <NavLink to="/customers"><Icon.cust /><span>{tr('Customers')}</span></NavLink>
        <NavLink to="/settings"><Icon.gear /><span>{tr('Settings')}</span></NavLink>
      </nav>
    </>
  );
}
