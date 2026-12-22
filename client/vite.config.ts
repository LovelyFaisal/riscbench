import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The backend runs inside WSL; WSL2 forwards its localhost port to Windows.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:3001', ws: true },
      '/api': 'http://localhost:3001',
    },
  },
});
