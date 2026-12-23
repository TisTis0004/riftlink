import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: null,
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : typeof error === "string" && error.length > 0
          ? error
          : null;
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    try {
      console.error(
        "[RiftLink] Render error caught by ErrorBoundary:",
        error,
        info.componentStack
      );
    } catch {
      // Ignore console logging failures in restricted environments
    }
  }

  private readonly handleReset = (): void => {
    this.setState({
      hasError: false,
      errorMessage: null,
    });
    this.props.onReset?.();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.fallbackTitle ?? "Something went wrong";

    return (
      <View testID="error-boundary-fallback" style={styles.container}>
        <View style={styles.card}>
          <View style={styles.iconBadge}>
            <AlertTriangle size={26} color={HEXTECH.gold} />
          </View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.description}>
            This view hit an unexpected display hiccup. Your PC pairing and saved
            profile data are still safe.
          </Text>
          {this.state.errorMessage ? (
            <Text style={styles.detail} numberOfLines={3}>
              {this.state.errorMessage}
            </Text>
          ) : null}
          <Pressable
            testID="error-boundary-retry"
            accessibilityRole="button"
            accessibilityLabel="Reload View"
            onPress={this.handleReset}
            style={({ pressed }: { pressed: boolean }) => [
              styles.retryButton,
              pressed && styles.retryButtonPressed,
            ]}
          >
            <RotateCcw size={16} color={HEXTECH.bg} />
            <Text style={styles.retryText}>Reload View</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: HEXTECH.bg,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.lg,
    padding: 24,
    alignItems: "center",
    gap: 12,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  title: {
    color: HEXTECH.goldLight,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: 0.3,
  },
  description: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  detail: {
    color: HEXTECH.textMuted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    backgroundColor: HEXTECH.surfaceElevated,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    width: "100%",
  },
  retryButton: {
    marginTop: 6,
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 22,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
  },
  retryButtonPressed: {
    backgroundColor: HEXTECH.goldLight,
  },
  retryText: {
    color: HEXTECH.bg,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
});

export default ErrorBoundary;
