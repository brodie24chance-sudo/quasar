import { bindings, type CloudflareConfig } from "cf/config";

export default {
  worker: {
    "name": "orlune",
    "compatibilityDate": "2026-11-27",
    // static files are served directly; only video requests run the Worker, so Safari can stream them in pieces
    "entrypoint": "./src/index.ts",
    "assets": {
      "runWorkerFirst": ["/video/*"]
    },
    "env": {
      "ASSETS": bindings.assets()
    },
    "observability": {
      "enabled": true
    }
  }
} satisfies CloudflareConfig;
