/** Small things that this browser keeps from visit to visit. If it has no room or no leave, nothing is kept. */
export function kept<T>(key: string, otherwise: T): T {
  try {
    const text = localStorage.getItem(`ygg-flow.${key}`);
    return text === null ? otherwise : (JSON.parse(text) as T);
  } catch {
    return otherwise;
  }
}
export function keep(key: string, value: unknown) {
  try {
    localStorage.setItem(`ygg-flow.${key}`, JSON.stringify(value));
  } catch {
    // It is only not kept.
  }
}
