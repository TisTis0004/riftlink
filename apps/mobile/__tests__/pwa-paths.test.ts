import React from "react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import {
  PUBLISHED_APK_URL,
  PUBLISHED_GITHUB_URL,
  PUBLISHED_PWA_URL,
  PUBLISHED_WINDOWS_SETUP_URL,
} from "@riftlink/shared";
import {
  cleanPairingPathname,
  extractInitialPairingUrlFromWindow,
} from "../src/platform/adapters";
import { InstallAppBanner } from "../src/components/InstallAppBanner";

describe("PWA sub-path pairing URL handling & manifest", () => {
  const originalLocation = window.location;
  const originalUserAgent = navigator.userAgent;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: originalUserAgent,
    });
    Object.defineProperty(navigator, "standalone", {
      configurable: true,
      value: undefined,
    });
    delete (window as unknown as Record<string, unknown>).Capacitor;
  });

  it("cleanPairingPathname preserves base path prefixes while collapsing /pair", () => {
    expect(cleanPairingPathname("/riftlink/pair")).toBe("/riftlink/");
    expect(cleanPairingPathname("/riftlink/pair/")).toBe("/riftlink/");
    expect(cleanPairingPathname("/riftlink/")).toBe("/riftlink/");
    expect(cleanPairingPathname("/pair")).toBe("/");
    expect(cleanPairingPathname("/pair/")).toBe("/");
    expect(cleanPairingPathname("/")).toBe("/");
  });

  it("extractInitialPairingUrlFromWindow strips sensitive query/hash and preserves /riftlink/ base path", () => {
    const replaceStateSpy = vi
      .spyOn(window.history, "replaceState")
      .mockImplementation(() => {});

    const cases: Array<{ href: string; expectedCleanPath: string }> = [
      {
        href: "https://tistis0004.github.io/riftlink/pair?room=1&code=ABC123#key=secret",
        expectedCleanPath: "/riftlink/",
      },
      {
        href: "https://tistis0004.github.io/riftlink/?room=1#key=secret",
        expectedCleanPath: "/riftlink/",
      },
      {
        href: "https://example.com/pair?room=1#key=secret",
        expectedCleanPath: "/",
      },
    ];

    for (const { href, expectedCleanPath } of cases) {
      replaceStateSpy.mockClear();
      const parsed = new URL(href);
      Object.defineProperty(window, "location", {
        configurable: true,
        value: {
          href: parsed.href,
          pathname: parsed.pathname,
          search: parsed.search,
          hash: parsed.hash,
          protocol: parsed.protocol,
          hostname: parsed.hostname,
        },
      });

      const extracted = extractInitialPairingUrlFromWindow();
      expect(extracted).toBe(href);
      expect(replaceStateSpy).toHaveBeenCalledWith(null, "", expectedCleanPath);
    }
  });

  it("public/manifest.json uses relative sub-path fields and real PNG icons", () => {
    const manifestPath = path.resolve(__dirname, "../public/manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      id: string;
      start_url: string;
      scope: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.id).toBe("./");
    expect(manifest.start_url).toBe("./");
    expect(manifest.scope).toBe("./");
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: "./icons/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        }),
        expect.objectContaining({
          src: "./icons/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        }),
        expect.objectContaining({
          src: "./icons/icon-maskable-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        }),
      ])
    );
  });

  it("InstallAppBanner hides compact mode when running inside Capacitor native", () => {
    (window as unknown as { Capacitor: { isNativePlatform: () => boolean } }).Capacitor =
      {
        isNativePlatform: () => true,
      };

    const { container } = render(
      React.createElement(InstallAppBanner, { variant: "compact" })
    );
    expect(container.innerHTML).toBe("");
  });

  it("InstallAppBanner captures beforeinstallprompt and displays 1-tap install + Android APK button", () => {
    render(React.createElement(InstallAppBanner, { variant: "compact" }));
    expect(screen.getByTestId("install-apk-btn")).toBeTruthy();

    const promptEvent = Object.assign(new Event("beforeinstallprompt"), {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });

    act(() => {
      window.dispatchEvent(promptEvent);
    });

    expect(screen.getByTestId("install-pwa-btn")).toBeTruthy();
  });

  it("InstallAppBanner shows iOS Safari instructions and CriOS warning when on iPhone Chrome", () => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.0.0 Mobile/15E148 Safari/604.1",
    });

    render(React.createElement(InstallAppBanner, { variant: "compact" }));
    const iosSteps = screen.getByTestId("ios-install-steps");
    expect(iosSteps.textContent).toContain("Tap Share (↑) → Add to Home Screen");
    expect(iosSteps.textContent).toContain("Open in Safari to install");
  });

  it("InstallAppBanner full variant renders Share with Friends links using @riftlink/shared constants", () => {
    render(React.createElement(InstallAppBanner, { variant: "full" }));
    const card = screen.getByTestId("share-with-friends-card");
    expect(screen.getByTestId("share-pwa-url-btn")).toBeTruthy();
    expect(card.textContent).toContain(PUBLISHED_PWA_URL);
    expect(card.textContent).toContain(PUBLISHED_APK_URL);
    expect(card.textContent).toContain(PUBLISHED_WINDOWS_SETUP_URL);
    expect(card.textContent).toContain(PUBLISHED_GITHUB_URL);
  });
});
