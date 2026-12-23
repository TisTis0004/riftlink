import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import jsQR from "jsqr";
import {
  AlertTriangle,
  Camera,
  ClipboardPaste,
  Hexagon,
  Image as ImageIcon,
  Link2,
  Lock,
  QrCode,
  X,
} from "lucide-react";
import { parsePairingInput } from "@riftlink/shared";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { InstallAppBanner } from "../components/InstallAppBanner";

interface BarcodeDetectorResult {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement): Promise<BarcodeDetectorResult[]>;
}

type BarcodeDetectorCtor = new (options?: {
  formats?: string[];
}) => BarcodeDetectorLike;

interface WindowWithBarcodeDetector extends Window {
  BarcodeDetector?: BarcodeDetectorCtor;
}

const TINT = {
  cardGlass: "rgba(9, 20, 40, 0.84)",
  bgInput: "rgba(5, 16, 31, 0.9)",
  cyanSoft: "rgba(10, 200, 185, 0.14)",
  goldSoft: "rgba(200, 170, 110, 0.14)",
  crimsonSoft: "rgba(232, 64, 87, 0.16)",
} as const;

const SCAN_TICK_MS = 120;
const ROI_CANVAS_SIZE = 540;
const FULL_FRAME_MAX_WIDTH = 640;

export function PairingScreen(): React.JSX.Element {
  const errorBanner = useRiftStore((s) => s.errorBanner);
  const connectionMode = useRiftStore((s) => s.connectionMode);
  const connectWithPairingInput = useRiftStore((s) => s.connectWithPairingInput);
  const pushToast = useRiftStore((s) => s.pushToast);

  const [pairingText, setPairingText] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Camera QR scanner state (Hardware BarcodeDetector + ROI/Full-frame jsQR)
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decodingImage, setDecodingImage] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const roiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanningActiveRef = useRef(false);
  const mountedRef = useRef(true);

  const stopCamera = useCallback(() => {
    scanningActiveRef.current = false;
    if (scanTimerRef.current !== null) {
      clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors during cleanup
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (mountedRef.current) {
      setCameraActive(false);
      setCameraStarting(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  const submitRawInput = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        setLocalError("Paste your RiftLink pairing link to connect.");
        return;
      }

      setLocalError(null);
      setCameraError(null);

      try {
        parsePairingInput(trimmed);
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : "Invalid RiftLink pairing link."
        );
        return;
      }

      setSubmitting(true);
      try {
        await connectWithPairingInput(trimmed);
      } catch (err) {
        if (mountedRef.current) {
          setLocalError(
            err instanceof Error ? err.message : "Failed to connect to your PC."
          );
        }
      } finally {
        if (mountedRef.current) {
          setSubmitting(false);
        }
      }
    },
    [connectWithPairingInput]
  );

  const handleSubmitPrimary = useCallback(() => {
    void submitRawInput(pairingText);
  }, [pairingText, submitRawInput]);

  const handlePasteClipboard = useCallback(async () => {
    setLocalError(null);
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.readText === "function"
      ) {
        const text = await navigator.clipboard.readText();
        if (text && text.trim().length > 0) {
          setPairingText(text.trim());
          pushToast?.("Pasted pairing link", "info");
          return;
        }
      }
      setLocalError("Clipboard is empty. Long-press the box to paste your link.");
    } catch {
      setLocalError("Tap and hold the box below to paste your link.");
    }
  }, [pushToast]);

  const startCameraScan = useCallback(async () => {
    setCameraError(null);
    setLocalError(null);

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setCameraError(
        "Camera scanning requires HTTPS or localhost. Choose a QR photo or paste your link below."
      );
      return;
    }

    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      if (!mountedRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      // Attempt continuous autofocus on supported mobile rear cameras
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.applyConstraints === "function") {
        try {
          await videoTrack.applyConstraints({
            advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
          });
        } catch {
          // Focus mode constraint not supported on all browsers/devices
        }
      }

      streamRef.current = stream;
      scanningActiveRef.current = true;
      setCameraActive(true);
      setCameraStarting(false);

      // Instantiate hardware BarcodeDetector once if supported
      let hardwareDetector: BarcodeDetectorLike | null = null;
      if (typeof window !== "undefined") {
        const Ctor = (window as WindowWithBarcodeDetector).BarcodeDetector;
        if (typeof Ctor === "function") {
          try {
            hardwareDetector = new Ctor({ formats: ["qr_code"] });
          } catch {
            hardwareDetector = null;
          }
        }
      }

      const handleDecodedQr = (rawValue: string) => {
        stopCamera();
        setPairingText(rawValue);
        pushToast?.("QR code scanned — connecting...", "success");
        void submitRawInput(rawValue);
      };

      const runScanTick = async () => {
        if (!mountedRef.current || !scanningActiveRef.current || !streamRef.current) {
          return;
        }

        const video = videoRef.current;
        if (!video) {
          scanTimerRef.current = setTimeout(() => {
            void runScanTick();
          }, SCAN_TICK_MS);
          return;
        }

        if (video.srcObject !== streamRef.current) {
          video.srcObject = streamRef.current;
          void video.play().catch(() => {
            // Autoplay may settle on next tick
          });
        }

        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          // Pass 1: Hardware BarcodeDetector (fast & distance-tolerant)
          if (hardwareDetector) {
            try {
              const detected = await hardwareDetector.detect(video);
              if (!mountedRef.current || !scanningActiveRef.current) return;
              const match = detected.find(
                (item) => typeof item.rawValue === "string" && item.rawValue.trim().length > 0
              );
              if (match?.rawValue) {
                handleDecodedQr(match.rawValue);
                return;
              }
            } catch {
              // Fall through to canvas jsQR passes
            }
          }

          if (typeof document !== "undefined") {
            const vw = video.videoWidth;
            const vh = video.videoHeight;

            // Pass 2: Center-Cropped 55% Square High-Res ROI (540x540) via jsQR
            let roiCanvas = roiCanvasRef.current;
            if (!roiCanvas) {
              roiCanvas = document.createElement("canvas");
              roiCanvasRef.current = roiCanvas;
            }
            roiCanvas.width = ROI_CANVAS_SIZE;
            roiCanvas.height = ROI_CANVAS_SIZE;
            const roiCtx = roiCanvas.getContext("2d", { willReadFrequently: true });
            if (roiCtx) {
              const cropSide = Math.max(1, Math.round(Math.min(vw, vh) * 0.55));
              const sx = Math.max(0, Math.round((vw - cropSide) / 2));
              const sy = Math.max(0, Math.round((vh - cropSide) / 2));
              roiCtx.drawImage(
                video,
                sx,
                sy,
                cropSide,
                cropSide,
                0,
                0,
                ROI_CANVAS_SIZE,
                ROI_CANVAS_SIZE
              );
              const roiImage = roiCtx.getImageData(
                0,
                0,
                ROI_CANVAS_SIZE,
                ROI_CANVAS_SIZE
              );
              const decodedRoi = jsQR(
                roiImage.data,
                roiImage.width,
                roiImage.height,
                { inversionAttempts: "attemptBoth" }
              );
              if (decodedRoi && decodedRoi.data) {
                handleDecodedQr(decodedRoi.data);
                return;
              }
            }

            // Pass 3: Full-Frame Downscaled (max 640px wide) jsQR Fallback
            let fullCanvas = fullCanvasRef.current;
            if (!fullCanvas) {
              fullCanvas = document.createElement("canvas");
              fullCanvasRef.current = fullCanvas;
            }
            const scale = Math.min(1, FULL_FRAME_MAX_WIDTH / vw);
            const fw = Math.max(1, Math.round(vw * scale));
            const fh = Math.max(1, Math.round(vh * scale));
            fullCanvas.width = fw;
            fullCanvas.height = fh;
            const fullCtx = fullCanvas.getContext("2d", { willReadFrequently: true });
            if (fullCtx) {
              fullCtx.drawImage(video, 0, 0, fw, fh);
              const fullImage = fullCtx.getImageData(0, 0, fw, fh);
              const decodedFull = jsQR(fullImage.data, fw, fh, {
                inversionAttempts: "attemptBoth",
              });
              if (decodedFull && decodedFull.data) {
                handleDecodedQr(decodedFull.data);
                return;
              }
            }
          }
        }

        if (mountedRef.current && scanningActiveRef.current) {
          scanTimerRef.current = setTimeout(() => {
            void runScanTick();
          }, SCAN_TICK_MS);
        }
      };

      scanTimerRef.current = setTimeout(() => {
        void runScanTick();
      }, 60);
    } catch (err) {
      if (!mountedRef.current) return;
      setCameraStarting(false);
      setCameraActive(false);

      const errName = err instanceof Error ? err.name : "";
      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        setCameraError(
          "Camera permission denied. Allow camera access or choose a QR photo instead."
        );
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        setCameraError(
          "No camera detected. Choose a QR photo or paste your pairing link below."
        );
      } else {
        setCameraError(
          err instanceof Error
            ? `Unable to start camera: ${err.message}`
            : "Unable to access camera. Try choosing a QR photo instead."
        );
      }
    }
  }, [pushToast, stopCamera, submitRawInput]);

  const handleImageButtonPress = useCallback(() => {
    setCameraError(null);
    setLocalError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    } else {
      setCameraError("Photo picker is only available in browser environments.");
    }
  }, []);

  const handleImageFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;

      setDecodingImage(true);
      setCameraError(null);
      setLocalError(null);

      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") {
              resolve(reader.result);
            } else {
              reject(new Error("Could not read selected photo."));
            }
          };
          reader.onerror = () => reject(new Error("Failed to read image file."));
          reader.readAsDataURL(file);
        });

        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new window.Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Selected file is not a valid image."));
          el.src = dataUrl;
        });

        // Try hardware BarcodeDetector first on uploaded image as well
        if (typeof window !== "undefined") {
          const Ctor = (window as WindowWithBarcodeDetector).BarcodeDetector;
          if (typeof Ctor === "function") {
            try {
              const detector = new Ctor({ formats: ["qr_code"] });
              const found = await detector.detect(img);
              const match = found.find(
                (item) => typeof item.rawValue === "string" && item.rawValue.trim().length > 0
              );
              if (match?.rawValue) {
                setPairingText(match.rawValue);
                pushToast?.("Decoded QR from photo", "success");
                await submitRawInput(match.rawValue);
                return;
              }
            } catch {
              // Fall back to jsQR
            }
          }
        }

        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          throw new Error("Canvas 2D context unavailable.");
        }

        ctx.drawImage(img, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        const decoded = jsQR(imageData.data, width, height, {
          inversionAttempts: "attemptBoth",
        });

        if (!decoded || !decoded.data) {
          setCameraError(
            "No QR code found in that photo. Make sure the QR code is sharp and fully visible."
          );
          return;
        }

        setPairingText(decoded.data);
        pushToast?.("Decoded QR from photo", "success");
        await submitRawInput(decoded.data);
      } catch (err) {
        setCameraError(
          err instanceof Error ? err.message : "Failed to decode QR code from photo."
        );
      } finally {
        if (mountedRef.current) {
          setDecodingImage(false);
        }
      }
    },
    [pushToast, submitRawInput]
  );

  const isConnecting = submitting || connectionMode === "connecting";
  const activeError = localError || errorBanner;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      testID="pairing-screen"
    >
      {/* Hidden Web File Picker for QR Photo Decoding */}
      {typeof document !== "undefined" && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageFileChange}
          style={{ display: "none" }}
          aria-label="Choose QR code photo"
        />
      )}

      {/* Hextech Branded Hero */}
      <View style={styles.hero}>
        <View style={styles.crestOuter}>
          <View style={styles.crestInner}>
            <Hexagon size={44} color={HEXTECH.gold} strokeWidth={1.8} />
            <View style={styles.crestCenterIcon}>
              <QrCode size={18} color={HEXTECH.cyan} strokeWidth={2.2} />
            </View>
          </View>
        </View>
        <Text style={styles.brandTitle}>RIFTLINK</Text>
        <Text style={styles.brandSubtitle}>League of Legends Remote Controller</Text>
        <View style={styles.heroDividerRow}>
          <View style={styles.heroDividerLine} />
          <View style={styles.heroDividerDiamond} />
          <View style={styles.heroDividerLine} />
        </View>
      </View>

      {/* Error Banner */}
      {activeError ? (
        <View style={styles.errorBanner} testID="pairing-error-banner">
          <AlertTriangle size={18} color={HEXTECH.crimson} />
          <Text style={styles.errorBannerText}>{activeError}</Text>
        </View>
      ) : null}

      {/* Flow 1: Scan QR Code */}
      <View style={[styles.card, styles.cardFeatured]}>
        <View style={styles.cardHeader}>
          <QrCode size={18} color={HEXTECH.gold} />
          <Text style={styles.cardTitle}>SCAN QR CODE</Text>
        </View>
        <Text style={styles.cardDesc}>
          Open RiftLink on your PC and point your camera at the QR code to connect instantly.
        </Text>

        <Pressable
          onPress={cameraActive ? stopCamera : () => void startCameraScan()}
          disabled={cameraStarting}
          style={({ pressed }: { pressed: boolean }) => [
            styles.qrPrimaryBtn,
            cameraActive && styles.qrPrimaryBtnActive,
            pressed && styles.pressedOpacity,
          ]}
          testID="pair-camera-btn"
          accessibilityRole="button"
          accessibilityLabel="Scan QR Code"
        >
          {cameraStarting ? (
            <ActivityIndicator size="small" color={HEXTECH.bg} />
          ) : cameraActive ? (
            <X size={18} color={HEXTECH.goldLight} />
          ) : (
            <Camera size={19} color={HEXTECH.bg} />
          )}
          <Text
            style={[
              styles.qrPrimaryBtnText,
              cameraActive && styles.qrPrimaryBtnTextActive,
            ]}
          >
            {cameraActive ? "Close Camera" : "Scan QR Code"}
          </Text>
        </Pressable>

        {/* Live Camera Viewfinder with Hextech Corner Brackets */}
        {cameraActive ? (
          <View style={styles.cameraContainer} testID="pair-camera-viewfinder">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              style={{
                width: "100%",
                height: 270,
                objectFit: "cover",
                borderRadius: RADIUS.md,
                backgroundColor: "#000",
                display: "block",
              }}
            />
            <View pointerEvents="none" style={styles.reticleOverlay}>
              <View style={styles.reticleFrame}>
                <View style={[styles.cornerBracket, styles.cornerTL]} />
                <View style={[styles.cornerBracket, styles.cornerTR]} />
                <View style={[styles.cornerBracket, styles.cornerBL]} />
                <View style={[styles.cornerBracket, styles.cornerBR]} />
              </View>
              <View style={styles.reticleHintPill}>
                <Text style={styles.reticleHint}>
                  Point at the QR code on your PC
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        <Pressable
          onPress={handleImageButtonPress}
          disabled={decodingImage}
          style={({ pressed }: { pressed: boolean }) => [
            styles.qrPhotoBtn,
            pressed && styles.pressedOpacity,
          ]}
          testID="pair-qr-image-btn"
          accessibilityRole="button"
          accessibilityLabel="Choose QR photo"
        >
          {decodingImage ? (
            <ActivityIndicator size="small" color={HEXTECH.cyan} />
          ) : (
            <ImageIcon size={16} color={HEXTECH.cyan} />
          )}
          <Text style={styles.qrPhotoBtnText}>
            {decodingImage ? "Reading QR photo..." : "Choose QR photo"}
          </Text>
        </Pressable>

        {cameraError ? (
          <View style={styles.inlineWarning} testID="pair-camera-error">
            <AlertTriangle size={15} color={HEXTECH.gold} />
            <Text style={styles.inlineWarningText}>{cameraError}</Text>
          </View>
        ) : null}
      </View>

      {/* Flow 2: Paste Pairing Link */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Link2 size={18} color={HEXTECH.cyan} />
          <Text style={styles.cardTitle}>PASTE PAIRING LINK</Text>
          <Pressable
            onPress={() => void handlePasteClipboard()}
            style={({ pressed }: { pressed: boolean }) => [
              styles.pasteChip,
              pressed && styles.pressedOpacity,
            ]}
            testID="pair-clipboard-btn"
            accessibilityRole="button"
            accessibilityLabel="Paste link from clipboard"
          >
            <ClipboardPaste size={14} color={HEXTECH.gold} />
            <Text style={styles.pasteChipText}>Paste</Text>
          </Pressable>
        </View>

        <TextInput
          value={pairingText}
          onChangeText={(text: string) => {
            setPairingText(text);
            if (localError) setLocalError(null);
          }}
          placeholder="Paste your RiftLink pairing link here..."
          placeholderTextColor={HEXTECH.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          numberOfLines={2}
          style={styles.urlInput}
          testID="pair-input"
          accessibilityLabel="Pairing link input"
        />

        <Pressable
          onPress={handleSubmitPrimary}
          disabled={isConnecting}
          style={({ pressed }: { pressed: boolean }) => [
            styles.submitCta,
            isConnecting && styles.submitCtaDisabled,
            pressed && !isConnecting && styles.pressedOpacity,
          ]}
          testID="pair-submit-btn"
          accessibilityRole="button"
          accessibilityLabel="Connect"
        >
          {isConnecting ? (
            <ActivityIndicator size="small" color={HEXTECH.bg} />
          ) : null}
          <Text style={styles.submitCtaText}>
            {isConnecting ? "CONNECTING..." : "CONNECT"}
          </Text>
        </Pressable>
      </View>

      {/* Install to Phone / Android APK Banner */}
      <InstallAppBanner variant="compact" />

      {/* Quiet Single-Line Privacy Footer */}
      <View style={styles.securityFooter}>
        <Lock size={13} color={HEXTECH.textMuted} />
        <Text style={styles.securityFooterText}>
          End-to-end encrypted &amp; private
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "transparent",
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 28,
    paddingBottom: 40,
    gap: 16,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  hero: {
    alignItems: "center",
    paddingVertical: 8,
  },
  crestOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(9, 20, 40, 0.85)",
    borderWidth: 1.5,
    borderColor: HEXTECH.borderGold,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  crestInner: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  crestCenterIcon: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    color: HEXTECH.goldLight,
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: 5,
  },
  brandSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "600",
    marginTop: 4,
    letterSpacing: 0.4,
  },
  heroDividerRow: {
    flexDirection: "row",
    alignItems: "center",
    width: 150,
    marginTop: 14,
    gap: 8,
  },
  heroDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: HEXTECH.borderGold,
  },
  heroDividerDiamond: {
    width: 7,
    height: 7,
    backgroundColor: HEXTECH.gold,
    transform: [{ rotate: "45deg" }],
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: TINT.crimsonSoft,
    borderWidth: 1,
    borderColor: HEXTECH.crimson,
    borderRadius: RADIUS.md,
    padding: 12,
  },
  errorBannerText: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
  card: {
    backgroundColor: TINT.cardGlass,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 16,
    gap: 12,
  },
  cardFeatured: {
    borderColor: HEXTECH.borderGold,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  cardDesc: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  qrPrimaryBtn: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    borderWidth: 1.5,
    borderColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingHorizontal: 16,
  },
  qrPrimaryBtnActive: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderColor: HEXTECH.crimson,
  },
  qrPrimaryBtnText: {
    color: HEXTECH.bg,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  qrPrimaryBtnTextActive: {
    color: HEXTECH.goldLight,
  },
  qrPhotoBtn: {
    minHeight: 44,
    borderRadius: RADIUS.md,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  qrPhotoBtnText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  cameraContainer: {
    position: "relative",
    borderRadius: RADIUS.md,
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: HEXTECH.cyan,
    backgroundColor: "#000",
  },
  reticleOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    backgroundColor: "rgba(1, 10, 19, 0.18)",
  },
  reticleFrame: {
    width: 174,
    height: 174,
    position: "relative",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(10, 200, 185, 0.3)",
  },
  cornerBracket: {
    position: "absolute",
    width: 26,
    height: 26,
    borderColor: HEXTECH.cyan,
  },
  cornerTL: {
    top: -2,
    left: -2,
    borderTopWidth: 3.5,
    borderLeftWidth: 3.5,
    borderTopLeftRadius: 10,
  },
  cornerTR: {
    top: -2,
    right: -2,
    borderTopWidth: 3.5,
    borderRightWidth: 3.5,
    borderTopRightRadius: 10,
  },
  cornerBL: {
    bottom: -2,
    left: -2,
    borderBottomWidth: 3.5,
    borderLeftWidth: 3.5,
    borderBottomLeftRadius: 10,
  },
  cornerBR: {
    bottom: -2,
    right: -2,
    borderBottomWidth: 3.5,
    borderRightWidth: 3.5,
    borderBottomRightRadius: 10,
  },
  reticleHintPill: {
    backgroundColor: "rgba(1, 10, 19, 0.82)",
    borderWidth: 1,
    borderColor: "rgba(200, 170, 110, 0.45)",
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  reticleHint: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "700",
  },
  inlineWarning: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: TINT.goldSoft,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.sm,
    padding: 10,
  },
  inlineWarningText: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 12,
    lineHeight: 17,
  },
  pasteChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: TINT.goldSoft,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
  },
  pasteChipText: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "700",
  },
  urlInput: {
    backgroundColor: TINT.bgInput,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    minHeight: 68,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: HEXTECH.text,
    fontSize: 13,
    textAlignVertical: "top",
  },
  submitCta: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitCtaDisabled: {
    opacity: 0.6,
  },
  submitCtaText: {
    color: HEXTECH.bg,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  securityFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingTop: 4,
    paddingBottom: 6,
  },
  securityFooterText: {
    color: HEXTECH.textMuted,
    fontSize: 12,
    fontWeight: "600",
  },
  pressedOpacity: {
    opacity: 0.78,
  },
});

export default PairingScreen;
