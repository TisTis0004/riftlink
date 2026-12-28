import React from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import NodeWebSocket from "ws";
import { DesktopBridge } from "@riftlink/desktop-bridge";
import { cdnAssets } from "@riftlink/shared";
import { App } from "../src/App";
import { setConnectionFactory, useRiftStore } from "../src/state/store";
import {
  RiftLinkConnection,
  type WebSocketConstructorLike,
} from "../src/transport/connection";

// Polyfills for React Native Web under jsdom
if (typeof window !== "undefined") {
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  if (typeof window.ResizeObserver === "undefined") {
    class MockResizeObserver {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    Object.defineProperty(window, "ResizeObserver", {
      writable: true,
      configurable: true,
      value: MockResizeObserver,
    });
    Object.defineProperty(globalThis, "ResizeObserver", {
      writable: true,
      configurable: true,
      value: MockResizeObserver,
    });
  }
}

describe("ui-flows: full end-to-end RiftLink mobile journey against live DesktopBridge + MockLcuServer", () => {
  let bridge: DesktopBridge;

  beforeAll(async () => {
    // Keep CDN hydration fast and deterministic offline in tests
    vi.spyOn(cdnAssets, "hydrate").mockImplementation(async () =>
      cdnAssets.getState()
    );

    bridge = new DesktopBridge({
      bridgeName: "Hextech-PC",
      lanPort: 0,
      mockLcu: true,
      disableConfigPersistence: true,
    });
    await bridge.start();
  }, 15_000);

  afterEach(() => {
    cleanup();
    useRiftStore.getState().disconnectAndUnpair();
    setConnectionFactory(null);
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.clear();
    }
    bridge.getMockLcu()?.resetToNone();
  });

  afterAll(async () => {
    useRiftStore.getState().disconnectAndUnpair();
    setConnectionFactory(null);
    if (bridge) {
      await bridge.stop();
    }
    vi.restoreAllMocks();
  });

  it(
    "completes full user journey: Pairing -> Profile/OP.gg -> Lobby/Invites -> Social/DM/Requests -> Settings -> ReadyCheck -> ChampSelect & all 4 Loadout Sheets",
    async () => {
      // Wire real RiftLinkConnection with Node ws WebSocket
      setConnectionFactory(
        (callbacks) =>
          new RiftLinkConnection(callbacks, {
            WebSocketCtor: NodeWebSocket as unknown as WebSocketConstructorLike,
            lanProbeTimeoutMs: 2500,
            pingIntervalMs: 60_000,
          })
      );

      // Build pairing URL using live bridge credentials (and guaranteed loopback LAN URL)
      const pairingUrl = bridge.getPairingUrl();
      const mockLcu = bridge.getMockLcu();
      expect(mockLcu).not.toBeNull();

      render(<App />);

      // =========================================================================
      // 1. SIMPLIFIED PAIRING & CLEAN CONNECTION BAR
      // =========================================================================
      expect(screen.getByTestId("pairing-screen")).toBeTruthy();
      expect(screen.getByTestId("pairing-screen").textContent).toContain(
        "End-to-end encrypted & private"
      );

      const pairInput = screen.getByTestId("pair-input");
      fireEvent.change(pairInput, { target: { value: pairingUrl } });
      fireEvent.click(screen.getByTestId("pair-submit-btn"));

      await waitFor(
        () => {
          expect(screen.getByTestId("app-paired-shell")).toBeTruthy();
          expect(screen.getByTestId("connection-bar")).toBeTruthy();
        },
        { timeout: 6000 }
      );

      expect(screen.getByTestId("connection-bar").textContent).toMatch(
        /Demo Mode|League Ready/i
      );
      expect(useRiftStore.getState().summoner?.gameName).toBe("HextechPilot");

      // =========================================================================
      // 2. PROFILE AS MAIN HOME + TOP SYNC HIGHLIGHT + PLAY SHORTCUT + OP.GG ANALYTICS
      // =========================================================================
      await waitFor(() => {
        expect(screen.getByTestId("profile-screen")).toBeTruthy();
        expect(screen.getByTestId("profile-play-shortcut-btn")).toBeTruthy();
      });

      // Duplicate refresh button removed from Profile; top ConnectionBar Sync button is highlighted on connect
      expect(screen.queryByTestId("profile-refresh-btn")).toBeNull();
      expect(screen.getByTestId("connection-bar-sync-prompt")).toBeTruthy();
      fireEvent.click(screen.getByTestId("connection-bar-resync-btn"));
      await waitFor(() => {
        expect(screen.queryByTestId("connection-bar-sync-prompt")).toBeNull();
      });

      const profileEl = screen.getByTestId("profile-screen");
      expect(profileEl.textContent).toContain("HextechPilot");
      expect(profileEl.textContent).toContain("DIAMOND");
      expect(profileEl.textContent).toContain("EMERALD");
      expect(screen.getByTestId("profile-analytics-card")).toBeTruthy();
      expect(
        screen.getByTestId("profile-analytics-card").textContent
      ).toContain("WINRATE");

      const firstGame = useRiftStore.getState().matchHistory[0];
      expect(firstGame).toBeDefined();

      fireEvent.click(screen.getByTestId(`match-card-${firstGame.gameId}`));

      await waitFor(() => {
        expect(screen.getByTestId("match-breakdown-sheet")).toBeTruthy();
        expect(
          screen.getByTestId("match-breakdown-sheet").textContent
        ).toContain("BLUE TEAM");
        expect(
          screen.getByTestId("match-breakdown-sheet").textContent
        ).toContain("RED TEAM");
      });

      fireEvent.click(screen.getByTestId("match-breakdown-sheet-close"));
      await waitFor(() => {
        expect(screen.queryByTestId("match-breakdown-sheet")).toBeNull();
      });

      // =========================================================================
      // 3. PLAY SHORTCUT -> IMAGE 5 MODE PICKER -> CUSTOM LOBBY -> IMAGE 4 LOBBY & SMART LANE VALIDATION
      // =========================================================================
      fireEvent.click(screen.getByTestId("profile-play-shortcut-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("lobby-screen")).toBeTruthy();
        expect(screen.getByTestId("mode-card-sr")).toBeTruthy();
        expect(screen.getByTestId("mode-card-aram")).toBeTruthy();
        expect(screen.getByTestId("mode-card-other")).toBeTruthy();
        expect(screen.getByTestId("mode-card-training")).toBeTruthy();
        expect(screen.getByTestId("create-lobby-420")).toBeTruthy();
      });

      // Switch to Training & Custom -> verify BOTH Practice Tool & Custom Game
      fireEvent.click(screen.getByTestId("mode-card-training"));
      await waitFor(() => {
        expect(screen.getByTestId("create-lobby--1")).toBeTruthy();
        expect(screen.getByTestId("create-lobby--2")).toBeTruthy();
      });

      // Enter Custom Game -> verify dedicated Custom Lobby page with team switch & AI bot management
      fireEvent.click(screen.getByTestId("create-lobby--2"));
      await waitFor(() => {
        expect(screen.getByTestId("custom-lobby-section")).toBeTruthy();
        expect(screen.getByTestId("custom-team-100")).toBeTruthy();
        expect(screen.getByTestId("custom-team-200")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("custom-switch-team-btn"));
      await waitFor(() => {
        expect(useRiftStore.getState().lobby?.localMember.teamId).toBe(200);
      });

      fireEvent.click(screen.getByTestId("open-add-bot-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("add-bot-sheet")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("bot-team-100"));
      fireEvent.click(screen.getByTestId("bot-lane-TOP"));
      fireEvent.click(screen.getByTestId("bot-diff-EASY"));
      fireEvent.click(screen.getByTestId("bot-champ-103"));
      fireEvent.click(screen.getByTestId("confirm-add-bot-btn"));

      await waitFor(() => {
        const blueTeam =
          useRiftStore.getState().lobby?.gameConfig.customTeam100 ?? [];
        expect(blueTeam.some((m) => m.isBot && m.botChampionId === 103)).toBe(
          true
        );
      });

      // Leave Custom Game back to mode picker
      fireEvent.click(screen.getByTestId("leave-lobby-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("queue-picker-section")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("mode-card-aram"));
      await waitFor(() => {
        expect(screen.getByTestId("create-lobby-450")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("mode-card-sr"));
      await waitFor(() => {
        expect(screen.getByTestId("create-lobby-420")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("create-lobby-420"));

      await waitFor(() => {
        expect(screen.getByTestId("active-lobby-section")).toBeTruthy();
        expect(screen.getByTestId("leader-ribbon")).toBeTruthy();
        expect(screen.getByTestId("dock-primary-role-btn")).toBeTruthy();
      });

      // Verify clean member display name without #TAG clutter
      expect(screen.getByTestId("active-lobby-section").textContent).toContain(
        "HextechPilot"
      );
      expect(
        screen.getByTestId("active-lobby-section").textContent
      ).not.toContain("#NA1");

      // Open Role Picker from bottom dock and pick Mid + Top
      fireEvent.click(screen.getByTestId("dock-primary-role-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("position-selector-section")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("primary-pos-MIDDLE"));
      fireEvent.click(screen.getByTestId("secondary-pos-TOP"));

      await waitFor(() => {
        const lm = useRiftStore.getState().lobby?.localMember;
        expect(lm?.firstPositionPreference).toBe("MIDDLE");
        expect(lm?.secondPositionPreference).toBe("TOP");
      });

      fireEvent.click(screen.getByTestId("role-picker-done-btn"));
      await waitFor(() => {
        expect(screen.queryByTestId("position-selector-section")).toBeNull();
      });

      // Smart lane overlap validation: simulate teammate with (TOP, MIDDLE) + raw LCU code
      const snapshotBeforeOverlap = useRiftStore.getState().lobby!;
      act(() => {
        useRiftStore.setState({
          lobby: {
            ...snapshotBeforeOverlap,
            restrictions: [
              { restrictionCode: "QPInvalidPositionSelectionRestriction" },
            ],
            members: [
              snapshotBeforeOverlap.localMember,
              {
                ...snapshotBeforeOverlap.localMember,
                summonerId: 2002,
                puuid: "duo-puuid-2002",
                summonerName: "DuoPartner",
                gameName: "DuoPartner",
                isLeader: false,
                firstPositionPreference: "TOP",
                secondPositionPreference: "MIDDLE",
              },
            ],
          },
        });
      });

      await waitFor(() => {
        expect(
          screen.getByTestId("find-match-btn").getAttribute("aria-disabled")
        ).toBe("true");
        const note = screen.getByTestId("find-match-restriction-note");
        expect(note.textContent).toMatch(/lane variety|Mid\/Top/i);
        expect(
          screen.getByTestId("lobby-screen").textContent
        ).not.toContain("QPInvalidPositionSelectionRestriction");
      });

      // Restore clean solo lobby before starting queue
      act(() => {
        useRiftStore.setState({ lobby: snapshotBeforeOverlap });
      });

      // Start queue -> Cancel queue
      fireEvent.click(screen.getByTestId("find-match-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("cancel-queue-btn")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("cancel-queue-btn"));
      await waitFor(() => {
        expect(screen.getByTestId("find-match-btn")).toBeTruthy();
      });

      // Trigger incoming party invite from Mock LCU and respond via banner
      mockLcu!.triggerIncomingPartyInvite("ShadowBlade", 420);

      await waitFor(() => {
        expect(screen.getByTestId("party-invite-banner")).toBeTruthy();
        expect(
          screen.getByTestId("party-invite-banner").textContent
        ).toContain("ShadowBlade");
      });

      fireEvent.click(screen.getByTestId("party-invite-decline-btn"));
      await waitFor(() => {
        expect(screen.queryByTestId("party-invite-banner")).toBeNull();
      });

      // =========================================================================
      // 4. SOCIAL: GROUPED FRIENDS, REAL-TIME DM CHAT & FRIEND REQUESTS
      // =========================================================================
      fireEvent.click(screen.getByTestId("nav-tab-social"));

      await waitFor(() => {
        expect(screen.getByTestId("social-screen")).toBeTruthy();
        expect(screen.getByTestId("friends-group-inGame")).toBeTruthy();
        expect(screen.getByTestId("friends-group-online")).toBeTruthy();
        expect(screen.getByTestId("friends-group-offline")).toBeTruthy();
      });

      // Open DM chat with ShadowBlade and send a live message
      fireEvent.click(
        screen.getByTestId("chat-friend-friend-shadowblade@na1.pvp.net")
      );

      await waitFor(() => {
        expect(screen.getByTestId("dm-chat-sheet")).toBeTruthy();
      });

      fireEvent.change(screen.getByTestId("dm-input"), {
        target: { value: "Ready for Diamond promos!" },
      });
      fireEvent.click(screen.getByTestId("dm-send-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("dm-chat-sheet").textContent).toContain(
          "Ready for Diamond promos!"
        );
      });

      fireEvent.click(screen.getByTestId("dm-chat-sheet-close"));
      await waitFor(() => {
        expect(screen.queryByTestId("dm-chat-sheet")).toBeNull();
      });

      // Switch to Requests tab and send a Riot ID friend request
      fireEvent.click(screen.getByTestId("social-tab-requests"));

      await waitFor(() => {
        expect(screen.getByTestId("requests-tab-content")).toBeTruthy();
      });

      fireEvent.change(screen.getByTestId("add-friend-input"), {
        target: { value: "Faker#KR1" },
      });
      fireEvent.click(screen.getByTestId("add-friend-btn"));

      await waitFor(() => {
        expect(screen.getByTestId("add-friend-hint").textContent).toContain(
          "Faker #KR1"
        );
        expect(
          useRiftStore
            .getState()
            .friendRequests.some(
              (r) => r.gameName === "Faker" && r.gameTag === "KR1"
            )
        ).toBe(true);
      });

      // =========================================================================
      // 5. SETTINGS & AUTO-ACCEPT BRIDGE SYNC
      // =========================================================================
      fireEvent.click(screen.getByTestId("nav-tab-settings"));

      await waitFor(() => {
        expect(screen.getByTestId("settings-screen")).toBeTruthy();
      });

      const autoAcceptToggle = screen.getByTestId("auto-accept-toggle");
      const autoAcceptInput =
        autoAcceptToggle.querySelector("input") ?? autoAcceptToggle;
      fireEvent.click(autoAcceptInput);

      await waitFor(() => {
        expect(useRiftStore.getState().settings.autoAccept).toBe(true);
        expect(bridge.getStatus().settings.autoAccept).toBe(true);
      });

      // Turn Auto-Accept back off so we can interactively test ReadyCheckModal Accept
      fireEvent.click(autoAcceptInput);
      await waitFor(() => {
        expect(useRiftStore.getState().settings.autoAccept).toBe(false);
        expect(bridge.getStatus().settings.autoAccept).toBe(false);
      });

      // =========================================================================
      // 6. GLOBAL READY CHECK MODAL -> ACCEPT -> AUTO-TRANSITION TO CHAMP SELECT
      // =========================================================================
      mockLcu!.triggerReadyCheck();

      await waitFor(() => {
        expect(screen.getByTestId("ready-check-modal")).toBeTruthy();
        expect(screen.getByTestId("ready-check-accept-btn")).toBeTruthy();
        expect(screen.getByTestId("ready-check-decline-btn")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("ready-check-accept-btn"));

      await waitFor(
        () => {
          expect(screen.getByTestId("champ-select-screen")).toBeTruthy();
        },
        { timeout: 5000 }
      );

      // =========================================================================
      // 7. REAL-TIME CHAMPION SELECT & ALL 4 LOADOUT BOTTOM SHEETS
      // =========================================================================
      expect(screen.getByTestId("champ-select-phase-title").textContent).toBe(
        "YOUR TURN TO BAN"
      );
      // Verify animated glowing active-turn ring is shown around active local drafter
      const localCellId = useRiftStore.getState().champSelect!.localPlayerCellId;
      expect(screen.getByTestId(`active-turn-ring-${localCellId}`)).toBeTruthy();

      // Verify attributed top bans strip (clear portraits + banner labels) and zero "HOVER" overlay
      expect(screen.getByTestId("ally-ban-slot-0")).toBeTruthy();
      expect(screen.getByTestId("enemy-ban-slot-0")).toBeTruthy();
      expect(
        screen.getByTestId("champ-select-bans-strip").textContent
      ).toContain("YOU");
      expect(
        screen.getByTestId("champ-select-screen").textContent
      ).not.toContain("HOVER");

      // Verify banned (Zed 238, Yasuo 157) and picked (Lee Sin 64, Aatrox 266) cells are disabled
      const zedCell = screen.getByTestId("champ-cell-238");
      const aatroxCell = screen.getByTestId("champ-cell-266");
      expect(zedCell.getAttribute("aria-disabled")).toBe("true");
      expect(zedCell.textContent).toContain("BANNED");
      expect(aatroxCell.getAttribute("aria-disabled")).toBe("true");
      expect(aatroxCell.textContent).toContain("PICKED");

      // Filter by MIDDLE role and search "Akali"
      fireEvent.click(screen.getByTestId("role-tab-MIDDLE"));
      fireEvent.change(screen.getByTestId("champ-search-input"), {
        target: { value: "Akali" },
      });

      await waitFor(() => {
        expect(screen.getByTestId("champ-cell-84")).toBeTruthy();
      });

      // Hover & Ban Akali (84)
      fireEvent.click(screen.getByTestId("champ-cell-84"));
      await waitFor(() => {
        expect(
          screen.getByTestId("champ-select-primary-cta").textContent
        ).toContain("BAN AKALI");
      });
      fireEvent.click(screen.getByTestId("champ-select-primary-cta"));

      // Ban completes -> Pick action unlocks!
      await waitFor(() => {
        expect(screen.getByTestId("champ-select-phase-title").textContent).toBe(
          "YOUR TURN TO PICK"
        );
      });

      // Search "Ahri", hover & Lock In Ahri (103)
      fireEvent.change(screen.getByTestId("champ-search-input"), {
        target: { value: "Ahri" },
      });
      await waitFor(() => {
        expect(screen.getByTestId("champ-cell-103")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("champ-cell-103"));
      await waitFor(() => {
        expect(
          screen.getByTestId("champ-select-primary-cta").textContent
        ).toContain("LOCK IN AHRI");
      });
      fireEvent.click(screen.getByTestId("champ-select-primary-cta"));

      await waitFor(() => {
        const localMember = useRiftStore
          .getState()
          .champSelect?.myTeam.find(
            (m) => m.cellId === useRiftStore.getState().champSelect?.localPlayerCellId
          );
        expect(localMember?.championId).toBe(103);
        expect(useRiftStore.getState().skinCarousel.length).toBeGreaterThan(0);
      });

      // Trigger incoming Pick Order Swap and Accept it
      mockLcu!.triggerIncomingSwapRequest("pickOrder");

      await waitFor(() => {
        expect(screen.getByTestId("incoming-swap-banner")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("swap-accept-btn"));

      await waitFor(() => {
        expect(screen.queryByTestId("incoming-swap-banner")).toBeNull();
      });

      // --- Sheet 1: Spells Sheet (Swap D <-> F) ---
      const spellsBefore = useRiftStore
        .getState()
        .champSelect?.myTeam.find((m) => m.cellId === 2);
      const origSpell1 = spellsBefore?.spell1Id ?? 4;
      const origSpell2 = spellsBefore?.spell2Id ?? 14;

      fireEvent.click(screen.getByTestId("open-spells-sheet"));
      await waitFor(() => {
        expect(screen.getByTestId("spells-sheet")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("swap-spells-df-btn"));
      await waitFor(() => {
        const after = useRiftStore
          .getState()
          .champSelect?.myTeam.find((m) => m.cellId === 2);
        expect(after?.spell1Id).toBe(origSpell2);
        expect(after?.spell2Id).toBe(origSpell1);
      });

      fireEvent.click(screen.getByTestId("spells-sheet-close"));
      await waitFor(() => {
        expect(screen.queryByTestId("spells-sheet")).toBeNull();
      });

      // --- Sheet 2: Runes Sheet (Recommended + Custom Builder Save) ---
      fireEvent.click(screen.getByTestId("open-runes-sheet"));
      await waitFor(() => {
        expect(screen.getByTestId("runes-sheet")).toBeTruthy();
        expect(screen.getByTestId("equip-recommended-0")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("equip-recommended-0"));
      await waitFor(() => {
        const activeId = useRiftStore.getState().currentRunePageId;
        const activePage = useRiftStore
          .getState()
          .runePages.find((p) => p.id === activeId);
        expect(activePage?.name).toContain("Ahri");
      });

      // Switch to Builder tab and save a custom named rune page
      fireEvent.click(screen.getByTestId("runes-tab-builder"));
      await waitFor(() => {
        expect(screen.getByTestId("rune-page-name-input")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("new-rune-page-btn"));
      fireEvent.change(screen.getByTestId("rune-page-name-input"), {
        target: { value: "QA Custom Ahri Page" },
      });
      fireEvent.click(screen.getByTestId("save-rune-page-btn"));

      await waitFor(() => {
        expect(
          useRiftStore
            .getState()
            .runePages.some((p) => p.name === "QA Custom Ahri Page")
        ).toBe(true);
      });

      fireEvent.click(screen.getByTestId("runes-sheet-close"));
      await waitFor(() => {
        expect(screen.queryByTestId("runes-sheet")).toBeNull();
      });

      // --- Sheet 3: Skins Sheet (Owned vs Locked + Equip Owned Skin) ---
      fireEvent.click(screen.getByTestId("open-skins-sheet"));
      await waitFor(() => {
        expect(screen.getByTestId("skins-sheet")).toBeTruthy();
        expect(screen.getByTestId("skin-card-103001")).toBeTruthy();
        expect(screen.getByTestId("skin-card-103002")).toBeTruthy();
      });

      const ownedSkinCard = screen.getByTestId("skin-card-103001");
      const lockedSkinCard = screen.getByTestId("skin-card-103002");
      expect(ownedSkinCard.textContent).toContain("OWNED");
      expect(lockedSkinCard.textContent).toContain("LOCKED");
      expect(lockedSkinCard.getAttribute("aria-disabled")).toBe("true");

      fireEvent.click(ownedSkinCard);
      await waitFor(() => {
        const localMember = useRiftStore
          .getState()
          .champSelect?.myTeam.find((m) => m.cellId === 2);
        expect(localMember?.selectedSkinId).toBe(103001);
      });

      fireEvent.click(screen.getByTestId("skins-sheet-close"));
      await waitFor(() => {
        expect(screen.queryByTestId("skins-sheet")).toBeNull();
      });

      // --- Sheet 4: Cosmetics Sheet (Ward Skin + Emote Wheel) ---
      fireEvent.click(screen.getByTestId("open-cosmetics-sheet"));
      await waitFor(() => {
        expect(screen.getByTestId("cosmetics-sheet")).toBeTruthy();
        expect(screen.getByTestId("ward-skin-194")).toBeTruthy();
      });

      fireEvent.click(screen.getByTestId("ward-skin-194"));
      await waitFor(() => {
        expect(useRiftStore.getState().equippedWardSkinId).toBe(194);
        expect(
          screen.getByTestId("ward-skin-194").getAttribute("aria-disabled")
        ).not.toBe("true");
      });

      fireEvent.click(screen.getByTestId("cosmetics-tab-emotes"));
      await waitFor(() => {
        expect(screen.getByTestId("emote-slot-TOP")).toBeTruthy();
        expect(screen.getByTestId("emote-option-3005")).toBeTruthy();
        expect(
          screen.getByTestId("emote-option-3005").getAttribute("aria-disabled")
        ).not.toBe("true");
      });

      fireEvent.click(screen.getByTestId("emote-slot-TOP"));
      await waitFor(() => {
        expect(screen.getByTestId("cosmetics-sheet").textContent).toContain(
          "Slot: Top"
        );
      });
      fireEvent.click(screen.getByTestId("emote-option-3005"));

      await waitFor(() => {
        expect(useRiftStore.getState().emoteWheel.TOP).toBe(3005);
      });

      fireEvent.click(screen.getByTestId("cosmetics-sheet-close"));
      await waitFor(() => {
        expect(screen.queryByTestId("cosmetics-sheet")).toBeNull();
      });
    },
    30_000
  );

  it(
    "bans & locks in champions on 0-indexed actions (id === 0) with real-LCU pick hover setting member.championId immediately, and always surfaces errors on failed clicks",
    async () => {
      setConnectionFactory(
        (callbacks) =>
          new RiftLinkConnection(callbacks, {
            WebSocketCtor: NodeWebSocket as unknown as WebSocketConstructorLike,
            lanProbeTimeoutMs: 2500,
            pingIntervalMs: 60_000,
          })
      );

      const pairingUrl = bridge.getPairingUrl();
      const mockLcu = bridge.getMockLcu()!;

      // Enter 0-indexed Champ Select (localPlayerCellId=0, ban action id=0, pick action id=10)
      mockLcu.enterChampSelect({ zeroIndexedActions: true });

      render(<App />);

      // Pair with bridge
      fireEvent.change(screen.getByTestId("pair-input"), {
        target: { value: pairingUrl },
      });
      fireEvent.click(screen.getByTestId("pair-submit-btn"));

      await waitFor(
        () => {
          expect(screen.getByTestId("champ-select-screen")).toBeTruthy();
          expect(screen.getByTestId("champ-select-phase-title").textContent).toBe(
            "YOUR TURN TO BAN"
          );
        },
        { timeout: 6000 }
      );

      // 1. Tap Akali (84) -> BAN button enables -> click BAN -> completes action.id === 0
      fireEvent.change(screen.getByTestId("champ-search-input"), {
        target: { value: "Akali" },
      });
      await waitFor(() => {
        expect(screen.getByTestId("champ-cell-84")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("champ-cell-84"));
      await waitFor(() => {
        const cta = screen.getByTestId("champ-select-primary-cta");
        expect(cta.textContent).toContain("BAN AKALI");
        expect(cta.getAttribute("aria-disabled")).not.toBe("true");
      });
      fireEvent.click(screen.getByTestId("champ-select-primary-cta"));

      await waitFor(() => {
        expect(screen.getByTestId("champ-select-phase-title").textContent).toBe(
          "YOUR TURN TO PICK"
        );
      });

      // 2. Tap Ahri (103) -> MockLcuServer immediately sets myTeam[0].championId = 103 on hover!
      //    Verify Ahri stays selectable & LOCK IN button remains ENABLED (never self-disabled!)
      fireEvent.change(screen.getByTestId("champ-search-input"), {
        target: { value: "Ahri" },
      });
      await waitFor(() => {
        expect(screen.getByTestId("champ-cell-103")).toBeTruthy();
      });
      fireEvent.click(screen.getByTestId("champ-cell-103"));

      await waitFor(() => {
        const localMember = useRiftStore
          .getState()
          .champSelect?.myTeam.find((m) => m.cellId === 0);
        expect(localMember?.championId).toBe(103);
        const cta = screen.getByTestId("champ-select-primary-cta");
        expect(cta.textContent).toContain("LOCK IN AHRI");
        expect(cta.getAttribute("aria-disabled")).not.toBe("true");
      });

      // Click LOCK IN AHRI -> transitions to FINALIZATION
      fireEvent.click(screen.getByTestId("champ-select-primary-cta"));

      await waitFor(() => {
        expect(useRiftStore.getState().champSelect?.timer.phase).toBe(
          "FINALIZATION"
        );
      });

      // 3. Verify explicit user Ban/Lock-In failure ALWAYS pushes an error toast (never suppressed even on timeout)
      const origRpc = useRiftStore.getState().rpc;
      useRiftStore.setState({
        rpc: (async () => {
          throw new Error("RPC 'champSelect.lock' timed out after 8000ms");
        }) as typeof origRpc,
      });

      const failedResult = await useRiftStore
        .getState()
        .completeChampSelectAction(10, 103, "pick");
      expect(failedResult).toBeNull();
      expect(
        useRiftStore
          .getState()
          .toasts.some(
            (t) =>
              t.type === "error" &&
              t.title === "Failed to lock in champion"
          )
      ).toBe(true);

      useRiftStore.setState({ rpc: origRpc });
      expect(bridge.getStatus().bridgeVersion).toBe("1.2.2");
    },
    30_000
  );
});
