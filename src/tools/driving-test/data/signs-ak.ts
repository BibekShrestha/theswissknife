/**
 * Category A & K traffic-sign pictures, keyed by the path the bank's `image`
 * field gives (`signs/ak/<id>.webp`). Loaded together with the bank, so
 * every picture is there once the exam starts — offline too.
 */
const files = import.meta.glob<string>('./signs/ak/*.webp', { eager: true, query: '?url', import: 'default' })

export default Object.fromEntries(Object.entries(files).map(([path, url]) => [path.slice(2), url]))
