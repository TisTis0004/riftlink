import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

export function registerServiceWorker(): void {
  try {
    if (
      typeof window === "undefined" ||
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }

    const cap = (
      window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean };
      }
    ).Capacitor;
    if (cap?.isNativePlatform?.()) {
      return;
    }

    const metaEnv = (
      import.meta as ImportMeta & { env?: { PROD?: boolean } }
    ).env;
    const isProd = metaEnv?.PROD ?? false;
    const isSecureOrigin =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (!isProd || !isSecureOrigin) {
      return;
    }

    const register = () => {
      const baseUri =
        typeof document !== "undefined" && document.baseURI
          ? document.baseURI
          : window.location.href;
      const swUrl = new URL("sw.js", baseUri).toString();
      void navigator.serviceWorker.register(swUrl).catch(() => {
        // Ignore service worker registration errors in unsupported environments
      });
    };

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }
  } catch {
    // Ignore environment errors
  }
}

registerServiceWorker();
