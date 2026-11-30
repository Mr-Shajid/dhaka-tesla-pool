import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import usePolling from '../hooks/usePolling.js';
import ErrorBox from '../components/ErrorBox.jsx';
import {
  ACTIVE_STATUSES,
  CANCELLABLE_STATUSES,
  STATUS_LABELS,
  STEPS,
  formatDateTime,
  formatTaka,
} from '../utils/format.js';

function FareTable({ fare }) {
  return (
    <table className="fare">
      <tbody>
        <tr>
          <td>Base fare</td>
          <td>{formatTaka(fare.baseFarePaisa)}</td>
        </tr>
        <tr>
          <td>Distance charge</td>
          <td>{formatTaka(fare.distanceChargePaisa)}</td>
        </tr>
        {fare.poolDiscountPaisa > 0 && (
          <tr className="discount">
            <td>Pool discount</td>
            <td>−{formatTaka(fare.poolDiscountPaisa)}</td>
          </tr>
        )}
        <tr className="total">
          <td>Total</td>
          <td>{formatTaka(fare.totalFarePaisa)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function RequestForm({ zones, onCreated }) {
  const [pickupZone, setPickupZone] = useState('');
  const [destinationZone, setDestinationZone] = useState('');
  const [seats, setSeats] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [estimate, setEstimate] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Show the fare as soon as pickup and destination are chosen.
  useEffect(() => {
    setEstimate(null);
    if (!pickupZone || !destinationZone || pickupZone === destinationZone) return;

    let cancelled = false;
    api('/bookings/estimate', {
      method: 'POST',
      body: { pickupZone, destinationZone, seats },
    })
      .then((data) => {
        if (!cancelled) {
          setEstimate(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });

    return () => {
      cancelled = true;
    };
  }, [pickupZone, destinationZone, seats]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api('/bookings', {
        method: 'POST',
        body: { pickupZone, destinationZone, seats, paymentMethod },
      });
      await onCreated();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  const sameZone = pickupZone && pickupZone === destinationZone;

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h2>Request a ride</h2>

      <div className="row">
        <div>
          <label htmlFor="pickup">Pickup</label>
          <select id="pickup" value={pickupZone} onChange={(e) => setPickupZone(e.target.value)} required>
            <option value="">Choose a zone</option>
            {zones.map((zone) => (
              <option key={zone.name} value={zone.name}>
                {zone.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="destination">Destination</label>
          <select
            id="destination"
            value={destinationZone}
            onChange={(e) => setDestinationZone(e.target.value)}
            required
          >
            <option value="">Choose a zone</option>
            {zones.map((zone) => (
              <option key={zone.name} value={zone.name}>
                {zone.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {sameZone && <p className="muted">Pickup and destination must be different zones.</p>}

      <label htmlFor="seats">Seats</label>
      <select id="seats" value={seats} onChange={(e) => setSeats(Number(e.target.value))}>
        <option value={1}>1 seat</option>
        <option value={2}>2 seats</option>
        <option value={3}>3 seats</option>
      </select>

      <label>Payment</label>
      <div className="choices">
        <label>
          <input
            type="radio"
            name="payment"
            checked={paymentMethod === 'CASH'}
            onChange={() => setPaymentMethod('CASH')}
          />
          Cash
        </label>
        <label>
          <input
            type="radio"
            name="payment"
            checked={paymentMethod === 'TESLAPAY'}
            onChange={() => setPaymentMethod('TESLAPAY')}
          />
          TeslaPay wallet
        </label>
      </div>

      {estimate && (
        <div className="estimate">
          <div>
            <span className="muted">Riding alone · {estimate.distanceKm} km</span>
            <strong>{formatTaka(estimate.solo.totalFarePaisa)}</strong>
          </div>
          <div className="best">
            <span className="muted">If another passenger shares</span>
            <strong>{formatTaka(estimate.pooled.totalFarePaisa)}</strong>
          </div>
        </div>
      )}

      <ErrorBox error={error} />

      <div className="actions">
        <button type="submit" disabled={submitting || !estimate}>
          {submitting ? 'Requesting…' : 'Request ride'}
        </button>
      </div>
    </form>
  );
}

function ActiveRide({ booking, events, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const stepIndex = STEPS.indexOf(booking.status);

  async function handleCancel() {
    if (!window.confirm('Cancel this ride?')) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/bookings/${booking.id}/cancel`, { method: 'POST' });
    } catch (err) {
      setError(err);
    } finally {
      await onChanged();
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="ride-head">
        <h2>
          {booking.pickupZone} → {booking.destinationZone}
        </h2>
        <span className={`badge ${booking.status}`}>{STATUS_LABELS[booking.status]}</span>
      </div>

      <ul className="steps" aria-label="Ride progress">
        {STEPS.map((step, index) => (
          <li key={step} className={index <= stepIndex ? 'done' : ''} title={STATUS_LABELS[step]} />
        ))}
      </ul>

      <p className="muted">
        {booking.seats} {booking.seats === 1 ? 'seat' : 'seats'} · {booking.distanceKm} km ·{' '}
        {booking.paymentMethod === 'CASH' ? 'Cash' : 'TeslaPay'}
      </p>

      <FareTable fare={booking.fare} />

      {booking.fare.poolDiscountPaisa === 0 && booking.status !== 'STARTED' && (
        <p className="muted">Your fare drops by 25% if another passenger shares the Tesla.</p>
      )}

      <ErrorBox error={error} />

      {CANCELLABLE_STATUSES.includes(booking.status) && (
        <div className="actions">
          <button type="button" className="danger" onClick={handleCancel} disabled={busy}>
            {busy ? 'Cancelling…' : 'Cancel ride'}
          </button>
        </div>
      )}

      {events.length > 0 && (
        <>
          <h2 style={{ marginTop: 20 }}>What happened</h2>
          <ul className="timeline">
            {events.map((event, index) => (
              <li key={index}>
                {STATUS_LABELS[event.toStatus]} · <span className="muted">{formatDateTime(event.at)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default function PassengerDashboard() {
  const { refreshUser } = useAuth();
  const [zones, setZones] = useState([]);
  const [bookings, setBookings] = useState(null); // null means "still loading"
  const [events, setEvents] = useState([]);
  const [error, setError] = useState(null);
  const hadActiveRide = useRef(false);

  const active = bookings ? bookings.find((b) => ACTIVE_STATUSES.includes(b.status)) : null;
  const history = bookings ? bookings.filter((b) => !ACTIVE_STATUSES.includes(b.status)) : [];

  useEffect(() => {
    api('/zones')
      .then((data) => setZones(data.zones))
      .catch(setError);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api('/bookings');
      setBookings(data.bookings);

      const current = data.bookings.find((b) => ACTIVE_STATUSES.includes(b.status));
      if (current) {
        const timeline = await api(`/bookings/${current.id}/events`);
        setEvents(timeline.events);
      } else {
        setEvents([]);
      }

      // A finished ride may have changed the TeslaPay balance.
      if (hadActiveRide.current && !current) refreshUser();
      hadActiveRide.current = Boolean(current);
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [refreshUser]);

  usePolling(refresh, 4000);

  return (
    <>
      <h1>Your ride</h1>
      <ErrorBox error={error} />

      {bookings === null && !error && <p className="center muted">Loading your rides…</p>}

      {bookings !== null && !active && <RequestForm zones={zones} onCreated={refresh} />}
      {active && <ActiveRide booking={active} events={events} onChanged={refresh} />}

      {bookings !== null && (
        <div className="card">
          <h2>Past rides</h2>
          {history.length === 0 && <p className="muted">No past rides yet.</p>}
          {history.map((booking) => (
            <div className="history-item" key={booking.id}>
              <div>
                {booking.pickupZone} → {booking.destinationZone}
                <div className="muted">{formatDateTime(booking.createdAt)}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className={`badge ${booking.status}`}>{STATUS_LABELS[booking.status]}</span>
                {booking.status === 'COMPLETED' && (
                  <div>{formatTaka(booking.fare.totalFarePaisa)}</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}