import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  Ban,
  Check,
  MessageSquare,
  MoreHorizontal,
  Search,
  Send,
  ShieldAlert,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type {
  BlockedPlayer,
  ChatConversation,
  ChatMessage,
  Friend,
  FriendRequest,
} from "@riftlink/shared";
import { HEXTECH, RADIUS, TOUCH_TARGET } from "../theme/hextech";
import { useRiftStore } from "../state/store";
import { useAssetsStore } from "../state/assets-store";
import { CdnImage } from "../components/CdnImage";
import { BottomSheet } from "../components/BottomSheet";

type SocialTab = "friends" | "requests" | "blocked";
type PresenceBucket = "inGame" | "online" | "away" | "offline";

type FriendWithOptionalPid = Friend & { pid?: string };

const ACCENT_SOFT = {
  gold: "rgba(200, 170, 110, 0.16)",
  cyan: "rgba(10, 200, 185, 0.16)",
  crimson: "rgba(232, 64, 87, 0.16)",
  green: "rgba(34, 197, 94, 0.16)",
  amber: "rgba(245, 158, 11, 0.16)",
  inputBg: "#05101F",
} as const;

const BUCKET_META: ReadonlyArray<{
  key: PresenceBucket;
  label: string;
  dotColor: string;
}> = [
  { key: "inGame", label: "IN GAME / CHAMP SELECT", dotColor: HEXTECH.cyan },
  { key: "online", label: "ONLINE", dotColor: HEXTECH.green },
  { key: "away", label: "AWAY", dotColor: HEXTECH.amber },
  { key: "offline", label: "OFFLINE", dotColor: HEXTECH.textMuted },
];

function formatRiotId(entity: {
  gameName?: string;
  gameTag?: string;
  name?: string;
  summonerId?: number;
}): string {
  if (entity.gameName && entity.gameName.trim().length > 0) {
    return entity.gameTag && entity.gameTag.trim().length > 0
      ? `${entity.gameName} #${entity.gameTag}`
      : entity.gameName;
  }
  if (entity.name && entity.name.trim().length > 0) {
    return entity.name;
  }
  return entity.summonerId ? `Summoner #${entity.summonerId}` : "Unknown Player";
}

function classifyFriendBucket(friend: Friend): PresenceBucket {
  if (friend.availability === "offline") {
    return "offline";
  }

  const gameStatus = (friend.lol?.gameStatus ?? "").toLowerCase();
  const champId = Number(friend.lol?.championId);
  const inActiveMatchFlow =
    friend.availability === "dnd" ||
    gameStatus.includes("ingame") ||
    gameStatus.includes("champselect") ||
    gameStatus.includes("championselect") ||
    gameStatus.includes("inqueue") ||
    gameStatus.includes("hosting") ||
    gameStatus.includes("spectating") ||
    gameStatus.includes("tutorial") ||
    (Number.isFinite(champId) && champId > 0);

  if (inActiveMatchFlow) {
    return "inGame";
  }

  if (friend.availability === "away") {
    return "away";
  }

  return "online";
}

function getFriendDotColor(friend: Friend): string {
  const bucket = classifyFriendBucket(friend);
  switch (bucket) {
    case "inGame":
      return HEXTECH.cyan;
    case "online":
      return HEXTECH.green;
    case "away":
      return HEXTECH.amber;
    case "offline":
    default:
      return HEXTECH.textMuted;
  }
}

function formatGameStatusLabel(rawStatus?: string): string | null {
  if (!rawStatus) return null;
  const normalized = rawStatus.trim();
  const lower = normalized.toLowerCase();
  if (!normalized || lower === "outofgame") return null;
  if (lower === "ingame") return "In Game";
  if (lower === "champselect" || lower === "championselect") return "Champ Select";
  if (lower === "inqueue") return "In Queue";
  if (lower === "spectating") return "Spectating";
  if (lower.startsWith("hosting_")) {
    return `In Lobby · ${normalized.slice("hosting_".length).replace(/_/g, " ")}`;
  }
  return normalized.replace(/_/g, " ");
}

function formatQueueTypeLabel(rawQueue?: string): string | null {
  if (!rawQueue) return null;
  const upper = rawQueue.trim().toUpperCase();
  switch (upper) {
    case "RANKED_SOLO_5X5":
      return "Ranked Solo";
    case "RANKED_FLEX_SR":
      return "Ranked Flex";
    case "NORMAL":
    case "NORMAL_DRAFT":
      return "Normal Draft";
    case "QUICKPLAY":
    case "SWIFTPLAY":
      return "Swiftplay";
    case "ARAM":
    case "ARAM_UNRANKED_5X5":
      return "ARAM";
    case "CHERRY":
    case "ARENA":
      return "Arena";
    case "TFT":
    case "RANKED_TFT":
      return "TFT";
    default:
      return rawQueue.replace(/_/g, " ");
  }
}

function formatMessageTime(timestamp: string): string {
  if (!timestamp) return "";
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) {
    return timestamp.slice(0, 5);
  }
  const hours = String(parsed.getHours()).padStart(2, "0");
  const mins = String(parsed.getMinutes()).padStart(2, "0");
  return `${hours}:${mins}`;
}

function resolveConversationForFriend(
  friend: FriendWithOptionalPid,
  conversations: ChatConversation[]
): { conversationId: string; conversation: ChatConversation | undefined } {
  const match = conversations.find(
    (c) =>
      c.id === friend.pid ||
      c.id === friend.id ||
      c.id === friend.puuid ||
      (friend.puuid && c.id.includes(friend.puuid)) ||
      (friend.id && c.id.includes(friend.id)) ||
      (friend.gameName && c.name === friend.gameName) ||
      (friend.name && c.name === friend.name)
  );

  return {
    conversationId: match?.id || friend.pid || friend.id || friend.puuid,
    conversation: match,
  };
}

function isInboundRequest(req: FriendRequest): boolean {
  return req.direction === "in" || req.direction === "inbound";
}

export function SocialScreen(): React.JSX.Element {
  const summoner = useRiftStore((s) => s.summoner);
  const lobby = useRiftStore((s) => s.lobby);
  const friends = useRiftStore((s) => s.friends);
  const friendRequests = useRiftStore((s) => s.friendRequests);
  const blockedPlayers = useRiftStore((s) => s.blockedPlayers);
  const conversations = useRiftStore((s) => s.conversations);
  const messagesByConversation = useRiftStore((s) => s.messagesByConversation);

  const inviteToLobby = useRiftStore((s) => s.inviteToLobby);
  const sendChatMessage = useRiftStore((s) => s.sendChatMessage);
  const sendFriendRequest = useRiftStore((s) => s.sendFriendRequest);
  const respondFriendRequest = useRiftStore((s) => s.respondFriendRequest);
  const removeFriend = useRiftStore((s) => s.removeFriend);
  const blockPlayer = useRiftStore((s) => s.blockPlayer);
  const unblockPlayer = useRiftStore((s) => s.unblockPlayer);

  const service = useAssetsStore((s) => s.service);

  const [activeTab, setActiveTab] = useState<SocialTab>("friends");
  const [searchQuery, setSearchQuery] = useState("");

  // DM Chat Sheet state
  const [chatFriend, setChatFriend] = useState<FriendWithOptionalPid | null>(null);
  const [dmDraft, setDmDraft] = useState("");
  const dmScrollRef = useRef<any>(null);

  // Friend Quick Actions ("More") Sheet state
  const [actionFriend, setActionFriend] = useState<Friend | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Add Friend by Riot ID state
  const [riotIdInput, setRiotIdInput] = useState("");
  const [addFriendHint, setAddFriendHint] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);

  const inboundRequests = useMemo(
    () => friendRequests.filter(isInboundRequest),
    [friendRequests]
  );

  const outboundRequests = useMemo(
    () => friendRequests.filter((r) => !isInboundRequest(r)),
    [friendRequests]
  );

  const lobbyMemberIds = useMemo(() => {
    const set = new Set<number>();
    if (!lobby) return set;
    for (const m of lobby.members) {
      set.add(m.summonerId);
    }
    return set;
  }, [lobby]);

  const pendingLobbyInviteIds = useMemo(() => {
    const set = new Set<number>();
    if (!lobby) return set;
    for (const inv of lobby.invitations) {
      if (inv.state === "Pending") {
        set.add(inv.toSummonerId);
      }
    }
    return set;
  }, [lobby]);

  const filteredFriends = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter((f) => {
      const combined = `${f.gameName} #${f.gameTag} ${f.gameName}#${f.gameTag} ${f.name}`.toLowerCase();
      return combined.includes(q);
    });
  }, [friends, searchQuery]);

  const groupedFriends = useMemo(() => {
    const groups: Record<PresenceBucket, Friend[]> = {
      inGame: [],
      online: [],
      away: [],
      offline: [],
    };
    for (const friend of filteredFriends) {
      groups[classifyFriendBucket(friend)].push(friend);
    }
    for (const key of Object.keys(groups) as PresenceBucket[]) {
      groups[key].sort((a, b) => formatRiotId(a).localeCompare(formatRiotId(b)));
    }
    return groups;
  }, [filteredFriends]);

  const activeChatContext = useMemo(() => {
    if (!chatFriend) return null;
    const { conversationId, conversation } = resolveConversationForFriend(
      chatFriend,
      conversations
    );
    const messages = messagesByConversation[conversationId] ?? [];
    return {
      friend: chatFriend,
      conversationId,
      conversation,
      messages,
    };
  }, [chatFriend, conversations, messagesByConversation]);

  // Auto-scroll DM chat to bottom when new messages arrive
  useEffect(() => {
    if (activeChatContext && activeChatContext.messages.length > 0) {
      const id = setTimeout(() => {
        dmScrollRef.current?.scrollToEnd({ animated: true });
      }, 60);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [activeChatContext?.messages.length, activeChatContext?.conversationId]);

  const handleOpenChat = useCallback((friend: Friend) => {
    setChatFriend(friend as FriendWithOptionalPid);
    setDmDraft("");
  }, []);

  const handleSendDm = useCallback(() => {
    if (!activeChatContext) return;
    const trimmed = dmDraft.trim();
    if (!trimmed) return;

    void sendChatMessage(activeChatContext.conversationId, trimmed);
    setDmDraft("");
  }, [activeChatContext, dmDraft, sendChatMessage]);

  const handleOpenMoreSheet = useCallback((friend: Friend) => {
    setActionFriend(friend);
    setConfirmRemove(false);
  }, []);

  const handleCloseMoreSheet = useCallback(() => {
    setActionFriend(null);
    setConfirmRemove(false);
  }, []);

  const handleRemoveFriendPress = useCallback(() => {
    if (!actionFriend) return;
    if (!confirmRemove) {
      setConfirmRemove(true);
      return;
    }
    void removeFriend(actionFriend.id);
    setActionFriend(null);
    setConfirmRemove(false);
  }, [actionFriend, confirmRemove, removeFriend]);

  const handleBlockFriendPress = useCallback(() => {
    if (!actionFriend) return;
    void blockPlayer({
      summonerId: actionFriend.summonerId,
      puuid: actionFriend.puuid,
      id: actionFriend.id,
    });
    setActionFriend(null);
    setConfirmRemove(false);
  }, [actionFriend, blockPlayer]);

  const handleSendFriendRequest = useCallback(() => {
    const raw = riotIdInput.trim();
    if (!raw) {
      setAddFriendHint({
        type: "error",
        text: "Enter a Riot ID in GameName#TAG format (e.g. Faker#KR1).",
      });
      return;
    }

    const hashIdx = raw.indexOf("#");
    if (hashIdx === -1) {
      setAddFriendHint({
        type: "error",
        text: "Missing #TAG — please include the tagline (e.g. Player#NA1).",
      });
      return;
    }

    const gameName = raw.slice(0, hashIdx).trim();
    const tagLine = raw.slice(hashIdx + 1).trim();

    if (!gameName || !tagLine) {
      setAddFriendHint({
        type: "error",
        text: "Both Game Name and #TAG are required (e.g. Player#NA1).",
      });
      return;
    }

    setAddFriendHint(null);
    void sendFriendRequest(gameName, tagLine);
    setRiotIdInput("");
    setAddFriendHint({
      type: "success",
      text: `Friend request sent to ${gameName} #${tagLine}`,
    });
  }, [riotIdInput, sendFriendRequest]);

  const isLocalMessage = useCallback(
    (msg: ChatMessage): boolean => {
      if (summoner) {
        if (msg.fromSummonerId && msg.fromSummonerId === summoner.summonerId) {
          return true;
        }
        if (msg.fromId && (msg.fromId === summoner.puuid || msg.fromId === String(summoner.summonerId))) {
          return true;
        }
      }
      return msg.fromId === "local" || msg.fromId === "me";
    },
    [summoner]
  );

  const renderFriendStatusSubtitle = useCallback(
    (friend: Friend): React.JSX.Element => {
      const champId = Number(friend.lol?.championId);
      const hasChamp = Number.isFinite(champId) && champId > 0 && friend.availability !== "offline";
      const champMeta = hasChamp ? service.getChampion(champId) : undefined;
      const statusLabel = formatGameStatusLabel(friend.lol?.gameStatus);
      const queueLabel = formatQueueTypeLabel(friend.lol?.gameQueueType);

      const parts: string[] = [];
      if (statusLabel) parts.push(statusLabel);
      if (queueLabel) parts.push(queueLabel);
      if (hasChamp) parts.push(champMeta?.name ?? `Champ #${champId}`);

      const subtitleText =
        parts.length > 0
          ? parts.join(" · ")
          : friend.statusMessage && friend.statusMessage.trim().length > 0
            ? friend.statusMessage.trim()
            : friend.availability === "offline"
              ? "Offline"
              : friend.availability === "away"
                ? "Away"
                : friend.availability === "mobile"
                  ? "Riot Mobile"
                  : "Online";

      const isActiveGame = classifyFriendBucket(friend) === "inGame";

      return (
        <View style={styles.statusSubtitleRow}>
          {hasChamp ? (
            <CdnImage
              source={service.getChampionIconUrl(champId)}
              size={18}
              borderRadius={4}
              alt={champMeta?.name ?? "Champion"}
            />
          ) : null}
          <Text
            style={[
              styles.friendSubtitle,
              isActiveGame && styles.friendSubtitleCyan,
            ]}
            numberOfLines={1}
          >
            {subtitleText}
          </Text>
        </View>
      );
    },
    [service]
  );

  return (
    <View style={styles.container} testID="social-screen">
      {/* Top Segmented Sub-Tabs */}
      <View style={styles.segmentedBar} testID="social-segmented-tabs">
        <Pressable
          onPress={() => setActiveTab("friends")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.segmentTab,
            activeTab === "friends" && styles.segmentTabActive,
            pressed && styles.pressed,
          ]}
          testID="social-tab-friends"
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "friends" }}
        >
          <Text
            style={[
              styles.segmentTabText,
              activeTab === "friends" && styles.segmentTabTextActive,
            ]}
          >
            Friends ({friends.length})
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setActiveTab("requests")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.segmentTab,
            activeTab === "requests" && styles.segmentTabActive,
            pressed && styles.pressed,
          ]}
          testID="social-tab-requests"
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "requests" }}
        >
          <Text
            style={[
              styles.segmentTabText,
              activeTab === "requests" && styles.segmentTabTextActive,
            ]}
          >
            Requests ({friendRequests.length})
          </Text>
          {inboundRequests.length > 0 ? (
            <View style={styles.goldBadge} testID="inbound-requests-badge">
              <Text style={styles.goldBadgeText}>{inboundRequests.length}</Text>
            </View>
          ) : null}
        </Pressable>

        <Pressable
          onPress={() => setActiveTab("blocked")}
          style={({ pressed }: { pressed: boolean }) => [
            styles.segmentTab,
            activeTab === "blocked" && styles.segmentTabActive,
            pressed && styles.pressed,
          ]}
          testID="social-tab-blocked"
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "blocked" }}
        >
          <Text
            style={[
              styles.segmentTabText,
              activeTab === "blocked" && styles.segmentTabTextActive,
            ]}
          >
            Blocked ({blockedPlayers.length})
          </Text>
        </Pressable>
      </View>

      {/* TAB 1: FRIENDS */}
      {activeTab === "friends" ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          testID="friends-tab-content"
        >
          {/* Search Bar */}
          <View style={styles.searchBar}>
            <Search size={18} color={HEXTECH.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search Riot ID (Name#TAG)..."
              placeholderTextColor={HEXTECH.textMuted}
              style={styles.searchInput}
              autoCapitalize="none"
              autoCorrect={false}
              testID="friends-search-input"
              accessibilityLabel="Search friends by Riot ID"
            />
            {searchQuery.length > 0 ? (
              <Pressable
                onPress={() => setSearchQuery("")}
                style={styles.clearIconBtn}
                accessibilityLabel="Clear search"
              >
                <X size={16} color={HEXTECH.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          {filteredFriends.length === 0 ? (
            <View style={styles.emptyCard} testID="friends-empty-state">
              <Users size={28} color={HEXTECH.textMuted} />
              <Text style={styles.emptyTitle}>
                {friends.length === 0
                  ? "No Friends Synced Yet"
                  : "No Matching Friends"}
              </Text>
              <Text style={styles.emptyDesc}>
                {friends.length === 0
                  ? "Your League of Legends friends list will appear here once connected."
                  : "Try searching with a different Riot ID or tagline."}
              </Text>
            </View>
          ) : (
            BUCKET_META.map(({ key, label, dotColor }) => {
              const bucketFriends = groupedFriends[key];
              if (bucketFriends.length === 0) return null;

              return (
                <View
                  key={key}
                  style={styles.groupSection}
                  testID={`friends-group-${key}`}
                >
                  <View style={styles.groupHeaderRow}>
                    <View style={[styles.groupHeaderDot, { backgroundColor: dotColor }]} />
                    <Text style={styles.groupHeaderTitle}>
                      {label} ({bucketFriends.length})
                    </Text>
                  </View>

                  <View style={styles.groupList}>
                    {bucketFriends.map((friend) => {
                      const { conversation } = resolveConversationForFriend(
                        friend as FriendWithOptionalPid,
                        conversations
                      );
                      const unreadCount = conversation?.unreadMessageCount ?? 0;
                      const isOnline = friend.availability !== "offline";
                      const canInvite = lobby !== null && isOnline;
                      const inParty = lobbyMemberIds.has(friend.summonerId);
                      const invitePending = pendingLobbyInviteIds.has(friend.summonerId);

                      return (
                        <View
                          key={friend.id}
                          style={[
                            styles.friendRow,
                            !isOnline && styles.friendRowOffline,
                          ]}
                          testID={`friend-row-${friend.id}`}
                        >
                          <View style={styles.avatarWrap}>
                            <CdnImage
                              source={service.getProfileIconUrl(friend.icon)}
                              size={44}
                              borderRadius={22}
                              alt={formatRiotId(friend)}
                            />
                            <View
                              style={[
                                styles.presenceDot,
                                { backgroundColor: getFriendDotColor(friend) },
                              ]}
                            />
                          </View>

                          <View style={styles.friendInfoCol}>
                            <Text style={styles.friendName} numberOfLines={1}>
                              {formatRiotId(friend)}
                            </Text>
                            {renderFriendStatusSubtitle(friend)}
                          </View>

                          <View style={styles.friendActionsRow}>
                            {canInvite ? (
                              inParty ? (
                                <View style={styles.inPartyPill}>
                                  <Text style={styles.inPartyPillText}>In Party</Text>
                                </View>
                              ) : invitePending ? (
                                <View style={styles.pendingInvitePill}>
                                  <Text style={styles.pendingInvitePillText}>Invited</Text>
                                </View>
                              ) : (
                                <Pressable
                                  onPress={() => void inviteToLobby(friend.summonerId)}
                                  style={({ pressed }: { pressed: boolean }) => [
                                    styles.inviteMiniBtn,
                                    pressed && styles.pressed,
                                  ]}
                                  testID={`social-invite-${friend.summonerId}`}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Invite ${formatRiotId(friend)} to lobby`}
                                >
                                  <UserPlus size={15} color={HEXTECH.bg} />
                                  <Text style={styles.inviteMiniBtnText}>Invite</Text>
                                </Pressable>
                              )
                            ) : null}

                            <Pressable
                              onPress={() => handleOpenChat(friend)}
                              style={({ pressed }: { pressed: boolean }) => [
                                styles.iconActionBtn,
                                unreadCount > 0 && styles.iconActionBtnHighlight,
                                pressed && styles.pressed,
                              ]}
                              testID={`chat-friend-${friend.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={`Chat with ${formatRiotId(friend)}`}
                            >
                              <MessageSquare
                                size={18}
                                color={unreadCount > 0 ? HEXTECH.cyan : HEXTECH.goldLight}
                              />
                              {unreadCount > 0 ? (
                                <View
                                  style={styles.unreadBadge}
                                  testID={`unread-badge-${friend.id}`}
                                >
                                  <Text style={styles.unreadBadgeText}>
                                    {unreadCount > 99 ? "99+" : unreadCount}
                                  </Text>
                                </View>
                              ) : null}
                            </Pressable>

                            <Pressable
                              onPress={() => handleOpenMoreSheet(friend)}
                              style={({ pressed }: { pressed: boolean }) => [
                                styles.iconActionBtn,
                                pressed && styles.pressed,
                              ]}
                              testID={`more-friend-${friend.id}`}
                              accessibilityRole="button"
                              accessibilityLabel={`More actions for ${formatRiotId(friend)}`}
                            >
                              <MoreHorizontal size={18} color={HEXTECH.textSecondary} />
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      ) : null}

      {/* TAB 2: FRIEND REQUESTS */}
      {activeTab === "requests" ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          testID="requests-tab-content"
        >
          {/* Add Friend by Riot ID Card */}
          <View style={styles.panelCard}>
            <View style={styles.panelHeaderRow}>
              <UserPlus size={17} color={HEXTECH.gold} />
              <Text style={styles.panelTitle}>ADD FRIEND BY RIOT ID</Text>
            </View>
            <Text style={styles.panelSubtitle}>
              Enter a player&apos;s Riot ID including their #TAG to send an instant request.
            </Text>

            <View style={styles.addFriendRow}>
              <TextInput
                value={riotIdInput}
                onChangeText={(text: string) => {
                  setRiotIdInput(text);
                  if (addFriendHint) setAddFriendHint(null);
                }}
                onSubmitEditing={handleSendFriendRequest}
                placeholder="GameName#TAG"
                placeholderTextColor={HEXTECH.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.addFriendInput}
                testID="add-friend-input"
                accessibilityLabel="Riot ID to add as friend"
              />
              <Pressable
                onPress={handleSendFriendRequest}
                style={({ pressed }: { pressed: boolean }) => [
                  styles.addFriendBtn,
                  pressed && styles.pressed,
                ]}
                testID="add-friend-btn"
                accessibilityRole="button"
                accessibilityLabel="Send Friend Request"
              >
                <Send size={16} color={HEXTECH.bg} />
                <Text style={styles.addFriendBtnText}>Send Request</Text>
              </Pressable>
            </View>

            {addFriendHint ? (
              <Text
                style={[
                  styles.hintText,
                  addFriendHint.type === "error"
                    ? styles.hintTextError
                    : styles.hintTextSuccess,
                ]}
                testID="add-friend-hint"
              >
                {addFriendHint.text}
              </Text>
            ) : null}
          </View>

          {/* Inbound Requests */}
          <View style={styles.groupSection} testID="inbound-requests-section">
            <Text style={styles.groupHeaderTitle}>
              INBOUND REQUESTS ({inboundRequests.length})
            </Text>

            {inboundRequests.length === 0 ? (
              <View style={styles.compactEmptyCard}>
                <Text style={styles.compactEmptyText}>
                  No incoming friend requests.
                </Text>
              </View>
            ) : (
              <View style={styles.groupList}>
                {inboundRequests.map((req) => (
                  <View
                    key={req.id}
                    style={styles.requestCard}
                    testID={`inbound-req-${req.id}`}
                  >
                    <View style={styles.requestTopRow}>
                      <CdnImage
                        source={service.getProfileIconUrl(req.icon)}
                        size={42}
                        borderRadius={21}
                        alt={formatRiotId(req)}
                      />
                      <View style={styles.friendInfoCol}>
                        <Text style={styles.friendName} numberOfLines={1}>
                          {formatRiotId(req)}
                        </Text>
                        <Text style={styles.friendSubtitle}>
                          Wants to be your friend
                        </Text>
                      </View>
                    </View>

                    <View style={styles.requestActionsRow}>
                      <Pressable
                        onPress={() => void respondFriendRequest(req.id, true)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.reqAcceptBtn,
                          pressed && styles.pressed,
                        ]}
                        testID={`accept-req-${req.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Accept friend request from ${formatRiotId(req)}`}
                      >
                        <Check size={16} color={HEXTECH.bg} />
                        <Text style={styles.reqAcceptBtnText}>Accept</Text>
                      </Pressable>

                      <Pressable
                        onPress={() => void respondFriendRequest(req.id, false)}
                        style={({ pressed }: { pressed: boolean }) => [
                          styles.reqDeclineBtn,
                          pressed && styles.pressed,
                        ]}
                        testID={`decline-req-${req.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Decline friend request from ${formatRiotId(req)}`}
                      >
                        <X size={16} color={HEXTECH.crimson} />
                        <Text style={styles.reqDeclineBtnText}>Decline</Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Outbound Requests */}
          <View style={styles.groupSection} testID="outbound-requests-section">
            <Text style={styles.groupHeaderTitle}>
              OUTBOUND REQUESTS ({outboundRequests.length})
            </Text>

            {outboundRequests.length === 0 ? (
              <View style={styles.compactEmptyCard}>
                <Text style={styles.compactEmptyText}>
                  No pending outgoing requests.
                </Text>
              </View>
            ) : (
              <View style={styles.groupList}>
                {outboundRequests.map((req) => (
                  <View
                    key={req.id}
                    style={styles.outboundRow}
                    testID={`outbound-req-${req.id}`}
                  >
                    <CdnImage
                      source={service.getProfileIconUrl(req.icon)}
                      size={40}
                      borderRadius={20}
                      alt={formatRiotId(req)}
                    />
                    <View style={styles.friendInfoCol}>
                      <Text style={styles.friendName} numberOfLines={1}>
                        {formatRiotId(req)}
                      </Text>
                      <Text style={styles.friendSubtitle}>Pending acceptance</Text>
                    </View>

                    <Pressable
                      onPress={() => void respondFriendRequest(req.id, false)}
                      style={({ pressed }: { pressed: boolean }) => [
                        styles.cancelReqBtn,
                        pressed && styles.pressed,
                      ]}
                      testID={`cancel-req-${req.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Cancel friend request to ${formatRiotId(req)}`}
                    >
                      <X size={15} color={HEXTECH.crimson} />
                      <Text style={styles.cancelReqBtnText}>Cancel</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>
      ) : null}

      {/* TAB 3: BLOCKED PLAYERS */}
      {activeTab === "blocked" ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          testID="blocked-tab-content"
        >
          {blockedPlayers.length === 0 ? (
            <View style={styles.emptyCard} testID="blocked-empty-state">
              <ShieldOff size={28} color={HEXTECH.textMuted} />
              <Text style={styles.emptyTitle}>No Blocked Players</Text>
              <Text style={styles.emptyDesc}>
                Players you block from your friends list will appear here.
              </Text>
            </View>
          ) : (
            <View style={styles.groupList}>
              {blockedPlayers.map((player: BlockedPlayer) => (
                <View
                  key={player.id}
                  style={styles.blockedRow}
                  testID={`blocked-player-${player.id}`}
                >
                  <CdnImage
                    source={service.getProfileIconUrl(player.icon ?? 29)}
                    size={42}
                    borderRadius={21}
                    alt={formatRiotId(player)}
                  />
                  <View style={styles.friendInfoCol}>
                    <Text style={styles.friendName} numberOfLines={1}>
                      {formatRiotId(player)}
                    </Text>
                    <Text style={styles.friendSubtitle}>Blocked</Text>
                  </View>

                  <Pressable
                    onPress={() => void unblockPlayer(player.id)}
                    style={({ pressed }: { pressed: boolean }) => [
                      styles.unblockBtn,
                      pressed && styles.pressed,
                    ]}
                    testID={`unblock-player-${player.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Unblock ${formatRiotId(player)}`}
                  >
                    <ShieldAlert size={15} color={HEXTECH.goldLight} />
                    <Text style={styles.unblockBtnText}>Unblock</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      ) : null}

      {/* REAL-TIME DM CHAT BOTTOM SHEET */}
      <BottomSheet
        visible={activeChatContext !== null}
        onClose={() => setChatFriend(null)}
        title={activeChatContext ? formatRiotId(activeChatContext.friend) : "Chat"}
        subtitle={
          activeChatContext
            ? activeChatContext.friend.availability === "offline"
              ? "Offline"
              : formatGameStatusLabel(activeChatContext.friend.lol?.gameStatus) || "Online"
            : undefined
        }
        maxHeightRatio={0.85}
        testID="dm-chat-sheet"
      >
        <View style={styles.dmContainer}>
          <ScrollView
            ref={dmScrollRef}
            style={styles.dmMessagesScroll}
            contentContainerStyle={styles.dmMessagesContent}
            keyboardShouldPersistTaps="handled"
          >
            {!activeChatContext || activeChatContext.messages.length === 0 ? (
              <View style={styles.dmEmptyState}>
                <MessageSquare size={26} color={HEXTECH.textMuted} />
                <Text style={styles.dmEmptyText}>
                  No messages yet. Say hello to{" "}
                  {activeChatContext ? formatRiotId(activeChatContext.friend) : "your friend"}!
                </Text>
              </View>
            ) : (
              activeChatContext.messages.map((msg) => {
                const mine = isLocalMessage(msg);
                return (
                  <View
                    key={msg.id}
                    style={[
                      styles.bubbleRow,
                      mine ? styles.bubbleRowMine : styles.bubbleRowTheirs,
                    ]}
                    testID={`dm-msg-${msg.id}`}
                  >
                    <View
                      style={[
                        styles.bubble,
                        mine ? styles.bubbleMine : styles.bubbleTheirs,
                      ]}
                    >
                      <Text
                        style={[
                          styles.bubbleBody,
                          mine ? styles.bubbleBodyMine : styles.bubbleBodyTheirs,
                        ]}
                      >
                        {msg.body}
                      </Text>
                      <Text
                        style={[
                          styles.bubbleTime,
                          mine ? styles.bubbleTimeMine : styles.bubbleTimeTheirs,
                        ]}
                      >
                        {formatMessageTime(msg.timestamp)}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>

          <View style={styles.dmInputBar}>
            <TextInput
              value={dmDraft}
              onChangeText={setDmDraft}
              onSubmitEditing={handleSendDm}
              placeholder="Write a message..."
              placeholderTextColor={HEXTECH.textMuted}
              style={styles.dmInput}
              returnKeyType="send"
              testID="dm-input"
              accessibilityLabel="Direct message input"
            />
            <Pressable
              onPress={handleSendDm}
              disabled={dmDraft.trim().length === 0}
              style={({ pressed }: { pressed: boolean }) => [
                styles.dmSendBtn,
                dmDraft.trim().length === 0 && styles.dmSendBtnDisabled,
                pressed && dmDraft.trim().length > 0 && styles.pressed,
              ]}
              testID="dm-send-btn"
              accessibilityRole="button"
              accessibilityLabel="Send message"
            >
              <Send
                size={18}
                color={dmDraft.trim().length > 0 ? HEXTECH.bg : HEXTECH.textMuted}
              />
            </Pressable>
          </View>
        </View>
      </BottomSheet>

      {/* FRIEND QUICK ACTIONS ("MORE") BOTTOM SHEET */}
      <BottomSheet
        visible={actionFriend !== null}
        onClose={handleCloseMoreSheet}
        title={actionFriend ? formatRiotId(actionFriend) : "Player Actions"}
        subtitle="Manage friend relationship"
        maxHeightRatio={0.5}
        testID="friend-actions-sheet"
      >
        <View style={styles.actionSheetList}>
          <Pressable
            onPress={handleRemoveFriendPress}
            style={({ pressed }: { pressed: boolean }) => [
              styles.actionSheetRow,
              confirmRemove && styles.actionSheetRowDangerActive,
              pressed && styles.pressed,
            ]}
            testID="friend-action-remove"
            accessibilityRole="button"
            accessibilityLabel={
              confirmRemove ? "Confirm remove friend" : "Remove friend"
            }
          >
            <UserMinus
              size={20}
              color={confirmRemove ? HEXTECH.text : HEXTECH.amber}
            />
            <View style={styles.actionSheetTextCol}>
              <Text
                style={[
                  styles.actionSheetTitle,
                  confirmRemove && { color: HEXTECH.text },
                ]}
              >
                {confirmRemove ? "Tap Again to Confirm Removal" : "Remove Friend"}
              </Text>
              <Text
                style={[
                  styles.actionSheetSub,
                  confirmRemove && { color: HEXTECH.goldLight },
                ]}
              >
                {confirmRemove
                  ? "This player will be removed from your friends list."
                  : "Unfriend this player without blocking them."}
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={handleBlockFriendPress}
            style={({ pressed }: { pressed: boolean }) => [
              styles.actionSheetRow,
              styles.actionSheetRowCrimson,
              pressed && styles.pressed,
            ]}
            testID="friend-action-block"
            accessibilityRole="button"
            accessibilityLabel="Block player"
          >
            <Ban size={20} color={HEXTECH.crimson} />
            <View style={styles.actionSheetTextCol}>
              <Text style={[styles.actionSheetTitle, { color: HEXTECH.crimson }]}>
                Block Player
              </Text>
              <Text style={styles.actionSheetSub}>
                Block chat messages, party invites, and friend requests.
              </Text>
            </View>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: HEXTECH.bg,
  },
  segmentedBar: {
    flexDirection: "row",
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: HEXTECH.surface,
    borderBottomWidth: 1,
    borderBottomColor: HEXTECH.border,
  },
  segmentTab: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.bg,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
  },
  segmentTabActive: {
    backgroundColor: ACCENT_SOFT.gold,
    borderColor: HEXTECH.gold,
  },
  segmentTabText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  segmentTabTextActive: {
    color: HEXTECH.goldLight,
  },
  goldBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.gold,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  goldBadgeText: {
    color: HEXTECH.bg,
    fontSize: 11,
    fontWeight: "900",
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 32,
    gap: 16,
  },
  searchBar: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: HEXTECH.text,
    fontSize: 14,
    paddingVertical: 10,
  },
  clearIconBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  groupSection: {
    gap: 10,
  },
  groupHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  groupHeaderDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  groupHeaderTitle: {
    color: HEXTECH.textSecondary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  groupList: {
    gap: 10,
  },
  friendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 12,
  },
  friendRowOffline: {
    opacity: 0.72,
  },
  avatarWrap: {
    position: "relative",
    width: 44,
    height: 44,
  },
  presenceDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: HEXTECH.surface,
  },
  friendInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  friendName: {
    color: HEXTECH.text,
    fontSize: 15,
    fontWeight: "700",
  },
  statusSubtitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  friendSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
    flexShrink: 1,
  },
  friendSubtitleCyan: {
    color: HEXTECH.cyan,
    fontWeight: "600",
  },
  friendActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  inviteMiniBtn: {
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  inviteMiniBtnText: {
    color: HEXTECH.bg,
    fontSize: 12,
    fontWeight: "800",
  },
  inPartyPill: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: ACCENT_SOFT.green,
    borderWidth: 1,
    borderColor: HEXTECH.green,
  },
  inPartyPillText: {
    color: HEXTECH.green,
    fontSize: 11,
    fontWeight: "700",
  },
  pendingInvitePill: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: ACCENT_SOFT.gold,
    borderWidth: 1,
    borderColor: HEXTECH.gold,
  },
  pendingInvitePillText: {
    color: HEXTECH.gold,
    fontSize: 11,
    fontWeight: "700",
  },
  iconActionBtn: {
    position: "relative",
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    alignItems: "center",
    justifyContent: "center",
  },
  iconActionBtnHighlight: {
    borderColor: HEXTECH.cyan,
    backgroundColor: ACCENT_SOFT.cyan,
  },
  unreadBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: RADIUS.pill,
    backgroundColor: HEXTECH.crimson,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    color: HEXTECH.text,
    fontSize: 10,
    fontWeight: "900",
  },
  panelCard: {
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.lg,
    padding: 16,
    gap: 10,
  },
  panelHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  panelTitle: {
    color: HEXTECH.goldLight,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  panelSubtitle: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  addFriendRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "stretch",
  },
  addFriendInput: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: ACCENT_SOFT.inputBg,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    color: HEXTECH.text,
    fontSize: 14,
    paddingHorizontal: 12,
  },
  addFriendBtn: {
    minHeight: TOUCH_TARGET.min,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.gold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  addFriendBtnText: {
    color: HEXTECH.bg,
    fontSize: 13,
    fontWeight: "800",
  },
  hintText: {
    fontSize: 12,
    fontWeight: "600",
  },
  hintTextError: {
    color: HEXTECH.crimson,
  },
  hintTextSuccess: {
    color: HEXTECH.cyan,
  },
  requestCard: {
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    borderRadius: RADIUS.lg,
    padding: 14,
    gap: 12,
  },
  requestTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  requestActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  reqAcceptBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  reqAcceptBtnText: {
    color: HEXTECH.bg,
    fontSize: 14,
    fontWeight: "800",
  },
  reqDeclineBtn: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: ACCENT_SOFT.crimson,
    borderWidth: 1,
    borderColor: HEXTECH.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  reqDeclineBtnText: {
    color: HEXTECH.crimson,
    fontSize: 14,
    fontWeight: "700",
  },
  outboundRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 12,
  },
  cancelReqBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: RADIUS.md,
    backgroundColor: ACCENT_SOFT.crimson,
    borderWidth: 1,
    borderColor: HEXTECH.crimson,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  cancelReqBtnText: {
    color: HEXTECH.crimson,
    fontSize: 13,
    fontWeight: "700",
  },
  blockedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 12,
  },
  unblockBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.borderGold,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  unblockBtnText: {
    color: HEXTECH.goldLight,
    fontSize: 13,
    fontWeight: "700",
  },
  emptyCard: {
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.lg,
    padding: 28,
    alignItems: "center",
    gap: 10,
  },
  emptyTitle: {
    color: HEXTECH.text,
    fontSize: 16,
    fontWeight: "700",
  },
  emptyDesc: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  compactEmptyCard: {
    backgroundColor: HEXTECH.surface,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderRadius: RADIUS.md,
    padding: 16,
    alignItems: "center",
  },
  compactEmptyText: {
    color: HEXTECH.textMuted,
    fontSize: 13,
  },
  dmContainer: {
    gap: 12,
  },
  dmMessagesScroll: {
    maxHeight: 360,
    minHeight: 220,
  },
  dmMessagesContent: {
    gap: 10,
    paddingVertical: 6,
  },
  dmEmptyState: {
    paddingVertical: 40,
    alignItems: "center",
    gap: 10,
  },
  dmEmptyText: {
    color: HEXTECH.textSecondary,
    fontSize: 13,
    textAlign: "center",
    paddingHorizontal: 16,
  },
  bubbleRow: {
    flexDirection: "row",
    width: "100%",
  },
  bubbleRowMine: {
    justifyContent: "flex-end",
  },
  bubbleRowTheirs: {
    justifyContent: "flex-start",
  },
  bubble: {
    maxWidth: "82%",
    borderRadius: RADIUS.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  bubbleMine: {
    backgroundColor: ACCENT_SOFT.cyan,
    borderWidth: 1,
    borderColor: HEXTECH.cyan,
    borderBottomRightRadius: RADIUS.sm,
  },
  bubbleTheirs: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    borderBottomLeftRadius: RADIUS.sm,
  },
  bubbleBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  bubbleBodyMine: {
    color: HEXTECH.text,
  },
  bubbleBodyTheirs: {
    color: HEXTECH.text,
  },
  bubbleTime: {
    fontSize: 10,
    fontWeight: "600",
  },
  bubbleTimeMine: {
    color: HEXTECH.cyan,
    textAlign: "right",
  },
  bubbleTimeTheirs: {
    color: HEXTECH.textMuted,
    textAlign: "left",
  },
  dmInputBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: HEXTECH.border,
  },
  dmInput: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: ACCENT_SOFT.inputBg,
    borderWidth: 1,
    borderColor: HEXTECH.border,
    color: HEXTECH.text,
    fontSize: 14,
    paddingHorizontal: 14,
  },
  dmSendBtn: {
    width: TOUCH_TARGET.min,
    height: TOUCH_TARGET.min,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.cyan,
    alignItems: "center",
    justifyContent: "center",
  },
  dmSendBtnDisabled: {
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  actionSheetList: {
    gap: 10,
    paddingBottom: 8,
  },
  actionSheetRow: {
    minHeight: TOUCH_TARGET.cta,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
    backgroundColor: HEXTECH.surfaceElevated,
    borderWidth: 1,
    borderColor: HEXTECH.border,
  },
  actionSheetRowDangerActive: {
    backgroundColor: HEXTECH.crimson,
    borderColor: HEXTECH.crimson,
  },
  actionSheetRowCrimson: {
    backgroundColor: ACCENT_SOFT.crimson,
    borderColor: HEXTECH.crimson,
  },
  actionSheetTextCol: {
    flex: 1,
    gap: 2,
  },
  actionSheetTitle: {
    color: HEXTECH.text,
    fontSize: 15,
    fontWeight: "700",
  },
  actionSheetSub: {
    color: HEXTECH.textSecondary,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.78,
  },
});
