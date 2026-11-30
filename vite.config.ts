import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  server: {
    // 监听所有网卡：手机、平板在同一 WiFi 下可以打开 http://<本机IP>:5173
    // 只写 'localhost' 的话 Vite 会绑到 ::1，局域网设备连不上
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      // 前端跑 5173，API 跑 8787。走代理，前端只写相对路径 /api，避免 CORS 与写死端口
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
})
