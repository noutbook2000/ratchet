export const whole = (n: number) => Math.round(n).toLocaleString('en-US');
/** An amount of coins, always with two decimals, so that columns and changes can be compared. */
export const coins = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** What a share is worth. Rounded down: 0.99999 is not 1. */
export const price = (n: number) => (Math.floor(n * 10_000 + 1e-6) / 10_000).toFixed(4);
export const percent = (share: number) => `${(share * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
export const millions = (n: number) => (n >= 999_500 ? `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })} million` : whole(n));

export const day = (d: Date | string | number) =>
  new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
/** "a", "a and b", "a, b and c" */
export const and = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** A length of time in the largest unit that fits. */
export function span(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  const [n, unit] = s >= 172_800 ? [Math.round(s / 86_400), 'day'] : s >= 7_200 ? [Math.round(s / 3_600), 'hour'] : s >= 120 ? [Math.round(s / 60), 'minute'] : [s, 'second'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
