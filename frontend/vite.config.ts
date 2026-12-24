import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // npm run dev talks to flask (README: flask --app backend/app run)
  server: {
    proxy: { '/api': 'http://127.0.0.1:5000' },
    fs: { allow: ['.', '../WRITEUP.md'] }, // the page reads it (src/Docs.tsx)
  },
})
