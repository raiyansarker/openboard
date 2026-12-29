import { organizationClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { organizationAccess } from '../domain/permissions'

// Points at /api/auth on the same origin. The login and onboarding
// pages use this to start OAuth sign-in and read the session.
export const authClient = createAuthClient({
  plugins: [organizationClient(organizationAccess)],
})
