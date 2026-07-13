import react from "../../apps/web/node_modules/@vitejs/plugin-react/dist/index.js";
import { defineConfig } from "../../apps/web/node_modules/vite/dist/node/index.js";

export default defineConfig({
  root: "apps/web",
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { "/api": "http://127.0.0.1:3000" } }
});
