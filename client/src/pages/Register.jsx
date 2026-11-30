import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext.jsx';
import ErrorBox from '../components/ErrorBox.jsx';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'PASSENGER' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await register(form);
      navigate('/');
    } catch (err) {
      setError(err);
      setSubmitting(false);
    }
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h2>Create an account</h2>

      <label htmlFor="name">Name</label>
      <input id="name" value={form.name} onChange={(e) => update('name', e.target.value)} required />

      <label htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        value={form.email}
        onChange={(e) => update('email', e.target.value)}
        required
      />

      <label htmlFor="password">Password (at least 8 characters)</label>
      <input
        id="password"
        type="password"
        value={form.password}
        onChange={(e) => update('password', e.target.value)}
        required
      />

      <label>I am a</label>
      <div className="choices">
        <label>
          <input
            type="radio"
            name="role"
            checked={form.role === 'PASSENGER'}
            onChange={() => update('role', 'PASSENGER')}
          />
          Passenger
        </label>
        <label>
          <input
            type="radio"
            name="role"
            checked={form.role === 'DRIVER'}
            onChange={() => update('role', 'DRIVER')}
          />
          Driver
        </label>
      </div>

      <ErrorBox error={error} />

      <div className="actions">
        <button type="submit" disabled={submitting}>
          {submitting ? 'Creating…' : 'Create account'}
        </button>
      </div>

      <p className="muted">
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </form>
  );
}