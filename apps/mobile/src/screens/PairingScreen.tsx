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
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Hexagon,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  QrCode,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  decodeSecretKey,
  parsePairingInput,
  type PairingPayload,
} from "@riftlink/shared";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { InstallAppBanner } from "../components/InstallAppBanner";

const TINT = {
  bgInput: "#05101F",
  cyanSoft: "rgba(10, 200, 185, 0.14)",
  goldSoft: "rgba(200, 170, 110, 0.14)",
  crimsonSoft: "rgba(232, 64, 87, 0.15)",
  securityBg: "rgba(15, 31, 56, 0.75)",
} as const;

export function PairingScreen(): React.JSX.Element {
  const errorBanner = useRiftStore((s) => s.errorBanner);
  const connectionMode = useRiftStore((s) => s.connectionMode);
  const connectWithPairingInput = useRiftStore((s) => s.connectWithPairingInput);
  const connectWithPairingPayload = useRiftStore((s) => s.connectWithPairingPayload);
  const pushToast = useRiftStore((s) => s.pushToast);

  const [pairingText, setPairingText] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Camera QR scanner state (web getUserMedia + jsQR frame loop)
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decodingImage, setDecodingImage] = useState(false);

  // Collapsible manual entry fields
  const [manualOpen, setManualOpen] = useState(false);
  const [manualRelayUrl, setManualRelayUrl] = useState("");
  const [manualLanUrl, setManualLanUrl] = useState("");
  const [manualRoomId, setManualRoomId] = useState("");
  const [manualPairingCode, setManualPairingCode] = useState("");
  const [manualSecretKey, setManualSecretKey] = useState("");
  const [manualBridgeName, setManualBridgeName] = useState("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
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
        setLocalError("Paste a RiftLink pairing URL, QR code payload, or JSON string.");
        return;
      }

      setLocalError(null);
      setCameraError(null);

      try {
        parsePairingInput(trimmed);
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : "Invalid RiftLink pairing string."
        );
        return;
      }

      setSubmitting(true);
      try {
        await connectWithPairingInput(trimmed);
      } catch (err) {
        if (mountedRef.current) {
          setLocalError(
            err instanceof Error ? err.message : "Failed to connect with pairing URL."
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

  const handleManualSubmit = useCallback(async () => {
    setLocalError(null);
    const relayUrl = manualRelayUrl.trim();
    const lanUrl = manualLanUrl.trim();
    const roomId = manualRoomId.trim();
    const pairingCode = manualPairingCode.trim().toUpperCase();
    const secretKeyBase64Url = manualSecretKey.trim();
    const bridgeName = manualBridgeName.trim();

    if (!relayUrl && !lanUrl) {
      setLocalError("Enter a Relay URL or a LAN WebSocket URL.");
      return;
    }
    if (!roomId && !pairingCode) {
      setLocalError("Enter the 6-character Pairing Code (or Room ID).");
      return;
    }
    if (!secretKeyBase64Url) {
      setLocalError("Enter the 256-bit Secret Key shown on your Windows PC.");
      return;
    }

    try {
      decodeSecretKey(secretKeyBase64Url);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : "Secret Key must be a valid 32-byte Base64URL string."
      );
      return;
    }

    const payload: PairingPayload = {
      lanUrls: lanUrl ? [lanUrl] : [],
      roomId: roomId || pairingCode,
      pairingCode: pairingCode || roomId.slice(0, 6).toUpperCase(),
      secretKeyBase64Url,
      ...(relayUrl ? { relayUrl } : {}),
      ...(bridgeName ? { bridgeName } : {}),
    };

    setSubmitting(true);
    try {
      await connectWithPairingPayload(payload);
    } catch (err) {
      if (mountedRef.current) {
        setLocalError(
          err instanceof Error ? err.message : "Failed to pair using manual credentials."
        );
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  }, [
    connectWithPairingPayload,
    manualBridgeName,
    manualLanUrl,
    manualPairingCode,
    manualRelayUrl,
    manualRoomId,
    manualSecretKey,
  ]);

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
          pushToast?.("Pasted pairing link from clipboard", "info");
          return;
        }
      }
      setLocalError(
        "Clipboard is empty or browser blocked clipboard access. Paste directly into the box."
      );
    } catch {
      setLocalError("Browser blocked clipboard read. Long-press the input box to paste.");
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
        "Camera scanning requires a secure browser context (HTTPS or localhost). Use 'Scan QR from Image' or paste your Pairing URL below."
      );
      return;
    }

    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      if (!mountedRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      streamRef.current = stream;
      setCameraActive(true);
      setCameraStarting(false);

      const scanFrame = () => {
        if (!mountedRef.current || !streamRef.current) return;
        const video = videoRef.current;
        if (!video) {
          rafRef.current = requestAnimationFrame(scanFrame);
          return;
        }

        if (video.srcObject !== streamRef.current) {
          video.srcObject = streamRef.current;
          void video.play().catch(() => {
            // Autoplay may resolve on next tick
          });
        }

        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          let canvas = canvasRef.current;
          if (!canvas && typeof document !== "undefined") {
            canvas = document.createElement("canvas");
            canvasRef.current = canvas;
          }
          if (canvas) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: "dontInvert",
              });
              if (decoded && decoded.data) {
                stopCamera();
                setPairingText(decoded.data);
                pushToast?.("QR code scanned — pairing...", "success");
                void submitRawInput(decoded.data);
                return;
              }
            }
          }
        }

        rafRef.current = requestAnimationFrame(scanFrame);
      };

      rafRef.current = requestAnimationFrame(scanFrame);
    } catch (err) {
      if (!mountedRef.current) return;
      setCameraStarting(false);
      setCameraActive(false);

      const errName = err instanceof Error ? err.name : "";
      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        setCameraError(
          "Camera permission was denied. Allow camera access in your browser settings, or choose 'Scan QR from Image'."
        );
      } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
        setCameraError(
          "No camera was detected on this device. Use 'Scan QR from Image' or paste the pairing link below."
        );
      } else {
        setCameraError(
          err instanceof Error
            ? `Unable to start camera: ${err.message}`
            : "Unable to access camera. Try uploading a QR screenshot instead."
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
      setCameraError("Image picker is only available in browser environments.");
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
              reject(new Error("Could not read selected image."));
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
            "No QR code found in that image. Make sure the entire RiftLink QR code is clear and well-lit."
          );
          return;
        }

        setPairingText(decoded.data);
        pushToast?.("Decoded RiftLink QR from image", "success");
        await submitRawInput(decoded.data);
      } catch (err) {
        setCameraError(
          err instanceof Error ? err.message : "Failed to decode QR code from image."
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
      {/* Hidden Web File Picker for QR Screenshot Decoding */}
      {typeof document !== "undefined" && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageFileChange}
          style={{ display: "none" }}
          aria-label="Upload QR code image"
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

      {/* Install to Phone / Android APK Banner */}
      <InstallAppBanner variant="compact" />

      {/* Error Banner */}
      {activeError ? (
        <View style={styles.errorBanner} testID="pairing-error-banner">
          <AlertTriangle size={18} color={HEXTECH.crimson} />
          <Text style={styles.errorBannerText}>{activeError}</Text>
        </View>
      ) : null}

      {/* Primary QR Scan Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <QrCode size={18} color={HEXTECH.gold} />
          <Text style={styles.cardTitle}>SCAN DESKTOP QR CODE</Text>
        </View>
        <Text style={styles.cardDesc}>
          Open RiftLink Desktop Bridge on your Windows PC and scan the pairing QR code to link instantly.
        </Text>

        {/* Camera Action Buttons */}
        <View style={styles.qrButtonRow}>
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
            accessibilityLabel="Scan QR with Camera"
          >
            {cameraStarting ? (
              <ActivityIndicator size="small" color={HEXTECH.bg} />
            ) : cameraActive ? (
              <X size={18} color={HEXTECH.text} />
            ) : (
              <Camera size={18} color={HEXTECH.bg} />
            )}
            <Text
              style={[
                styles.qrPrimaryBtnText,
                cameraActive && styles.qrPrimaryBtnTextActive,
              ]}
            >
              {cameraActive ? "Stop Camera" : "Scan QR with Camera"}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleImageButtonPress}
            disabled={decodingImage}
            style={({ pressed }: { pressed: boolean }) => [
              styles.qrSecondaryBtn,
              pressed && styles.pressedOpacity,
            ]}
            testID="pair-qr-image-btn"
            accessibilityRole="button"
            accessibilityLabel="Scan QR from Image"
          >
            {decodingImage ? (
              <ActivityIndicator size="small" color={HEXTECH.cyan} />
            ) : (
              <ImageIcon size={18} color={HEXTECH.cyan} />
            )}
            <Text style={styles.qrSecondaryBtnText}>
              {decodingImage ? "Decoding..." : "Scan QR from Image"}
            </Text>
          </Pressable>
        </View>

        {/* Live Camera Viewfinder */}
        {cameraActive ? (
          <View style={styles.cameraContainer} testID="pair-camera-viewfinder">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              style={{
                width: "100%",
                height: 240,
                objectFit: "cover",
                borderRadius: RADIUS.md,
                backgroundColor: "#000",
                display: "block",
              }}
            />
            <View pointerEvents="none" style={styles.reticleOverlay}>
              <View style={styles.reticleFrame} />
              <Text style={styles.reticleHint}>Point camera at RiftLink Desktop QR</Text>
            </View>
          </View>
        ) : null}

        {cameraError ? (
          <View style={styles.inlineWarning} testID="pair-camera-error">
            <AlertTriangle size={15} color={HEXTECH.gold} />
            <Text style={styles.inlineWarningText}>{cameraError}</Text>
          </View>
        ) : null}
      </View>

      {/* Paste Universal Pairing URL Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Link2 size={18} color={HEXTECH.cyan} />
          <Text style={styles.cardTitle}>PASTE PAIRING URL</Text>
          <Pressable
            onPress={() => void handlePasteClipboard()}
            style={({ pressed }: { pressed: boolean }) => [
              styles.pasteChip,
              pressed && styles.pressedOpacity,
            ]}
            testID="pair-clipboard-btn"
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
          placeholder="https://.../pair?relay=...&room=...&code=...#key=..."
          placeholderTextColor={HEXTECH.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          numberOfLines={3}
          style={styles.urlInput}
          testID="pair-input"
          accessibilityLabel="Pairing URL or payload input"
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
          accessibilityLabel="Pair Device"
        >
          {isConnecting ? (
            <ActivityIndicator size="small" color={HEXTECH.bg} />
          ) : (
            <KeyRound size={20} color={HEXTECH.bg} />
          )}
          <Text style={styles.submitCtaText}>
            {isConnecting ? "PAIRING..." : "PAIR DEVICE"}
          </Text>
        </Pressable>

        {/* Collapsible Manual Relay + 6-Char Code + Key Helper */}
        <Pressable
          onPress={() => setManualOpen((prev) => !prev)}
          style={({ pressed }: { pressed: boolean }) => [
            styles.manualToggle,
            pressed && styles.pressedOpacity,
          ]}
          testID="pair-manual-toggle"
          accessibilityRole="button"
        >
          <Text style={styles.manualToggleText}>
            Manual Relay + 6-Char Code + Key
          </Text>
          {manualOpen ? (
            <ChevronUp size={18} color={HEXTECH.textSecondary} />
          ) : (
            <ChevronDown size={18} color={HEXTECH.textSecondary} />
          )}
        </Pressable>

        {manualOpen ? (
          <View style={styles.manualSection} testID="pair-manual-section">
            <Text style={styles.manualHelperNote}>
              Typing directly from your Windows screen? Enter the relay address, pairing code, and secret key below.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>RELAY URL</Text>
              <TextInput
                value={manualRelayUrl}
                onChangeText={setManualRelayUrl}
                placeholder="wss://relay.example.com"
                placeholderTextColor={HEXTECH.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.smallInput}
                testID="pair-manual-relay"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>LAN URL (OPTIONAL)</Text>
              <TextInput
                value={manualLanUrl}
                onChangeText={setManualLanUrl}
                placeholder="ws://192.168.1.50:39481"
                placeholderTextColor={HEXTECH.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.smallInput}
                testID="pair-manual-lan"
              />
            </View>

            <View style={styles.twoColRow}>
              <View style={styles.halfCol}>
                <Text style={styles.fieldLabel}>6-CHAR CODE</Text>
                <TextInput
                  value={manualPairingCode}
                  onChangeText={(v: string) => setManualPairingCode(v.toUpperCase())}
                  placeholder="ABCD23"
                  placeholderTextColor={HEXTECH.textMuted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={16}
                  style={[styles.smallInput, styles.codeInput]}
                  testID="pair-manual-code"
                />
              </View>

              <View style={styles.halfCol}>
                <Text style={styles.fieldLabel}>ROOM ID</Text>
                <TextInput
                  value={manualRoomId}
                  onChangeText={setManualRoomId}
                  placeholder="Optional if code set"
                  placeholderTextColor={HEXTECH.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.smallInput}
                  testID="pair-manual-room"
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>SECRET KEY (BASE64URL)</Text>
              <TextInput
                value={manualSecretKey}
                onChangeText={setManualSecretKey}
                placeholder="43-char key from #key=..."
                placeholderTextColor={HEXTECH.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.smallInput}
                testID="pair-manual-key"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>PC NAME (OPTIONAL)</Text>
              <TextInput
                value={manualBridgeName}
                onChangeText={setManualBridgeName}
                placeholder="My Gaming PC"
                placeholderTextColor={HEXTECH.textMuted}
                autoCorrect={false}
                style={styles.smallInput}
                testID="pair-manual-name"
              />
            </View>

            <Pressable
              onPress={() => void handleManualSubmit()}
              disabled={isConnecting}
              style={({ pressed }: { pressed: boolean }) => [
                styles.manualSubmitBtn,
                isConnecting && styles.submitCtaDisabled,
                pressed && !isConnecting && styles.pressedOpacity,
              ]}
              testID="pair-manual-submit-btn"
            >
              <Text style={styles.manualSubmitBtnText}>
                {isConnecting ? "CONNECTING..." : "CONNECT WITH MANUAL CREDENTIALS"}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* E2EE Security Badge */}
      <View style={styles.securityCard}>
        <View style={styles.securityIconWrap}>
          <ShieldCheck size={20} color={HEXTECH.cyan} />
        </View>
        <View style={styles.securityTextCol}>
          <View style={styles.securityTitleRow}>
            <Lock size={12} color={HEXTECH.gold} />
            <Text style={styles.securityTitle}>
              End-to-end encrypted via XSalsa20-Poly1305 • Key stays on your phone
            </Text>
          </View>
          <Text style={styles.securityBody}>
            Your 256-bit key lives strictly in the #key URL fragment and local device storage. Even over the public relay, every command is authenticated and opaque.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: HEXTECH.bg,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 28,
    paddingBottom: 44,
    gap: 16,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  hero: {
    alignItems: "center",
    paddingVertical: 10,
  },
  crestOuter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 1.5,
    borderColor: HEXTECH.borderGold,
    backgroundColor: TINT.goldSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  crestInner: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  crestCenterIcon: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    color: HEXTECH.goldLight,
    fontSize: 30,
    fontWeight: "800",
    letterSpacing: 6,
  },
  brandSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "500",
    letterSpacing: 1.2,
    marginTop: 4,
    textTransform: "uppercase",
  },
  heroDividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    width: 180,
  },
  heroDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: HEXTECH.borderGold,
    opacity: 0.6,
  },
  heroDividerDiamond: {
    width: 8,
    height: 8,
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
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  errorBannerText: {
    flex: 1,
    color: "#FFD2D8",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
  },
  card: {
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 16,
    gap: 12,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 1.4,
  },
  cardDesc: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  qrButtonRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  qrPrimaryBtn: {
    flex: 1,
    minWidth: 170,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  qrPrimaryBtnActive: {
    backgroundColor: HEXTECH.crimson,
  },
  qrPrimaryBtnText: {
    color: HEXTECH.bg,
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  qrPrimaryBtnTextActive: {
    color: HEXTECH.text,
  },
  qrSecondaryBtn: {
    flex: 1,
    minWidth: 170,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  qrSecondaryBtnText: {
    color: HEXTECH.cyan,
    fontSize: 14,
    fontWeight: "700",
  },
  cameraContainer: {
    position: "relative",
    borderRadius: RADIUS.md,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: HEXTECH.cyan,
    backgroundColor: "#000",
  },
  reticleOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  reticleFrame: {
    width: 156,
    height: 156,
    borderRadius: RADIUS.lg,
    borderWidth: 2,
    borderColor: HEXTECH.cyan,
    backgroundColor: "transparent",
  },
  reticleHint: {
    color: HEXTECH.text,
    fontSize: 12,
    fontWeight: "600",
    backgroundColor: HEXTECH.overlay,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  inlineWarning: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: TINT.goldSoft,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.md,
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
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: TINT.goldSoft,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
  },
  pasteChipText: {
    color: HEXTECH.gold,
    fontSize: 12,
    fontWeight: "700",
  },
  urlInput: {
    backgroundColor: TINT.bgInput,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 82,
    color: HEXTECH.text,
    fontSize: 13,
    textAlignVertical: "top",
    fontFamily: "monospace",
  },
  submitCta: {
    minHeight: TOUCH_TARGET.cta,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: HEXTECH.goldLight,
  },
  submitCtaDisabled: {
    opacity: 0.65,
  },
  submitCtaText: {
    color: HEXTECH.bg,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  manualToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    borderTopColor: HEXTECH.border,
    marginTop: 4,
  },
  manualToggleText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "600",
  },
  manualSection: {
    gap: 10,
    paddingTop: 4,
  },
  manualHelperNote: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  fieldGroup: {
    gap: 5,
  },
  fieldLabel: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  smallInput: {
    backgroundColor: TINT.bgInput,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 12,
    color: HEXTECH.text,
    fontSize: 13,
  },
  codeInput: {
    letterSpacing: 3,
    fontWeight: "800",
    fontSize: 15,
  },
  twoColRow: {
    flexDirection: "row",
    gap: 10,
  },
  halfCol: {
    flex: 1,
    gap: 5,
  },
  manualSubmitBtn: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  manualSubmitBtnText: {
    color: HEXTECH.gold,
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  securityCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    backgroundColor: TINT.securityBg,
    borderWidth: 1,
    borderColor: HEXTECH.cyanDark,
    borderRadius: RADIUS.lg,
    padding: 14,
  },
  securityIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: TINT.cyanSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  securityTextCol: {
    flex: 1,
    gap: 4,
  },
  securityTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  securityTitle: {
    flex: 1,
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 17,
  },
  securityBody: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  pressedOpacity: {
    opacity: 0.78,
  },
});

export default PairingScreen;
