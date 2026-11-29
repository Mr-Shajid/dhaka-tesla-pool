const Pool = require('../models/Pool');
const Booking = require('../models/Booking');
const User = require('../models/User');
const RideEvent = require('../models/RideEvent');
const httpError = require('../utils/httpError');
const { BOOKING_STATUS, POOL_STATUS, ACTIVE_POOL_STATUSES } = require('../constants/statuses');
const { canTransitionPool } = require('../constants/transitions');
const { calculateFare } = require('./fare.service');
const { autoMatchBooking } = require('./pooling.service');

const { MATCHED, DRIVER_ARRIVED, STARTED, COMPLETED, REQUESTED } = BOOKING_STATUS;

async function findActivePool(driverId) {
  return Pool.findOne({ driverId, status: { $in: ACTIVE_POOL_STATUSES } });
}

// Loads the driver's active pool and checks that the requested move is allowed.
async function loadPoolForTransition(driverId, to) {
  const pool = await findActivePool(driverId);
  if (!pool) throw httpError(404, 'You have no active pool');
  if (!canTransitionPool(pool.status, to)) {
    throw httpError(409, `A pool that is ${pool.status} cannot move to ${to}`);
  }
  return pool;
}

// ATOMIC: changes the pool only if it is still in the status we just checked.
async function changePoolStatus(pool, to, extra = {}) {
  const updated = await Pool.findOneAndUpdate(
    { _id: pool._id, status: pool.status },
    { status: to, ...extra },
    { new: true }
  );
  if (!updated) throw httpError(409, 'The pool changed while you were updating it, please try again');
  return updated;
}

// Moves every booking in the pool from one status to another and logs each change.
async function moveBookings({ poolId, from, to, actorId }) {
  const bookings = await Booking.find({ poolId, status: from });
  for (const booking of bookings) {
    const moved = await Booking.findOneAndUpdate(
      { _id: booking._id, status: from },
      { status: to },
      { new: true }
    );
    if (moved) {
      await RideEvent.create({
        bookingId: booking._id,
        poolId,
        fromStatus: from,
        toStatus: to,
        actorId,
      });
    }
  }
}

// Fares are frozen when the trip starts. This is the final calculation, made after
// passengers can no longer cancel, so the fare is always right at the moment it freezes.
async function freezeFares(poolId) {
  const members = await Booking.find({ poolId, status: STARTED });
  const pooled = members.length >= 2;
  for (const booking of members) {
    await Booking.updateOne(
      { _id: booking._id, status: STARTED },
      { $set: calculateFare({ distanceKm: booking.distanceKm, seats: booking.seats, pooled }) }
    );
  }
}

// Simulated TeslaPay: take the fare from the wallet. If the wallet is too low, the fare
// is collected as cash instead.
async function settlePayments(poolId) {
  const bookings = await Booking.find({ poolId, status: COMPLETED, paymentMethod: 'TESLAPAY' });
  for (const booking of bookings) {
    const paid = await User.findOneAndUpdate(
      { _id: booking.passengerId, walletPaisa: { $gte: booking.totalFarePaisa } },
      { $inc: { walletPaisa: -booking.totalFarePaisa } }
    );
    if (!paid) {
      await Booking.updateOne({ _id: booking._id }, { paymentMethod: 'CASH' });
    }
  }
}

async function arrive(driverId) {
  const pool = await loadPoolForTransition(driverId, POOL_STATUS.DRIVER_ARRIVED);
  const updated = await changePoolStatus(pool, POOL_STATUS.DRIVER_ARRIVED);
  await moveBookings({ poolId: pool._id, from: MATCHED, to: DRIVER_ARRIVED, actorId: driverId });
  return updated;
}

async function start(driverId) {
  const pool = await loadPoolForTransition(driverId, POOL_STATUS.STARTED);
  // Catch anyone who joined at the very last moment before the driver arrived.
  await moveBookings({ poolId: pool._id, from: MATCHED, to: DRIVER_ARRIVED, actorId: driverId });

  const updated = await changePoolStatus(pool, POOL_STATUS.STARTED, { startedAt: new Date() });
  await moveBookings({ poolId: pool._id, from: DRIVER_ARRIVED, to: STARTED, actorId: driverId });
  await freezeFares(pool._id);
  return updated;
}

async function complete(driverId) {
  const pool = await loadPoolForTransition(driverId, POOL_STATUS.COMPLETED);
  const updated = await changePoolStatus(pool, POOL_STATUS.COMPLETED, { completedAt: new Date() });
  await moveBookings({ poolId: pool._id, from: STARTED, to: COMPLETED, actorId: driverId });
  await settlePayments(pool._id);
  return updated;
}

// Driver cancels before the trip starts: the pool closes and passengers go back to waiting
// at their solo fare (and are offered to any other open pool that fits).
async function cancelByDriver(driverId) {
  const pool = await loadPoolForTransition(driverId, POOL_STATUS.CANCELLED);
  const cancelled = await changePoolStatus(pool, POOL_STATUS.CANCELLED);

  const passengers = await Booking.find({
    poolId: pool._id,
    status: { $in: [MATCHED, DRIVER_ARRIVED] },
  });

  for (const booking of passengers) {
    const requeued = await Booking.findOneAndUpdate(
      { _id: booking._id, status: { $in: [MATCHED, DRIVER_ARRIVED] } },
      {
        status: REQUESTED,
        poolId: null,
        ...calculateFare({ distanceKm: booking.distanceKm, seats: booking.seats, pooled: false }),
      },
      { new: true }
    );
    if (!requeued) continue;

    await RideEvent.create({
      bookingId: booking._id,
      poolId: pool._id,
      fromStatus: booking.status,
      toStatus: REQUESTED,
      actorId: driverId,
    });
    await autoMatchBooking(requeued);
  }

  return cancelled;
}

module.exports = { findActivePool, arrive, start, complete, cancelByDriver };