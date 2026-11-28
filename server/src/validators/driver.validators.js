function validateTeslaInput({ name, plateNo, capacity } = {}) {
  const errors = [];
  if (typeof name !== 'string' || name.trim().length < 2) {
    errors.push('Tesla name must be at least 2 characters');
  }
  if (typeof plateNo !== 'string' || plateNo.trim().length < 4) {
    errors.push('Plate number must be at least 4 characters');
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 6) {
    errors.push('Capacity must be a whole number from 1 to 6');
  }
  return errors;
}

module.exports = { validateTeslaInput };