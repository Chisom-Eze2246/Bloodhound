import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { hasBackend } from '../lib/supabase';
import { Logo } from './Logo';

export function TopBar() {
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <header className="topbar">
      <div className="wrap topbar-inner">
        <Link to="/" className="brand" aria-label="Bloodhound home">
          <Logo />
        </Link>
        <nav className="topnav">
          {user ? (
            <>
              {pathname !== '/dashboard' && (
                <Link className="link" to="/dashboard">
                  Dashboard
                </Link>
              )}
              <button
                className="btn btn-ghost btn-sm"
                onClick={async () => {
                  await signOut();
                  navigate('/');
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              {hasBackend && pathname !== '/signin' && (
                <Link className="link" to="/signin">
                  Sign in
                </Link>
              )}
              {!pathname.startsWith('/demo') && (
                <Link className="btn btn-sm" to="/demo/scan">
                  Try the demo
                </Link>
              )}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
