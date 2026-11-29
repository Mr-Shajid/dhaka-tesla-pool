const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const controller = require('../controllers/driver.controller');

const router = express.Router();

router.use(authenticate, requireRole('DRIVER'));

router.post('/tesla', controller.registerTesla);
router.get('/tesla', controller.getMyTesla);
router.post('/online', controller.goOnline);
router.post('/offline', controller.goOffline);
router.get('/requests', controller.listRequests);
router.post('/bookings/:id/accept', controller.acceptBooking);
router.get('/pool', controller.getActivePool);
router.post('/pool/arrive', controller.arrivePool);
router.post('/pool/start', controller.startPool);
router.post('/pool/complete', controller.completePool);
router.post('/pool/cancel', controller.cancelPool);
router.get('/history', controller.getHistory);

module.exports = router;