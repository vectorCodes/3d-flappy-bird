import { defineConfig } from "vite";
export default defineConfig({
  // three/webgpu is a single large bundle; the default 500 kB warning is just noise here.
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  // `bun run share` serves the finished build to other devices on the same network.
  // The dev server stays private, because it also exposes the source code.
  preview: { host: true, port: 4180, strictPort: true },
});
