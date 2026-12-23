import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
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
  borderRadius?: number;
  resizeMode?: "cover" | "contain";
  alt?: string;
  style?: StyleProp<ViewStyle | ImageStyle>;
  testID?: string;
}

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
  borderRadius = 0,
  resizeMode = "cover",
  alt,
  style,
  testID,
}) => {
  const candidates = useMemo(() => buildUrlChain(source), [
    typeof source === "string"
      ? source
      : `${source.primary}|${source.secondary ?? ""}|${source.fallback}`,
  ]);

  const [candidateIndex, setCandidateIndex] = useState(0);
  const [loaded, setLoaded] = useState(() => {
    const first = candidates[0] ?? "";
    return first.startsWith("data:") || candidates.length === 0;
  });

  const shimmerOpacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    setCandidateIndex(0);
    const first = candidates[0] ?? "";
    setLoaded(first.startsWith("data:") || candidates.length === 0);
  }, [candidates]);

  useEffect(() => {
    if (loaded) return;

    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerOpacity, {
          toValue: 0.85,
          duration: 650,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(shimmerOpacity, {
          toValue: 0.35,
          duration: 650,
          useNativeDriver: Platform.OS !== "web",
        }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
    };
  }, [loaded, shimmerOpacity]);

  const currentUrl =
    candidates[Math.min(candidateIndex, Math.max(0, candidates.length - 1))] ??
    "";

  const resolvedWidth = width ?? size ?? 48;
  const resolvedHeight = height ?? size ?? 48;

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

      {!loaded ? (
        <Animated.View
          pointerEvents="none"
          testID={testID ? `${testID}-skeleton` : undefined}
          style={[
            styles.skeleton,
            {
              borderRadius,
              opacity: shimmerOpacity,
            },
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
