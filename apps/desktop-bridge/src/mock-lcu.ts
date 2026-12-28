import { execFileSync } from "node:child_process";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as https from "node:https";
import * as os from "node:os";
import * as path from "node:path";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import {
  CUSTOM_GAME_QUEUE_ID,
  DEFAULT_CHAMPIONS,
  PRACTICE_TOOL_QUEUE_ID,
  type AvailableBotChampion,
  type BlockedPlayer,
  type ChampSelectAction,
  type ChampSelectSession,
  type ChampSelectSwap,
  type ChampSelectTeamMember,
  type ChatConversation,
  type ChatMessage,
  type EmoteItem,
  type Friend,
  type FriendRequest,
  type GameQueue,
  type GameflowPhase,
  type LcuCredentials,
  type LobbyMember,
  type LobbyState,
  type MatchHistoryGame,
  type MatchParticipant,
  type MatchParticipantIdentity,
  type PositionPreference,
  type RankedQueueEntry,
  type RankedStats,
  type ReadyCheckState,
  type ReceivedInvitation,
  type RecommendedRunePage,
  type RunePage,
  type SearchState,
  type SkinCarouselItem,
  type SummonerProfile,
  type WampEventPayload,
  type WardSkinItem,
} from "@riftlink/shared";
import type { AccountLoadout, ChampSelectReportPayload } from "./lcu-client.js";

export interface MockLcuServerOptions {
  port?: number;
  password?: string;
  lockfileDir?: string;
  autoReplyDm?: boolean;
  autoReplyDelayMs?: number;
  autoProgressTimers?: boolean;
  matchmakingPopDelayMs?: number;
  strictPracticeToolSpectatorPolicy?: boolean;
  /** Reject POST /actions/{id}/complete if a JSON body or Content-Type header is sent */
  rejectNonEmptyCompletePost?: boolean;
  /** Return 500 on POST /actions/{id}/complete to test PATCH fallback strategies */
  failCompletePostEndpoint?: boolean;
  /** Require full LolChampSelectChampSelectAction struct on PATCH { completed: true } */
  requireFullActionStructOnPatch?: boolean;
  /** Return 204 on lock/ban mutations without marking completed=true (tests strict verification gate) */
  ignoreCompleteMutations?: boolean;
}

export interface MockLcuStartResult extends LcuCredentials {
  credentials: LcuCredentials;
  lockfilePath: string;
}

export interface ChampSelectReportRecord extends ChampSelectReportPayload {
  reportedAt: string;
}

export interface EnterChampSelectOptions {
  aram?: boolean;
  isAram?: boolean;
  localPosition?: string;
  zeroIndexedActions?: boolean;
  localPlayerCellId?: number;
  practiceTool?: boolean;
}

interface TlsCertificatePair {
  key: string;
  cert: string;
}

/**
 * Pre-generated 2048-bit RSA self-signed localhost certificate (CN=127.0.0.1,
 * SAN=IP:127.0.0.1,DNS:localhost, 10-year validity). Used as a zero-dependency
 * fallback when `openssl` is not installed (e.g. bare Windows PCs).
 */
export const FALLBACK_LOCALHOST_TLS: TlsCertificatePair = {
  key: `-----BEGIN PRIVATE KEY-----
MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQCGcqQ06yEn7dK6
3eWiVmzeTJbnJ+xP9Dh6e8NrIfYCfyFHyBBB7zDsgDKgS3fvSwnhTyFaKbKQtcO2
2Js8IsPq8VX9r0d6CmXlsmxXiyh9dhbYQVOo1diJ+a+jB8Yk92Wq+CDxVbMOWE+Q
fWLX6LTiMuheqZ8S7Cfki6R5mKuIQLFiXxp+Bkc9EZp+lbb4HUtmRTBrTjNo+LyQ
4e0hrWnrk1vvKdUd/bv4TOqAGeNDjJeweMx8jhpAFsOzDzExScB8tRikwpPyR5OX
Xh5ztl92fj4VxBnZRqToNtrxOPyCUwMbpgTcatNEOwltroHRcZvYhHGc6S6kSwzb
XNtjQ92lAgMBAAECggEACcP7deWLRbtyRkT2WEWHSFlPT7B4a3FNheYF8nrnw9Qo
nm5jceqWBuOj6b05k63DZLRq84HaWMT/F4Ghuus6iE7pxFCuNCjbsGS2lmBC+2Pv
slsCYN3RieoTLhgTNh2rKpE10Vm8dQMImnHlE1Ixi0mP08plxcnV9vWGp5dlhDK1
y+lSN3qOcnCxmJQUrRHih9ue7uDqioQkUgnme1oF50jKs1ztktFjoNjlX/iSQYsZ
ppfcpxw4CgjbNcK2IUAe+IR1Z+dGi5EMEqD4YvyXSEmASsyCtl8ES+44trYsvjcA
CV94AezUGGlsioRbmT4z1Ghj21bjXTrbi51XhC3YgQKBgQC7RvPuVzV3Rw0F7lyu
L3ucAmXsy0s0EnTOUSwxr0bIzrY7bK9/Pl68JK+W60wTNHumxTqL4R5em2jmS7Of
r4KFFif2OwlEm7PstX7s0FHey7ZpZqYiNLlm4vnkkLk/wtCt1vjctInCBH/knHG5
LLdsrEStNqE3UoPuAkDBjfukgQKBgQC3yNXLltzBVVizogAmUEWHqViWMFW9gMaL
WoUnz5J8T8SsBEd9uUdlkCy+B6a3hCL8odyJZeuM5V36FqBsqDrfBzt9MuZyShTq
N5swnmfjv1lg6MdGh26DHY7+eWeNgmq5YlXF3hOlJ4CwXN2knqk2ky7hQL5t+cwi
TgtNLV2XJQKBgE6uOqGyBgZ81V3ejRWpYVdkMopPxuKztltQAy9EooqPPkStHvZo
r8h/6T2Q0b9n12NzjWtjQy0gQewvdeHrDPz5GAT9PKGUgP08K3028I6YK6UQuU+5
swMk7TQ4EXxWTvIaVSf0ucPHvCvCBo1z2gRQQ/I593WUt1TxoV8wVb8BAoGARXWZ
H+3vlv4rnRCQH+rcrG4bdf/kl8+QumBGzQoNYgA/44dmgaTB0CfSUSvRHbDKDFMc
Z61mfgS+JOPiU86tGVfBawsOv4kyKGdFtvVXbGMIY7D2h7ht0w4b2h+GPJxau5/n
rPXG1Pd+Eqm2dx4j8+VipW1zy1rKhPicGtoXciUCgYAJBBEwEbJpLb6hyPiclFxX
5S3zcZsS2QtmlieOedeO361hl3GYKTBTvn1Rn15CHKalDjYi63mQXrZ54jcGDPi2
YHL+NdCq6UFlKUWThDvZG90dc1TPtsERfhT+t6XNMU9W6Q0khYWvCVeCwUCrOwsG
/cc1sG8TvIjVWwHor4dQAw==
-----END PRIVATE KEY-----
`,
  cert: `-----BEGIN CERTIFICATE-----
MIIDBDCCAeygAwIBAgIUZ36MOQqtsyUV9nTYaov9pk27+0gwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJMTI3LjAuMC4xMB4XDTI2MTIyMzAzNDU1MloXDTM2MTIy
MDAzNDU1MlowFDESMBAGA1UEAwwJMTI3LjAuMC4xMIIBIjANBgkqhkiG9w0BAQEF
AAOCAQ8AMIIBCgKCAQEAhnKkNOshJ+3Sut3lolZs3kyW5yfsT/Q4envDayH2An8h
R8gQQe8w7IAyoEt370sJ4U8hWimykLXDttibPCLD6vFV/a9Hegpl5bJsV4sofXYW
2EFTqNXYifmvowfGJPdlqvgg8VWzDlhPkH1i1+i04jLoXqmfEuwn5IukeZiriECx
Yl8afgZHPRGafpW2+B1LZkUwa04zaPi8kOHtIa1p65Nb7ynVHf27+EzqgBnjQ4yX
sHjMfI4aQBbDsw8xMUnAfLUYpMKT8keTl14ec7Zfdn4+FcQZ2Uak6Dba8Tj8glMD
G6YE3GrTRDsJba6B0XGb2IRxnOkupEsM21zbY0PdpQIDAQABo04wTDAdBgNVHQ4E
FgQUZqsMBnGmibI1lmzpewq4DK7nNEswDwYDVR0TAQH/BAUwAwEB/zAaBgNVHREE
EzARhwR/AAABgglsb2NhbGhvc3QwDQYJKoZIhvcNAQELBQADggEBAAs3f8g0+e01
CIp7R9fVETmbjp6XjzlxXdJhSSFbje7OC5ZWtOtil0zwGqxaRkNRfI2tBvejxLiM
3aI7zMyhNyfwJ6yjNVTHhBE2YAq3BuPVDbkBN9siT1PECqXxPiJSGh6kraV/SDQj
lhWRTUuqR4U7APX7F+RMATzL5ffaFdOPJ3S0C8vb0JMH+UtE8w9gTqj0dbnhcU7I
KrHBbb42MpSbrIKttzLnaMmkZ+pq/iafZ2dXy9PiKG6mIAEnrfgSPALCLa5oVKyk
YID0CUFAqO6FMLzf71KuONR/p0A/l+6oJOMSMpImaK2KZHsLP0qzPdlJROPq+vJ0
Vjami1P3IKs=
-----END CERTIFICATE-----
`,
};

let cachedCertPair: TlsCertificatePair | null = null;

function getOrGenerateSelfSignedCert(): TlsCertificatePair {
  if (cachedCertPair) {
    return cachedCertPair;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-mock-cert-"));
  const keyPath = path.join(tmpDir, "key.pem");
  const certPath = path.join(tmpDir, "cert.pem");

  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-days",
        "365",
        "-subj",
        "/CN=127.0.0.1",
      ],
      { stdio: "pipe" }
    );

    const key = fs.readFileSync(keyPath, "utf8");
    const cert = fs.readFileSync(certPath, "utf8");
    cachedCertPair = { key, cert };
    return cachedCertPair;
  } catch {
    cachedCertPair = FALLBACK_LOCALHOST_TLS;
    return cachedCertPair;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const CHAMPIONS_BY_ID = new Map(DEFAULT_CHAMPIONS.map((c) => [c.id, c]));
const ALL_CHAMPION_IDS = DEFAULT_CHAMPIONS.map((c) => c.id);

const QUEUES_SEED: GameQueue[] = [
  {
    id: 420,
    name: "Ranked Solo/Duo",
    shortName: "Ranked Solo",
    description: "5v5 Summoner's Rift Ranked Solo/Duo",
    detailedDescription: "Climb the ranked ladder solo or with one duo partner.",
    category: "PvP",
    gameMode: "CLASSIC",
    mapId: 11,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: true,
    isRanked: true,
    areFreeChampionsAllowed: false,
  },
  {
    id: 440,
    name: "Ranked Flex",
    shortName: "Ranked Flex",
    description: "5v5 Summoner's Rift Ranked Flex",
    detailedDescription: "Queue as 1, 2, 3, or 5 players for Ranked Flex.",
    category: "PvP",
    gameMode: "CLASSIC",
    mapId: 11,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: true,
    isRanked: true,
    areFreeChampionsAllowed: false,
  },
  {
    id: 400,
    name: "Normal Draft Pick",
    shortName: "Draft Pick",
    description: "5v5 Summoner's Rift Draft Pick",
    detailedDescription: "Standard 5v5 draft with role selection and bans.",
    category: "PvP",
    gameMode: "CLASSIC",
    mapId: 11,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: true,
    isRanked: false,
    areFreeChampionsAllowed: true,
  },
  {
    id: 490,
    name: "Quickplay",
    shortName: "Quickplay",
    description: "5v5 Summoner's Rift Quickplay",
    detailedDescription: "Pick your champions and positions upfront and jump straight in.",
    category: "PvP",
    gameMode: "CLASSIC",
    mapId: 11,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: true,
    isRanked: false,
    areFreeChampionsAllowed: true,
  },
  {
    id: 450,
    name: "ARAM",
    shortName: "ARAM",
    description: "5v5 Howling Abyss All Random All Mid",
    detailedDescription: "Single-lane teamfight chaos with rerolls and champion bench.",
    category: "PvP",
    gameMode: "ARAM",
    mapId: 12,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: false,
    isRanked: false,
    areFreeChampionsAllowed: true,
  },
  {
    id: 1700,
    name: "Arena",
    shortName: "Arena",
    description: "2v2v2v2v2v2v2v2 Rings of Wrath",
    detailedDescription: "Augment-powered duos tournament across shifting arenas.",
    category: "PvP",
    gameMode: "CHERRY",
    mapId: 30,
    numPlayersPerTeam: 2,
    queueAvailability: "Available",
    showPositionSelector: false,
    isRanked: false,
    areFreeChampionsAllowed: true,
  },
  {
    id: 900,
    name: "URF",
    shortName: "URF",
    description: "5v5 Ultra Rapid Fire",
    detailedDescription: "Massive ability haste, zero mana costs, pure chaos.",
    category: "PvP",
    gameMode: "URF",
    mapId: 11,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: false,
    isRanked: false,
    areFreeChampionsAllowed: true,
  },
  {
    id: 890,
    name: "Co-op vs. AI (Intermediate)",
    shortName: "Co-op vs. AI",
    description: "5v5 Summoner's Rift vs Intermediate Bots",
    detailedDescription: "Team up with players to battle AI bots.",
    category: "VersusAi",
    gameMode: "CLASSIC",
    mapId: 11,
    numPlayersPerTeam: 5,
    queueAvailability: "Available",
    showPositionSelector: false,
    isRanked: false,
    areFreeChampionsAllowed: true,
  },
];

const DM_REPLIES = [
  "Down for a quick Ranked Solo/Duo in 2 mins!",
  "Just finished grabbing water, invite me whenever you're ready.",
  "Let's lock mid/jungle synergy this game.",
  "On my way, booting up the client now!",
  "GGs last game, ready to run it back.",
];

function buildSkinsForChampion(championId: number): SkinCarouselItem[] {
  const champ = CHAMPIONS_BY_ID.get(championId);
  const name = champ?.name ?? `Champion ${championId}`;
  const baseId = championId * 1000;

  return [
    {
      id: baseId,
      championId,
      name: `${name} (Classic)`,
      splashPath: `/lol-game-data/assets/v1/champion-splashes/${championId}/${baseId}.jpg`,
      tilePath: `/lol-game-data/assets/v1/champion-tiles/${championId}/${baseId}.jpg`,
      isBase: true,
      unlocked: true,
      ownership: { owned: true },
      childSkins: [],
    },
    {
      id: baseId + 1,
      championId,
      name: `Spirit Blossom ${name}`,
      splashPath: `/lol-game-data/assets/v1/champion-splashes/${championId}/${baseId + 1}.jpg`,
      tilePath: `/lol-game-data/assets/v1/champion-tiles/${championId}/${baseId + 1}.jpg`,
      isBase: false,
      unlocked: true,
      ownership: { owned: true },
      childSkins: [
        {
          id: baseId + 101,
          name: "Ruby",
          colors: ["#D93848", "#6B1220"],
          unlocked: true,
          ownership: { owned: true },
        },
        {
          id: baseId + 102,
          name: "Sapphire",
          colors: ["#2C82E0", "#0E2D5C"],
          unlocked: true,
          ownership: { owned: true },
        },
        {
          id: baseId + 103,
          name: "Obsidian",
          colors: ["#2E2D36", "#C89B3C"],
          unlocked: false,
          ownership: { owned: false },
        },
      ],
    },
    {
      id: baseId + 2,
      championId,
      name: `Star Guardian ${name}`,
      splashPath: `/lol-game-data/assets/v1/champion-splashes/${championId}/${baseId + 2}.jpg`,
      tilePath: `/lol-game-data/assets/v1/champion-tiles/${championId}/${baseId + 2}.jpg`,
      isBase: false,
      unlocked: false,
      ownership: { owned: false },
      childSkins: [
        {
          id: baseId + 201,
          name: "Rose Quartz",
          colors: ["#F28BB2", "#FFFFFF"],
          unlocked: false,
          ownership: { owned: false },
        },
      ],
    },
    {
      id: baseId + 3,
      championId,
      name: `PROJECT: ${name}`,
      splashPath: `/lol-game-data/assets/v1/champion-splashes/${championId}/${baseId + 3}.jpg`,
      tilePath: `/lol-game-data/assets/v1/champion-tiles/${championId}/${baseId + 3}.jpg`,
      isBase: false,
      unlocked: false,
      ownership: { owned: false },
      childSkins: [],
    },
  ];
}

function buildRecommendedRunes(
  championId: number,
  position: string
): RecommendedRunePage[] {
  const champ = CHAMPIONS_BY_ID.get(championId);
  const champName = champ?.name ?? `Champion ${championId}`;
  const tags = champ?.tags ?? ["Mage"];
  const normalizedPos = position.toUpperCase() || "MIDDLE";

  if (tags.includes("Marksman")) {
    return [
      {
        title: `${champName} Lethal Tempo Carry`,
        position: normalizedPos,
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8300,
        keystoneId: 8008,
        perks: [8008, 9111, 9104, 8014, 8304, 8345, 5005, 5008, 5011],
        recommendationId: `rec-${championId}-1`,
        isDefaultPosition: true,
      },
      {
        title: `${champName} Press the Attack Burst`,
        position: normalizedPos,
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8200,
        keystoneId: 8005,
        perks: [8005, 8009, 9103, 8017, 8233, 8236, 5005, 5008, 5001],
        recommendationId: `rec-${championId}-2`,
      },
      {
        title: `${champName} Fleet Footwork Sustain`,
        position: normalizedPos,
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8400,
        keystoneId: 8021,
        perks: [8021, 9101, 9104, 8014, 8444, 8451, 5005, 5008, 5001],
        recommendationId: `rec-${championId}-3`,
      },
    ];
  }

  if (tags.includes("Fighter") || tags.includes("Tank")) {
    return [
      {
        title: `${champName} Conqueror Skirmisher`,
        position: normalizedPos,
        primaryPerkStyleId: 8000,
        secondaryPerkStyleId: 8400,
        keystoneId: 8010,
        perks: [8010, 9111, 9105, 8299, 8473, 8451, 5005, 5008, 5001],
        recommendationId: `rec-${championId}-1`,
        isDefaultPosition: true,
      },
      {
        title: `${champName} Grasp Frontline`,
        position: normalizedPos,
        primaryPerkStyleId: 8400,
        secondaryPerkStyleId: 8000,
        keystoneId: 8437,
        perks: [8437, 8446, 8444, 8451, 9111, 9104, 5007, 5008, 5011],
        recommendationId: `rec-${championId}-2`,
      },
      {
        title: `${champName} Aftershock Engage`,
        position: normalizedPos,
        primaryPerkStyleId: 8400,
        secondaryPerkStyleId: 8300,
        keystoneId: 8439,
        perks: [8439, 8463, 8429, 8242, 8345, 8347, 5007, 5001, 5013],
        recommendationId: `rec-${championId}-3`,
      },
    ];
  }

  return [
    {
      title: `${champName} Electrocute Burst`,
      position: normalizedPos,
      primaryPerkStyleId: 8100,
      secondaryPerkStyleId: 8200,
      keystoneId: 8112,
      perks: [8112, 8139, 8140, 8106, 8226, 8210, 5008, 5008, 5001],
      recommendationId: `rec-${championId}-1`,
      isDefaultPosition: true,
    },
    {
      title: `${champName} Summon Aery Lane Control`,
      position: normalizedPos,
      primaryPerkStyleId: 8200,
      secondaryPerkStyleId: 8300,
      keystoneId: 8214,
      perks: [8214, 8226, 8210, 8237, 8345, 8347, 5007, 5008, 5011],
      recommendationId: `rec-${championId}-2`,
    },
    {
      title: `${champName} First Strike Scaling`,
      position: normalizedPos,
      primaryPerkStyleId: 8300,
      secondaryPerkStyleId: 8200,
      keystoneId: 8369,
      perks: [8369, 8304, 8345, 8347, 8226, 8236, 5008, 5008, 5001],
      recommendationId: `rec-${championId}-3`,
    },
  ];
}

function buildSeedMatchHistory(summoner: SummonerProfile): MatchHistoryGame[] {
  const heroPool = [
    {
      championId: 103, // Ahri
      spell1Id: 4,
      spell2Id: 14,
      items: [6655, 3020, 4645, 3157, 3089, 3135, 3364],
      perk0: 8112,
      perkPrimaryStyle: 8100,
      perkSubStyle: 8200,
    },
    {
      championId: 157, // Yasuo
      spell1Id: 4,
      spell2Id: 14,
      items: [3153, 3006, 3031, 6673, 3026, 6333, 3340],
      perk0: 8008,
      perkPrimaryStyle: 8000,
      perkSubStyle: 8400,
    },
    {
      championId: 64, // Lee Sin
      spell1Id: 4,
      spell2Id: 11,
      items: [6692, 3111, 6610, 3071, 3053, 3026, 3340],
      perk0: 8010,
      perkPrimaryStyle: 8000,
      perkSubStyle: 8300,
    },
    {
      championId: 222, // Jinx
      spell1Id: 4,
      spell2Id: 21,
      items: [3032, 3006, 3031, 3085, 3036, 3072, 3363],
      perk0: 8008,
      perkPrimaryStyle: 8000,
      perkSubStyle: 8300,
    },
    {
      championId: 412, // Thresh
      spell1Id: 4,
      spell2Id: 14,
      items: [3869, 3158, 3190, 3109, 3050, 2055, 3364],
      perk0: 8439,
      perkPrimaryStyle: 8400,
      perkSubStyle: 8300,
    },
    {
      championId: 266, // Aatrox
      spell1Id: 4,
      spell2Id: 12,
      items: [6610, 3047, 6694, 3053, 6333, 3065, 3364],
      perk0: 8010,
      perkPrimaryStyle: 8000,
      perkSubStyle: 8400,
    },
    {
      championId: 99, // Lux
      spell1Id: 4,
      spell2Id: 21,
      items: [6655, 3020, 4628, 3089, 3157, 3135, 3363],
      perk0: 8229,
      perkPrimaryStyle: 8200,
      perkSubStyle: 8300,
    },
    {
      championId: 238, // Zed
      spell1Id: 4,
      spell2Id: 14,
      items: [6698, 3158, 6692, 6694, 3814, 3026, 3364],
      perk0: 8112,
      perkPrimaryStyle: 8100,
      perkSubStyle: 8200,
    },
  ];

  const queueRotation = [420, 420, 440, 450, 420, 400, 420, 450];
  const otherNames = [
    ["ShadowBlade", "KR1"],
    ["StarlightLux", "NA1"],
    ["JungleDiff", "NA1"],
    ["BaronStealer", "EUW"],
    ["RiftHerald", "NA1"],
    ["DarkinReaper", "NA1"],
    ["VoidWalker", "NA1"],
    ["PiltoverAce", "NA1"],
    ["TargonShield", "NA1"],
  ] as const;
  const fillerChamps = [122, 254, 134, 51, 89, 58, 120, 61, 81, 111];

  const now = Date.now();
  const games: MatchHistoryGame[] = [];

  for (let i = 0; i < 20; i++) {
    const hero = heroPool[i % heroPool.length];
    const queueId = queueRotation[i % queueRotation.length];
    const isAram = queueId === 450;
    const win = i % 3 !== 1; // 13W / 7L realistic pattern
    const gameId = 5100000000 + (20 - i);
    const gameDuration = isAram ? 1080 + (i % 5) * 95 : 1620 + (i % 6) * 140;
    const gameCreation = now - (i + 1) * 3_600_000 * 3;

    const kills = win ? 7 + (i % 7) : 3 + (i % 5);
    const deaths = win ? 2 + (i % 4) : 5 + (i % 4);
    const assists = 6 + ((i * 3) % 10);
    const cs = isAram ? 78 + (i % 35) : 184 + (i % 70);
    const jungleCs = hero.championId === 64 ? 148 + (i % 30) : 8 + (i % 12);

    const localParticipant: MatchParticipant = {
      participantId: 1,
      teamId: 100,
      championId: hero.championId,
      spell1Id: hero.spell1Id,
      spell2Id: hero.spell2Id,
      summonerName: summoner.displayName,
      gameName: summoner.gameName,
      tagLine: summoner.tagLine,
      puuid: summoner.puuid,
      stats: {
        win,
        kills,
        deaths,
        assists,
        champLevel: isAram ? 17 : 16 + (i % 3),
        totalMinionsKilled: cs,
        neutralMinionsKilled: jungleCs,
        goldEarned: 11200 + kills * 420 + cs * 21,
        totalDamageDealtToChampions: 19500 + kills * 1850 + assists * 480,
        visionScore: isAram ? 0 : 22 + (i % 24),
        item0: hero.items[0],
        item1: hero.items[1],
        item2: hero.items[2],
        item3: hero.items[3],
        item4: hero.items[4],
        item5: hero.items[5],
        item6: hero.items[6],
        perk0: hero.perk0,
        perkPrimaryStyle: hero.perkPrimaryStyle,
        perkSubStyle: hero.perkSubStyle,
      },
    };

    const participants: MatchParticipant[] = [localParticipant];
    const participantIdentities: MatchParticipantIdentity[] = [
      {
        participantId: 1,
        player: {
          summonerName: summoner.displayName,
          gameName: summoner.gameName,
          tagLine: summoner.tagLine,
          puuid: summoner.puuid,
          summonerId: summoner.summonerId,
          profileIcon: summoner.profileIconId,
        },
      },
    ];

    for (let slot = 2; slot <= 10; slot++) {
      const teamId: 100 | 200 = slot <= 5 ? 100 : 200;
      const peerWin = teamId === 100 ? win : !win;
      const [gName, tLine] = otherNames[(slot - 2 + i) % otherNames.length];
      let champId = fillerChamps[(slot - 2 + i) % fillerChamps.length];
      if (champId === hero.championId) {
        champId = 24; // Jax fallback to avoid duplicate with local player
      }
      const pKills = peerWin ? 4 + ((slot + i) % 8) : 2 + ((slot + i) % 5);
      const pDeaths = peerWin ? 2 + (slot % 4) : 5 + (slot % 5);
      const pAssists = 4 + ((slot * 2 + i) % 11);

      participants.push({
        participantId: slot,
        teamId,
        championId: champId,
        spell1Id: 4,
        spell2Id: slot === 2 || slot === 7 ? 11 : 12,
        summonerName: gName,
        gameName: gName,
        tagLine: tLine,
        puuid: `mock-puuid-player-${slot}-${gameId}`,
        stats: {
          win: peerWin,
          kills: pKills,
          deaths: pDeaths,
          assists: pAssists,
          champLevel: 15 + (slot % 4),
          totalMinionsKilled: isAram ? 64 + slot * 4 : 140 + slot * 11,
          neutralMinionsKilled: slot === 2 || slot === 7 ? 132 : 4,
          goldEarned: 9800 + pKills * 390 + slot * 220,
          totalDamageDealtToChampions: 14200 + pKills * 1600 + pAssists * 400,
          visionScore: isAram ? 0 : 16 + slot * 3,
          item0: 6655,
          item1: 3020,
          item2: 3157,
          item3: 3089,
          item4: 3135,
          item5: 0,
          item6: 3340,
          perk0: teamId === 100 ? 8010 : 8112,
          perkPrimaryStyle: teamId === 100 ? 8000 : 8100,
          perkSubStyle: 8200,
        },
      });

      participantIdentities.push({
        participantId: slot,
        player: {
          summonerName: gName,
          gameName: gName,
          tagLine: tLine,
          puuid: `mock-puuid-player-${slot}-${gameId}`,
          summonerId: 2000 + slot,
          profileIcon: 4500 + slot,
        },
      });
    }

    games.push({
      gameId,
      gameCreation,
      gameDuration,
      gameMode: isAram ? "ARAM" : "CLASSIC",
      gameType: "MATCHED_GAME",
      mapId: isAram ? 12 : 11,
      queueId,
      participantIdentities,
      participants,
    });
  }

  return games;
}

export class MockLcuServer {
  private readonly requestedPort: number;
  private readonly password: string;
  private readonly expectedAuthHeader: string;
  private readonly autoReplyDm: boolean;
  private readonly autoReplyDelayMs: number;
  private readonly autoProgressTimers: boolean;
  private readonly matchmakingPopDelayMs: number;
  private readonly customLockfileDir?: string;
  private readonly strictPracticeToolSpectatorPolicy: boolean;
  private readonly rejectNonEmptyCompletePost: boolean;
  private readonly failCompletePostEndpoint: boolean;
  private readonly requireFullActionStructOnPatch: boolean;
  private readonly ignoreCompleteMutations: boolean;

  private server: https.Server | null = null;
  private wss: WebSocketServer | null = null;
  private boundPort = 0;
  private lockfilePath: string | null = null;
  private ownsTempDir = false;
  private tempDirPath: string | null = null;

  private readonly socketSubscriptions = new Map<WebSocket, Set<string>>();
  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  // ---- Mutable Mock League State ----
  private phase: GameflowPhase = "None";
  private lastQueueId = 420;
  private summoner: SummonerProfile;
  private ranked: RankedStats;
  private matchHistory: MatchHistoryGame[];
  private queues: GameQueue[] = QUEUES_SEED.map((q) => ({ ...q }));

  private lobby: LobbyState | null = null;
  private searchState: SearchState | null = null;
  private receivedInvitations: ReceivedInvitation[] = [];
  private readyCheck: ReadyCheckState | null = null;

  private champSelect: ChampSelectSession | null = null;
  private skinCarousel: SkinCarouselItem[] = [];
  private reportedPlayers: ChampSelectReportRecord[] = [];

  private runePages: RunePage[] = [];
  private nextRunePageId = 200;

  private chatAvailability = "chat";
  private chatStatusMessage = "Climbing with RiftLink";
  private friends: Friend[] = [];
  private friendRequests: FriendRequest[] = [];
  private blockedPlayers: BlockedPlayer[] = [];
  private conversations: ChatConversation[] = [];
  private messagesByConversation = new Map<string, ChatMessage[]>();
  private messageCounter = 1000;
  private replyIndex = 0;

  private ownedWardSkins: WardSkinItem[] = [];
  private ownedEmotes: EmoteItem[] = [];
  private accountLoadouts: AccountLoadout[] = [];

  constructor(options: MockLcuServerOptions = {}) {
    this.requestedPort = options.port ?? 0;
    this.password =
      options.password ?? crypto.randomBytes(16).toString("base64url");
    this.expectedAuthHeader = `Basic ${Buffer.from(`riot:${this.password}`).toString("base64")}`;
    this.autoReplyDm = options.autoReplyDm ?? true;
    this.autoReplyDelayMs = options.autoReplyDelayMs ?? 350;
    this.autoProgressTimers = options.autoProgressTimers ?? false;
    this.matchmakingPopDelayMs = options.matchmakingPopDelayMs ?? 4000;
    this.customLockfileDir = options.lockfileDir;
    this.strictPracticeToolSpectatorPolicy = Boolean(
      options.strictPracticeToolSpectatorPolicy
    );
    this.rejectNonEmptyCompletePost = Boolean(
      options.rejectNonEmptyCompletePost
    );
    this.failCompletePostEndpoint = Boolean(options.failCompletePostEndpoint);
    this.requireFullActionStructOnPatch = Boolean(
      options.requireFullActionStructOnPatch
    );
    this.ignoreCompleteMutations = Boolean(options.ignoreCompleteMutations);

    this.summoner = {
      summonerId: 1001,
      accountId: 2001,
      puuid: "mock-puuid-hextech-pilot-1001",
      gameName: "HextechPilot",
      tagLine: "NA1",
      displayName: "HextechPilot",
      profileIconId: 4568,
      summonerLevel: 284,
      percentCompleteForNextLevel: 62,
      xpSinceLastLevel: 1860,
      xpUntilNextLevel: 3000,
    };

    const soloEntry: RankedQueueEntry = {
      queueType: "RANKED_SOLO_5x5",
      tier: "DIAMOND",
      division: "II",
      leaguePoints: 64,
      wins: 82,
      losses: 68,
    };

    const flexEntry: RankedQueueEntry = {
      queueType: "RANKED_FLEX_SR",
      tier: "EMERALD",
      division: "I",
      leaguePoints: 31,
      wins: 24,
      losses: 19,
    };

    this.ranked = {
      queues: [soloEntry, flexEntry],
      queueMap: {
        RANKED_SOLO_5x5: soloEntry,
        RANKED_FLEX_SR: flexEntry,
      },
      highestRankedEntry: soloEntry,
    };

    this.matchHistory = buildSeedMatchHistory(this.summoner);
    this.seedRunePages();
    this.seedSocialData();
    this.seedCosmetics();
  }

  private seedRunePages(): void {
    this.runePages = [
      {
        id: 101,
        name: "Ahri Electrocute Burst",
        primaryStyleId: 8100,
        subStyleId: 8200,
        selectedPerkIds: [8112, 8139, 8140, 8106, 8226, 8210, 5008, 5008, 5001],
        current: true,
        isActive: true,
        isDeletable: true,
        isEditable: true,
        isValid: true,
        order: 0,
      },
      {
        id: 102,
        name: "Bruiser Conqueror",
        primaryStyleId: 8000,
        subStyleId: 8400,
        selectedPerkIds: [8010, 9111, 9104, 8299, 8473, 8451, 5005, 5008, 5001],
        current: false,
        isActive: true,
        isDeletable: true,
        isEditable: true,
        isValid: true,
        order: 1,
      },
      {
        id: 103,
        name: "Arcane Comet Poke",
        primaryStyleId: 8200,
        subStyleId: 8300,
        selectedPerkIds: [8229, 8226, 8210, 8237, 8345, 8347, 5008, 5008, 5011],
        current: false,
        isActive: true,
        isDeletable: true,
        isEditable: true,
        isValid: true,
        order: 2,
      },
    ];
  }

  private seedSocialData(): void {
    this.friends = [
      {
        id: "friend-shadowblade@na1.pvp.net",
        puuid: "mock-puuid-shadowblade-3001",
        summonerId: 3001,
        gameName: "ShadowBlade",
        gameTag: "KR1",
        name: "ShadowBlade",
        icon: 4570,
        availability: "chat",
        statusMessage: "LF duo queue!",
        groupId: 1,
        groupName: "General",
        lol: {
          gameStatus: "outOfGame",
          level: "312",
          rankedLeagueTier: "DIAMOND",
          rankedLeagueDivision: "I",
        },
      },
      {
        id: "friend-starlightlux@na1.pvp.net",
        puuid: "mock-puuid-starlightlux-3002",
        summonerId: 3002,
        gameName: "StarlightLux",
        gameTag: "NA1",
        name: "StarlightLux",
        icon: 4571,
        availability: "dnd",
        statusMessage: "In Ranked game",
        groupId: 1,
        groupName: "General",
        lol: {
          championId: "99",
          gameQueueType: "RANKED_SOLO_5x5",
          gameStatus: "inGame",
          level: "245",
          rankedLeagueTier: "EMERALD",
          rankedLeagueDivision: "II",
          timeStamp: String(Date.now() - 12 * 60_000),
          mapId: "11",
        },
      },
      {
        id: "friend-junglediff@na1.pvp.net",
        puuid: "mock-puuid-junglediff-3003",
        summonerId: 3003,
        gameName: "JungleDiff",
        gameTag: "NA1",
        name: "JungleDiff",
        icon: 4572,
        availability: "chat",
        statusMessage: "Lee Sin main",
        groupId: 1,
        groupName: "General",
        lol: {
          gameStatus: "hosting_RANKED_SOLO_5x5",
          level: "401",
          rankedLeagueTier: "MASTER",
          rankedLeagueDivision: "",
        },
      },
      {
        id: "friend-baronstealer@na1.pvp.net",
        puuid: "mock-puuid-baronstealer-3004",
        summonerId: 3004,
        gameName: "BaronStealer",
        gameTag: "EUW",
        name: "BaronStealer",
        icon: 4573,
        availability: "away",
        statusMessage: "Grabbing coffee",
        groupId: 1,
        groupName: "General",
        lol: {
          gameStatus: "outOfGame",
          level: "198",
          rankedLeagueTier: "PLATINUM",
          rankedLeagueDivision: "I",
        },
      },
      {
        id: "friend-poroking@na1.pvp.net",
        puuid: "mock-puuid-poroking-3005",
        summonerId: 3005,
        gameName: "PoroKing",
        gameTag: "NA1",
        name: "PoroKing",
        icon: 4574,
        availability: "mobile",
        statusMessage: "On Riot Mobile",
        groupId: 1,
        groupName: "General",
        lol: {
          level: "162",
          rankedLeagueTier: "GOLD",
          rankedLeagueDivision: "II",
        },
      },
      {
        id: "friend-arcanejinx@na1.pvp.net",
        puuid: "mock-puuid-arcanejinx-3006",
        summonerId: 3006,
        gameName: "ArcaneJinx",
        gameTag: "NA1",
        name: "ArcaneJinx",
        icon: 4575,
        availability: "offline",
        statusMessage: "",
        groupId: 1,
        groupName: "General",
        lol: {
          level: "219",
          rankedLeagueTier: "DIAMOND",
          rankedLeagueDivision: "IV",
        },
      },
    ];

    this.friendRequests = [
      {
        id: "req-inbound-4001",
        puuid: "mock-puuid-request-4001",
        summonerId: 4001,
        gameName: "CelestialBard",
        gameTag: "NA1",
        name: "CelestialBard",
        icon: 4580,
        direction: "in",
      },
      {
        id: "req-outbound-4002",
        puuid: "mock-puuid-request-4002",
        summonerId: 4002,
        gameName: "MidGapOnly",
        gameTag: "NA1",
        name: "MidGapOnly",
        icon: 4581,
        direction: "out",
      },
    ];

    this.blockedPlayers = [
      {
        id: "blocked-5001",
        puuid: "mock-puuid-blocked-5001",
        summonerId: 5001,
        gameName: "TiltedTeemo",
        gameTag: "NA1",
        name: "TiltedTeemo",
        icon: 4590,
      },
    ];

    const initialMsg1: ChatMessage = {
      id: "msg-901",
      body: "Yo! Ready for Diamond promos tonight?",
      fromId: "friend-shadowblade@na1.pvp.net",
      fromSummonerId: 3001,
      fromName: "ShadowBlade",
      timestamp: new Date(Date.now() - 180_000).toISOString(),
      type: "chat",
    };

    const initialMsg2: ChatMessage = {
      id: "msg-902",
      body: "Always ready, let me finish tweaking runes.",
      fromId: this.summoner.puuid,
      fromSummonerId: this.summoner.summonerId,
      fromName: this.summoner.gameName,
      timestamp: new Date(Date.now() - 120_000).toISOString(),
      type: "chat",
    };

    this.conversations = [
      {
        id: "friend-shadowblade@na1.pvp.net",
        name: "ShadowBlade",
        type: "chat",
        unreadMessageCount: 0,
        lastMessage: initialMsg2,
      },
    ];
    this.messagesByConversation.set("friend-shadowblade@na1.pvp.net", [
      initialMsg1,
      initialMsg2,
    ]);
  }

  private seedCosmetics(): void {
    this.ownedWardSkins = [
      {
        id: 0,
        name: "Default Ward",
        description: "Classic Summoner's Rift Sight Ward",
        wardImagePath: "/lol-game-data/assets/v1/ward-skins/0.png",
        ownership: { owned: true },
      },
      {
        id: 68,
        name: "Hextech Ward",
        description: "Forged in Piltover with pure Hextech crystal.",
        wardImagePath: "/lol-game-data/assets/v1/ward-skins/68.png",
        ownership: { owned: true },
      },
      {
        id: 74,
        name: "Star Guardian Ward",
        description: "Guides allies with starlight.",
        wardImagePath: "/lol-game-data/assets/v1/ward-skins/74.png",
        ownership: { owned: true },
      },
      {
        id: 194,
        name: "Spirit Blossom Ward",
        description: "A serene lantern from the spirit realm.",
        wardImagePath: "/lol-game-data/assets/v1/ward-skins/194.png",
        ownership: { owned: true },
      },
      {
        id: 112,
        name: "Championship Ward",
        description: "Commemorative Worlds ward skin.",
        wardImagePath: "/lol-game-data/assets/v1/ward-skins/112.png",
        ownership: { owned: true },
      },
      {
        id: 49,
        name: "Poro Ward",
        description: "An adorable ward from the Howling Abyss.",
        wardImagePath: "/lol-game-data/assets/v1/ward-skins/49.png",
        ownership: { owned: true },
      },
    ];

    this.ownedEmotes = [
      {
        id: 3001,
        name: "Thumbs Up",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3001.png",
        owned: true,
      },
      {
        id: 3002,
        name: "M'Pengu",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3002.png",
        owned: true,
      },
      {
        id: 3003,
        name: "Bee Mad",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3003.png",
        owned: true,
      },
      {
        id: 3004,
        name: "Blitzcrank ?",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3004.png",
        owned: true,
      },
      {
        id: 3005,
        name: "Dab Pengu",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3005.png",
        owned: true,
      },
      {
        id: 3006,
        name: "Star Guardian Sparkle",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3006.png",
        owned: true,
      },
      {
        id: 3007,
        name: "Lux Nice Try",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3007.png",
        owned: true,
      },
      {
        id: 3008,
        name: "Spirit Blossom Teemo",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3008.png",
        owned: true,
      },
      {
        id: 3009,
        name: "Surprised Poro",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3009.png",
        owned: true,
      },
      {
        id: 3010,
        name: "Victory Crown",
        inventoryIcon: "/lol-game-data/assets/v1/emotes/3010.png",
        owned: true,
      },
    ];

    this.accountLoadouts = [
      {
        id: "account-loadout-1",
        name: "ACCOUNT_LOADOUT",
        scope: "account",
        loadout: {
          EMOTES_WHEEL_CENTER: { itemId: 3001, inventoryType: "EMOTE" },
          EMOTES_WHEEL_UPPER: { itemId: 3002, inventoryType: "EMOTE" },
          EMOTES_WHEEL_UPPER_RIGHT: { itemId: 3003, inventoryType: "EMOTE" },
          EMOTES_WHEEL_RIGHT: { itemId: 3004, inventoryType: "EMOTE" },
          EMOTES_WHEEL_LOWER_RIGHT: { itemId: 3005, inventoryType: "EMOTE" },
          EMOTES_WHEEL_LOWER: { itemId: 3006, inventoryType: "EMOTE" },
          EMOTES_WHEEL_LOWER_LEFT: { itemId: 3007, inventoryType: "EMOTE" },
          EMOTES_WHEEL_LEFT: { itemId: 3008, inventoryType: "EMOTE" },
          EMOTES_WHEEL_UPPER_LEFT: { itemId: 3009, inventoryType: "EMOTE" },
          EMOTES_START: { itemId: 3001, inventoryType: "EMOTE" },
          EMOTES_FIRST_BLOOD: { itemId: 3005, inventoryType: "EMOTE" },
          EMOTES_ACE: { itemId: 3002, inventoryType: "EMOTE" },
          EMOTES_VICTORY: { itemId: 3010, inventoryType: "EMOTE" },
          WARD_SKIN_SLOT: { itemId: 68, inventoryType: "WARD_SKIN" },
        },
      },
    ];
  }

  // ---- Lifecycle ----

  async start(): Promise<MockLcuStartResult> {
    if (this.server) {
      const credentials = this.getCredentials();
      return {
        ...credentials,
        credentials,
        lockfilePath: this.lockfilePath ?? "",
      };
    }

    const { key, cert } = getOrGenerateSelfSignedCert();

    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on("connection", (ws: WebSocket) => {
      this.socketSubscriptions.set(ws, new Set());
      ws.on("message", (raw) => {
        this.handleWampFrame(ws, raw);
      });
      ws.on("close", () => {
        this.socketSubscriptions.delete(ws);
      });
      ws.on("error", () => {
        this.socketSubscriptions.delete(ws);
      });
    });

    this.server = https.createServer({ key, cert }, (req, res) => {
      void this.handleHttpRequest(req, res);
    });

    this.server.on(
      "upgrade",
      (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        if (!this.isAuthorized(req)) {
          socket.write(
            "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"LCU\"\r\nConnection: close\r\n\r\n"
          );
          socket.destroy();
          return;
        }
        this.wss?.handleUpgrade(req, socket, head, (ws) => {
          this.wss?.emit("connection", ws, req);
        });
      }
    );

    await new Promise<void>((resolve, reject) => {
      const srv = this.server!;
      srv.once("error", reject);
      srv.listen(this.requestedPort, "127.0.0.1", () => {
        srv.off("error", reject);
        resolve();
      });
    });

    const address = this.server.address();
    if (!address || typeof address === "string") {
      throw new Error("MockLcuServer failed to bind TCP port");
    }
    this.boundPort = address.port;

    let targetDir: string;
    if (this.customLockfileDir) {
      fs.mkdirSync(this.customLockfileDir, { recursive: true });
      targetDir = this.customLockfileDir;
      this.ownsTempDir = false;
    } else {
      targetDir = fs.mkdtempSync(path.join(os.tmpdir(), "riftlink-mock-lcu-"));
      this.ownsTempDir = true;
      this.tempDirPath = targetDir;
    }

    this.lockfilePath = path.join(targetDir, "lockfile");
    const lockfileContent = `LeagueClient:${process.pid}:${this.boundPort}:${this.password}:https`;
    fs.writeFileSync(this.lockfilePath, lockfileContent, "utf8");

    const credentials = this.getCredentials();
    return {
      ...credentials,
      credentials,
      lockfilePath: this.lockfilePath,
    };
  }

  async stop(): Promise<void> {
    for (const timer of this.pendingTimers) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();

    for (const ws of this.socketSubscriptions.keys()) {
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    }
    this.socketSubscriptions.clear();

    if (this.wss) {
      const wssToClose = this.wss;
      this.wss = null;
      await new Promise<void>((resolve) => {
        wssToClose.close(() => resolve());
      });
    }

    if (this.server) {
      const serverToClose = this.server;
      this.server = null;
      await new Promise<void>((resolve) => {
        serverToClose.close(() => resolve());
      });
    }

    if (this.lockfilePath) {
      try {
        if (fs.existsSync(this.lockfilePath)) {
          fs.unlinkSync(this.lockfilePath);
        }
      } catch {
        // ignore
      }
      this.lockfilePath = null;
    }

    if (this.ownsTempDir && this.tempDirPath) {
      try {
        fs.rmSync(this.tempDirPath, { recursive: true, force: true });
      } catch {
        // ignore
      }
      this.tempDirPath = null;
      this.ownsTempDir = false;
    }
  }

  getCredentials(): LcuCredentials {
    return {
      pid: process.pid,
      port: this.boundPort,
      password: this.password,
      protocol: "https",
      source: "mock",
      installDir: this.lockfilePath ? path.dirname(this.lockfilePath) : undefined,
    };
  }

  getLockfilePath(): string | null {
    return this.lockfilePath;
  }

  getPhase(): GameflowPhase {
    return this.phase;
  }

  getReportedPlayers(): ChampSelectReportRecord[] {
    return this.reportedPlayers.map((r) => ({ ...r, categories: [...r.categories] }));
  }

  // ---- Public Scenario Triggers for Tests & Dashboard ----

  triggerIncomingPartyInvite(
    fromName = "ShadowBlade",
    queueId = 420
  ): ReceivedInvitation {
    const queue = this.queues.find((q) => q.id === queueId) ?? this.queues[0];
    const invitation: ReceivedInvitation = {
      invitationId: `inv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fromSummonerId: 3001,
      fromSummonerName: fromName,
      fromGameName: fromName,
      fromTagLine: "KR1",
      state: "Pending",
      timestamp: new Date().toISOString(),
      canAcceptInvitation: true,
      gameConfig: {
        queueId: queue.id,
        mapId: queue.mapId,
        gameMode: queue.gameMode,
        inviteGameType: queue.name,
      },
    };
    this.receivedInvitations = [invitation, ...this.receivedInvitations];
    this.broadcastEvent(
      "/lol-lobby/v2/received-invitations",
      "Update",
      this.receivedInvitations
    );
    return invitation;
  }

  triggerReadyCheck(): ReadyCheckState {
    if (!this.lobby) {
      this.createLobbyInternal(this.lastQueueId);
    }
    this.searchState = {
      searchState: "Found",
      timeInQueue: 42,
      estimatedQueueTime: 55,
      isCurrentlyInQueue: true,
    };
    this.readyCheck = {
      state: "InProgress",
      playerResponse: "None",
      timer: 12,
      dodgeWarning: "None",
      declinerIds: [],
    };
    this.setPhase("ReadyCheck");
    this.broadcastEvent(
      "/lol-lobby/v2/lobby/matchmaking/search-state",
      "Update",
      this.searchState
    );
    this.broadcastEvent(
      "/lol-matchmaking/v1/ready-check",
      "Create",
      this.readyCheck
    );
    return { ...this.readyCheck };
  }

  enterChampSelect(opts: EnterChampSelectOptions = {}): ChampSelectSession {
    const isAram = Boolean(opts.aram ?? opts.isAram);
    const localPos = (opts.localPosition ?? "middle").toLowerCase();
    const equippedWard = this.getEquippedWardSkinId();
    const gameId = 5200000000 + Math.floor(Math.random() * 100000);
    const mucId = `champ-select-${gameId}@champ-select.na1.pvp.net`;

    this.readyCheck = null;
    this.searchState = null;

    if (opts.practiceTool) {
      const myTeam: ChampSelectTeamMember[] = [
        {
          cellId: 0,
          team: 1,
          summonerId: this.summoner.summonerId,
          puuid: this.summoner.puuid,
          gameName: this.summoner.gameName,
          tagLine: this.summoner.tagLine,
          displayName: this.summoner.displayName,
          assignedPosition: "",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: equippedWard,
          nameVisibilityType: "VISIBLE",
        },
      ];
      const actions: ChampSelectAction[][] = [
        [
          {
            id: 0,
            actorCellId: 0,
            championId: 0,
            completed: false,
            isAllyAction: true,
            isInProgress: true,
            type: "pick",
          },
        ],
      ];
      this.champSelect = {
        gameId,
        localPlayerCellId: 0,
        timer: {
          adjustedTimeLeftInPhase: 60_000,
          internalNowInEpochMs: Date.now(),
          isInfinite: false,
          phase: "BAN_PICK",
          totalTimeInPhase: 60_000,
        },
        actions,
        myTeam,
        theirTeam: [],
        bans: { myTeamBans: [], theirTeamBans: [], numBans: 0 },
        chatDetails: { multiUserChatId: mucId },
        trades: [],
        pickOrderSwaps: [],
        positionSwaps: [],
        benchEnabled: false,
        benchChampions: [],
        rerollsRemaining: 0,
        allowSkinSelection: true,
        allowRerolling: false,
        hasSimultaneousBans: false,
        hasSimultaneousPicks: true,
      };
      this.skinCarousel = [];
    } else if (isAram) {
      const myTeam: ChampSelectTeamMember[] = [
        {
          cellId: 0,
          team: 1,
          summonerId: 3001,
          puuid: "mock-puuid-shadowblade-3001",
          gameName: "ShadowBlade",
          tagLine: "KR1",
          displayName: "ShadowBlade",
          assignedPosition: "",
          championId: 157,
          championPickIntent: 0,
          selectedSkinId: 157000,
          spell1Id: 4,
          spell2Id: 32,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 1,
          team: 1,
          summonerId: 3003,
          puuid: "mock-puuid-junglediff-3003",
          gameName: "JungleDiff",
          tagLine: "NA1",
          displayName: "JungleDiff",
          assignedPosition: "",
          championId: 89,
          championPickIntent: 0,
          selectedSkinId: 89000,
          spell1Id: 4,
          spell2Id: 32,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 2,
          team: 1,
          summonerId: this.summoner.summonerId,
          puuid: this.summoner.puuid,
          gameName: this.summoner.gameName,
          tagLine: this.summoner.tagLine,
          displayName: this.summoner.displayName,
          assignedPosition: "",
          championId: 103,
          championPickIntent: 0,
          selectedSkinId: 103000,
          spell1Id: 4,
          spell2Id: 32,
          wardSkinId: equippedWard,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 3,
          team: 1,
          summonerId: 3010,
          gameName: "HowlingWind",
          tagLine: "NA1",
          displayName: "HowlingWind",
          assignedPosition: "",
          championId: 81,
          championPickIntent: 0,
          selectedSkinId: 81000,
          spell1Id: 4,
          spell2Id: 7,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 4,
          team: 1,
          summonerId: 3011,
          gameName: "AbyssMage",
          tagLine: "NA1",
          displayName: "AbyssMage",
          assignedPosition: "",
          championId: 412,
          championPickIntent: 0,
          selectedSkinId: 412000,
          spell1Id: 4,
          spell2Id: 32,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
      ];

      const theirTeam: ChampSelectTeamMember[] = [5, 6, 7, 8, 9].map(
        (cellId, idx) => ({
          cellId,
          team: 2,
          summonerId: 0,
          assignedPosition: "",
          championId: [266, 64, 134, 51, 267][idx],
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 32,
          wardSkinId: 0,
          nameVisibilityType: "HIDDEN",
        })
      );

      this.champSelect = {
        gameId,
        localPlayerCellId: 2,
        timer: {
          adjustedTimeLeftInPhase: 55_000,
          internalNowInEpochMs: Date.now(),
          isInfinite: false,
          phase: "FINALIZATION",
          totalTimeInPhase: 60_000,
        },
        actions: [],
        myTeam,
        theirTeam,
        bans: {
          myTeamBans: [],
          theirTeamBans: [],
          numBans: 0,
        },
        chatDetails: {
          multiUserChatId: mucId,
        },
        trades: [
          { id: 1, cellId: 0, state: "AVAILABLE" },
          { id: 2, cellId: 1, state: "AVAILABLE" },
          { id: 3, cellId: 3, state: "AVAILABLE" },
          { id: 4, cellId: 4, state: "AVAILABLE" },
        ],
        pickOrderSwaps: [],
        positionSwaps: [],
        benchEnabled: true,
        benchChampions: [
          { championId: 99, isPriority: false },
          { championId: 222, isPriority: false },
          { championId: 64, isPriority: false },
        ],
        rerollsRemaining: 2,
        allowSkinSelection: true,
        allowRerolling: true,
        hasSimultaneousBans: false,
        hasSimultaneousPicks: false,
      };
      this.skinCarousel = buildSkinsForChampion(103);
    } else {
      const positions = ["top", "jungle", "middle", "bottom", "utility"];
      const localPositionIndex = positions.indexOf(localPos);
      const effectiveLocalPos =
        localPositionIndex !== -1 ? positions[localPositionIndex] : "middle";

      const allyPositions = [
        effectiveLocalPos === "top" ? "middle" : "top",
        effectiveLocalPos === "jungle" ? "middle" : "jungle",
        effectiveLocalPos,
        effectiveLocalPos === "bottom" ? "middle" : "bottom",
        effectiveLocalPos === "utility" ? "middle" : "utility",
      ];

      const myTeam: ChampSelectTeamMember[] = [
        {
          cellId: 0,
          team: 1,
          summonerId: 3001,
          puuid: "mock-puuid-shadowblade-3001",
          gameName: "ShadowBlade",
          tagLine: "KR1",
          displayName: "ShadowBlade",
          assignedPosition: allyPositions[0],
          championId: 0,
          championPickIntent: 122, // Darius hover
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 12,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 1,
          team: 1,
          summonerId: 3003,
          puuid: "mock-puuid-junglediff-3003",
          gameName: "JungleDiff",
          tagLine: "NA1",
          displayName: "JungleDiff",
          assignedPosition: allyPositions[1],
          championId: 64, // Lee Sin locked ally
          championPickIntent: 64,
          selectedSkinId: 64000,
          spell1Id: 4,
          spell2Id: 11,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 2,
          team: 1,
          summonerId: this.summoner.summonerId,
          puuid: this.summoner.puuid,
          gameName: this.summoner.gameName,
          tagLine: this.summoner.tagLine,
          displayName: this.summoner.displayName,
          assignedPosition: allyPositions[2],
          championId: 0,
          championPickIntent: 103, // Ahri intent
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: equippedWard,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 3,
          team: 1,
          summonerId: 3010,
          gameName: "BotCarryPro",
          tagLine: "NA1",
          displayName: "BotCarryPro",
          assignedPosition: allyPositions[3],
          championId: 0,
          championPickIntent: 222, // Jinx intent
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 21,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
        {
          cellId: 4,
          team: 1,
          summonerId: 3011,
          gameName: "LanternMain",
          tagLine: "NA1",
          displayName: "LanternMain",
          assignedPosition: allyPositions[4],
          championId: 0,
          championPickIntent: 412, // Thresh intent
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: 0,
          nameVisibilityType: "VISIBLE",
        },
      ];

      const theirTeam: ChampSelectTeamMember[] = [
        {
          cellId: 5,
          team: 2,
          summonerId: 0,
          assignedPosition: "top",
          championId: 266, // Aatrox already picked by enemy!
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 12,
          wardSkinId: 0,
          nameVisibilityType: "HIDDEN",
        },
        {
          cellId: 6,
          team: 2,
          summonerId: 0,
          assignedPosition: "jungle",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 11,
          wardSkinId: 0,
          nameVisibilityType: "HIDDEN",
        },
        {
          cellId: 7,
          team: 2,
          summonerId: 0,
          assignedPosition: "middle",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: 0,
          nameVisibilityType: "HIDDEN",
        },
        {
          cellId: 8,
          team: 2,
          summonerId: 0,
          assignedPosition: "bottom",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 21,
          wardSkinId: 0,
          nameVisibilityType: "HIDDEN",
        },
        {
          cellId: 9,
          team: 2,
          summonerId: 0,
          assignedPosition: "utility",
          championId: 0,
          championPickIntent: 0,
          selectedSkinId: 0,
          spell1Id: 4,
          spell2Id: 14,
          wardSkinId: 0,
          nameVisibilityType: "HIDDEN",
        },
      ];

      const zeroIndexed = Boolean(opts.zeroIndexedActions);
      const localCell =
        opts.localPlayerCellId !== undefined
          ? opts.localPlayerCellId
          : zeroIndexed
            ? 0
            : 2;

      // Default: Action 101 (ban) -> Action 201 (pick) for local cell 2
      // Zero-indexed mode: Action 0 (ban) -> Action 10 (pick) for local cell 0 (mirrors real LCU!)
      if (zeroIndexed) {
        // Place local summoner at cell 0 so localPlayerCellId=0 matches myTeam[0]
        const cell0 = myTeam[0];
        const cell2 = myTeam[2];
        myTeam[0] = {
          ...cell2,
          cellId: 0,
          assignedPosition: allyPositions[0],
        };
        myTeam[2] = {
          ...cell0,
          cellId: 2,
          assignedPosition: allyPositions[2],
        };
      }

      const actions: ChampSelectAction[][] = zeroIndexed
        ? [
            [
              {
                id: 0,
                actorCellId: localCell,
                championId: 0,
                completed: false,
                isAllyAction: true,
                isInProgress: true,
                type: "ban",
              },
              {
                id: 1,
                actorCellId: 1,
                championId: 238, // Zed already banned
                completed: true,
                isAllyAction: true,
                isInProgress: false,
                type: "ban",
              },
              {
                id: 2,
                actorCellId: 5,
                championId: 157, // Yasuo already banned by enemy
                completed: true,
                isAllyAction: false,
                isInProgress: false,
                type: "ban",
              },
            ],
            [
              {
                id: 10,
                actorCellId: localCell,
                championId: 0,
                completed: false,
                isAllyAction: true,
                isInProgress: false,
                type: "pick",
              },
              {
                id: 11,
                actorCellId: 1,
                championId: 64,
                completed: true,
                isAllyAction: true,
                isInProgress: false,
                type: "pick",
              },
              {
                id: 12,
                actorCellId: 5,
                championId: 266, // Aatrox already picked by enemy
                completed: true,
                isAllyAction: false,
                isInProgress: false,
                type: "pick",
              },
            ],
          ]
        : [
            [
              {
                id: 100,
                actorCellId: 1,
                championId: 238, // Zed already banned
                completed: true,
                isAllyAction: true,
                isInProgress: false,
                type: "ban",
              },
              {
                id: 101,
                actorCellId: 2,
                championId: 0,
                completed: false,
                isAllyAction: true,
                isInProgress: true,
                type: "ban",
              },
              {
                id: 102,
                actorCellId: 5,
                championId: 157, // Yasuo already banned by enemy
                completed: true,
                isAllyAction: false,
                isInProgress: false,
                type: "ban",
              },
            ],
            [
              {
                id: 200,
                actorCellId: 1,
                championId: 64,
                completed: true,
                isAllyAction: true,
                isInProgress: false,
                type: "pick",
              },
              {
                id: 202,
                actorCellId: 5,
                championId: 266, // Aatrox already picked by enemy
                completed: true,
                isAllyAction: false,
                isInProgress: false,
                type: "pick",
              },
            ],
            [
              {
                id: 201,
                actorCellId: 2,
                championId: 0,
                completed: false,
                isAllyAction: true,
                isInProgress: false,
                type: "pick",
              },
            ],
          ];

      this.champSelect = {
        gameId,
        localPlayerCellId: localCell,
        timer: {
          adjustedTimeLeftInPhase: 28_000,
          internalNowInEpochMs: Date.now(),
          isInfinite: false,
          phase: "BAN_PICK",
          totalTimeInPhase: 30_000,
        },
        actions,
        myTeam,
        theirTeam,
        bans: {
          myTeamBans: [238], // Zed
          theirTeamBans: [157], // Yasuo
          numBans: 10,
        },
        chatDetails: {
          multiUserChatId: mucId,
        },
        trades: [
          { id: 1, cellId: 0, state: "AVAILABLE" },
          { id: 2, cellId: 1, state: "AVAILABLE" },
          { id: 3, cellId: 3, state: "AVAILABLE" },
          { id: 4, cellId: 4, state: "AVAILABLE" },
        ],
        pickOrderSwaps: [
          { id: 11, cellId: 0, state: "AVAILABLE" },
          { id: 12, cellId: 1, state: "AVAILABLE" },
          { id: 13, cellId: 3, state: "AVAILABLE" },
          { id: 14, cellId: 4, state: "AVAILABLE" },
        ],
        positionSwaps: [
          { id: 21, cellId: 0, state: "AVAILABLE" },
          { id: 22, cellId: 1, state: "AVAILABLE" },
          { id: 23, cellId: 3, state: "AVAILABLE" },
          { id: 24, cellId: 4, state: "AVAILABLE" },
        ],
        benchEnabled: false,
        benchChampions: [],
        rerollsRemaining: 0,
        allowSkinSelection: true,
        allowRerolling: false,
        hasSimultaneousBans: true,
        hasSimultaneousPicks: false,
      };
      this.skinCarousel = [];
    }

    // Ensure champion select chat room exists
    this.conversations = this.conversations.filter(
      (c) => c.type !== "championSelect"
    );
    const csWelcome: ChatMessage = {
      id: `msg-${++this.messageCounter}`,
      body: "ShadowBlade joined the lobby.",
      fromId: "system",
      fromName: "System",
      timestamp: new Date().toISOString(),
      type: "system",
    };
    const csConv: ChatConversation = {
      id: mucId,
      name: "Champion Select",
      type: "championSelect",
      unreadMessageCount: 0,
      lastMessage: csWelcome,
    };
    this.conversations.push(csConv);
    this.messagesByConversation.set(mucId, [csWelcome]);

    this.setPhase("ChampSelect");
    this.broadcastEvent(
      "/lol-champ-select/v1/session",
      "Create",
      this.champSelect
    );
    this.broadcastEvent(
      "/lol-champ-select/v1/pickable-champion-ids",
      "Update",
      ALL_CHAMPION_IDS
    );
    this.broadcastEvent(
      "/lol-champ-select/v1/bannable-champion-ids",
      "Update",
      ALL_CHAMPION_IDS
    );
    this.broadcastEvent(
      "/lol-champ-select/v1/skin-carousel-skins",
      "Update",
      this.skinCarousel
    );
    this.broadcastEvent(
      "/lol-chat/v1/conversations",
      "Update",
      this.conversations
    );

    return this.champSelect;
  }

  triggerIncomingSwapRequest(
    kind: "trade" | "pickOrder" | "position",
    fromCellId = 0
  ): ChampSelectSwap | null {
    if (!this.champSelect) return null;
    const list =
      kind === "trade"
        ? this.champSelect.trades
        : kind === "pickOrder"
          ? this.champSelect.pickOrderSwaps
          : this.champSelect.positionSwaps;

    let target = list.find((s) => s.cellId === fromCellId) ?? list[0];
    if (!target) {
      target = {
        id: Math.floor(Math.random() * 900) + 100,
        cellId: fromCellId,
        state: "RECEIVED",
      };
      list.push(target);
    } else {
      target.state = "RECEIVED";
    }

    this.broadcastEvent(
      "/lol-champ-select/v1/session",
      "Update",
      this.champSelect
    );
    return { ...target };
  }

  resetToNone(): void {
    const hadLobby = this.lobby !== null;
    const hadChampSelect = this.champSelect !== null;
    const hadReadyCheck = this.readyCheck !== null;

    this.lobby = null;
    this.searchState = null;
    this.readyCheck = null;
    this.champSelect = null;
    this.skinCarousel = [];
    this.conversations = this.conversations.filter(
      (c) => c.type !== "championSelect"
    );

    if (hadChampSelect) {
      this.broadcastEvent("/lol-champ-select/v1/session", "Delete", null);
    }
    if (hadReadyCheck) {
      this.broadcastEvent("/lol-matchmaking/v1/ready-check", "Delete", null);
    }
    if (hadLobby) {
      this.broadcastEvent("/lol-lobby/v2/lobby", "Delete", null);
    }
    this.setPhase("None");
  }

  // ---- Internal Helpers ----

  private setPhase(nextPhase: GameflowPhase): void {
    this.phase = nextPhase;
    this.broadcastEvent("/lol-gameflow/v1/gameflow-phase", "Update", nextPhase);
  }

  private getEquippedWardSkinId(): number {
    const loadout = this.accountLoadouts[0]?.loadout;
    const wardSlot = loadout?.WARD_SKIN_SLOT;
    return wardSlot ? wardSlot.itemId : 68;
  }

  private isAuthorized(req: IncomingMessage): boolean {
    const auth = req.headers.authorization;
    return typeof auth === "string" && auth === this.expectedAuthHeader;
  }

  private handleWampFrame(ws: WebSocket, raw: WebSocket.RawData): void {
    const text =
      typeof raw === "string"
        ? raw
        : Buffer.isBuffer(raw)
          ? raw.toString("utf8")
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString("utf8")
            : Buffer.from(raw).toString("utf8");

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }

    if (!Array.isArray(parsed) || parsed.length < 2) return;
    const [opcode, topic] = parsed;
    if (typeof topic !== "string") return;

    const subs = this.socketSubscriptions.get(ws);
    if (!subs) return;

    if (opcode === 5) {
      subs.add(topic);
    } else if (opcode === 6) {
      subs.delete(topic);
    }
  }

  broadcastEvent(
    uri: string,
    eventType: "Create" | "Update" | "Delete",
    data: unknown
  ): void {
    const payload: WampEventPayload = { uri, eventType, data };
    const frame = JSON.stringify([8, "OnJsonApiEvent", payload]);

    for (const [ws, topics] of this.socketSubscriptions.entries()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (topics.has("OnJsonApiEvent")) {
        try {
          ws.send(frame);
        } catch {
          // ignore send errors on closing sockets
        }
      }
    }
  }

  private createPracticeToolLobbyInternal(): LobbyState {
    return this.createCustomLobbyInternal({
      gameMode: "PRACTICETOOL",
      mapId: 11,
      teamSize: 5,
      lobbyName: "Practice Tool",
      queueId: PRACTICE_TOOL_QUEUE_ID,
    });
  }

  private createCustomLobbyInternal(opts: {
    gameMode?: string;
    mapId?: number;
    teamSize?: number;
    lobbyName?: string;
    queueId?: number;
    gameMutator?: string;
  }): LobbyState {
    const mode = (opts.gameMode || "CLASSIC").toUpperCase();
    const isPractice = mode === "PRACTICETOOL";
    const mapId = opts.mapId ?? (mode === "ARAM" ? 12 : 11);
    const teamSize = Math.min(5, Math.max(1, opts.teamSize ?? 5));
    const queueId =
      opts.queueId ??
      (isPractice ? PRACTICE_TOOL_QUEUE_ID : CUSTOM_GAME_QUEUE_ID);

    const localMember: LobbyMember = {
      summonerId: this.summoner.summonerId,
      puuid: this.summoner.puuid,
      summonerName: this.summoner.displayName,
      gameName: this.summoner.gameName,
      tagLine: this.summoner.tagLine,
      summonerIconId: this.summoner.profileIconId,
      summonerLevel: this.summoner.summonerLevel,
      isLeader: true,
      teamId: 100,
      ready: true,
      allowedInviteOthers: true,
      allowedKickOthers: true,
      allowedStartActivity: true,
      firstPositionPreference: "UNSELECTED",
      secondPositionPreference: "UNSELECTED",
    };

    const lobby: LobbyState = {
      partyId: `party-${crypto.randomUUID()}`,
      gameConfig: {
        queueId,
        mapId,
        gameMode: mode,
        showPositionSelector: false,
        isCustom: true,
        maxLobbySize: teamSize * 2,
        teamSize,
        customLobbyName:
          opts.lobbyName || (isPractice ? "Practice Tool" : "Custom Game"),
        gameMutator: opts.gameMutator ?? "",
        customTeam100: [localMember],
        customTeam200: [],
        customSpectators: [],
      },
      localMember,
      members: [localMember],
      invitations: [],
      canStartActivity: true,
    };

    this.lobby = lobby;
    this.searchState = null;
    this.readyCheck = null;
    this.champSelect = null;
    this.setPhase("Lobby");
    this.broadcastEvent("/lol-lobby/v2/lobby", "Create", lobby);
    return lobby;
  }

  private createLobbyInternal(
    queueId: number,
    extraMembers: LobbyMember[] = [],
    localIsLeader = true
  ): LobbyState {
    const queue = this.queues.find((q) => q.id === queueId) ?? this.queues[0];
    this.lastQueueId = queue.id;

    const localMember: LobbyMember = {
      summonerId: this.summoner.summonerId,
      puuid: this.summoner.puuid,
      summonerName: this.summoner.displayName,
      gameName: this.summoner.gameName,
      tagLine: this.summoner.tagLine,
      summonerIconId: this.summoner.profileIconId,
      summonerLevel: this.summoner.summonerLevel,
      isLeader: localIsLeader,
      ready: true,
      allowedInviteOthers: true,
      allowedKickOthers: localIsLeader,
      allowedStartActivity: localIsLeader,
      firstPositionPreference: "MIDDLE",
      secondPositionPreference: "TOP",
    };

    const members = localIsLeader
      ? [localMember, ...extraMembers]
      : [...extraMembers, localMember];

    const lobby: LobbyState = {
      partyId: `party-${crypto.randomUUID()}`,
      gameConfig: {
        queueId: queue.id,
        mapId: queue.mapId,
        gameMode: queue.gameMode,
        showPositionSelector: queue.showPositionSelector,
        isCustom: false,
        maxLobbySize: queue.numPlayersPerTeam,
      },
      localMember,
      members,
      invitations: [],
      canStartActivity: localIsLeader,
    };

    this.lobby = lobby;
    this.searchState = null;
    this.readyCheck = null;
    this.champSelect = null;
    this.setPhase("Lobby");
    this.broadcastEvent("/lol-lobby/v2/lobby", "Create", lobby);
    return lobby;
  }

  private findActionById(actionId: number): ChampSelectAction | null {
    if (!this.champSelect) return null;
    for (const group of this.champSelect.actions) {
      for (const action of group) {
        if (action.id === actionId) return action;
      }
    }
    return null;
  }

  private completeActionInternal(action: ChampSelectAction): void {
    if (!this.champSelect) return;
    action.completed = true;
    action.isInProgress = false;

    const localCell = this.champSelect.myTeam.find(
      (m) => m.cellId === action.actorCellId
    );

    if (action.type === "ban") {
      if (
        action.championId > 0 &&
        !this.champSelect.bans.myTeamBans.includes(action.championId)
      ) {
        this.champSelect.bans.myTeamBans.push(action.championId);
      }

      // Unlock local player's next uncompleted pick action automatically
      const pickAction = this.champSelect.actions
        .flat()
        .find(
          (a) =>
            a.actorCellId === action.actorCellId &&
            a.type === "pick" &&
            !a.completed
        );
      if (pickAction && !pickAction.completed) {
        pickAction.isInProgress = true;
      }
      this.champSelect.timer = {
        ...this.champSelect.timer,
        adjustedTimeLeftInPhase: 28_000,
        internalNowInEpochMs: Date.now(),
        phase: "BAN_PICK",
      };
    } else if (action.type === "pick") {
      if (localCell && action.championId > 0) {
        localCell.championId = action.championId;
        localCell.selectedSkinId = action.championId * 1000;
        this.skinCarousel = buildSkinsForChampion(action.championId);
      }

      // Fill remaining teammates & enemies with locked champions and advance to FINALIZATION
      const allyDefaults = [122, 64, action.championId || 103, 222, 412];
      const enemyDefaults = [266, 254, 134, 51, 89];

      this.champSelect.myTeam.forEach((member, idx) => {
        if (member.championId === 0) {
          member.championId = member.championPickIntent || allyDefaults[idx];
          member.selectedSkinId = member.championId * 1000;
        }
      });

      this.champSelect.theirTeam.forEach((member, idx) => {
        if (member.championId === 0) {
          member.championId = enemyDefaults[idx];
        }
      });

      this.champSelect.timer = {
        adjustedTimeLeftInPhase: 45_000,
        internalNowInEpochMs: Date.now(),
        isInfinite: false,
        phase: "FINALIZATION",
        totalTimeInPhase: 45_000,
      };
    }

    this.broadcastEvent(
      "/lol-champ-select/v1/session",
      "Update",
      this.champSelect
    );
    if (action.type === "pick") {
      this.broadcastEvent(
        "/lol-champ-select/v1/skin-carousel-skins",
        "Update",
        this.skinCarousel
      );
    }
  }

  private scheduleTimer(fn: () => void, delayMs: number): void {
    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      fn();
    }, delayMs);
    this.pendingTimers.add(timer);
  }

  // ---- HTTP Request Router ----

  private readJsonBody(req: IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer | string) => {
        chunks.push(
          typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk
        );
      });
      req.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        if (!text) {
          resolve(undefined);
          return;
        }
        try {
          resolve(JSON.parse(text));
        } catch (err) {
          reject(err);
        }
      });
      req.on("error", reject);
    });
  }

  private sendJson(
    res: ServerResponse,
    statusCode: number,
    data?: unknown
  ): void {
    if (statusCode === 204 || data === undefined) {
      res.writeHead(statusCode);
      res.end();
      return;
    }
    const body = JSON.stringify(data);
    res.writeHead(statusCode, {
      "Content-Type": "application/json",
      "Content-Length": String(Buffer.byteLength(body, "utf8")),
    });
    res.end(body);
  }

  private sendError(
    res: ServerResponse,
    statusCode: number,
    message: string
  ): void {
    this.sendJson(res, statusCode, {
      errorCode: "RPC_ERROR",
      httpStatus: statusCode,
      message,
    });
  }

  private async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    if (!this.isAuthorized(req)) {
      res.writeHead(401, {
        "Content-Type": "application/json",
        "WWW-Authenticate": 'Basic realm="LCU"',
      });
      res.end(
        JSON.stringify({
          errorCode: "RPC_ERROR",
          httpStatus: 401,
          message: "Unauthorized",
        })
      );
      return;
    }

    const method = (req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", "https://127.0.0.1");
    const pathname = url.pathname;

    let body: unknown = undefined;
    if (method !== "GET" && method !== "HEAD") {
      try {
        body = await this.readJsonBody(req);
      } catch {
        this.sendError(res, 400, "Invalid JSON payload");
        return;
      }
    }

    try {
      // ---- Profile & Ranked & Match History ----
      if (method === "GET" && pathname === "/lol-summoner/v1/current-summoner") {
        this.sendJson(res, 200, this.summoner);
        return;
      }

      if (method === "GET" && pathname === "/lol-ranked/v1/current-ranked-stats") {
        this.sendJson(res, 200, this.ranked);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-match-history/v1/products/lol/current-summoner/matches"
      ) {
        const beg = Math.max(
          0,
          Number.parseInt(url.searchParams.get("begIndex") ?? "0", 10) || 0
        );
        const end = Math.max(
          beg,
          Number.parseInt(url.searchParams.get("endIndex") ?? "19", 10) || 19
        );
        const sliced = this.matchHistory.slice(beg, end + 1);
        this.sendJson(res, 200, { games: { games: sliced } });
        return;
      }

      const matchDetailMatch = /^\/lol-match-history\/v1\/games\/(\d+)$/.exec(
        pathname
      );
      if (method === "GET" && matchDetailMatch) {
        const gameId = Number.parseInt(matchDetailMatch[1], 10);
        const game = this.matchHistory.find((g) => g.gameId === gameId);
        if (!game) {
          this.sendError(res, 404, `Match ${gameId} not found`);
          return;
        }
        this.sendJson(res, 200, game);
        return;
      }

      // ---- Gameflow & Queues ----
      if (method === "GET" && pathname === "/lol-gameflow/v1/gameflow-phase") {
        this.sendJson(res, 200, this.phase);
        return;
      }

      if (method === "GET" && pathname === "/lol-game-queues/v1/queues") {
        this.sendJson(res, 200, this.queues);
        return;
      }

      if (
        method === "GET" &&
        (pathname === "/lol-game-queues/v1/custom" ||
          pathname === "/lol-game-queues/v1/custom-non-default")
      ) {
        this.sendJson(res, 200, {
          subcategories: [
            {
              gameMode: "PRACTICETOOL",
              mapId: 11,
              numPlayersPerTeam: 5,
              spectatorPolicies: ["NotAllowed"],
              mutators: [{ id: 1 }],
            },
            {
              gameMode: "CLASSIC",
              mapId: 11,
              numPlayersPerTeam: 5,
              spectatorPolicies: ["AllAllowed", "NotAllowed"],
              mutators: [{ id: 1 }, { id: 2 }, { id: 6 }],
            },
            {
              gameMode: "ARAM",
              mapId: 12,
              numPlayersPerTeam: 5,
              spectatorPolicies: ["AllAllowed", "NotAllowed"],
              mutators: [{ id: 4 }],
            },
          ],
        });
        return;
      }

      // ---- Lobby ----
      if (method === "GET" && pathname === "/lol-lobby/v2/lobby") {
        if (!this.lobby) {
          this.sendError(res, 404, "Not in a lobby");
          return;
        }
        this.sendJson(res, 200, this.lobby);
        return;
      }

      if (method === "POST" && pathname === "/lol-lobby/v2/lobby") {
        const payload =
          (body as
            | {
                queueId?: number;
                isCustom?: boolean;
                customGameLobby?: {
                  lobbyName?: string;
                  configuration?: {
                    gameMode?: string;
                    mapId?: number;
                    teamSize?: number;
                    spectatorPolicy?: string;
                    mutators?: { id?: number };
                  };
                };
              }
            | undefined) ?? {};
        const customCfg = payload.customGameLobby?.configuration;
        const customMode = customCfg?.gameMode?.toUpperCase();

        if (
          this.strictPracticeToolSpectatorPolicy &&
          customMode === "PRACTICETOOL" &&
          customCfg?.spectatorPolicy === "AllAllowed"
        ) {
          this.sendError(res, 400, "INVALID_LOBBY");
          return;
        }

        if (
          payload.isCustom ||
          customMode === "PRACTICETOOL" ||
          payload.queueId === PRACTICE_TOOL_QUEUE_ID ||
          payload.queueId === 3140
        ) {
          const isPractice =
            customMode === "PRACTICETOOL" ||
            payload.queueId === PRACTICE_TOOL_QUEUE_ID ||
            payload.queueId === 3140;
          const created = isPractice
            ? this.createPracticeToolLobbyInternal()
            : this.createCustomLobbyInternal({
                gameMode: customMode || "CLASSIC",
                mapId: customCfg?.mapId,
                teamSize: customCfg?.teamSize,
                lobbyName: payload.customGameLobby?.lobbyName,
                queueId: CUSTOM_GAME_QUEUE_ID,
              });
          this.sendJson(res, 200, created);
          return;
        }
        const queueId =
          typeof payload.queueId === "number" ? payload.queueId : 420;
        const created = this.createLobbyInternal(queueId);
        this.sendJson(res, 200, created);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-lobby/v2/lobby/custom/available-bots"
      ) {
        const bots: AvailableBotChampion[] = DEFAULT_CHAMPIONS.slice(0, 20).map(
          (champ) => ({
            id: champ.id,
            name: champ.name,
            botDifficulties: ["INTRO", "EASY", "MEDIUM"],
          })
        );
        this.sendJson(res, 200, bots);
        return;
      }

      if (
        method === "POST" &&
        pathname === "/lol-lobby/v1/lobby/custom/switch-teams"
      ) {
        if (!this.lobby || !this.lobby.gameConfig.isCustom) {
          this.sendError(res, 404, "Not in a custom lobby");
          return;
        }
        const team100 = [...(this.lobby.gameConfig.customTeam100 ?? [])];
        const team200 = [...(this.lobby.gameConfig.customTeam200 ?? [])];
        const cap = this.lobby.gameConfig.teamSize ?? 5;
        const inTeam100Idx = team100.findIndex(
          (m) => m.summonerId === this.summoner.summonerId && !m.isBot
        );
        const inTeam200Idx = team200.findIndex(
          (m) => m.summonerId === this.summoner.summonerId && !m.isBot
        );

        if (inTeam100Idx >= 0 && team200.length < cap) {
          const [moved] = team100.splice(inTeam100Idx, 1);
          moved.teamId = 200;
          team200.push(moved);
          this.lobby.localMember.teamId = 200;
        } else if (inTeam200Idx >= 0 && team100.length < cap) {
          const [moved] = team200.splice(inTeam200Idx, 1);
          moved.teamId = 100;
          team100.push(moved);
          this.lobby.localMember.teamId = 100;
        }

        this.lobby.gameConfig.customTeam100 = team100;
        this.lobby.gameConfig.customTeam200 = team200;
        this.lobby.members = [...team100, ...team200];
        this.broadcastEvent("/lol-lobby/v2/lobby", "Update", this.lobby);
        this.sendJson(res, 204);
        return;
      }

      if (method === "POST" && pathname === "/lol-lobby/v1/lobby/custom/bots") {
        if (!this.lobby || !this.lobby.gameConfig.isCustom) {
          this.sendError(res, 404, "Not in a custom lobby");
          return;
        }
        const payload =
          (body as {
            championId?: number;
            botDifficulty?: string;
            teamId?: string | number;
          }) ?? {};
        const champId = Number(payload.championId) || 103;
        const teamNum: 100 | 200 =
          String(payload.teamId) === "200" ? 200 : 100;
        const difficulty = (payload.botDifficulty || "MEDIUM").toUpperCase();
        const cap = this.lobby.gameConfig.teamSize ?? 5;

        const team100 = [...(this.lobby.gameConfig.customTeam100 ?? [])];
        const team200 = [...(this.lobby.gameConfig.customTeam200 ?? [])];
        const targetTeam = teamNum === 200 ? team200 : team100;

        if (targetTeam.length >= cap) {
          this.sendError(res, 400, "Team is full");
          return;
        }

        const champ = CHAMPIONS_BY_ID.get(champId);
        const champKey = champ?.key ?? `Champ${champId}`;
        const champName = champ?.name ?? `Champion ${champId}`;
        const botId = `bot_${champKey}_${teamNum}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const botMember: LobbyMember = {
          summonerId: -Math.floor(Math.random() * 900_000 + 1000),
          puuid: `bot-puuid-${botId}`,
          summonerName: `${champName} Bot`,
          gameName: `${champName} Bot`,
          summonerIconId: 0,
          summonerLevel: 30,
          isLeader: false,
          isBot: true,
          teamId: teamNum,
          botChampionId: champId,
          botDifficulty: difficulty,
          botId,
          summonerInternalName: botId,
          ready: true,
          allowedInviteOthers: false,
          allowedKickOthers: false,
          allowedStartActivity: false,
          firstPositionPreference: "UNSELECTED",
          secondPositionPreference: "UNSELECTED",
        };

        targetTeam.push(botMember);
        this.lobby.gameConfig.customTeam100 = team100;
        this.lobby.gameConfig.customTeam200 = team200;
        this.lobby.members = [...team100, ...team200];
        this.broadcastEvent("/lol-lobby/v2/lobby", "Update", this.lobby);
        this.sendJson(res, 204);
        return;
      }

      const removeBotMatch =
        /^\/lol-lobby\/v1\/lobby\/custom\/bots\/([^/]+)$/.exec(pathname);
      if (method === "DELETE" && removeBotMatch) {
        if (!this.lobby || !this.lobby.gameConfig.isCustom) {
          this.sendError(res, 404, "Not in a custom lobby");
          return;
        }
        const targetBotId = decodeURIComponent(removeBotMatch[1]);
        const filterOut = (list: LobbyMember[]) =>
          list.filter(
            (m) =>
              !(
                m.isBot &&
                (m.botId === targetBotId ||
                  m.summonerInternalName === targetBotId ||
                  m.summonerName === targetBotId)
              )
          );
        const prev100 = this.lobby.gameConfig.customTeam100 ?? [];
        const prev200 = this.lobby.gameConfig.customTeam200 ?? [];
        const next100 = filterOut(prev100);
        const next200 = filterOut(prev200);
        if (
          next100.length === prev100.length &&
          next200.length === prev200.length
        ) {
          this.sendError(res, 404, `Bot ${targetBotId} not found`);
          return;
        }
        this.lobby.gameConfig.customTeam100 = next100;
        this.lobby.gameConfig.customTeam200 = next200;
        this.lobby.members = [...next100, ...next200];
        this.broadcastEvent("/lol-lobby/v2/lobby", "Update", this.lobby);
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "POST" &&
        pathname === "/lol-lobby/v1/lobby/custom/start-champ-select"
      ) {
        if (!this.lobby) {
          this.sendError(res, 404, "Not in a lobby");
          return;
        }
        const isAram =
          this.lobby.gameConfig.gameMode.toUpperCase() === "ARAM" ||
          this.lobby.gameConfig.mapId === 12;
        this.enterChampSelect({ aram: isAram });
        this.sendJson(res, 204);
        return;
      }

      if (method === "DELETE" && pathname === "/lol-lobby/v2/lobby") {
        this.lobby = null;
        this.searchState = null;
        this.readyCheck = null;
        this.broadcastEvent("/lol-lobby/v2/lobby", "Delete", null);
        this.setPhase("None");
        this.sendJson(res, 204);
        return;
      }

      if (method === "POST" && pathname === "/lol-lobby/v2/play-again") {
        const created = this.createLobbyInternal(this.lastQueueId);
        this.sendJson(res, 200, created);
        return;
      }

      if (
        method === "PUT" &&
        pathname ===
          "/lol-lobby/v2/lobby/members/localMember/position-preferences"
      ) {
        if (!this.lobby) {
          this.sendError(res, 404, "Not in a lobby");
          return;
        }
        const payload = body as {
          firstPreference?: PositionPreference;
          secondPreference?: PositionPreference;
        };
        if (payload.firstPreference) {
          this.lobby.localMember.firstPositionPreference =
            payload.firstPreference;
        }
        if (payload.secondPreference) {
          this.lobby.localMember.secondPositionPreference =
            payload.secondPreference;
        }
        const localInMembers = this.lobby.members.find(
          (m) => m.summonerId === this.summoner.summonerId
        );
        if (localInMembers) {
          localInMembers.firstPositionPreference =
            this.lobby.localMember.firstPositionPreference;
          localInMembers.secondPositionPreference =
            this.lobby.localMember.secondPositionPreference;
        }
        this.broadcastEvent("/lol-lobby/v2/lobby", "Update", this.lobby);
        this.sendJson(res, 204);
        return;
      }

      if (method === "POST" && pathname === "/lol-lobby/v2/lobby/invitations") {
        if (!this.lobby) {
          this.sendError(res, 404, "Not in a lobby");
          return;
        }
        const items = Array.isArray(body) ? body : [body];
        for (const item of items) {
          if (!item || typeof item !== "object") continue;
          const toSummonerId = (item as { toSummonerId?: number }).toSummonerId;
          if (typeof toSummonerId !== "number") continue;
          const friend = this.friends.find(
            (f) => f.summonerId === toSummonerId
          );
          this.lobby.invitations.push({
            invitationId: `party-inv-${Date.now()}-${toSummonerId}`,
            toSummonerId,
            toSummonerName: friend?.gameName ?? `Player${toSummonerId}`,
            state: "Pending",
          });
        }
        this.broadcastEvent("/lol-lobby/v2/lobby", "Update", this.lobby);
        this.sendJson(res, 200, this.lobby.invitations);
        return;
      }

      const memberActionMatch =
        /^\/lol-lobby\/v2\/lobby\/members\/(\d+)\/(kick|promote|grant-invite|revoke-invite)$/.exec(
          pathname
        );
      if (method === "POST" && memberActionMatch) {
        if (!this.lobby) {
          this.sendError(res, 404, "Not in a lobby");
          return;
        }
        const targetId = Number.parseInt(memberActionMatch[1], 10);
        const action = memberActionMatch[2];
        const target = this.lobby.members.find(
          (m) => m.summonerId === targetId
        );
        if (!target) {
          this.sendError(res, 404, `Lobby member ${targetId} not found`);
          return;
        }

        if (action === "kick") {
          this.lobby.members = this.lobby.members.filter(
            (m) => m.summonerId !== targetId
          );
        } else if (action === "promote") {
          for (const member of this.lobby.members) {
            member.isLeader = member.summonerId === targetId;
            member.allowedKickOthers = member.isLeader;
            member.allowedStartActivity = member.isLeader;
          }
          this.lobby.localMember.isLeader =
            this.summoner.summonerId === targetId;
          this.lobby.localMember.allowedKickOthers =
            this.lobby.localMember.isLeader;
          this.lobby.localMember.allowedStartActivity =
            this.lobby.localMember.isLeader;
          this.lobby.canStartActivity = this.lobby.localMember.isLeader;
        } else if (action === "grant-invite") {
          target.allowedInviteOthers = true;
        } else if (action === "revoke-invite") {
          target.allowedInviteOthers = false;
        }

        this.broadcastEvent("/lol-lobby/v2/lobby", "Update", this.lobby);
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-lobby/v2/received-invitations"
      ) {
        this.sendJson(res, 200, this.receivedInvitations);
        return;
      }

      const recvInvMatch =
        /^\/lol-lobby\/v2\/received-invitations\/([^/]+)\/(accept|decline)$/.exec(
          pathname
        );
      if (method === "POST" && recvInvMatch) {
        const invId = decodeURIComponent(recvInvMatch[1]);
        const decision = recvInvMatch[2];
        const inv = this.receivedInvitations.find(
          (i) => i.invitationId === invId
        );
        if (!inv) {
          this.sendError(res, 404, `Invitation ${invId} not found`);
          return;
        }

        this.receivedInvitations = this.receivedInvitations.filter(
          (i) => i.invitationId !== invId
        );
        this.broadcastEvent(
          "/lol-lobby/v2/received-invitations",
          "Update",
          this.receivedInvitations
        );

        if (decision === "accept") {
          const leaderMember: LobbyMember = {
            summonerId: inv.fromSummonerId,
            puuid: `mock-puuid-inviter-${inv.fromSummonerId}`,
            summonerName: inv.fromSummonerName,
            gameName: inv.fromGameName ?? inv.fromSummonerName,
            tagLine: inv.fromTagLine ?? "NA1",
            summonerIconId: 4570,
            summonerLevel: 310,
            isLeader: true,
            ready: true,
            allowedInviteOthers: true,
            allowedKickOthers: true,
            allowedStartActivity: true,
            firstPositionPreference: "JUNGLE",
            secondPositionPreference: "TOP",
          };
          this.createLobbyInternal(inv.gameConfig.queueId, [leaderMember], false);
        }

        this.sendJson(res, 204);
        return;
      }

      // ---- Matchmaking Search ----
      if (
        method === "POST" &&
        pathname === "/lol-lobby/v2/lobby/matchmaking/search"
      ) {
        if (!this.lobby) {
          this.sendError(res, 404, "Not in a lobby");
          return;
        }
        this.searchState = {
          searchState: "Searching",
          timeInQueue: 0,
          estimatedQueueTime: 55,
          isCurrentlyInQueue: true,
        };
        this.setPhase("Matchmaking");
        this.broadcastEvent(
          "/lol-lobby/v2/lobby/matchmaking/search-state",
          "Update",
          this.searchState
        );
        if (this.autoProgressTimers) {
          this.scheduleTimer(() => {
            if (
              this.phase === "Matchmaking" &&
              this.searchState?.isCurrentlyInQueue &&
              !this.readyCheck
            ) {
              this.triggerReadyCheck();
            }
          }, this.matchmakingPopDelayMs);
        }
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "DELETE" &&
        pathname === "/lol-lobby/v2/lobby/matchmaking/search"
      ) {
        this.searchState = {
          searchState: "Canceled",
          timeInQueue: 0,
          estimatedQueueTime: 0,
          isCurrentlyInQueue: false,
        };
        this.readyCheck = null;
        this.broadcastEvent(
          "/lol-lobby/v2/lobby/matchmaking/search-state",
          "Update",
          this.searchState
        );
        this.setPhase(this.lobby ? "Lobby" : "None");
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-lobby/v2/lobby/matchmaking/search-state"
      ) {
        if (!this.searchState) {
          this.sendError(res, 404, "Not currently searching");
          return;
        }
        this.sendJson(res, 200, this.searchState);
        return;
      }

      // ---- Ready Check ----
      if (method === "GET" && pathname === "/lol-matchmaking/v1/ready-check") {
        if (!this.readyCheck) {
          this.sendError(res, 404, "No active ready check");
          return;
        }
        this.sendJson(res, 200, this.readyCheck);
        return;
      }

      if (
        method === "POST" &&
        pathname === "/lol-matchmaking/v1/ready-check/accept"
      ) {
        if (!this.readyCheck) {
          this.sendError(res, 404, "No active ready check");
          return;
        }
        this.readyCheck = {
          ...this.readyCheck,
          playerResponse: "Accepted",
          state: "EveryoneReady",
        };
        this.broadcastEvent(
          "/lol-matchmaking/v1/ready-check",
          "Update",
          this.readyCheck
        );
        const isAram = this.lobby?.gameConfig.queueId === 450;
        this.enterChampSelect({ aram: isAram });
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "POST" &&
        pathname === "/lol-matchmaking/v1/ready-check/decline"
      ) {
        if (!this.readyCheck) {
          this.sendError(res, 404, "No active ready check");
          return;
        }
        const declined: ReadyCheckState = {
          ...this.readyCheck,
          playerResponse: "Declined",
          state: "PartyNotReady",
          declinerIds: [this.summoner.summonerId],
        };
        this.readyCheck = null;
        this.searchState = {
          searchState: "Canceled",
          timeInQueue: 0,
          estimatedQueueTime: 0,
          isCurrentlyInQueue: false,
        };
        this.broadcastEvent(
          "/lol-matchmaking/v1/ready-check",
          "Update",
          declined
        );
        this.broadcastEvent("/lol-matchmaking/v1/ready-check", "Delete", null);
        this.broadcastEvent(
          "/lol-lobby/v2/lobby/matchmaking/search-state",
          "Update",
          this.searchState
        );
        this.setPhase(this.lobby ? "Lobby" : "None");
        this.sendJson(res, 204);
        return;
      }

      // ---- Social & Chat ----
      if (method === "PUT" && pathname === "/lol-chat/v1/me") {
        const payload = (body as {
          availability?: string;
          statusMessage?: string;
        }) ?? {};
        if (typeof payload.availability === "string") {
          this.chatAvailability = payload.availability;
        }
        if (typeof payload.statusMessage === "string") {
          this.chatStatusMessage = payload.statusMessage;
        }
        const me = {
          availability: this.chatAvailability,
          statusMessage: this.chatStatusMessage,
          gameName: this.summoner.gameName,
          gameTag: this.summoner.tagLine,
          icon: this.summoner.profileIconId,
        };
        this.broadcastEvent("/lol-chat/v1/me", "Update", me);
        this.sendJson(res, 200, me);
        return;
      }

      if (method === "GET" && pathname === "/lol-chat/v1/friends") {
        this.sendJson(res, 200, this.friends);
        return;
      }

      const deleteFriendMatch = /^\/lol-chat\/v1\/friends\/([^/]+)$/.exec(
        pathname
      );
      if (method === "DELETE" && deleteFriendMatch) {
        const friendId = decodeURIComponent(deleteFriendMatch[1]);
        this.friends = this.friends.filter((f) => f.id !== friendId);
        this.broadcastEvent("/lol-chat/v1/friends", "Update", this.friends);
        this.sendJson(res, 204);
        return;
      }

      if (method === "GET" && pathname === "/lol-chat/v1/friend-requests") {
        this.sendJson(res, 200, this.friendRequests);
        return;
      }

      if (method === "POST" && pathname === "/lol-chat/v1/friend-requests") {
        const payload = (body as { gameName?: string; tagLine?: string }) ?? {};
        const gameName = payload.gameName?.trim() || "NewSummoner";
        const tagLine = payload.tagLine?.trim() || "NA1";
        const reqItem: FriendRequest = {
          id: `req-out-${Date.now()}`,
          puuid: `mock-puuid-req-${Date.now()}`,
          gameName,
          gameTag: tagLine,
          name: gameName,
          icon: 4560,
          direction: "out",
        };
        this.friendRequests.push(reqItem);
        this.broadcastEvent(
          "/lol-chat/v1/friend-requests",
          "Update",
          this.friendRequests
        );
        this.sendJson(res, 201, reqItem);
        return;
      }

      const friendReqIdMatch =
        /^\/lol-chat\/v1\/friend-requests\/([^/]+)$/.exec(pathname);
      if (friendReqIdMatch && (method === "PUT" || method === "DELETE")) {
        const reqId = decodeURIComponent(friendReqIdMatch[1]);
        const existing = this.friendRequests.find((r) => r.id === reqId);
        if (!existing) {
          this.sendError(res, 404, `Friend request ${reqId} not found`);
          return;
        }
        this.friendRequests = this.friendRequests.filter((r) => r.id !== reqId);
        if (method === "PUT") {
          const newFriend: Friend = {
            id: `friend-${existing.gameName.toLowerCase()}@na1.pvp.net`,
            puuid: existing.puuid,
            summonerId: existing.summonerId ?? 4100 + this.friends.length,
            gameName: existing.gameName,
            gameTag: existing.gameTag,
            name: existing.name,
            icon: existing.icon,
            availability: "chat",
            statusMessage: "Just added!",
            groupId: 1,
            groupName: "General",
            lol: { gameStatus: "outOfGame", level: "180" },
          };
          this.friends.push(newFriend);
          this.broadcastEvent("/lol-chat/v1/friends", "Update", this.friends);
        }
        this.broadcastEvent(
          "/lol-chat/v1/friend-requests",
          "Update",
          this.friendRequests
        );
        this.sendJson(res, 204);
        return;
      }

      if (method === "GET" && pathname === "/lol-chat/v1/blocked-players") {
        this.sendJson(res, 200, this.blockedPlayers);
        return;
      }

      if (method === "POST" && pathname === "/lol-chat/v1/blocked-players") {
        const payload = (body as {
          summonerId?: number;
          puuid?: string;
          id?: string;
        }) ?? {};
        const matchedFriend = this.friends.find(
          (f) =>
            (payload.id && f.id === payload.id) ||
            (payload.puuid && f.puuid === payload.puuid) ||
            (payload.summonerId !== undefined &&
              f.summonerId === payload.summonerId)
        );
        const blocked: BlockedPlayer = matchedFriend
          ? {
              id: matchedFriend.id,
              puuid: matchedFriend.puuid,
              summonerId: matchedFriend.summonerId,
              gameName: matchedFriend.gameName,
              gameTag: matchedFriend.gameTag,
              name: matchedFriend.name,
              icon: matchedFriend.icon,
            }
          : {
              id: payload.id ?? `blocked-${Date.now()}`,
              puuid: payload.puuid ?? `mock-puuid-blocked-${Date.now()}`,
              summonerId: payload.summonerId,
              gameName: "BlockedPlayer",
              gameTag: "NA1",
              name: "BlockedPlayer",
            };

        if (matchedFriend) {
          this.friends = this.friends.filter((f) => f.id !== matchedFriend.id);
          this.broadcastEvent("/lol-chat/v1/friends", "Update", this.friends);
        }
        if (!this.blockedPlayers.some((b) => b.id === blocked.id)) {
          this.blockedPlayers.push(blocked);
        }
        this.broadcastEvent(
          "/lol-chat/v1/blocked-players",
          "Update",
          this.blockedPlayers
        );
        this.sendJson(res, 201, blocked);
        return;
      }

      const unblockMatch = /^\/lol-chat\/v1\/blocked-players\/([^/]+)$/.exec(
        pathname
      );
      if (method === "DELETE" && unblockMatch) {
        const blockedId = decodeURIComponent(unblockMatch[1]);
        this.blockedPlayers = this.blockedPlayers.filter(
          (b) => b.id !== blockedId
        );
        this.broadcastEvent(
          "/lol-chat/v1/blocked-players",
          "Update",
          this.blockedPlayers
        );
        this.sendJson(res, 204);
        return;
      }

      if (method === "GET" && pathname === "/lol-chat/v1/conversations") {
        this.sendJson(res, 200, this.conversations);
        return;
      }

      if (method === "POST" && pathname === "/lol-chat/v1/conversations") {
        const payload = (body as { id?: string; type?: string }) ?? {};
        const convId = payload.id?.trim() || `conv-${Date.now()}`;
        const existing = this.conversations.find((c) => c.id === convId);
        if (existing) {
          this.sendJson(res, 200, existing);
          return;
        }
        const friend = this.friends.find((f) => f.id === convId);
        const created: ChatConversation = {
          id: convId,
          name: friend?.gameName ?? convId,
          type: payload.type ?? "chat",
          unreadMessageCount: 0,
        };
        this.conversations.push(created);
        if (!this.messagesByConversation.has(convId)) {
          this.messagesByConversation.set(convId, []);
        }
        this.broadcastEvent(
          "/lol-chat/v1/conversations",
          "Update",
          this.conversations
        );
        this.sendJson(res, 201, created);
        return;
      }

      const convMessagesMatch =
        /^\/lol-chat\/v1\/conversations\/([^/]+)\/messages$/.exec(pathname);
      if (convMessagesMatch) {
        const convId = decodeURIComponent(convMessagesMatch[1]);
        if (method === "GET") {
          const list = this.messagesByConversation.get(convId) ?? [];
          this.sendJson(res, 200, list);
          return;
        }
        if (method === "POST") {
          const payload = (body as { body?: string; type?: string }) ?? {};
          const text = payload.body ?? "";
          const msg: ChatMessage = {
            id: `msg-${++this.messageCounter}`,
            body: text,
            fromId: this.summoner.puuid,
            fromSummonerId: this.summoner.summonerId,
            fromName: this.summoner.gameName,
            timestamp: new Date().toISOString(),
            type: payload.type ?? "chat",
          };

          let conv = this.conversations.find((c) => c.id === convId);
          if (!conv) {
            const friend = this.friends.find((f) => f.id === convId);
            conv = {
              id: convId,
              name: friend?.gameName ?? convId,
              type: payload.type === "groupchat" ? "championSelect" : "chat",
              unreadMessageCount: 0,
            };
            this.conversations.push(conv);
          }
          conv.lastMessage = msg;

          const history = this.messagesByConversation.get(convId) ?? [];
          history.push(msg);
          this.messagesByConversation.set(convId, history);

          this.broadcastEvent(
            `/lol-chat/v1/conversations/${convId}/messages`,
            "Create",
            msg
          );

          // Optional realistic DM auto-reply when chatting with an online friend
          const friend = this.friends.find((f) => f.id === convId);
          if (
            this.autoReplyDm &&
            friend &&
            friend.availability === "chat" &&
            conv.type === "chat"
          ) {
            const replyText =
              DM_REPLIES[this.replyIndex++ % DM_REPLIES.length];
            this.scheduleTimer(() => {
              const reply: ChatMessage = {
                id: `msg-${++this.messageCounter}`,
                body: replyText,
                fromId: friend.id,
                fromSummonerId: friend.summonerId,
                fromName: friend.gameName,
                timestamp: new Date().toISOString(),
                type: "chat",
              };
              const list = this.messagesByConversation.get(convId) ?? [];
              list.push(reply);
              this.messagesByConversation.set(convId, list);
              if (conv) {
                conv.lastMessage = reply;
              }
              this.broadcastEvent(
                `/lol-chat/v1/conversations/${convId}/messages`,
                "Create",
                reply
              );
            }, this.autoReplyDelayMs);
          }

          this.sendJson(res, 201, msg);
          return;
        }
      }

      // ---- Champ Select ----
      if (method === "GET" && pathname === "/lol-champ-select/v1/session") {
        if (!this.champSelect) {
          this.sendError(res, 404, "Not in champion select");
          return;
        }
        this.sendJson(res, 200, this.champSelect);
        return;
      }

      if (method === "DELETE" && pathname === "/lol-champ-select/v1/session") {
        this.resetToNone();
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-champ-select/v1/pickable-champion-ids"
      ) {
        this.sendJson(res, 200, ALL_CHAMPION_IDS);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-champ-select/v1/bannable-champion-ids"
      ) {
        this.sendJson(res, 200, ALL_CHAMPION_IDS);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-champ-select/v1/skin-carousel-skins"
      ) {
        if (!this.champSelect) {
          this.sendError(res, 404, "Not in champion select");
          return;
        }
        this.sendJson(res, 200, this.skinCarousel);
        return;
      }

      const patchActionMatch =
        /^\/lol-champ-select\/v1\/session\/actions\/(\d+)$/.exec(pathname);
      if (method === "PATCH" && patchActionMatch) {
        if (!this.champSelect) {
          this.sendError(res, 404, "Not in champion select");
          return;
        }
        const actionId = Number.parseInt(patchActionMatch[1], 10);
        const action = this.findActionById(actionId);
        if (!action) {
          this.sendError(res, 404, `Action ${actionId} not found`);
          return;
        }
        const payload = (body as {
          championId?: number;
          completed?: boolean;
          actorCellId?: number;
          type?: string;
          id?: number;
        }) ?? {};
        if (
          this.requireFullActionStructOnPatch &&
          payload.completed === true &&
          (payload.actorCellId === undefined ||
            typeof payload.type !== "string" ||
            payload.id === undefined)
        ) {
          this.sendError(
            res,
            400,
            "Full LolChampSelectChampSelectAction struct required"
          );
          return;
        }
        if (typeof payload.championId === "number") {
          action.championId = payload.championId;
          if (action.type === "pick") {
            const member = this.champSelect.myTeam.find(
              (m) => m.cellId === action.actorCellId
            );
            if (member) {
              member.championPickIntent = payload.championId;
              // Real LCU immediately sets member.championId on hover during an active pick turn
              // while action.completed is still false.
              if (action.isInProgress && !action.completed) {
                member.championId = payload.championId;
              }
            }
          }
        }
        if (payload.completed === true) {
          if (!this.ignoreCompleteMutations) {
            this.completeActionInternal(action);
          }
        } else {
          this.broadcastEvent(
            "/lol-champ-select/v1/session",
            "Update",
            this.champSelect
          );
        }
        this.sendJson(res, 204);
        return;
      }

      const completeActionMatch =
        /^\/lol-champ-select\/v1\/session\/actions\/(\d+)\/complete$/.exec(
          pathname
        );
      if (method === "POST" && completeActionMatch) {
        if (!this.champSelect) {
          this.sendError(res, 404, "Not in champion select");
          return;
        }
        if (this.failCompletePostEndpoint) {
          this.sendError(res, 500, "Complete endpoint disabled in strict mock");
          return;
        }
        if (
          this.rejectNonEmptyCompletePost &&
          (body !== undefined || req.headers["content-type"] !== undefined)
        ) {
          this.sendError(
            res,
            400,
            "POST /complete expects an empty body with no Content-Type"
          );
          return;
        }
        const actionId = Number.parseInt(completeActionMatch[1], 10);
        const action = this.findActionById(actionId);
        if (!action) {
          this.sendError(res, 404, `Action ${actionId} not found`);
          return;
        }
        if (action.championId <= 0) {
          this.sendError(res, 400, "No champion hovered for action");
          return;
        }
        if (!this.ignoreCompleteMutations) {
          this.completeActionInternal(action);
        }
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "PATCH" &&
        pathname === "/lol-champ-select/v1/session/my-selection"
      ) {
        if (!this.champSelect) {
          this.sendError(res, 404, "Not in champion select");
          return;
        }
        const localMember = this.champSelect.myTeam.find(
          (m) => m.cellId === this.champSelect!.localPlayerCellId
        );
        if (!localMember) {
          this.sendError(res, 404, "Local player cell not found");
          return;
        }
        const patch = (body as {
          spell1Id?: number;
          spell2Id?: number;
          selectedSkinId?: number;
          wardSkinId?: number;
        }) ?? {};
        if (typeof patch.spell1Id === "number") {
          localMember.spell1Id = patch.spell1Id;
        }
        if (typeof patch.spell2Id === "number") {
          localMember.spell2Id = patch.spell2Id;
        }
        if (typeof patch.selectedSkinId === "number") {
          localMember.selectedSkinId = patch.selectedSkinId;
        }
        if (typeof patch.wardSkinId === "number") {
          localMember.wardSkinId = patch.wardSkinId;
          if (this.accountLoadouts[0]) {
            this.accountLoadouts[0].loadout.WARD_SKIN_SLOT = {
              itemId: patch.wardSkinId,
              inventoryType: "WARD_SKIN",
            };
          }
        }
        this.broadcastEvent(
          "/lol-champ-select/v1/session",
          "Update",
          this.champSelect
        );
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "POST" &&
        pathname === "/lol-champ-select/v1/session/my-selection/reroll"
      ) {
        if (!this.champSelect || !this.champSelect.benchEnabled) {
          this.sendError(res, 400, "Reroll not available in this session");
          return;
        }
        if (this.champSelect.rerollsRemaining <= 0) {
          this.sendError(res, 400, "No rerolls remaining");
          return;
        }
        const localMember = this.champSelect.myTeam.find(
          (m) => m.cellId === this.champSelect!.localPlayerCellId
        );
        if (!localMember) {
          this.sendError(res, 404, "Local player cell not found");
          return;
        }

        const usedIds = new Set<number>([
          ...this.champSelect.myTeam.map((m) => m.championId),
          ...this.champSelect.theirTeam.map((m) => m.championId),
          ...this.champSelect.benchChampions.map((b) => b.championId),
        ]);
        const nextChamp =
          ALL_CHAMPION_IDS.find((id) => !usedIds.has(id)) ?? 51;

        this.champSelect.benchChampions.push({
          championId: localMember.championId,
          isPriority: false,
        });
        localMember.championId = nextChamp;
        localMember.selectedSkinId = nextChamp * 1000;
        this.champSelect.rerollsRemaining -= 1;
        this.skinCarousel = buildSkinsForChampion(nextChamp);

        this.broadcastEvent(
          "/lol-champ-select/v1/session",
          "Update",
          this.champSelect
        );
        this.broadcastEvent(
          "/lol-champ-select/v1/skin-carousel-skins",
          "Update",
          this.skinCarousel
        );
        this.sendJson(res, 204);
        return;
      }

      const benchSwapMatch =
        /^\/lol-champ-select\/v1\/session\/bench\/swap\/(\d+)$/.exec(pathname);
      if (method === "POST" && benchSwapMatch) {
        if (!this.champSelect || !this.champSelect.benchEnabled) {
          this.sendError(res, 400, "Bench swap not available in this session");
          return;
        }
        const targetChampId = Number.parseInt(benchSwapMatch[1], 10);
        const benchIndex = this.champSelect.benchChampions.findIndex(
          (b) => b.championId === targetChampId
        );
        if (benchIndex === -1) {
          this.sendError(res, 404, `Champion ${targetChampId} not on bench`);
          return;
        }
        const localMember = this.champSelect.myTeam.find(
          (m) => m.cellId === this.champSelect!.localPlayerCellId
        );
        if (!localMember) {
          this.sendError(res, 404, "Local player cell not found");
          return;
        }

        const previousChampId = localMember.championId;
        this.champSelect.benchChampions[benchIndex] = {
          championId: previousChampId,
          isPriority: false,
        };
        localMember.championId = targetChampId;
        localMember.selectedSkinId = targetChampId * 1000;
        this.skinCarousel = buildSkinsForChampion(targetChampId);

        this.broadcastEvent(
          "/lol-champ-select/v1/session",
          "Update",
          this.champSelect
        );
        this.broadcastEvent(
          "/lol-champ-select/v1/skin-carousel-skins",
          "Update",
          this.skinCarousel
        );
        this.sendJson(res, 204);
        return;
      }

      const swapMatch =
        /^\/lol-champ-select\/v1\/session\/(trades|pick-order-swaps|position-swaps)\/(\d+)\/(request|accept|decline|cancel)$/.exec(
          pathname
        );
      if (method === "POST" && swapMatch) {
        if (!this.champSelect) {
          this.sendError(res, 404, "Not in champion select");
          return;
        }
        const segment = swapMatch[1];
        const swapId = Number.parseInt(swapMatch[2], 10);
        const swapAction = swapMatch[3];

        const list =
          segment === "trades"
            ? this.champSelect.trades
            : segment === "pick-order-swaps"
              ? this.champSelect.pickOrderSwaps
              : this.champSelect.positionSwaps;

        const swap = list.find((s) => s.id === swapId);
        if (!swap) {
          this.sendError(res, 404, `Swap ${swapId} not found`);
          return;
        }

        const localMember = this.champSelect.myTeam.find(
          (m) => m.cellId === this.champSelect!.localPlayerCellId
        );
        const peerMember = this.champSelect.myTeam.find(
          (m) => m.cellId === swap.cellId
        );

        if (swapAction === "request") {
          swap.state = "SENT";
        } else if (swapAction === "accept") {
          swap.state = "AVAILABLE";
          if (localMember && peerMember) {
            if (segment === "position-swaps") {
              const tmp = localMember.assignedPosition;
              localMember.assignedPosition = peerMember.assignedPosition;
              peerMember.assignedPosition = tmp;
            } else if (segment === "trades") {
              const tmp = localMember.championId;
              localMember.championId = peerMember.championId;
              peerMember.championId = tmp;
              if (localMember.championId > 0) {
                localMember.selectedSkinId = localMember.championId * 1000;
                this.skinCarousel = buildSkinsForChampion(
                  localMember.championId
                );
              }
            }
          }
        } else {
          swap.state = "AVAILABLE";
        }

        this.broadcastEvent(
          "/lol-champ-select/v1/session",
          "Update",
          this.champSelect
        );
        if (swapAction === "accept" && segment === "trades") {
          this.broadcastEvent(
            "/lol-champ-select/v1/skin-carousel-skins",
            "Update",
            this.skinCarousel
          );
        }
        this.sendJson(res, 204);
        return;
      }

      if (
        method === "POST" &&
        pathname === "/lol-player-report-sender/v1/champ-select-reports"
      ) {
        const payload = (body as ChampSelectReportPayload | undefined) ?? {
          categories: [],
        };
        const record: ChampSelectReportRecord = {
          ...payload,
          categories: Array.isArray(payload.categories)
            ? [...payload.categories]
            : [],
          reportedAt: new Date().toISOString(),
        };
        this.reportedPlayers.push(record);
        this.sendJson(res, 200, { ok: true, report: record });
        return;
      }

      // ---- Runes ----
      if (method === "GET" && pathname === "/lol-perks/v1/pages") {
        this.sendJson(res, 200, this.runePages);
        return;
      }

      if (method === "POST" && pathname === "/lol-perks/v1/pages") {
        const payload = (body as Partial<RunePage>) ?? {};
        const setCurrent = payload.current !== false;
        if (setCurrent) {
          for (const p of this.runePages) p.current = false;
        }
        const created: RunePage = {
          id: ++this.nextRunePageId,
          name: payload.name || "Custom Rune Page",
          primaryStyleId: payload.primaryStyleId ?? 8100,
          subStyleId: payload.subStyleId ?? 8200,
          selectedPerkIds: Array.isArray(payload.selectedPerkIds)
            ? [...payload.selectedPerkIds]
            : [8112, 8139, 8140, 8106, 8226, 8210, 5008, 5008, 5001],
          current: setCurrent,
          isActive: true,
          isDeletable: true,
          isEditable: true,
          isValid: true,
          order: this.runePages.length,
        };
        this.runePages.push(created);
        this.broadcastEvent("/lol-perks/v1/pages", "Update", this.runePages);
        if (setCurrent) {
          this.broadcastEvent("/lol-perks/v1/currentpage", "Update", created);
        }
        this.sendJson(res, 200, created);
        return;
      }

      const runePageIdMatch = /^\/lol-perks\/v1\/pages\/(\d+)$/.exec(pathname);
      if (runePageIdMatch) {
        const pageId = Number.parseInt(runePageIdMatch[1], 10);
        const idx = this.runePages.findIndex((p) => p.id === pageId);
        if (idx === -1) {
          this.sendError(res, 404, `Rune page ${pageId} not found`);
          return;
        }

        if (method === "PUT") {
          const payload = (body as Partial<RunePage>) ?? {};
          const makeCurrent = payload.current === true;
          if (makeCurrent) {
            for (const p of this.runePages) p.current = false;
          }
          const updated: RunePage = {
            ...this.runePages[idx],
            ...payload,
            id: pageId,
            selectedPerkIds: Array.isArray(payload.selectedPerkIds)
              ? [...payload.selectedPerkIds]
              : this.runePages[idx].selectedPerkIds,
            current: makeCurrent ? true : this.runePages[idx].current,
          };
          this.runePages[idx] = updated;
          this.broadcastEvent("/lol-perks/v1/pages", "Update", this.runePages);
          if (updated.current) {
            this.broadcastEvent("/lol-perks/v1/currentpage", "Update", updated);
          }
          this.sendJson(res, 200, updated);
          return;
        }

        if (method === "DELETE") {
          const wasCurrent = this.runePages[idx].current;
          this.runePages.splice(idx, 1);
          if (wasCurrent && this.runePages.length > 0) {
            this.runePages[0].current = true;
            this.broadcastEvent(
              "/lol-perks/v1/currentpage",
              "Update",
              this.runePages[0]
            );
          }
          this.broadcastEvent("/lol-perks/v1/pages", "Update", this.runePages);
          this.sendJson(res, 204);
          return;
        }
      }

      if (method === "GET" && pathname === "/lol-perks/v1/currentpage") {
        const current =
          this.runePages.find((p) => p.current) ?? this.runePages[0];
        if (!current) {
          this.sendError(res, 404, "No rune pages available");
          return;
        }
        this.sendJson(res, 200, current);
        return;
      }

      if (method === "PUT" && pathname === "/lol-perks/v1/currentpage") {
        const pageId =
          typeof body === "number"
            ? body
            : body && typeof body === "object" && "id" in body
              ? Number((body as { id: unknown }).id)
              : NaN;
        const target = this.runePages.find((p) => p.id === pageId);
        if (!target) {
          this.sendError(res, 404, `Rune page ${pageId} not found`);
          return;
        }
        for (const p of this.runePages) {
          p.current = p.id === target.id;
        }
        this.broadcastEvent("/lol-perks/v1/currentpage", "Update", target);
        this.broadcastEvent("/lol-perks/v1/pages", "Update", this.runePages);
        this.sendJson(res, 200, target);
        return;
      }

      const recPosMatch =
        /^\/lol-perks\/v1\/recommended-pages-position\/champion\/(\d+)$/.exec(
          pathname
        );
      if (method === "GET" && recPosMatch) {
        this.sendJson(res, 200, ["MIDDLE", "TOP"]);
        return;
      }

      const recRunesMatch =
        /^\/lol-perks\/v1\/recommended-pages\/champion\/(\d+)\/position\/([^/]+)\/map\/(\d+)$/.exec(
          pathname
        );
      if (method === "GET" && recRunesMatch) {
        const champId = Number.parseInt(recRunesMatch[1], 10);
        const position = decodeURIComponent(recRunesMatch[2]);
        const recommended = buildRecommendedRunes(champId, position);
        // Emit authentic real-LCU LolPerksPerkUIRecommendedPage object shape
        const lcuUiPages = recommended.map((page) => ({
          position: page.position,
          isDefaultPosition: Boolean(page.isDefaultPosition),
          primaryPerkStyleId: page.primaryPerkStyleId,
          secondaryPerkStyleId: page.secondaryPerkStyleId,
          primaryRecommendationAttribute: page.title ?? "Recommended",
          recommendationId: page.recommendationId,
          summonerSpellIds: [4, 14],
          keystone: {
            id: page.keystoneId,
            name: page.title?.split(" ").slice(1, 3).join(" ") || "Keystone",
            iconPath: "",
          },
          perks: page.perks.map((perkId) => ({
            id: perkId,
            name: `Perk ${perkId}`,
            iconPath: "",
          })),
        }));
        this.sendJson(res, 200, lcuUiPages);
        return;
      }

      // ---- Cosmetics & Account Loadouts ----
      const wardSkinsMatch =
        /^\/lol-collections\/v1\/inventories\/(\d+)\/ward-skins$/.exec(pathname);
      if (method === "GET" && wardSkinsMatch) {
        this.sendJson(res, 200, this.ownedWardSkins);
        return;
      }

      if (method === "GET" && pathname === "/lol-inventory/v2/inventory/WARD_SKIN") {
        this.sendJson(res, 200, this.ownedWardSkins);
        return;
      }

      if (method === "GET" && pathname === "/lol-inventory/v2/inventory/EMOTE") {
        this.sendJson(res, 200, this.ownedEmotes);
        return;
      }

      if (
        method === "GET" &&
        pathname === "/lol-loadouts/v4/loadouts/scope/account"
      ) {
        this.sendJson(res, 200, this.accountLoadouts);
        return;
      }

      const updateLoadoutMatch = /^\/lol-loadouts\/v4\/loadouts\/([^/]+)$/.exec(
        pathname
      );
      if (method === "PUT" && updateLoadoutMatch) {
        const loadoutId = decodeURIComponent(updateLoadoutMatch[1]);
        const target =
          this.accountLoadouts.find((l) => l.id === loadoutId) ??
          this.accountLoadouts[0];
        if (!target) {
          this.sendError(res, 404, `Loadout ${loadoutId} not found`);
          return;
        }
        const payload = (body as Partial<AccountLoadout>) ?? {};
        if (payload.loadout && typeof payload.loadout === "object") {
          target.loadout = {
            ...target.loadout,
            ...payload.loadout,
          };
        }
        if (typeof payload.name === "string") {
          target.name = payload.name;
        }
        this.broadcastEvent(
          "/lol-loadouts/v4/loadouts/scope/account",
          "Update",
          this.accountLoadouts
        );
        this.sendJson(res, 200, target);
        return;
      }

      this.sendError(res, 404, `Unknown Mock LCU endpoint: ${method} ${pathname}`);
    } catch (err) {
      this.sendError(
        res,
        500,
        err instanceof Error ? err.message : "Internal Mock LCU error"
      );
    }
  }
}
