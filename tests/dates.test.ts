import { describe, expect, it } from 'vitest'
import { addDays, dueLabel, localDay } from '../src/client/dates'

describe('card dates', () => {
  it('uses the local calendar and advances by whole days across clock and month changes', () => {
    expect(localDay(new Date(2026, 2, 8, 0, 1))).toBe('2026-03-08')
    expect(localDay(new Date(2026, 10, 1, 23, 59))).toBe('2026-11-01')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09')
    expect(addDays('2026-10-31', 7)).toBe('2026-11-07')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('distinguishes nearby days, distant years and the first server render', () => {
    const today = '2026-12-31'
    expect(dueLabel('2026-12-25', today)).toBe('6 days ago')
    expect(dueLabel('2026-12-30', today)).toBe('Yesterday')
    expect(dueLabel(today, today)).toBe('Today')
    expect(dueLabel('2027-01-01', today)).toBe('Tomorrow')
    expect(dueLabel('2027-01-04', today)).toBe('In 4 days')
    expect(dueLabel('2027-01-07', today)).toBe('Jan 7, 2027')
    expect(dueLabel('2026-12-01', today)).toBe('Dec 1')
    expect(dueLabel('2026-12-01', '')).toBe('Dec 1')
  })
})
