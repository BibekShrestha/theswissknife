/** A file name for a toast: a long one loses its middle, never its start or its extension. */
export function shortName(name: string, max = 32): string {
  const chars = [...name]
  if (chars.length <= max) return name
  const tail = 10
  return `${chars.slice(0, max - tail - 1).join('')}…${chars.slice(-tail).join('')}`
}
