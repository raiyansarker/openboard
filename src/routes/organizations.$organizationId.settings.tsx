import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/organizations/$organizationId/settings')({
  beforeLoad: ({ params, context, location }) => {
    throw redirect({
      to: '/settings/organization',
      replace: true,
      search: {
        ...location.search,
        org: params.organizationId === context.organizationId ? undefined : params.organizationId,
      },
    })
  },
})
