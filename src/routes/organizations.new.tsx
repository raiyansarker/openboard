import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/organizations/new')({
  beforeLoad: () => {
    throw redirect({ to: '/settings/organizations/new', replace: true })
  },
})
