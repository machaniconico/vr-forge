import { watch } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { build, defineConfig } from 'vite'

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
  plugins: [react(), tailwindcss(), {
    // The preview server exposes only HTML and a model. Inline Three and the loader
    // so localhost over USB works without internet access or a CDN.
    name: 'vr-forge-preview-client',
    resolveId(id) { if (id === 'virtual:preview-client') return '\0' + id },
    async load(id) {
      if (id !== '\0virtual:preview-client') return
      const entry = fileURLToPath(new URL('./src/features/lab/previewClient.ts', import.meta.url))
      this.addWatchFile(entry)
      const output = await build({
        configFile: false, publicDir: false, logLevel: 'error',
        build: { write: false, lib: { entry, formats: ['iife'], name: 'ForgePreview' } },
      })
      const bundle = Array.isArray(output) ? output[0] : output
      if (!('output' in bundle)) throw new Error('Preview bundle unavailable')
      return 'export default ' + JSON.stringify(bundle.output[0].code)
    },
  }],
  build: {
    // The two >500 kB chunks are the intentionally lazy-loaded three-core (~609 kB)
    // and the offline USB _virtual_preview-client (~645 kB). App UI chunks are
    // strictly enforced below 350 KiB by scripts/verify-bundle.mjs.
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /[/\\]node_modules[/\\](?:react|react-dom|scheduler|zustand)[/\\]/ },
            { name: 'icons', test: /[/\\]node_modules[/\\]lucide-react[/\\]/ },
            {
              name: 'learning-data',
              test: /[/\\]src[/\\]data[/\\]/,
              entriesAware: true,
              includeDependenciesRecursively: false,
            },
            { name: 'three-core', test: /[/\\]node_modules[/\\]three[/\\]build[/\\]/ },
            { name: 'three-addons', test: /[/\\]node_modules[/\\]three[/\\]examples[/\\]/ },
            {
              name: 'vrchat-core',
              test: /[/\\]src[/\\]core[/\\]vrchat/i,
              entriesAware: true,
              includeDependenciesRecursively: false,
            },
            {
              name: 'vrchat-studio',
              test: /[/\\]src[/\\]features[/\\]studio[/\\]Vrchat/,
              entriesAware: true,
              includeDependenciesRecursively: false,
            },
            {
              name: 'vrchat-calculators',
              test: /[/\\]src[/\\]features[/\\]calculators[/\\](?:Vrchat|PhysBone|Udon|AudioLink|World)/,
              entriesAware: true,
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },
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
