import { bindings, type CloudflareConfig } from "cf/config";

export default {
  worker: {
    "name": "orlune",
    "compatibilityDate": "2026-11-27",
    // the Worker serves video in pieces (for Safari) and sends www. to the bare domain; all else is static files
    "entrypoint": "./src/index.ts",
    // the site's own address (bought on Spaceship, DNS on Cloudflare); www is sent to the bare domain by the Worker
    "domains": ["getorlune.one", "www.getorlune.one"],
    // keep orlune.<account>.workers.dev working too (adding custom domains turns it off by default)
    "workersDev": true,
    "assets": {
      // every request passes the Worker first (www redirect, video ranges); it hands everything else to the static files
      "runWorkerFirst": true
    },
    "env": {
      "ASSETS": bindings.assets()
    },
    "observability": {
      "enabled": true
    }
  }
} satisfies CloudflareConfig;
