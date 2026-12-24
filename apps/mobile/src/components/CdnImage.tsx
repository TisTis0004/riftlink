import React, { useEffect, useMemo, useState } from "react";
import {
  Image,
  Platform,
  StyleSheet,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import type { ResolvedAssetUrl } from "@riftlink/shared";
import { HEXTECH } from "../theme/hextech";

export interface CdnImageProps {
  source: ResolvedAssetUrl | string;
  size?: number;
  width?: number;
  height?: number;
  fillContainer?: boolean;
  transparentBg?: boolean;
  borderRadius?: number;
  resizeMode?: "cover" | "contain";
  alt?: string;
  style?: StyleProp<ViewStyle | ImageStyle>;
  testID?: string;
}

const SHIMMER_STYLE_ID = "riftlink-cdn-shimmer-css";

function ensureShimmerKeyframes(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(SHIMMER_STYLE_ID)) return;
  const styleEl = document.createElement("style");
  styleEl.id = SHIMMER_STYLE_ID;
  styleEl.textContent = `
@keyframes riftlinkCdnPulse {
  0%, 100% { opacity: 0.42; }
  50% { opacity: 0.78; }
}
@media (prefers-reduced-motion: reduce) {
  [data-rift-skeleton="1"] {
    animation: none !important;
  }
}
`;
  document.head.appendChild(styleEl);
}

const WEB_SHIMMER_STYLE: ViewStyle | undefined =
  Platform.OS === "web"
    ? ({
        animationName: "riftlinkCdnPulse",
        animationDuration: "1.4s",
        animationTimingFunction: "ease-in-out",
        animationIterationCount: "infinite",
      } as unknown as ViewStyle)
    : undefined;

function buildUrlChain(source: ResolvedAssetUrl | string): string[] {
  if (typeof source === "string") {
    return source.trim().length > 0 ? [source.trim()] : [];
  }
  const list: string[] = [];
  const pushUnique = (val?: string) => {
    if (!val) return;
    const trimmed = val.trim();
    if (trimmed.length > 0 && !list.includes(trimmed)) {
      list.push(trimmed);
    }
  };
  pushUnique(source.primary);
  pushUnique(source.secondary);
  pushUnique(source.fallback);
  return list;
}

export const CdnImage: React.FC<CdnImageProps> = ({
  source,
  size,
  width,
  height,
  fillContainer = false,
  transparentBg = false,
  borderRadius = 0,
  resizeMode = "cover",
  alt,
  style,
  testID,
}) => {
  const sourceKey =
    typeof source === "string"
      ? source
      : `${source.primary}|${source.secondary ?? ""}|${source.fallback}`;

  const candidates = useMemo(() => buildUrlChain(source), [sourceKey]);

  const [candidateIndex, setCandidateIndex] = useState(0);
  const [loaded, setLoaded] = useState(() => {
    const first = candidates[0] ?? "";
    return first.startsWith("data:") || candidates.length === 0;
  });

  useEffect(() => {
    ensureShimmerKeyframes();
  }, []);

  useEffect(() => {
    setCandidateIndex(0);
    const first = candidates[0] ?? "";
    setLoaded(first.startsWith("data:") || candidates.length === 0);
  }, [candidates]);

  const currentUrl =
    candidates[Math.min(candidateIndex, Math.max(0, candidates.length - 1))] ??
    "";

  const resolvedWidth = fillContainer ? "100%" : (width ?? size ?? 48);
  const resolvedHeight = fillContainer ? "100%" : (height ?? size ?? 48);

  const handleError = () => {
    if (candidateIndex + 1 < candidates.length) {
      const nextIndex = candidateIndex + 1;
      const nextUrl = candidates[nextIndex] ?? "";
      setCandidateIndex(nextIndex);
      if (nextUrl.startsWith("data:")) {
        setLoaded(true);
      }
    } else {
      setLoaded(true);
    }
  };

  const handleLoad = () => {
    setLoaded(true);
  };

  return (
    <View
      testID={testID}
      accessibilityLabel={alt}
      style={[
        styles.container,
        transparentBg && styles.containerTransparent,
        {
          width: resolvedWidth,
          height: resolvedHeight,
          borderRadius,
        },
        style as StyleProp<ViewStyle>,
      ]}
    >
      {currentUrl.length > 0 ? (
        <Image
          source={{ uri: currentUrl }}
          accessibilityLabel={alt}
          resizeMode={resizeMode}
          onLoad={handleLoad}
          onError={handleError}
          style={[
            styles.image,
            {
              width: resolvedWidth,
              height: resolvedHeight,
              borderRadius,
            },
          ]}
        />
      ) : null}

      {!loaded && !transparentBg ? (
        <View
          pointerEvents="none"
          testID={testID ? `${testID}-skeleton` : undefined}
          style={[
            styles.skeleton,
            { borderRadius },
            WEB_SHIMMER_STYLE,
          ]}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: HEXTECH.surfaceElevated,
  },
  containerTransparent: {
    backgroundColor: "transparent",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  skeleton: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: HEXTECH.surfaceHover,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
});
