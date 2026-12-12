import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The wasm-bindgen glue and the .wasm instance import each other, so they must stay a single
  // module instance. Letting Vite optimize this dependency copies the glue into the optimizer's
  // bundle while the instance keeps importing the original file, and the copy's `wasm` is never the
  // one the instance reads. Excluding the package serves its files as written, which is the shape
  // the glue expects.
  optimizeDeps: {
    exclude: ["monospace-wasm"],
  },
});
