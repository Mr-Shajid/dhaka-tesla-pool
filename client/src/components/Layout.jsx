import { useAuth } from '../AuthContext.jsx';
import { formatTaka } from '../utils/format.js';

export default function Layout({ children }) {
  const { user, logout } = useAuth();

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Dhaka Tesla Pool</span>
        {user && (
          <div className="userbox">
            <span>
              {user.name} · {user.role === 'DRIVER' ? 'Driver' : 'Passenger'}
            </span>
            {user.role === 'PASSENGER' && (
              <span className="wallet">TeslaPay {formatTaka(user.walletPaisa)}</span>
            )}
            <button type="button" className="link" onClick={logout}>
              Log out
            </button>
          </div>
        )}
      </header>
      <main className="content">{children}</main>
    </div>
  );
}