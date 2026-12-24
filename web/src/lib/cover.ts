// The contract's arithmetic, for showing what would happen. The contract does the real one.

/** A fall of up to one percent is the saver's own. */
export const FLOOR = 0.99;
/** A cover pays back at most half of what the shares were worth when it began. */
export const LIMIT = 0.5;

/** What a covered saver has after a fall of this share of the price. */
export function afterFall(deposit: number, fall: number) {
  const left = deposit * (1 - fall);
  const paid = Math.max(0, Math.min(deposit * LIMIT, deposit * FLOOR - left));
  return { left, paid, together: left + paid };
}
