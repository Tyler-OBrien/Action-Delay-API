/**
 * Reads a page's data by the name in its address, without waiting for the job itself to arrive first.
 * Ask the result for the job's real name: it's only read again if the address spelled it differently.
 */
export function early<T>(asked: string, read: (name: string) => Promise<T>): (name: string) => Promise<T> {
  const first = read(asked);
  // A page that turns out to be a 404 never looks at it
  first.catch(() => undefined);
  return (name) => (name === asked ? first : read(name));
}
