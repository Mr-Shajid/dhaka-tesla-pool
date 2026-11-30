const User = require('../src/models/User');
const Tesla = require('../src/models/Tesla');
const { seedCast } = require('../src/seed/seedData');
const { connectTestDB, clearDB, closeDB } = require('./helpers/db');
const mongoose = require('mongoose');
const Booking = require('../src/models/Booking');
const Pool = require('../src/models/Pool');
const RideEvent = require('../src/models/RideEvent');

beforeAll(connectTestDB);
afterEach(clearDB);
afterAll(closeDB);

describe('seedCast', () => {

  it('creates Jashim, Nusrat, Rafiq and Shirin', async () => {
    await seedCast();
    const names = (await User.find()).map((user) => user.name).sort();
    expect(names).toEqual(['Jashim', 'Nusrat', 'Rafiq', 'Shirin']);
  });

  it('gives Jashim a Tesla called Bullet with 3 seats', async () => {
    const { users } = await seedCast();
    const jashim = users.find((user) => user.name === 'Jashim');
    const bullet = await Tesla.findOne({ driverId: jashim._id });

    expect(jashim.role).toBe('DRIVER');
    expect(bullet.name).toBe('Bullet');
    expect(bullet.capacity).toBe(3);
  });

  it('can run twice without creating duplicates', async () => {
    await seedCast();
    await seedCast();
    expect(await User.countDocuments()).toBe(4);
    expect(await Tesla.countDocuments()).toBe(1);
  });

  it('uses story names, never placeholders like user1 or driver1', async () => {
    await seedCast();
    const users = await User.find();
    for (const user of users) {
      expect(user.name).not.toMatch(/^(user|driver|passenger)\d*$/i);
    }
  });

    it('clears the cast\'s old rides, pools and events when seeding again', async () => {
    const { users, bullet } = await seedCast();
    const nusrat = users.find((user) => user.name === 'Nusrat');

    const booking = await Booking.create({
      passengerId: nusrat._id,
      pickupZone: 'Banani',
      destinationZone: 'Mohakhali',
      seats: 1,
      distanceKm: 3,
      baseFarePaisa: 6000,
      distanceChargePaisa: 6000,
      poolDiscountPaisa: 0,
      totalFarePaisa: 12000,
    });
    await RideEvent.create({ bookingId: booking._id, toStatus: 'REQUESTED', actorId: nusrat._id });
    await Pool.create({
      teslaId: bullet._id,
      driverId: bullet.driverId,
      pickupZone: 'Banani',
      corridor: 'NORTH_EAST',
      seatCapacity: 3,
      seatsAvailable: 3,
    });

    await seedCast();

    expect(await Booking.countDocuments()).toBe(0);
    expect(await Pool.countDocuments()).toBe(0);
    expect(await RideEvent.countDocuments()).toBe(0);
  });

  it('removes leftover rides whose passenger no longer exists', async () => {
    await Booking.create({
      passengerId: new mongoose.Types.ObjectId(),
      pickupZone: 'Banani',
      destinationZone: 'Mohakhali',
      seats: 1,
      distanceKm: 3,
      baseFarePaisa: 6000,
      distanceChargePaisa: 6000,
      poolDiscountPaisa: 0,
      totalFarePaisa: 12000,
    });

    await seedCast();

    expect(await Booking.countDocuments()).toBe(0);
  });
});