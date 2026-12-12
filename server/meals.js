export const meals = [
  { id: 'breakfast', name: 'Breakfast', service: '08:00–09:00', deadline: '07:00' },
  { id: 'lunch', name: 'Lunch', service: '12:30–14:00', deadline: '11:00' },
  { id: 'dinner', name: 'Dinner', service: '19:00–20:30', deadline: '17:00' }
];

export function mealWindow(timeZone, now = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}`;
  const dates = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  });
  return { today, time, dates };
}
