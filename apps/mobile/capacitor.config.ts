import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.riftlink.lolremote",
  appName: "RiftLink",
  webDir: "dist-web",
  backgroundColor: "#010A13",
  server: {
    androidScheme: "http",
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;
