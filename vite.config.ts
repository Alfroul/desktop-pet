/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// 用 VITEST 而非 NODE_ENV 判定测试模式：用户 shell 可能全局 export 了
// NODE_ENV=production，vitest 不会覆盖已存在的值，会把 React 编译成 production
// build，@testing-library/react 的 act() 会报错。
const isVitest = !!process.env.VITEST

export default defineConfig({
  plugins: [react()],
  ...(isVitest
    ? { define: { 'process.env.NODE_ENV': JSON.stringify('development') } }
    : {}),
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    env: {
      // server/auth.ts 在 module load 时对 JWT_SECRET fail-fast。
      // 测试通过 buildApp() 直接 import auth.ts，需在测试进程启动前注入 secret，
      // 否则任何 API 测试 import buildApp 时就会抛错。
      JWT_SECRET: 'test-jwt-secret-not-for-production',
    },
  },
})
