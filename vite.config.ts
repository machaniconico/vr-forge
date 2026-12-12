import { watch } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Shared WSL sessions can exhaust the per-user inotify instance limit.
function needsPolling() {
  try {
    watch(new URL('./src', import.meta.url)).close()
    return false
  } catch (error) {
    if (['EMFILE', 'ENOSPC'].includes((error as NodeJS.ErrnoException).code ?? '')) return true
    throw error
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    watch: { ignored: ['**/src-tauri/**', '**/.omc/**'], usePolling: needsPolling(), interval: 300 },
    port: 1420,
    strictPort: true,
  },
})
