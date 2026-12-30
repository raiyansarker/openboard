import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
    // Cloudflare emits local secrets for vite preview. Write them privately
    // from the start, outside the normal asset writer's default permissions.
    {
      name: 'openboard:private-preview-bindings',
      apply: 'build',
      enforce: 'post',
      generateBundle({ dir }, bundle, write) {
        const vars = bundle['.dev.vars']
        if (!write || !dir || vars?.type !== 'asset') return
        delete bundle['.dev.vars']
        mkdirSync(dir, { recursive: true })
        const file = join(dir, '.dev.vars')
        rmSync(file, { force: true })
        writeFileSync(file, vars.source, { flag: 'wx', mode: 0o600 })
      },
    },
  ],
})
