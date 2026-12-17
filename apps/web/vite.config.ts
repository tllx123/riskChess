import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const API_PORT = process.env.PORT ?? '3012';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    // 允许通过反向代理或自定义域名访问开发服务
    allowedHosts: true,
    proxy: {
      '/api': {
        target: `http://localhost:${API_PORT}`,
        changeOrigin: true,
      },
      '/socket.io': {
        target: `http://localhost:${API_PORT}`,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  preview: {
    allowedHosts: true,
  },
});
