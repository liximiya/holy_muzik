/** The new day begins when the night is over: a list must not change under somebody who is still up. */
const MORNING_HOUR = 4;

function morningOf(time: number): Date {
  const date = new Date(time);
  const isNight = date.getHours() < MORNING_HOUR;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - (isNight ? 1 : 0), MORNING_HOUR);
}

/** The morning the present day began with. */
export function dayStart(now: number): number {
  return morningOf(now).getTime();
}

/** The morning of the last Monday. */
export function weekStart(now: number): number {
  const morning = morningOf(now);
  const sinceMonday = (morning.getDay() + 6) % 7;
  return new Date(
    morning.getFullYear(),
    morning.getMonth(),
    morning.getDate() - sinceMonday,
    MORNING_HOUR,
  ).getTime();
}

/** «2026-12-21» where the user is. */
export function dateKey(time: number): string {
  const date = new Date(time);
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The present day, by the same rule. */
export const today = () => dateKey(dayStart(Date.now()));
