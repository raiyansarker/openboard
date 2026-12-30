import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Pre-bundle every UI SDK entry the app imports. Without this a new deep
  // import discovered at runtime re-optimizes mid-session and the page 504s on
  // "Outdated Optimize Dep" until the server restarts.
  optimizeDeps: {
    include: [
      '@tanstack/react-hotkeys',
      '@ui-sdk/react/combobox',
      '@ui-sdk/react/date-picker',
      '@ui-sdk/react/dialog',
      '@ui-sdk/react/hover-card',
      '@ui-sdk/react/tooltip',
      '@ui-sdk/react/menu',
      '@ui-sdk/react/popover',
      '@ui-sdk/react/progress',
      '@ui-sdk/react/select',
      '@ui-sdk/react/textarea',
    ],
  },
  plugins: [tailwindcss(), tanstackStart({ spa: { enabled: true } }), react()],
  // No /api proxy: the browser calls the API origin named by VITE_API_URL, so
  // development exercises the same CORS, cookie and redirect behaviour as a
  // deployment, where Agamemnon serves the built SPA from one origin.
  server: { port: 5173, strictPort: true },
})
