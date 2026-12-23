export interface SafeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryFallback = new Map<string, string>();

function getWebLocalStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private mode or restricted storage environment
  }
  return null;
}

export const storage: SafeStorage = {
  getItem(key: string): string | null {
    const ls = getWebLocalStorage();
    if (ls) {
      try {
        return ls.getItem(key);
      } catch {
        // Fallback to memory store
      }
    }
    return memoryFallback.has(key) ? (memoryFallback.get(key) ?? null) : null;
  },

  setItem(key: string, value: string): void {
    memoryFallback.set(key, value);
    const ls = getWebLocalStorage();
    if (ls) {
      try {
        ls.setItem(key, value);
      } catch {
        // Ignore quota or privacy errors
      }
    }
  },

  removeItem(key: string): void {
    memoryFallback.delete(key);
    const ls = getWebLocalStorage();
    if (ls) {
      try {
        ls.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    }
  },
};

function safeVibrate(pattern: number | number[]): void {
  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Vibration API unavailable or blocked
  }
}

export function triggerMatchFoundVibration(enabled: boolean): void {
  if (!enabled) return;
  safeVibrate([300, 100, 300, 100, 400]);
}

export function triggerSelectionHaptic(enabled: boolean): void {
  if (!enabled) return;
  safeVibrate(12);
}

export function triggerImpactHaptic(enabled: boolean): void {
  if (!enabled) return;
  safeVibrate(28);
}

export function triggerErrorHaptic(enabled: boolean): void {
  if (!enabled) return;
  safeVibrate([45, 35, 45]);
}

interface WebkitWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

export function playMatchFoundChime(enabled: boolean): void {
  if (!enabled) return;
  try {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (typeof AudioCtx !== "function") return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Crisp Hextech rising two-tone chord (D5 + A5 -> F#5 + D6)
    const tones: Array<{ freq: number; start: number; duration: number; gain: number }> = [
      { freq: 587.33, start: 0, duration: 0.24, gain: 0.14 },
      { freq: 880.0, start: 0.02, duration: 0.24, gain: 0.1 },
      { freq: 739.99, start: 0.16, duration: 0.36, gain: 0.14 },
      { freq: 1174.66, start: 0.18, duration: 0.42, gain: 0.12 },
    ];

    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(tone.freq, now + tone.start);

      gainNode.gain.setValueAtTime(0.0001, now + tone.start);
      gainNode.gain.exponentialRampToValueAtTime(tone.gain, now + tone.start + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(
        0.0001,
        now + tone.start + tone.duration
      );

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + tone.start);
      osc.stop(now + tone.start + tone.duration + 0.02);
    }

    setTimeout(() => {
      try {
        void ctx.close();
      } catch {
        // Ignore close errors
      }
    }, 800);
  } catch {
    // Headless, jsdom, or autoplay-blocked environment
  }
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  try {
    if (typeof Notification === "undefined") {
      return "unsupported";
    }
    if (Notification.permission === "granted") {
      return "granted";
    }
    return await Notification.requestPermission();
  } catch {
    return "unsupported";
  }
}

export function showMatchFoundNotification(title: string, body: string): void {
  try {
    if (
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    ) {
      return;
    }
    new Notification(title, {
      body,
      tag: "riftlink-match-found",
      requireInteraction: true,
    });
  } catch {
    // Notification constructor unsupported in current context
  }
}

interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
}

interface WakeLockLike {
  request(type: "screen"): Promise<WakeLockSentinelLike>;
}

export async function acquireChampSelectWakeLock(): Promise<() => Promise<void>> {
  const noop = async (): Promise<void> => {};
  try {
    if (typeof navigator === "undefined") {
      return noop;
    }
    const wakeLock = (navigator as unknown as { wakeLock?: WakeLockLike })
      .wakeLock;
    if (!wakeLock || typeof wakeLock.request !== "function") {
      return noop;
    }

    const sentinel = await wakeLock.request("screen");
    let released = false;

    return async (): Promise<void> => {
      if (released || sentinel.released) return;
      released = true;
      try {
        await sentinel.release();
      } catch {
        // Ignore release errors
      }
    };
  } catch {
    return noop;
  }
}

export function cleanPairingPathname(pathname: string): string {
  if (!pathname || pathname === "/pair" || pathname === "/pair/") {
    return "/";
  }
  if (pathname.endsWith("/pair/")) {
    return pathname.slice(0, -5);
  }
  if (pathname.endsWith("/pair")) {
    return pathname.slice(0, -4);
  }
  return pathname;
}

export function extractInitialPairingUrlFromWindow(): string | null {
  try {
    if (typeof window === "undefined" || !window.location) {
      return null;
    }

    const href = window.location.href;
    if (!href) return null;

    const hash = window.location.hash ?? "";
    const search = window.location.search ?? "";

    const hasKeyHash =
      hash.includes("#key=") ||
      hash.includes("&key=") ||
      href.includes("#key=") ||
      hash.includes("#k=") ||
      hash.includes("&k=") ||
      href.includes("#k=");
    const hasPairingParams =
      search.includes("?room=") ||
      search.includes("&room=") ||
      search.includes("?code=") ||
      search.includes("&code=") ||
      search.includes("?t=") ||
      search.includes("&t=") ||
      search.includes("?l=") ||
      search.includes("&l=") ||
      search.includes("?c=") ||
      search.includes("&c=");

    if (!hasKeyHash && !hasPairingParams) {
      return null;
    }

    // Immediately strip sensitive #key= fragment and pairing query parameters
    // from the browser address bar while preserving any hosted base path prefix
    // (e.g. /riftlink/pair?room=1#key=abc -> /riftlink/).
    try {
      if (
        window.history &&
        typeof window.history.replaceState === "function"
      ) {
        const parsed = new URL(href);
        const cleanPath = cleanPairingPathname(parsed.pathname);
        window.history.replaceState(null, "", cleanPath);
      }
    } catch {
      // Ignore history replacement errors in non-standard environments
    }

    return href;
  } catch {
    return null;
  }
}
