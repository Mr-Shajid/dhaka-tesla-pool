import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import ErrorBox from '../components/ErrorBox.jsx';

const DEMO_PASSWORD = 'Passw0rd!23';
const DEMO_ACCOUNTS = [
  { label: 'Jashim (driver)', email: 'jashim@example.com' },
  { label: 'Nusrat', email: 'nusrat@example.com' },
  { label: 'Rafiq', email: 'rafiq@example.com' },
  { label: 'Shirin', email: 'shirin@example.com' },
];

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err);
      setSubmitting(false);
    }
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h2>Log in</h2>

      <label htmlFor="email">Email</label>
      <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />

      <label htmlFor="password">Password</label>
      <input
        id="password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
      />

      <ErrorBox error={error} />

      <div className="actions">
        <button type="submit" disabled={submitting}>
          {submitting ? 'Logging in…' : 'Log in'}
        </button>
      </div>

      <p className="muted">
        No account? <Link to="/register">Create one</Link>
      </p>

      <p className="muted" style={{ marginBottom: 0 }}>
        Demo accounts (password {DEMO_PASSWORD}):
      </p>
      <div className="demo">
        {DEMO_ACCOUNTS.map((account) => (
          <button
            key={account.email}
            type="button"
            className="secondary"
            onClick={() => {
              setEmail(account.email);
              setPassword(DEMO_PASSWORD);
            }}
          >
            {account.label}
          </button>
        ))}
      </div>
    </form>
  );
}