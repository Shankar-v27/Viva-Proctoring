import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const srcPath = decodeURIComponent(new URL('./src', import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  '$1'
);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, srcPath.replace(/[\\/]src$/, ''), '');
  const backendTarget = env.VITE_BACKEND_PROXY_TARGET || 'http://localhost:8080';
  const pythonTarget = env.VITE_PYTHON_AI_BASE_URL || 'http://localhost:8001';

  return {
    plugins: [react()],
    define: {
      global: 'globalThis',
    },
    resolve: {
      alias: {
        '@': srcPath,
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: backendTarget,
          changeOrigin: true,
        },
        '/v3/api-docs': {
          target: backendTarget,
          changeOrigin: true,
        },
        '/ws': {
          target: backendTarget,
          ws: true,
          changeOrigin: true,
        },
        '/ai-proxy': {
          target: pythonTarget,
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/ai-proxy/, ''),
        },
      },
    },
  };
});
