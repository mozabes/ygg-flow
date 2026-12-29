/** If a number says how much of something there is. */
export const isShare = (min: number, max: number) => max === 1 && (min === 0 || min === -1);

/**
 * How much a few pixels of a drag add. A wide range needs more, so that crossing it isn't many drags, but not when the
 * number starts out small: a seed goes to 999 and starts at 1.
 */
export function dragStep({ first, min, max, step }: { first: number; min: number; max: number; step: number }): number {
  const span = max - min;
  if (isShare(min, max)) return Math.max(step, span / 50);
  const wanted = Math.max(step, Math.min(span / 200, Math.max(Math.abs(first), 1) / 20));
  // A round number: 1, 2 or 5, and zeros.
  const ten = 10 ** Math.floor(Math.log10(wanted) + 1e-9);
  const round = [5, 2, 1].find((it) => it * ten <= wanted * 1.000001)! * ten;
  return Math.max(step, Number(round.toPrecision(1)));
}
