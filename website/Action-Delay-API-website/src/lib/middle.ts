/** The median. `values` must not be empty. */
export const middle = (values: number[]): number => {
  const v = [...values].sort((a, b) => a - b), i = v.length >> 1;
  return v.length % 2 ? v[i] : (v[i - 1] + v[i]) / 2;
};
