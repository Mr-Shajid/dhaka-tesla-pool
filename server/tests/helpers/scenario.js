const request = require('supertest');
const app = require('../../src/app');
const Tesla = require('../../src/models/Tesla');
const { seedCast } = require('../../src/seed/seedData');
const { loginUser, authHeader } = require('./auth');
const cast = require('./cast');

const nusratTrip = { pickupZone: 'Banani', destinationZone: 'Mohakhali', seats: 1 };
const rafiqTrip = { pickupZone: 'Banani', destinationZone: 'Gulshan 1', seats: 1 };

// Seeds Jashim, Bullet, Nusrat, Rafiq and Shirin, and logs all of them in.
async function setupCast() {
  await seedCast();
  const tesla = await Tesla.findOne({ name: 'Bullet' });
  const tokens = {
    jashim: (await loginUser(cast.jashim)).token,
    nusrat: (await loginUser(cast.nusrat)).token,
    rafiq: (await loginUser(cast.rafiq)).token,
    shirin: (await loginUser(cast.shirin)).token,
  };
  return { tesla, tokens };
}

function call(method, path, token, body) {
  const req = request(app)[method](path).set(authHeader(token));
  return body ? req.send(body) : req;
}

function requestRide(token, trip) {
  return call('post', '/api/bookings', token, trip);
}

function acceptRide(ctx, bookingId) {
  return call('post', `/api/driver/bookings/${bookingId}/accept`, ctx.tokens.jashim);
}

module.exports = { setupCast, call, requestRide, acceptRide, nusratTrip, rafiqTrip };