import { z } from 'zod'

// Agamemnon mints ULIDs: 26 characters of Crockford base32, the first holding
// the top bits of the timestamp. URL parameters arrive in either letter case,
// because the API lowercases them before it compares.
export const ulid = z.string().regex(/^[0-7][0-9a-hjkmnp-tv-z]{25}$/i, 'Expected an id.')

// The browser still mints UUIDs for photos and checklist items it has not sent
// yet, and a card holds that id until it is replaced, so a payload id is either
// shape. A URL parameter is always a ULID.
export const uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Expected an id.')

export const id = z.union([ulid, uuid])
