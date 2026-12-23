import React, { useEffect } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { HEXTECH } from "../theme/hextech";

const AMBIENT_STYLE_ID = "riftlink-ambient-bg-css";

function ensureAmbientStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(AMBIENT_STYLE_ID)) return;

  const styleEl = document.createElement("style");
  styleEl.id = AMBIENT_STYLE_ID;
  styleEl.textContent = `
@keyframes riftlinkAmbientDrift {
  0% {
    transform: translate3d(-2%, -1.5%, 0) scale(1);
  }
  50% {
    transform: translate3d(2.5%, 2%, 0) scale(1.06);
  }
  100% {
    transform: translate3d(-2%, -1.5%, 0) scale(1);
  }
}

@keyframes riftlinkAmbientBreath {
  0%, 100% {
    transform: translate3d(1.5%, 1%, 0) scale(1);
    opacity: 0.72;
  }
  50% {
    transform: translate3d(-2%, -1.8%, 0) scale(1.08);
    opacity: 1;
  }
}

@keyframes riftlinkConstellationGlide {
  0% {
    transform: translate3d(0px, 0px, 0);
  }
  50% {
    transform: translate3d(-8px, 6px, 0);
  }
  100% {
    transform: translate3d(0px, 0px, 0);
  }
}

.riftlink-ambient-teal {
  animation: riftlinkAmbientDrift 26s ease-in-out infinite;
  will-change: transform;
}

.riftlink-ambient-gold {
  animation: riftlinkAmbientBreath 22s ease-in-out infinite;
  will-change: transform, opacity;
}

.riftlink-ambient-constellation {
  animation: riftlinkConstellationGlide 28s ease-in-out infinite;
  will-change: transform;
}

@media (prefers-reduced-motion: reduce) {
  .riftlink-ambient-teal,
  .riftlink-ambient-gold,
  .riftlink-ambient-constellation {
    animation: none !important;
    transform: none !important;
  }
}
`;
  document.head.appendChild(styleEl);
}

export const AmbientBackground: React.FC = React.memo(() => {
  useEffect(() => {
    ensureAmbientStyles();
  }, []);

  return (
    <View
      pointerEvents="none"
      testID="ambient-background"
      style={styles.root}
    >
      {Platform.OS === "web" ? (
        <>
          {/* Hextech Teal Mist Layer (Top-Left / Upper Arc) */}
          <div
            aria-hidden="true"
            className="riftlink-ambient-teal"
            style={{
              position: "absolute",
              top: "-18%",
              left: "-16%",
              width: "78%",
              height: "62%",
              borderRadius: "50%",
              background:
                "radial-gradient(ellipse at center, rgba(10, 200, 185, 0.085) 0%, rgba(10, 200, 185, 0.03) 45%, rgba(1, 10, 19, 0) 74%)",
              pointerEvents: "none",
            }}
          />

          {/* Warm Runeterra Gold Mist Layer (Lower-Right / Horizon) */}
          <div
            aria-hidden="true"
            className="riftlink-ambient-gold"
            style={{
              position: "absolute",
              bottom: "-20%",
              right: "-14%",
              width: "82%",
              height: "64%",
              borderRadius: "50%",
              background:
                "radial-gradient(ellipse at center, rgba(200, 170, 110, 0.075) 0%, rgba(200, 170, 110, 0.025) 46%, rgba(1, 10, 19, 0) 75%)",
              pointerEvents: "none",
            }}
          />

          {/* Subtle Runeterra Constellation & Hextech Arc Geometry */}
          <svg
            aria-hidden="true"
            className="riftlink-ambient-constellation"
            viewBox="0 0 600 900"
            preserveAspectRatio="xMidYMid slice"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              opacity: 0.42,
              pointerEvents: "none",
            }}
          >
            {/* Large faint celestial hextech arcs */}
            <circle
              cx="490"
              cy="170"
              r="210"
              fill="none"
              stroke="rgba(200, 170, 110, 0.09)"
              strokeWidth="0.9"
            />
            <circle
              cx="490"
              cy="170"
              r="142"
              fill="none"
              stroke="rgba(10, 200, 185, 0.08)"
              strokeWidth="0.7"
              strokeDasharray="4 10"
            />
            <circle
              cx="95"
              cy="730"
              r="230"
              fill="none"
              stroke="rgba(10, 200, 185, 0.075)"
              strokeWidth="0.8"
            />

            {/* Subtle constellation threads */}
            <polyline
              points="72,158 158,212 246,184 328,244"
              fill="none"
              stroke="rgba(10, 200, 185, 0.11)"
              strokeWidth="0.75"
            />
            <polyline
              points="370,640 448,596 520,658 486,742"
              fill="none"
              stroke="rgba(200, 170, 110, 0.10)"
              strokeWidth="0.75"
            />

            {/* Soft star nodes */}
            <circle cx="72" cy="158" r="1.8" fill="rgba(10, 200, 185, 0.35)" />
            <circle cx="158" cy="212" r="2.2" fill="rgba(200, 170, 110, 0.32)" />
            <circle cx="246" cy="184" r="1.5" fill="rgba(10, 200, 185, 0.3)" />
            <circle cx="328" cy="244" r="1.9" fill="rgba(200, 170, 110, 0.28)" />
            <circle cx="490" cy="170" r="2.4" fill="rgba(200, 170, 110, 0.36)" />
            <circle cx="370" cy="640" r="1.7" fill="rgba(200, 170, 110, 0.32)" />
            <circle cx="448" cy="596" r="2.1" fill="rgba(10, 200, 185, 0.34)" />
            <circle cx="520" cy="658" r="1.6" fill="rgba(200, 170, 110, 0.3)" />
            <circle cx="486" cy="742" r="1.9" fill="rgba(10, 200, 185, 0.28)" />
            <circle cx="122" cy="490" r="1.4" fill="rgba(240, 230, 210, 0.22)" />
            <circle cx="534" cy="410" r="1.5" fill="rgba(240, 230, 210, 0.2)" />
          </svg>
        </>
      ) : (
        <>
          <View style={styles.nativeTealOrb} />
          <View style={styles.nativeGoldOrb} />
        </>
      )}
    </View>
  );
});

AmbientBackground.displayName = "AmbientBackground";

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: HEXTECH.bg,
    overflow: "hidden",
    zIndex: 0,
  },
  nativeTealOrb: {
    position: "absolute",
    top: -120,
    left: -100,
    width: 340,
    height: 340,
    borderRadius: 170,
    backgroundColor: "rgba(10, 200, 185, 0.06)",
  },
  nativeGoldOrb: {
    position: "absolute",
    bottom: -140,
    right: -100,
    width: 360,
    height: 360,
    borderRadius: 180,
    backgroundColor: "rgba(200, 170, 110, 0.055)",
  },
});

export default AmbientBackground;
