const inks = [
  '#942352',
  '#087c8c',
  '#8545b6',
  '#9b422b',
  '#345bd4',
  '#536276',
  '#15564e',
  '#55366e',
]
export function Avatar({ name, id }: { name: string; id: string }) {
  const words = name.trim().split(/\s+/)
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => Array.from(word ?? '')[0])
    .join('')
    .toUpperCase()
  const ink = inks[parseInt(id.slice(0, 4), 16) % inks.length]
  return (
    <span aria-hidden="true" className="avatar" style={{ backgroundColor: ink }}>
      {initials}
    </span>
  )
}
