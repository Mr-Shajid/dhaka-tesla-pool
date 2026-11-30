export function formatTaka(paisa) {
  const taka = paisa / 100;
  return `৳${Number.isInteger(taka) ? taka : taka.toFixed(2)}`;
}

export function formatDateTime(value) {
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const STATUS_LABELS = {
  REQUESTED: 'Waiting for a driver',
  MATCHED: 'Driver assigned',
  DRIVER_ARRIVED: 'Driver has arrived',
  STARTED: 'On the way',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};


export const POOL_LABELS = {
  ACCEPTED: 'Heading to pickup',
  DRIVER_ARRIVED: 'Waiting at pickup',
  STARTED: 'Trip in progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const STEPS = ['REQUESTED', 'MATCHED', 'DRIVER_ARRIVED', 'STARTED', 'COMPLETED'];
export const ACTIVE_STATUSES = ['REQUESTED', 'MATCHED', 'DRIVER_ARRIVED', 'STARTED'];
export const CANCELLABLE_STATUSES = ['REQUESTED', 'MATCHED', 'DRIVER_ARRIVED'];