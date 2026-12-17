import { Routes, Route, NavLink, Navigate, Link } from 'react-router-dom';
import { useSession } from './lib/session.jsx';
import { Icon } from './lib/ui.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Home from './pages/Home.jsx';
import NewBill from './pages/NewBill.jsx';
import BillView from './pages/BillView.jsx';
import Customers from './pages/Customers.jsx';
import CustomerView from './pages/CustomerView.jsx';
import Settings from './pages/Settings.jsx';
import Admin from './pages/Admin.jsx';

export default function App() {
  const s = useSession();
  if (s.loading) return <div className="center"><p className="mut">Loading TillTalk…</p></div>;

  if (!s.user) {
    return (
      <Routes>
        <Route path="/register" element={<Register />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  if (!s.store) {
    return (
      <Routes>
        <Route path="/admin" element={s.isAdmin ? <Admin /> : <Navigate to="/" />} />
        <Route path="*" element={s.isAdmin ? <Navigate to="/admin" /> : <Register finishing />} />
      </Routes>
    );
  }
  return (
    <>
      <header className="top">
        <div className="grow">
          <div className="small mut">{s.me?.name || 'You'} · {s.role === 'owner' ? 'Owner' : s.role === 'manager' ? 'Manager' : 'Cashier'}</div>
          <h1>{s.store.name}</h1>
        </div>
        {s.isAdmin && <Link className="btn ghost fixed" to="/admin">Admin</Link>}
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/bill/new" element={<NewBill key="new" />} />
          <Route path="/bill/:id/edit" element={<NewBill key="edit" />} />
          <Route path="/bill/:id" element={<BillView />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerView />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin" element={s.isAdmin ? <Admin /> : <Navigate to="/" />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      <nav className="tabs">
        <NavLink to="/" end><Icon.home /><span>Home</span></NavLink>
        <NavLink to="/bill/new"><Icon.bill /><span>New bill</span></NavLink>
        <NavLink to="/customers"><Icon.cust /><span>Customers</span></NavLink>
        <NavLink to="/settings"><Icon.gear /><span>Settings</span></NavLink>
      </nav>
    </>
  );
}
