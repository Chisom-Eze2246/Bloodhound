import { Link, Route, Routes } from 'react-router-dom';
import { TopBar } from './components/TopBar';
import { Dashboard } from './pages/Dashboard';
import { Landing } from './pages/Landing';
import { LiveScan } from './pages/LiveScan';
import { Scan } from './pages/Scan';
import { SignIn } from './pages/SignIn';

export function App() {
  return (
    <>
      <TopBar />
      <main>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/demo/scan" element={<Scan />} />
          <Route path="/demo" element={<Dashboard mode="demo" />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/dashboard" element={<Dashboard mode="live" />} />
          <Route path="/scan" element={<LiveScan />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}

function NotFound() {
  return (
    <div className="wrap center-page">
      <h1 className="dash-title">Lost the scent.</h1>
      <p className="muted">That page doesn't exist.</p>
      <Link className="btn" to="/">
        Back home
      </Link>
    </div>
  );
}
