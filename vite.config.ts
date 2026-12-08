import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { nitro } from 'nitro/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  server: {
    host: '0.0.0.0',
    port: Number(process.env.PORT ?? 3100),
    allowedHosts: ['.ryj.my.id', '.trycloudflare.com', 'localhost'],
  },
  plugins: [
    devtools(),
    tailwindcss(),
    tanstackStart({ server: { entry: './src/server-entry.ts' } }),
    nitro(),
    viteReact(),
  ],
})

export default config
