import { createFileRoute } from '@tanstack/react-router'
import { publicMedia } from '../server/photos'

export const Route = createFileRoute('/public-media/$key/$file')({
  server: { handlers: { GET: ({ params }) => publicMedia(params.key, params.file) } },
})
