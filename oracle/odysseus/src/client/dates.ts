import { useEffect, useState } from 'react'

const dayMs = 86_400_000
const monthDay = { month: 'short', day: 'numeric', timeZone: 'UTC' } as const
const dateFormat = new Intl.DateTimeFormat('en-US', monthDay)
const longFormat = new Intl.DateTimeFormat('en-US', { ...monthDay, year: 'numeric' })

// Due dates are calendar days, not timestamps. Read today's local calendar
// once, then do arithmetic on ISO days so DST and UTC offsets can't move them.
export function localDay(now: Date) {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10)
}

export function addDays(day: string, count: number) {
  return new Date(Date.parse(day) + count * dayMs).toISOString().slice(0, 10)
}

export function dueLabel(date: string, today: string) {
  const days = (Date.parse(date) - Date.parse(today)) / dayMs
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days < -1 && days > -7) return `${-days} days ago`
  if (days > 1 && days < 7) return `In ${days} days`
  const format = today && date.slice(0, 4) !== today.slice(0, 4) ? longFormat : dateFormat
  return format.format(new Date(date))
}

// Render fixed dates on the server. Once mounted, one clock serves the
// entire board, including any editor left open across local midnight.
export function useToday() {
  const [today, setToday] = useState('')
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    function update() {
      const now = new Date()
      setToday(localDay(now))
      const tomorrow = new Date(now)
      tomorrow.setHours(24, 0, 0, 0)
      clearTimeout(timer)
      timer = setTimeout(update, tomorrow.getTime() - now.getTime())
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return today
}
