/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "62c73faf0d30267fca523dbccc7282e1"
  }, {
    "url": "pwa-512x512.png",
    "revision": "89874d965ab968ae5eddaa75bac6ba3b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "4b4e1636ecc1bddd432de62586562d2e"
  }, {
    "url": "index.html",
    "revision": "f0adf27cee1d47f4a9b6f78e93cb878e"
  }, {
    "url": "icon.svg",
    "revision": "5cefd918b4a75be7e0c0981b890768bd"
  }, {
    "url": "favicon.ico",
    "revision": "eb9501a22e3803eede51d8c252a1c978"
  }, {
    "url": "favicon-32x32.png",
    "revision": "cf5b20861de2a71b9f02cff733941186"
  }, {
    "url": "favicon-16x16.png",
    "revision": "fd7222b135f15597841edbac0aa9c803"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "3f23d0be91eef96f0a0fc3b6e27d9e82"
  }, {
    "url": "android-chrome-512x512.png",
    "revision": "89874d965ab968ae5eddaa75bac6ba3b"
  }, {
    "url": "android-chrome-192x192.png",
    "revision": "4b4e1636ecc1bddd432de62586562d2e"
  }, {
    "url": "logos/wallet.png",
    "revision": "38f83b9ba60052986ef7340d09059c71"
  }, {
    "url": "logos/upaisa.png",
    "revision": "96e10c76b9a6932254407fae5c12874f"
  }, {
    "url": "logos/sadapay.png",
    "revision": "1ebd034e0a924c5b8dbd8a6710dac1f1"
  }, {
    "url": "logos/raqami.png",
    "revision": "e28b92bfcbf4f6f21a4e57f80c32d8f6"
  }, {
    "url": "logos/nayapay.png",
    "revision": "d5cbea2ee729cfbdcde2ef3774f5fa70"
  }, {
    "url": "logos/jazzcash.png",
    "revision": "e41dff903a1ad677d74118163d3072fb"
  }, {
    "url": "logos/easypaisa.png",
    "revision": "6d4a04bf987bd052479c59cf8df4021e"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-tQZaGLnU.js",
    "revision": null
  }, {
    "url": "assets/web-DNgnbo7V.js",
    "revision": null
  }, {
    "url": "assets/web-Czh3mT94.js",
    "revision": null
  }, {
    "url": "assets/web-BU_X9ioi.js",
    "revision": null
  }, {
    "url": "assets/web-BDGsiBnU.js",
    "revision": null
  }, {
    "url": "assets/web-772OZAzF.js",
    "revision": null
  }, {
    "url": "assets/index-Bp2MNW4F.css",
    "revision": null
  }, {
    "url": "assets/index-BnO4rN9Z.js",
    "revision": null
  }, {
    "url": "android-chrome-192x192.png",
    "revision": "4b4e1636ecc1bddd432de62586562d2e"
  }, {
    "url": "android-chrome-512x512.png",
    "revision": "89874d965ab968ae5eddaa75bac6ba3b"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "3f23d0be91eef96f0a0fc3b6e27d9e82"
  }, {
    "url": "favicon-16x16.png",
    "revision": "fd7222b135f15597841edbac0aa9c803"
  }, {
    "url": "favicon-32x32.png",
    "revision": "cf5b20861de2a71b9f02cff733941186"
  }, {
    "url": "favicon.ico",
    "revision": "eb9501a22e3803eede51d8c252a1c978"
  }, {
    "url": "icon.svg",
    "revision": "5cefd918b4a75be7e0c0981b890768bd"
  }, {
    "url": "pwa-192x192.png",
    "revision": "4b4e1636ecc1bddd432de62586562d2e"
  }, {
    "url": "pwa-512x512.png",
    "revision": "89874d965ab968ae5eddaa75bac6ba3b"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "62c73faf0d30267fca523dbccc7282e1"
  }, {
    "url": "manifest.webmanifest",
    "revision": "d7819658b3e3941a4b133607a60c92b4"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/__\/auth/, /^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
