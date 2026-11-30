import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import PassengerDashboard from './pages/PassengerDashboard.jsx';
import DriverDashboard from './pages/DriverDashboard.jsx';

function homePath(user) {
  return user.role === 'DRIVER' ? '/driver' : '/passenger';
}

// Only logged-in users with the right role may see the page.
function RequireRole({ role, children }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to={homePath(user)} replace />;
  return children;
}

// Login and register are for people who are not logged in yet.
function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Loading…</p>;
  if (user) return <Navigate to={homePath(user)} replace />;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();

  return (
    <Layout>
      <Routes>
        <Route
          path="/"
          element={
            loading ? (
              <p className="center muted">Loading…</p>
            ) : (
              <Navigate to={user ? homePath(user) : '/login'} replace />
            )
          }
        />
        <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
        <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
        <Route
          path="/passenger"
          element={<RequireRole role="PASSENGER"><PassengerDashboard /></RequireRole>}
        />
        <Route
          path="/driver"
          element={<RequireRole role="DRIVER"><DriverDashboard /></RequireRole>}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}