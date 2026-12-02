// Shared selection and grace period for the full app and the opening view.
export const MINYAN_GRACE = 5;
export function candleAtLocal(one, serial, mins) {
  return one && Math.round((one.mins - mins) * 60000) > -25 * 60000
    ? { ...one, serial, daysOff: 0, in: one.mins - mins } : null;
}
export function nextFromLocal(forDay, { serial, mins }, days = 8) {
  for (let offset = 0; offset < days; offset++) {
    const day = serial + offset;
    const list = forDay(day);
    if (!list.length) return null; // no schedule for this day: say nothing at all
    for (const item of list) {
      if (offset === 0 && item.mins < mins - MINYAN_GRACE) continue;
      return { ...item, serial: day, daysOff: offset, in: item.mins - mins + offset * 1440 };
    }
  }
  return null;
}
