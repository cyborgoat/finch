import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwind from "@tailwindcss/vite"
import path from "node:path"

export default defineConfig({
  server: {
    port: 2001,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/apps/website/**"] },
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  plugins: [react(), tailwind()],
})
