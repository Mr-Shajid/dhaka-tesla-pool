const { POOL_STATUS } = require('./statuses');

// The only moves a pool is allowed to make. Anything else is rejected.
const POOL_TRANSITIONS = Object.freeze({
  [POOL_STATUS.ACCEPTED]: [POOL_STATUS.DRIVER_ARRIVED, POOL_STATUS.CANCELLED],
  [POOL_STATUS.DRIVER_ARRIVED]: [POOL_STATUS.STARTED, POOL_STATUS.CANCELLED],
  [POOL_STATUS.STARTED]: [POOL_STATUS.COMPLETED],
  [POOL_STATUS.COMPLETED]: [],
  [POOL_STATUS.CANCELLED]: [],
});

function canTransitionPool(from, to) {
  return (POOL_TRANSITIONS[from] || []).includes(to);
}

module.exports = { POOL_TRANSITIONS, canTransitionPool };