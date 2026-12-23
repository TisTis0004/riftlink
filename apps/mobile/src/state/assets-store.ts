import { create } from "zustand";
import { cdnAssets, type CdnAssetService } from "@riftlink/shared";

export interface AssetsStoreState {
  version: string;
  hydrated: boolean;
  service: CdnAssetService;
  hydrate: (force?: boolean) => Promise<void>;
}

export const useAssetsStore = create<AssetsStoreState>((set, get) => ({
  version: cdnAssets.getVersion(),
  hydrated: cdnAssets.getState().hydrated,
  service: cdnAssets,
  hydrate: async (force = false): Promise<void> => {
    const svc = get().service;
    const state = await svc.hydrate(force);
    set({
      version: state.version,
      hydrated: state.hydrated,
    });
  },
}));
