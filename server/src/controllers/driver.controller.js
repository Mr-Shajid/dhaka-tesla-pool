const mongoose = require('mongoose');
const Tesla = require('../models/Tesla');
const Pool = require('../models/Pool');
const Booking = require('../models/Booking');
const httpError = require('../utils/httpError');
const { BOOKING_STATUS, POOL_STATUS } = require('../constants/statuses');
const { matchesPool, joinPool, createPoolForBooking } = require('../services/pooling.service');
const lifecycle = require('../services/poolLifecycle.service');
const { validateTeslaInput } = require('../validators/driver.validators');

function serializeTesla(tesla) {
  return {
    id: tesla._id,
    name: tesla.name,
    plateNo: tesla.plateNo,
    capacity: tesla.capacity,
    isOnline: tesla.isOnline,
  };
}

// The pool as the driver sees it: who is in the Tesla, how many seats, what stage.
async function buildPoolView(pool) {
  const bookings = await Booking.find({
    poolId: pool._id,
    status: { $ne: BOOKING_STATUS.CANCELLED },
  })
    .populate('passengerId', 'name')
    .sort({ createdAt: 1 });

  return {
    id: pool._id,
    status: pool.status,
    pickupZone: pool.pickupZone,
    corridor: pool.corridor,
    seatCapacity: pool.seatCapacity,
    seatsAvailable: pool.seatsAvailable,
    startedAt: pool.startedAt,
    completedAt: pool.completedAt,
    passengers: bookings.map((booking) => ({
      bookingId: booking._id,
      passengerName: booking.passengerId ? booking.passengerId.name : 'Unknown',
      pickupZone: booking.pickupZone,
      destinationZone: booking.destinationZone,
      seats: booking.seats,
      status: booking.status,
      totalFarePaisa: booking.totalFarePaisa,
    })),
  };
}

async function requireTesla(req) {
  const tesla = await Tesla.findOne({ driverId: req.user._id });
  if (!tesla) throw httpError(404, 'You have not registered a Tesla yet');
  return tesla;
}

async function registerTesla(req, res) {
  const errors = validateTeslaInput(req.body);
  if (errors.length > 0) throw httpError(400, 'Validation failed', errors);

  const existing = await Tesla.findOne({ driverId: req.user._id });
  if (existing) throw httpError(409, 'You already have a Tesla registered');

  let tesla;
  try {
    tesla = await Tesla.create({
      driverId: req.user._id,
      name: req.body.name,
      plateNo: req.body.plateNo,
      capacity: req.body.capacity,
    });
  } catch (error) {
    if (error.code === 11000) throw httpError(409, 'That Tesla is already registered');
    throw error;
  }

  res.status(201).json({ tesla: serializeTesla(tesla) });
}

async function getMyTesla(req, res) {
  const tesla = await requireTesla(req);
  const pool = await lifecycle.findActivePool(req.user._id);
  res.json({ tesla: serializeTesla(tesla), pool: pool ? await buildPoolView(pool) : null });
}

async function goOnline(req, res) {
  const tesla = await requireTesla(req);
  const updated = await Tesla.findByIdAndUpdate(tesla._id, { isOnline: true }, { new: true });
  res.json({ tesla: serializeTesla(updated) });
}

async function goOffline(req, res) {
  const tesla = await requireTesla(req);
  const pool = await lifecycle.findActivePool(req.user._id);
  if (pool) throw httpError(409, 'Finish or cancel your current pool before going offline');

  const updated = await Tesla.findByIdAndUpdate(tesla._id, { isOnline: false }, { new: true });
  res.json({ tesla: serializeTesla(updated) });
}

// Waiting requests that this driver could actually accept right now.
async function listRequests(req, res) {
  const tesla = await requireTesla(req);
  if (!tesla.isOnline) throw httpError(409, 'Go online to see ride requests');

  const pool = await lifecycle.findActivePool(req.user._id);
  const waiting = await Booking.find({ status: BOOKING_STATUS.REQUESTED })
    .populate('passengerId', 'name')
    .sort({ createdAt: 1 })
    .limit(50);

  const relevant = waiting.filter((booking) =>
    pool ? matchesPool(pool, booking) : booking.seats <= tesla.capacity
  );

  res.json({
    requests: relevant.map((booking) => ({
      id: booking._id,
      passengerName: booking.passengerId ? booking.passengerId.name : 'Unknown',
      pickupZone: booking.pickupZone,
      destinationZone: booking.destinationZone,
      seats: booking.seats,
      totalFarePaisa: booking.totalFarePaisa,
      createdAt: booking.createdAt,
    })),
  });
}

// With no active pool this opens a new one; with an open pool it adds the passenger to it.
async function acceptBooking(req, res) {
  const tesla = await requireTesla(req);
  if (!tesla.isOnline) throw httpError(409, 'Go online before accepting rides');

  const { id } = req.params;
  const booking = mongoose.isValidObjectId(id)
    ? await Booking.findOne({ _id: id, status: BOOKING_STATUS.REQUESTED })
    : null;
  if (!booking) throw httpError(404, 'That ride request is not available');

  const pool = await lifecycle.findActivePool(req.user._id);
  let result;
  if (!pool) {
    result = await createPoolForBooking({ tesla, booking, actorId: req.user._id });
  } else {
    result = await joinPool({ pool, booking, actorId: req.user._id });
    if (!result) {
      throw httpError(409, 'This request does not fit your current pool (zone, corridor, seats or stage)');
    }
  }

  const fresh = await Pool.findById(result.pool._id);
  res.json({ pool: await buildPoolView(fresh) });
}

async function getActivePool(req, res) {
  const pool = await lifecycle.findActivePool(req.user._id);
  res.json({ pool: pool ? await buildPoolView(pool) : null });
}

async function arrivePool(req, res) {
  const pool = await lifecycle.arrive(req.user._id);
  res.json({ pool: await buildPoolView(pool) });
}

async function startPool(req, res) {
  const pool = await lifecycle.start(req.user._id);
  res.json({ pool: await buildPoolView(pool) });
}

async function completePool(req, res) {
  const pool = await lifecycle.complete(req.user._id);
  res.json({ pool: await buildPoolView(pool) });
}

async function cancelPool(req, res) {
  const pool = await lifecycle.cancelByDriver(req.user._id);
  res.json({ pool: await buildPoolView(pool) });
}

async function getHistory(req, res) {
  const pools = await Pool.find({
    driverId: req.user._id,
    status: { $in: [POOL_STATUS.COMPLETED, POOL_STATUS.CANCELLED] },
  })
    .sort({ createdAt: -1 })
    .limit(20);

  res.json({ pools: await Promise.all(pools.map(buildPoolView)) });
}

module.exports = {
  registerTesla,
  getMyTesla,
  goOnline,
  goOffline,
  listRequests,
  acceptBooking,
  getActivePool,
  arrivePool,
  startPool,
  completePool,
  cancelPool,
  getHistory,
};