const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Tesla = require('../models/Tesla');
const Booking = require('../models/Booking');
const Pool = require('../models/Pool');
const RideEvent = require('../models/RideEvent');

const DEMO_PASSWORD = 'Passw0rd!23';

const cast = [
  { name: 'Jashim', email: 'jashim@example.com', role: 'DRIVER' },
  { name: 'Nusrat', email: 'nusrat@example.com', role: 'PASSENGER' },
  { name: 'Rafiq', email: 'rafiq@example.com', role: 'PASSENGER' },
  { name: 'Shirin', email: 'shirin@example.com', role: 'PASSENGER' },
];

// Deletes rides, pools and ride events that belong to users who no longer exist,
// so nothing is left behind from earlier test runs.
async function removeOrphans() {
  const userIds = await User.distinct('_id');
  await Booking.deleteMany({ passengerId: { $nin: userIds } });
  await Pool.deleteMany({ driverId: { $nin: userIds } });

  const poolIds = await Pool.distinct('_id');
  await Booking.deleteMany({ poolId: { $ne: null, $nin: poolIds } });

  const bookingIds = await Booking.distinct('_id');
  await RideEvent.deleteMany({ bookingId: { $nin: bookingIds } });
}

// Resets the story cast: removes Jashim, Bullet, the passengers and everything they did,
// then recreates them. Safe to run many times. Other users are left alone.
async function seedCast() {
  const emails = cast.map((person) => person.email);
  const existing = await User.find({ email: { $in: emails } }).select('_id');
  const existingIds = existing.map((user) => user._id);

  await Tesla.deleteMany({ driverId: { $in: existingIds } });
  await User.deleteMany({ _id: { $in: existingIds } });
  await removeOrphans();

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users = await User.insertMany(cast.map((person) => ({ ...person, passwordHash })));

  const jashim = users.find((user) => user.email === 'jashim@example.com');
  const bullet = await Tesla.create({
    driverId: jashim._id,
    name: 'Bullet',
    plateNo: 'DHAKA METRO-GA-14-3003',
    capacity: 3,
    isOnline: false,
  });

  return { users, bullet };
}

module.exports = { seedCast, DEMO_PASSWORD };