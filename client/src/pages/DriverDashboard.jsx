import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import usePolling from '../hooks/usePolling.js';
import ErrorBox from '../components/ErrorBox.jsx';
import { POOL_LABELS, formatDateTime, formatTaka } from '../utils/format.js';

const PASSENGER_LABELS = {
  MATCHED: 'Assigned',
  DRIVER_ARRIVED: 'At pickup',
  STARTED: 'On board',
  COMPLETED: 'Dropped off',
};

function RegisterTeslaForm({ onDone }) {
  const [form, setForm] = useState({ name: '', plateNo: '', capacity: 3 });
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
      await api('/driver/tesla', {
        method: 'POST',
        body: { name: form.name, plateNo: form.plateNo, capacity: Number(form.capacity) },
      });
      await onDone();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h2>Register your Tesla</h2>
      <p className="muted">You need a Tesla before you can accept rides.</p>

      <label htmlFor="teslaName">Name</label>
      <input id="teslaName" value={form.name} onChange={(e) => update('name', e.target.value)} required />

      <label htmlFor="plate">Plate number</label>
      <input id="plate" value={form.plateNo} onChange={(e) => update('plateNo', e.target.value)} required />

      <label htmlFor="capacity">Passenger seats</label>
      <select id="capacity" value={form.capacity} onChange={(e) => update('capacity', e.target.value)}>
        {[1, 2, 3, 4, 5, 6].map((count) => (
          <option key={count} value={count}>
            {count}
          </option>
        ))}
      </select>

      <ErrorBox error={error} />

      <div className="actions">
        <button type="submit" disabled={submitting}>
          {submitting ? 'Saving…' : 'Register Tesla'}
        </button>
      </div>
    </form>
  );
}

function Seats({ capacity, available }) {
  const taken = capacity - available;
  return (
    <div className="seats">
      {Array.from({ length: capacity }, (_, index) => (
        <span key={index} className={index < taken ? 'seat taken' : 'seat'} />
      ))}
      <span className="muted">
        {taken} of {capacity} seats taken
      </span>
    </div>
  );
}

function PoolCard({ pool, busy, onAction }) {
  const total = pool.passengers.reduce((sum, passenger) => sum + passenger.totalFarePaisa, 0);
  const beforeTrip = pool.status === 'ACCEPTED' || pool.status === 'DRIVER_ARRIVED';

  return (
    <div className="card">
      <div className="ride-head">
        <h2>Current pool · pickup {pool.pickupZone}</h2>
        <span className={`badge ${pool.status}`}>{POOL_LABELS[pool.status]}</span>
      </div>

      <Seats capacity={pool.seatCapacity} available={pool.seatsAvailable} />

      {pool.passengers.map((passenger) => (
        <div className="history-item" key={passenger.bookingId}>
          <div>
            <strong>{passenger.passengerName}</strong>
            <div className="muted">
              to {passenger.destinationZone} · {passenger.seats} {passenger.seats === 1 ? 'seat' : 'seats'}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div>{formatTaka(passenger.totalFarePaisa)}</div>
            <div className="muted">{PASSENGER_LABELS[passenger.status] || passenger.status}</div>
          </div>
        </div>
      ))}

      <p className="muted">Trip total {formatTaka(total)}</p>

      <div className="actions">
        {pool.status === 'ACCEPTED' && (
          <button type="button" disabled={busy} onClick={() => onAction('arrive')}>
            I&apos;ve arrived at pickup
          </button>
        )}
        {pool.status === 'DRIVER_ARRIVED' && (
          <button type="button" disabled={busy} onClick={() => onAction('start')}>
            Start trip
          </button>
        )}
        {pool.status === 'STARTED' && (
          <button type="button" disabled={busy} onClick={() => onAction('complete')}>
            Complete trip
          </button>
        )}
        {beforeTrip && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() =>
              onAction('cancel', 'Cancel this pool? Your passengers will go back to waiting.')
            }
          >
            Cancel pool
          </button>
        )}
      </div>
    </div>
  );
}

export default function DriverDashboard() {
  const [loaded, setLoaded] = useState(false);
  const [tesla, setTesla] = useState(null);
  const [pool, setPool] = useState(null);
  const [requests, setRequests] = useState([]);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const hadPool = useRef(false);

  const loadHistory = useCallback(async () => {
    try {
      const data = await api('/driver/history');
      setHistory(data.pools);
    } catch (err) {
      setError(err);
    }
  }, []);

  const refresh = useCallback(async () => {
    let data;
    try {
      data = await api('/driver/tesla');
    } catch (err) {
      if (err.status === 404) {
        // This driver has not registered a Tesla yet.
        setTesla(null);
        setPool(null);
        setRequests([]);
        setLoaded(true);
        setError(null);
      } else {
        setError(err);
      }
      return;
    }

    setTesla(data.tesla);
    setPool(data.pool);
    setLoaded(true);

    try {
      const canAccept = data.tesla.isOnline && (!data.pool || data.pool.status === 'ACCEPTED');
      if (canAccept) {
        const waiting = await api('/driver/requests');
        setRequests(waiting.requests);
      } else {
        setRequests([]);
      }
      setError(null);
    } catch (err) {
      setError(err);
    }

    // A pool just ended: reload the history list.
    if (hadPool.current && !data.pool) loadHistory();
    hadPool.current = Boolean(data.pool);
  }, [loadHistory]);

  usePolling(refresh, 4000);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function runAction(request, confirmMessage) {
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    setBusy(true);
    setActionError(null);
    try {
      await request();
    } catch (err) {
      setActionError(err);
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  function poolAction(action, confirmMessage) {
    return runAction(() => api(`/driver/pool/${action}`, { method: 'POST' }), confirmMessage);
  }

  function acceptRequest(bookingId) {
    return runAction(() => api(`/driver/bookings/${bookingId}/accept`, { method: 'POST' }));
  }

  function toggleOnline() {
    return runAction(() =>
      api(tesla.isOnline ? '/driver/offline' : '/driver/online', { method: 'POST' })
    );
  }

  const showRequests = tesla && (!pool || pool.status === 'ACCEPTED');

  return (
    <>
      <h1>Driver</h1>
      <ErrorBox error={error} />
      {!loaded && !error && <p className="center muted">Loading…</p>}

      {loaded && !tesla && <RegisterTeslaForm onDone={refresh} />}

      {loaded && tesla && (
        <>
          <div className="card">
            <div className="tesla-head">
              <div>
                <h2 style={{ marginBottom: 2 }}>{tesla.name}</h2>
                <span className="muted">
                  {tesla.plateNo} · {tesla.capacity} seats
                </span>
              </div>
              <div>
                <span className={`badge ${tesla.isOnline ? 'ONLINE' : 'OFFLINE'}`}>
                  {tesla.isOnline ? 'Online' : 'Offline'}
                </span>{' '}
                <button type="button" className="secondary" disabled={busy} onClick={toggleOnline}>
                  {tesla.isOnline ? 'Go offline' : 'Go online'}
                </button>
              </div>
            </div>
          </div>

          <ErrorBox error={actionError} />

          {pool && <PoolCard pool={pool} busy={busy} onAction={poolAction} />}

          {showRequests && (
            <div className="card">
              <h2>{pool ? 'Add another passenger' : 'Waiting requests'}</h2>

              {!tesla.isOnline && (
                <p className="muted">You are offline. Go online to see ride requests.</p>
              )}
              {tesla.isOnline && requests.length === 0 && (
                <p className="muted">No ride requests right now. This list refreshes by itself.</p>
              )}

              {tesla.isOnline &&
                requests.map((request) => (
                  <div className="history-item" key={request.id}>
                    <div>
                      <strong>{request.passengerName}</strong>
                      <div className="muted">
                        {request.pickupZone} → {request.destinationZone} · {request.seats}{' '}
                        {request.seats === 1 ? 'seat' : 'seats'} · {formatTaka(request.totalFarePaisa)}
                      </div>
                    </div>
                    <button type="button" disabled={busy} onClick={() => acceptRequest(request.id)}>
                      {pool ? 'Add to my Tesla' : 'Accept'}
                    </button>
                  </div>
                ))}
            </div>
          )}

          <div className="card">
            <h2>Past pools</h2>
            {history.length === 0 && <p className="muted">No finished pools yet.</p>}
            {history.map((past) => (
              <div className="history-item" key={past.id}>
                <div>
                  {past.passengers.length > 0
                    ? past.passengers.map((passenger) => passenger.passengerName).join(', ')
                    : 'No passengers'}
                  <div className="muted">
                    {past.pickupZone}
                    {past.completedAt ? ` · ${formatDateTime(past.completedAt)}` : ''}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={`badge ${past.status}`}>{POOL_LABELS[past.status]}</span>
                  {past.status === 'COMPLETED' && (
                    <div>
                      {formatTaka(
                        past.passengers.reduce((sum, passenger) => sum + passenger.totalFarePaisa, 0)
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}