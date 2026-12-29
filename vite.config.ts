import { cloudflare } from '@cloudflare/vite-plugin'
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
      '@ui-sdk/react/menu',
      '@ui-sdk/react/popover',
      '@ui-sdk/react/progress',
      '@ui-sdk/react/select',
      '@ui-sdk/react/textarea',
    ],
  },
  plugins: [
    cloudflare({ viteEnvironment: { name: 'ssr' } }),
    tailwindcss(),
    tanstackStart(),
    react(),
  ],
})
