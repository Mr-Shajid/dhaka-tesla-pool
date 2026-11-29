const Booking = require('../src/models/Booking');
const Pool = require('../src/models/Pool');
const Tesla = require('../src/models/Tesla');
const User = require('../src/models/User');
const { canTransitionPool } = require('../src/constants/transitions');
const { registerUser } = require('./helpers/auth');
const { connectTestDB, clearDB, closeDB } = require('./helpers/db');
const {
  setupCast,
  call,
  requestRide,
  acceptRide,
  nusratTrip,
  rafiqTrip,
} = require('./helpers/scenario');

beforeAll(async () => {
  await connectTestDB();
  await Pool.init();
  await Booking.init();
  await Tesla.init();
});
afterEach(clearDB);
afterAll(closeDB);

const kamal = {
  name: 'Kamal',
  email: 'kamal@example.com',
  password: 'Passw0rd!23',
  role: 'DRIVER',
};

// Nusrat and Rafiq are both waiting, and Jashim is online.
async function bothRequested(ctx, nusratExtra = {}) {
  const nusratRes = await requestRide(ctx.tokens.nusrat, { ...nusratTrip, ...nusratExtra });
  const rafiqRes = await requestRide(ctx.tokens.rafiq, rafiqTrip);
  await call('post', '/api/driver/online', ctx.tokens.jashim);
  return { nusratId: nusratRes.body.booking.id, rafiqId: rafiqRes.body.booking.id };
}

// Jashim accepts Rafiq (opens the pool) and then Nusrat (joins it).
async function poolWithBoth(ctx, nusratExtra = {}) {
  const ids = await bothRequested(ctx, nusratExtra);
  await acceptRide(ctx, ids.rafiqId);
  await acceptRide(ctx, ids.nusratId);
  return ids;
}

function step(ctx, action) {
  return call('post', `/api/driver/pool/${action}`, ctx.tokens.jashim);
}

describe('pool state machine', () => {
  it('allows the normal journey', () => {
    expect(canTransitionPool('ACCEPTED', 'DRIVER_ARRIVED')).toBe(true);
    expect(canTransitionPool('DRIVER_ARRIVED', 'STARTED')).toBe(true);
    expect(canTransitionPool('STARTED', 'COMPLETED')).toBe(true);
  });

  it('rejects skipping stages and going backwards', () => {
    expect(canTransitionPool('ACCEPTED', 'STARTED')).toBe(false);
    expect(canTransitionPool('ACCEPTED', 'COMPLETED')).toBe(false);
    expect(canTransitionPool('DRIVER_ARRIVED', 'ACCEPTED')).toBe(false);
    expect(canTransitionPool('STARTED', 'CANCELLED')).toBe(false);
    expect(canTransitionPool('COMPLETED', 'STARTED')).toBe(false);
    expect(canTransitionPool('CANCELLED', 'ACCEPTED')).toBe(false);
  });
});

describe('driver and Tesla', () => {
  it('shows Jashim his Tesla Bullet with 3 seats, offline at first', async () => {
    const ctx = await setupCast();
    const res = await call('get', '/api/driver/tesla', ctx.tokens.jashim);

    expect(res.statusCode).toBe(200);
    expect(res.body.tesla).toMatchObject({ name: 'Bullet', capacity: 3, isOnline: false });
    expect(res.body.pool).toBeNull();
  });

  it('keeps passengers out of the driver endpoints', async () => {
    const ctx = await setupCast();
    const res = await call('get', '/api/driver/tesla', ctx.tokens.nusrat);
    expect(res.statusCode).toBe(403);
  });

  it('lets a new driver register one Tesla and no more', async () => {
    const { token } = await registerUser(kamal);

    const before = await call('get', '/api/driver/tesla', token);
    expect(before.statusCode).toBe(404);

    const created = await call('post', '/api/driver/tesla', token, {
      name: 'Thunder',
      plateNo: 'DHAKA METRO-GA-11-2020',
      capacity: 4,
    });
    expect(created.statusCode).toBe(201);
    expect(created.body.tesla.capacity).toBe(4);

    const again = await call('post', '/api/driver/tesla', token, {
      name: 'Second',
      plateNo: 'DHAKA METRO-GA-11-3030',
      capacity: 4,
    });
    expect(again.statusCode).toBe(409);
  });

  it('rejects a Tesla with zero seats', async () => {
    const { token } = await registerUser(kamal);
    const res = await call('post', '/api/driver/tesla', token, {
      name: 'Thunder',
      plateNo: 'DHAKA METRO-GA-11-2020',
      capacity: 0,
    });
    expect(res.statusCode).toBe(400);
  });

  it('lets Jashim go online and offline', async () => {
    const ctx = await setupCast();

    const online = await call('post', '/api/driver/online', ctx.tokens.jashim);
    expect(online.body.tesla.isOnline).toBe(true);

    const offline = await call('post', '/api/driver/offline', ctx.tokens.jashim);
    expect(offline.body.tesla.isOnline).toBe(false);
  });

  it('does not let Jashim go offline while he has an active pool', async () => {
    const ctx = await setupCast();
    const ids = await bothRequested(ctx);
    await acceptRide(ctx, ids.rafiqId);

    const res = await call('post', '/api/driver/offline', ctx.tokens.jashim);
    expect(res.statusCode).toBe(409);
  });
});

describe('seeing and accepting requests', () => {
  it('shows nothing and refuses to accept while offline', async () => {
    const ctx = await setupCast();
    const nusratRes = await requestRide(ctx.tokens.nusrat, nusratTrip);

    const list = await call('get', '/api/driver/requests', ctx.tokens.jashim);
    const accept = await acceptRide(ctx, nusratRes.body.booking.id);

    expect(list.statusCode).toBe(409);
    expect(accept.statusCode).toBe(409);
  });

  it('shows Jashim the waiting requests with passenger names', async () => {
    const ctx = await setupCast();
    await bothRequested(ctx);

    const res = await call('get', '/api/driver/requests', ctx.tokens.jashim);

    expect(res.statusCode).toBe(200);
    expect(res.body.requests.map((request) => request.passengerName).sort()).toEqual([
      'Nusrat',
      'Rafiq',
    ]);
  });

  it('opens a pool when Jashim accepts Rafiq, then Nusrat joins it at pooled fares', async () => {
    const ctx = await setupCast();
    const ids = await bothRequested(ctx);

    const first = await acceptRide(ctx, ids.rafiqId);
    expect(first.statusCode).toBe(200);
    expect(first.body.pool.status).toBe('ACCEPTED');
    expect(first.body.pool.seatsAvailable).toBe(2);

    const second = await acceptRide(ctx, ids.nusratId);
    expect(second.statusCode).toBe(200);
    expect(second.body.pool.seatsAvailable).toBe(1);
    expect(second.body.pool.passengers.map((p) => p.passengerName).sort()).toEqual([
      'Nusrat',
      'Rafiq',
    ]);

    const nusratView = await call('get', `/api/bookings/${ids.nusratId}`, ctx.tokens.nusrat);
    expect(nusratView.body.booking.status).toBe('MATCHED');
    expect(nusratView.body.booking.fare.totalFarePaisa).toBe(9000);
    expect(nusratView.body.booking.passengers).toBeUndefined();

    const rafiqView = await call('get', `/api/bookings/${ids.rafiqId}`, ctx.tokens.rafiq);
    expect(rafiqView.body.booking.fare.totalFarePaisa).toBe(6000);
  });

  it('rejects a request that does not fit the open pool and hides it from the list', async () => {
    const ctx = await setupCast();
    const ids = await bothRequested(ctx);
    const shirinRes = await requestRide(ctx.tokens.shirin, {
      pickupZone: 'Banani',
      destinationZone: 'Dhanmondi',
      seats: 1,
    });
    await acceptRide(ctx, ids.rafiqId);

    const list = await call('get', '/api/driver/requests', ctx.tokens.jashim);
    const listedIds = list.body.requests.map((request) => request.id);
    expect(listedIds).toContain(ids.nusratId);
    expect(listedIds).not.toContain(shirinRes.body.booking.id);

    const accept = await acceptRide(ctx, shirinRes.body.booking.id);
    expect(accept.statusCode).toBe(409);
  });

  it('rejects a request that is already taken', async () => {
    const ctx = await setupCast();
    const ids = await bothRequested(ctx);

    await acceptRide(ctx, ids.rafiqId);
    const again = await acceptRide(ctx, ids.rafiqId);

    expect(again.statusCode).toBe(404);
  });
});

describe('the full trip', () => {
  it('takes Nusrat and Rafiq from matched to completed and freezes their fares', async () => {
    const ctx = await setupCast();
    const ids = await poolWithBoth(ctx);

    const arrived = await step(ctx, 'arrive');
    expect(arrived.statusCode).toBe(200);
    expect(arrived.body.pool.status).toBe('DRIVER_ARRIVED');
    const nusratArrived = await call('get', `/api/bookings/${ids.nusratId}`, ctx.tokens.nusrat);
    expect(nusratArrived.body.booking.status).toBe('DRIVER_ARRIVED');

    const started = await step(ctx, 'start');
    expect(started.body.pool.status).toBe('STARTED');
    expect(started.body.pool.passengers.map((p) => p.status)).toEqual(['STARTED', 'STARTED']);

    const completed = await step(ctx, 'complete');
    expect(completed.body.pool.status).toBe('COMPLETED');

    const nusratDone = await call('get', `/api/bookings/${ids.nusratId}`, ctx.tokens.nusrat);
    const rafiqDone = await call('get', `/api/bookings/${ids.rafiqId}`, ctx.tokens.rafiq);
    expect(nusratDone.body.booking.status).toBe('COMPLETED');
    expect(nusratDone.body.booking.fare.totalFarePaisa).toBe(9000);
    expect(rafiqDone.body.booking.status).toBe('COMPLETED');
    expect(rafiqDone.body.booking.fare.totalFarePaisa).toBe(6000);
  });

  it('gives Nusrat a timeline that explains the whole ride', async () => {
    const ctx = await setupCast();
    const ids = await poolWithBoth(ctx);
    await step(ctx, 'arrive');
    await step(ctx, 'start');
    await step(ctx, 'complete');

    const res = await call('get', `/api/bookings/${ids.nusratId}/events`, ctx.tokens.nusrat);

    expect(res.statusCode).toBe(200);
    expect(res.body.events.map((event) => event.toStatus)).toEqual([
      'REQUESTED',
      'MATCHED',
      'DRIVER_ARRIVED',
      'STARTED',
      'COMPLETED',
    ]);
  });

  it('does not let Rafiq read Nusrat\'s timeline', async () => {
    const ctx = await setupCast();
    const ids = await poolWithBoth(ctx);

    const res = await call('get', `/api/bookings/${ids.nusratId}/events`, ctx.tokens.rafiq);

    expect(res.statusCode).toBe(404);
  });

  it('puts the finished pool in Jashim\'s history', async () => {
    const ctx = await setupCast();
    await poolWithBoth(ctx);
    await step(ctx, 'arrive');
    await step(ctx, 'start');
    await step(ctx, 'complete');

    const res = await call('get', '/api/driver/history', ctx.tokens.jashim);

    expect(res.body.pools).toHaveLength(1);
    expect(res.body.pools[0].status).toBe('COMPLETED');
    expect(res.body.pools[0].passengers).toHaveLength(2);

    const current = await call('get', '/api/driver/pool', ctx.tokens.jashim);
    expect(current.body.pool).toBeNull();
  });
});

describe('invalid moves are rejected', () => {
  it('rejects starting before arriving', async () => {
    const ctx = await setupCast();
    await poolWithBoth(ctx);
    const res = await step(ctx, 'start');
    expect(res.statusCode).toBe(409);
  });

  it('rejects completing before starting', async () => {
    const ctx = await setupCast();
    await poolWithBoth(ctx);
    await step(ctx, 'arrive');
    const res = await step(ctx, 'complete');
    expect(res.statusCode).toBe(409);
  });

  it('rejects arriving twice', async () => {
    const ctx = await setupCast();
    await poolWithBoth(ctx);
    await step(ctx, 'arrive');
    const res = await step(ctx, 'arrive');
    expect(res.statusCode).toBe(409);
  });

  it('rejects the driver cancelling after the trip has started', async () => {
    const ctx = await setupCast();
    await poolWithBoth(ctx);
    await step(ctx, 'arrive');
    await step(ctx, 'start');
    const res = await step(ctx, 'cancel');
    expect(res.statusCode).toBe(409);
  });

  it('rejects a pool action when there is no active pool', async () => {
    const ctx = await setupCast();
    const res = await step(ctx, 'arrive');
    expect(res.statusCode).toBe(404);
  });

  it('keeps a passenger from cancelling after the trip has started', async () => {
    const ctx = await setupCast();
    const ids = await poolWithBoth(ctx);
    await step(ctx, 'arrive');
    await step(ctx, 'start');

    const res = await call('post', `/api/bookings/${ids.nusratId}/cancel`, ctx.tokens.nusrat);

    expect(res.statusCode).toBe(409);
  });
});

describe('cancellations around the trip', () => {
  it('takes Rafiq back to the solo fare when Nusrat cancels before the trip starts', async () => {
    const ctx = await setupCast();
    const ids = await poolWithBoth(ctx);
    await step(ctx, 'arrive');

    const cancel = await call('post', `/api/bookings/${ids.nusratId}/cancel`, ctx.tokens.nusrat);
    expect(cancel.statusCode).toBe(200);

    await step(ctx, 'start');
    const rafiqView = await call('get', `/api/bookings/${ids.rafiqId}`, ctx.tokens.rafiq);

    expect(rafiqView.body.booking.status).toBe('STARTED');
    expect(rafiqView.body.booking.fare.poolDiscountPaisa).toBe(0);
    expect(rafiqView.body.booking.fare.totalFarePaisa).toBe(8000);
  });

  it('sends everyone back to waiting at solo fares when Jashim cancels the pool', async () => {
    const ctx = await setupCast();
    const ids = await poolWithBoth(ctx);

    const res = await step(ctx, 'cancel');
    expect(res.statusCode).toBe(200);
    expect(res.body.pool.status).toBe('CANCELLED');

    const nusratNow = await Booking.findById(ids.nusratId);
    const rafiqNow = await Booking.findById(ids.rafiqId);
    expect(nusratNow.status).toBe('REQUESTED');
    expect(nusratNow.poolId).toBeNull();
    expect(nusratNow.totalFarePaisa).toBe(12000);
    expect(rafiqNow.status).toBe('REQUESTED');
    expect(rafiqNow.totalFarePaisa).toBe(8000);

    const reopened = await acceptRide(ctx, ids.nusratId);
    expect(reopened.statusCode).toBe(200);
  });
});

describe('TeslaPay', () => {
  it('takes the fare from Nusrat\'s wallet at completion and leaves Rafiq\'s cash ride alone', async () => {
    const ctx = await setupCast();
    await poolWithBoth(ctx, { paymentMethod: 'TESLAPAY' });
    await step(ctx, 'arrive');
    await step(ctx, 'start');
    await step(ctx, 'complete');

    const nusratUser = await User.findOne({ email: 'nusrat@example.com' });
    const rafiqUser = await User.findOne({ email: 'rafiq@example.com' });
    expect(nusratUser.walletPaisa).toBe(100000 - 9000);
    expect(rafiqUser.walletPaisa).toBe(100000);
  });

  it('collects cash instead when the wallet is too low', async () => {
    const ctx = await setupCast();
    const ids = await poolWithBoth(ctx, { paymentMethod: 'TESLAPAY' });
    await User.updateOne({ email: 'nusrat@example.com' }, { walletPaisa: 100 });
    await step(ctx, 'arrive');
    await step(ctx, 'start');
    await step(ctx, 'complete');

    const nusratUser = await User.findOne({ email: 'nusrat@example.com' });
    const booking = await Booking.findById(ids.nusratId);
    expect(nusratUser.walletPaisa).toBe(100);
    expect(booking.paymentMethod).toBe('CASH');
  });
});