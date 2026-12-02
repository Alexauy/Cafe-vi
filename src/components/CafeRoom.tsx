"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { avatarOptions } from "@/lib/avatar-options";
import { userFacingError } from "@/lib/user-facing-error";
import styles from "./CafeRoom.module.css";

declare global {
  interface Window {
    cafeWelcomeNoticeShown?: boolean;
  }
}

const roomTables = [
  { id: "round-back-left", type: "Round", position: "BackLeft", seatIds: [1, 2] },
  { id: "round-back-right", type: "Round", position: "BackRight", seatIds: [3, 4] },
  { id: "square-mid-left", type: "Square", position: "MidLeft", seatIds: [5, 6] },
  { id: "oval-mid", type: "Oval", position: "MidCenter", seatIds: [7, 8, 9, 10] },
  { id: "square-mid-right", type: "Square", position: "MidRight", seatIds: [11, 12] },
  { id: "rectangle-front-left", type: "Rectangle", position: "FrontLeft", seatIds: [13, 14, 15, 16] },
  { id: "rectangle-front-right", type: "Rectangle", position: "FrontRight", seatIds: [17, 18, 19, 20] },
] as const;

type Occupant = {
  name: string;
  avatar: string;
  userId?: string;
  task?: string;
  minutes?: number;
  endsAt?: string;
  status?: "active" | "completed";
};

type ProfileRow = { id: string; username: string; avatar_id: string };
type SeatRow = { seat_no: number; state: string; occupant_id: string | null };
type SessionRow = { seat_no: number; user_id: string; task_name: string; ends_at: string; status: "active" | "completed" | "cancelled"; finished_at: string | null };
type ChatMessage = { id: string; room_id: string; user_id: string; content: string; created_at: string; username: string };
type LeaderboardRow = { leaderboard_rank: number; username: string; avatar_id: string; daily_task_streak: number };
type AmbienceCredit = { text: string; href?: string };
type AmbienceOption = { id: string; label: string; credit: string; credits: AmbienceCredit[]; src: string };
const reactionOptions = [
  { id: "thumb", src: "/emojis/thumbEmoji.png", label: "Thumbs up" },
  { id: "angry", src: "/emojis/angryEmoji.png", label: "Angry" },
  { id: "sad", src: "/emojis/sadEmoji.png", label: "Sad" },
  { id: "confetti", src: "/emojis/confettiEmoji.png", label: "Confetti" },
] as const;
const ambienceOptions: AmbienceOption[] = [
  { id: "cafe-ambience", label: "Cafe ambience", credit: "Deborah_Wong on Pixabay", credits: [{ text: "Deborah_Wong on Pixabay" }], src: "/audio/deborah-wong-cafe-sounds.mp3" },
  { id: "slow-jazz", label: "Slow jazz", credit: "freesound_community on Pixabay", credits: [{ text: "freesound_community on Pixabay" }], src: "/audio/slow-jazz.mp3" },
  { id: "chill-saxophone-jazz", label: "Chill saxophone jazz", credit: "Tokyo Music Walker · CC BY 3.0", credits: [
    { text: "New Beginnings by Tokyo Music Walker", href: "https://soundcloud.com/user-356546060" },
    { text: "Music promoted by Chosic", href: "https://www.chosic.com/free-music/all/" },
    { text: "Creative Commons CC BY 3.0", href: "https://creativecommons.org/licenses/by/3.0/" },
  ], src: "/audio/chill-saxophone-jazz-new-beginnings.mp3" },
  { id: "keyboard-typing", label: "Keyboard typing", credit: "freesound_community on Pixabay", credits: [{ text: "freesound_community on Pixabay" }], src: "/audio/keyboard-typing.mp3" },
  { id: "soft-lofi", label: "Soft lo-fi", credit: "Purrple Cat · CC BY-SA 3.0", credits: [
    { text: "Crescent Moon by Purrple Cat", href: "https://purrplecat.com/" },
    { text: "Music promoted by Chosic", href: "https://www.chosic.com/free-music/all/" },
    { text: "Creative Commons CC BY-SA 3.0", href: "https://creativecommons.org/licenses/by-sa/3.0/" },
  ], src: "/audio/soft-lofi-crescent-moon.mp3" },
  { id: "piano-lofi", label: "Piano lo-fi", credit: "Purrple Cat · CC BY-SA 3.0", credits: [
    { text: "Magical Moments by Purrple Cat", href: "https://purrplecat.com/" },
    { text: "Music promoted by Chosic", href: "https://www.chosic.com/free-music/all/" },
    { text: "Creative Commons CC BY-SA 3.0", href: "https://creativecommons.org/licenses/by-sa/3.0/" },
  ], src: "/audio/piano-lofi-magical-moments.mp3" },
  { id: "elevator-music", label: "Elevator music", credit: "Kevin MacLeod · CC BY 3.0", credits: [
    { text: "Lobby Time by Kevin MacLeod", href: "https://incompetech.com/" },
    { text: "Music promoted by Chosic", href: "https://www.chosic.com/free-music/all/" },
    { text: "Creative Commons: By Attribution 3.0 License", href: "http://creativecommons.org/licenses/by/3.0/" },
  ], src: "/audio/elevator-music-lobby-time.mp3" },
] as const;
type ReactionId = (typeof reactionOptions)[number]["id"];
type RoomReaction = { id: string; seat: number; emoji: ReactionId; createdAt: number };
type RoomTreat = { id: string; kind: "coffee" | "cookie" };
const roomTreatStorageKey = "cafe-room-treat";

function isRoomReaction(value: unknown): value is Pick<RoomReaction, "id" | "seat" | "emoji"> {
  if (typeof value !== "object" || value === null) return false;
  const reaction = value as Record<string, unknown>;
  return typeof reaction.id === "string"
    && typeof reaction.seat === "number"
    && Number.isInteger(reaction.seat)
    && reaction.seat >= 1
    && reaction.seat <= 20
    && reactionOptions.some((option) => option.id === reaction.emoji);
}

function parseChatMessage(value: unknown, fallbackUsername = "Cafe friend"): ChatMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.room_id !== "string"
    || typeof row.user_id !== "string" || typeof row.content !== "string"
    || typeof row.created_at !== "string") return null;
  const profile = row.profiles;
  const joinedProfile = Array.isArray(profile) ? profile[0] : profile;
  const username = typeof joinedProfile === "object" && joinedProfile !== null
    && "username" in joinedProfile && typeof joinedProfile.username === "string"
    ? joinedProfile.username
    : fallbackUsername;
  return { id: row.id, room_id: row.room_id, user_id: row.user_id, content: row.content, created_at: row.created_at, username };
}

function isChatMessageIdentity(value: unknown): value is { id: string; user_id: string } {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.user_id === "string";
}

function isChatMessageId(value: unknown): value is { id: string } {
  if (typeof value !== "object" || value === null) return false;
  return typeof (value as Record<string, unknown>).id === "string";
}

function mergeChatMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()]
    .sort((left, right) => Date.parse(left.created_at) - Date.parse(right.created_at));
}

function millisecondsUntilPacificMidnight(now = Date.now()) {
  const timeZone = "America/Los_Angeles";
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
  });
  const parts = Object.fromEntries(formatter.formatToParts(now).map((part) => [part.type, Number(part.value)]));
  const tomorrow = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
  const targetWallTime = Date.UTC(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth(), tomorrow.getUTCDate());
  let candidate = targetWallTime + 8 * 60 * 60 * 1000;
  const candidateParts = Object.fromEntries(formatter.formatToParts(candidate).map((part) => [part.type, Number(part.value)]));
  const representedWallTime = Date.UTC(candidateParts.year, candidateParts.month - 1, candidateParts.day, candidateParts.hour, candidateParts.minute, candidateParts.second);
  candidate += targetWallTime - representedWallTime;
  return Math.max(1000, candidate - now);
}

const demoOccupants: Record<number, Occupant> = {
  2: { name: "Mira", avatar: avatarOptions[1].src, task: "Sketching new ideas", minutes: 24 },
  5: { name: "Theo", avatar: avatarOptions[2].src, task: "Reading chapter 4", minutes: 18 },
  8: { name: "Jules", avatar: avatarOptions[3].src, task: "Finishing the proposal", minutes: 42 },
  11: { name: "Sam", avatar: avatarOptions[4].src, task: "Learning TypeScript", minutes: 31 },
  15: { name: "Ari", avatar: avatarOptions[0].src, task: "Planning the week", minutes: 12 },
};

const backendConfigured = isSupabaseConfigured();

function formatRemaining(occupant: Occupant, now: number) {
  if (!occupant.endsAt) return occupant.minutes ? `${occupant.minutes}:00` : "READY";
  const seconds = Math.max(0, Math.ceil((Date.parse(occupant.endsAt) - now) / 1000));
  if (!seconds) return "DONE";
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function CoffeeCupIcon() {
  return (
    <svg viewBox="0 0 64 72" aria-hidden="true">
      <path d="M17 25h30l-3 36H20z" fill="#f2dfbb" stroke="#67452d" strokeWidth="3" strokeLinejoin="round" />
      <path d="M47 31h5a8 8 0 0 1 0 16h-7" fill="none" stroke="#67452d" strokeWidth="3" />
      <path d="M23 18c-4-5 4-6 0-11m12 11c-4-5 4-6 0-11m12 11c-4-5 4-6 0-11" fill="none" stroke="#a8754e" strokeWidth="3" strokeLinecap="round" />
      <path d="M21 34h23" stroke="#a8754e" strokeWidth="4" strokeLinecap="round" />
      <path d="M23 55h19" stroke="#c18b5f" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function CookieIcon() {
  return (
    <svg viewBox="0 0 64 72" aria-hidden="true">
      <path d="M32 11c4 0 6 4 10 3s7 1 8 5 5 5 4 10 2 7-1 11 0 8-4 10-5 5-10 3-7 2-11-1-8 0-10-4-5-5-3-10-2-7 1-11 0-9 5-11 4-5 11-5Z" fill="#d5a15f" stroke="#67452d" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="25" cy="27" r="3" fill="#67452d" />
      <circle cx="40" cy="24" r="3" fill="#67452d" />
      <circle cx="34" cy="42" r="3" fill="#67452d" />
      <circle cx="22" cy="46" r="2.5" fill="#67452d" />
    </svg>
  );
}

export default function CafeRoom() {
  const [occupants, setOccupants] = useState<Record<number, Occupant>>(() => backendConfigured ? {} : demoOccupants);
  const [selected, setSelected] = useState<number | null>(null);
  const [completionPromptSeat, setCompletionPromptSeat] = useState<number | null>(null);
  const [retakingTask, setRetakingTask] = useState(false);
  const [editingTask, setEditingTask] = useState(false);
  const [selectedAvatar, setSelectedAvatar] = useState<string>(avatarOptions[1].src);
  const [name, setName] = useState("Alex");
  const [task, setTask] = useState("");
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("25");
  const [userId, setUserId] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [backendReady, setBackendReady] = useState(!backendConfigured);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomCapacity, setRoomCapacity] = useState(20);
  const [busy, setBusy] = useState(false);
  const [roomMessage, setRoomMessage] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardRows, setLeaderboardRows] = useState<LeaderboardRow[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState("");
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [welcomeNoticeOpen, setWelcomeNoticeOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const [moderationError, setModerationError] = useState("");
  const [isModerator, setIsModerator] = useState(false);
  const [deletingChatMessageId, setDeletingChatMessageId] = useState<string | null>(null);
  const chatMessagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatOpenRef = useRef(false);
  const currentUserIdRef = useRef<string | null>(null);
  const [reactions, setReactions] = useState<RoomReaction[]>([]);
  const [roomTreat, setRoomTreat] = useState<RoomTreat | null>(null);
  const [localSeat, setLocalSeat] = useState<number | null>(null);
  const [showInitialTaskCards, setShowInitialTaskCards] = useState(!backendConfigured);
  const [revealedTaskSeat, setRevealedTaskSeat] = useState<number | null>(null);
  const [reactionCooldown, setReactionCooldown] = useState(false);
  const reactionChannel = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const reactionCooldownTimer = useRef<number | null>(null);
  const ambienceAudioRef = useRef<HTMLAudioElement | null>(null);
  const ambienceSelectRef = useRef<HTMLDivElement | null>(null);
  const ambienceTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [ambiencePlaying, setAmbiencePlaying] = useState(false);
  const [ambienceTrack, setAmbienceTrack] = useState<string>(ambienceOptions[0].id);
  const [ambienceMenuOpen, setAmbienceMenuOpen] = useState(false);
  const [ambienceVolume, setAmbienceVolume] = useState(0.35);
  const [ambienceError, setAmbienceError] = useState(false);
  const [now, setNow] = useState(Date.now());
  const occupied = Object.keys(occupants).length;
  const availableSeats = Math.max(0, roomCapacity - occupied);
  const displayedRoomMessage = roomMessage || (backendConfigured && backendReady && !userId
    ? "Sign in or make an account to claim a seat!"
    : "");
  const dismissReleasedSeatFlow = useCallback((seat: number) => {
    setCompletionPromptSeat(null);
    setSelected(null);
    setTask("");
    setRetakingTask(false);
    setEditingTask(false);
    setLocalSeat((current) => current === seat ? null : current);
    setOccupants((current) => {
      const occupant = current[seat];
      if (backendConfigured && occupant && occupant.userId !== userId) return current;
      const next = { ...current };
      delete next[seat];
      return next;
    });
    setRoomMessage("Your seat was released after inactivity. Choose an open seat to start another task.");
  }, [userId]);

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.get("type") !== "recovery") return;
    let active = true;
    void createClient().auth.getSession().catch((error: unknown) => {
      console.error("Could not restore the password recovery session from the email link:", error);
    }).finally(() => {
      if (active) window.location.replace(`/reset-password${window.location.search}${window.location.hash}`);
    });
    return () => { active = false; };
  }, []);

  const dismissWelcomeNotice = useCallback(() => {
    setWelcomeNoticeOpen(false);
  }, []);

  useEffect(() => {
    if (window.cafeWelcomeNoticeShown) return;
    window.cafeWelcomeNoticeShown = true;
    setWelcomeNoticeOpen(true);
  }, []);

  useEffect(() => {
    if (!welcomeNoticeOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissWelcomeNotice();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [welcomeNoticeOpen, dismissWelcomeNotice]);

  useEffect(() => {
    try {
      const savedTreat = window.sessionStorage.getItem(roomTreatStorageKey);
      if (savedTreat === "coffee" || savedTreat === "cookie") {
        setRoomTreat({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, kind: savedTreat });
      }
    } catch (error) {
      console.error("The room treat could not be restored for this tab:", error);
    }

    const clearRoomTreat = () => {
      try {
        window.sessionStorage.removeItem(roomTreatStorageKey);
      } catch (error) {
        console.error("The room treat could not be cleared when leaving the app:", error);
      }
    };
    window.addEventListener("pagehide", clearRoomTreat);
    return () => window.removeEventListener("pagehide", clearRoomTreat);
  }, []);

  useEffect(() => {
    const ticker = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(ticker);
  }, []);

  useEffect(() => {
    if (!chatOpen || !backendConfigured || !roomId || !userId) return;
    let active = true;
    setChatLoading(true);
    setChatError("");

    async function loadChatHistory() {
      try {
        const { data, error } = await createClient().from("chat_messages")
          .select("id,room_id,user_id,content,created_at,profiles!chat_messages_user_id_fkey(username)")
          .eq("room_id", roomId)
          .order("created_at", { ascending: false });
        if (!active) return;
        if (error) {
          setChatError(userFacingError(error, "We couldn't load the chat. Please try again."));
          return;
        }
        const rows: unknown[] = data ?? [];
        const parsed = rows.map((row) => parseChatMessage(row)).filter((row): row is ChatMessage => row !== null);
        if (parsed.length !== rows.length) setChatError("Some recent chat messages couldn't be displayed.");
        setChatMessages((current) => mergeChatMessages(current, parsed.reverse()));
      } catch (error) {
        if (active) setChatError(userFacingError(error, "We couldn't load the chat. Please check your connection and try again."));
      } finally {
        if (active) setChatLoading(false);
      }
    }

    void loadChatHistory();
    return () => { active = false; };
  }, [chatOpen, roomId, userId]);

  useEffect(() => {
    if (!backendConfigured || !backendReady || !roomId || !userId) return;
    let active = true;
    let midnightTimer = 0;
    const supabase = createClient();
    setLeaderboardLoading(true);
    setLeaderboardError("");

    async function loadLeaderboard() {
      const { data, error } = await supabase.rpc("get_monthly_task_leaderboard");
      if (!active) return;
      if (error) {
        setLeaderboardError(userFacingError(error, "We couldn't load the leaderboard. Please try again."));
        setLeaderboardLoading(false);
        return;
      }
      setLeaderboardRows((data ?? []) as LeaderboardRow[]);
      setLeaderboardLoading(false);
    }

    const schedulePacificMidnightRefresh = () => {
      midnightTimer = window.setTimeout(() => {
        void loadLeaderboard();
        schedulePacificMidnightRefresh();
      }, millisecondsUntilPacificMidnight() + 500);
    };

    void loadLeaderboard();
    schedulePacificMidnightRefresh();
    const channel = supabase.channel(`leaderboard:${roomId}:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "work_sessions", filter: `room_id=eq.${roomId}` }, () => { void loadLeaderboard(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => { void loadLeaderboard(); })
      .subscribe();

    return () => {
      active = false;
      window.clearTimeout(midnightTimer);
      void supabase.removeChannel(channel);
    };
  }, [backendReady, roomId, userId]);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);

  useEffect(() => {
    if (chatOpen) chatMessagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages, chatOpen]);

  useEffect(() => {
    if (ambienceAudioRef.current) ambienceAudioRef.current.volume = ambienceVolume;
  }, [ambienceVolume]);

  useEffect(() => {
    if (!ambienceMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !ambienceSelectRef.current?.contains(event.target)) setAmbienceMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [ambienceMenuOpen]);

  useEffect(() => () => {
    ambienceAudioRef.current?.pause();
  }, []);

  async function toggleAmbience() {
    const audio = ambienceAudioRef.current;
    if (!audio) return;
    setAmbienceError(false);
    if (!audio.paused) {
      audio.pause();
      setAmbiencePlaying(false);
      return;
    }
    try {
      audio.volume = ambienceVolume;
      await audio.play();
      setAmbiencePlaying(true);
    } catch {
      setAmbiencePlaying(false);
      setAmbienceError(true);
    }
  }

  function chooseAmbience(trackId: string) {
    if (ambienceAudioRef.current) {
      ambienceAudioRef.current.pause();
      ambienceAudioRef.current.currentTime = 0;
    }
    setAmbiencePlaying(false);
    setAmbienceError(false);
    setAmbienceTrack(trackId);
  }

  useEffect(() => {
    if (!backendReady) return;
    setShowInitialTaskCards(true);
    const introTimer = window.setTimeout(() => setShowInitialTaskCards(false), 2600);
    return () => window.clearTimeout(introTimer);
  }, [backendReady]);

  useEffect(() => {
    const cleanup = window.setInterval(() => {
      const cutoff = Date.now() - 2400;
      setReactions((current) => current.filter((reaction) => reaction.createdAt > cutoff));
    }, 300);
    return () => window.clearInterval(cleanup);
  }, []);

  useEffect(() => () => {
    if (reactionCooldownTimer.current !== null) window.clearTimeout(reactionCooldownTimer.current);
  }, []);

  useEffect(() => {
    if (!backendConfigured) return;
    setOccupants((current) => {
      let changed = false;
      const next = { ...current };
      for (const [seat, occupant] of Object.entries(current)) {
        if (occupant.userId === userId) continue;
        if (occupant.task && occupant.endsAt && now - Date.parse(occupant.endsAt) > 12_000) {
          next[Number(seat)] = { ...occupant, task: undefined, endsAt: undefined, status: undefined };
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [now, userId]);

  useEffect(() => {
    if (selected !== null) return;
    const completedSeat = Object.entries(occupants).find(([seat, occupant]) => {
      const isOwnSeat = backendConfigured ? occupant.userId === userId : Number(seat) === localSeat;
      return isOwnSeat
        && Boolean(occupant.task && occupant.endsAt)
        && (occupant.status === "completed" || Date.parse(occupant.endsAt!) <= now);
    });

    if (completedSeat) {
      setCompletionPromptSeat(Number(completedSeat[0]));
    } else if (completionPromptSeat !== null) {
      const currentPromptOccupant = occupants[completionPromptSeat];
      const isOwnSeat = currentPromptOccupant
        && (backendConfigured
          ? currentPromptOccupant.userId === userId
          : completionPromptSeat === localSeat);
      const taskIsStillComplete = isOwnSeat
        && currentPromptOccupant.task
        && currentPromptOccupant.endsAt
        && (currentPromptOccupant.status === "completed" || Date.parse(currentPromptOccupant.endsAt) <= now);
      if (!taskIsStillComplete) setCompletionPromptSeat(null);
    }
  }, [completionPromptSeat, localSeat, now, occupants, selected, userId]);

  useEffect(() => {
    if (selected === null || (!retakingTask && !editingTask)) return;
    const occupant = occupants[selected];
    const stillOwnsSeat = backendConfigured
      ? Boolean(occupant && userId && occupant.userId === userId)
      : Boolean(occupant && localSeat === selected);
    if (!stillOwnsSeat) dismissReleasedSeatFlow(selected);
  }, [dismissReleasedSeatFlow, editingTask, localSeat, occupants, retakingTask, selected, userId]);

  useEffect(() => {
    if (!backendConfigured) return;

    const supabase = createClient();
    let active = true;
    let roomChannel: ReturnType<typeof supabase.channel> | null = null;
    let authSubscription: { unsubscribe: () => void } | null = null;
    let heartbeatTimer: number | null = null;
    let guestRefreshTimer: number | null = null;
    let pageHideHandler: (() => void) | null = null;
    let visibilityChangeHandler: (() => void) | null = null;
    let onlineHandler: (() => void) | null = null;
    let currentRoomId: string | null = null;
    let currentRoomCapacity = 20;
    let authenticated = false;
    let exitAccessToken: string | null = null;
    let heartbeatWarningShown = false;
    let heartbeatInFlight = false;
    const heartbeatWarning = "We're having trouble keeping your seat active. Check your connection and try again.";

    function startGuestRefresh(roomId: string) {
      if (guestRefreshTimer !== null) window.clearInterval(guestRefreshTimer);
      guestRefreshTimer = window.setInterval(() => { void refreshRoom(roomId); }, 5_000);
      if (visibilityChangeHandler) document.removeEventListener("visibilitychange", visibilityChangeHandler);
      visibilityChangeHandler = () => {
        if (document.visibilityState === "visible") void refreshRoom(roomId);
      };
      document.addEventListener("visibilitychange", visibilityChangeHandler);
      if (onlineHandler) window.removeEventListener("online", onlineHandler);
      onlineHandler = () => { void refreshRoom(roomId); };
      window.addEventListener("online", onlineHandler);
    }

    async function sendHeartbeat() {
      if (!active || !authenticated || heartbeatInFlight) return;
      heartbeatInFlight = true;
      try {
        const { error } = await supabase.rpc("heartbeat_cafe_presence");
        if (!active) return;
        if (error) {
          if (!heartbeatWarningShown) setRoomMessage(heartbeatWarning);
          heartbeatWarningShown = true;
          return;
        }
        heartbeatWarningShown = false;
        setRoomMessage((current) => current === heartbeatWarning ? "" : current);
      } catch {
        if (active && !heartbeatWarningShown) setRoomMessage(heartbeatWarning);
        heartbeatWarningShown = true;
      } finally {
        heartbeatInFlight = false;
      }
    }

    async function refreshRoom(roomId: string) {
      if (!authenticated) {
        const { data, error } = await supabase.rpc("get_public_cafe_occupants");
        if (!active) return;
        if (error) {
          setRoomMessage(userFacingError(error, "We couldn't load the café right now. Please try again."));
          return;
        }
        const publicRows = (data ?? []) as unknown as Array<Pick<ProfileRow, "username" | "avatar_id"> & { seat_no: number }>;
        const publicOccupants: Record<number, Occupant> = {};
        for (const occupant of publicRows) {
          const avatar = avatarOptions.find((option) => option.id === occupant.avatar_id) ?? avatarOptions[1];
          publicOccupants[occupant.seat_no] = { name: occupant.username, avatar: avatar.src };
        }
        setOccupants(publicOccupants);
        setRoomMessage("");
        return;
      }

      const [seatResult, profileResult, sessionResult] = await Promise.all([
        supabase.from("seats").select("seat_no,state,occupant_id").eq("room_id", roomId).lte("seat_no", currentRoomCapacity),
        supabase.from("profiles").select("id,username,avatar_id"),
        supabase.from("work_sessions").select("seat_no,user_id,task_name,ends_at,status,finished_at")
          .eq("room_id", roomId)
          .gte("started_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
          .order("started_at", { ascending: false }),
      ]);

      if (!active) return;
      const failure = seatResult.error ?? profileResult.error ?? sessionResult.error;
      if (failure) {
        setRoomMessage(userFacingError(failure, "We couldn't load the café right now. Please try again."));
        return;
      }

      const profileRows = (profileResult.data ?? []) as unknown as ProfileRow[];
      const seatRows = (seatResult.data ?? []) as unknown as SeatRow[];
      const sessionRows = (sessionResult.data ?? []) as unknown as SessionRow[];
      const profileById = new Map(profileRows.map((profile) => [profile.id, profile]));
      const sessionBySeat = new Map<number, SessionRow>();
      const completionCutoff = Date.now() - 12_000;
      for (const session of sessionRows) {
        const finishedAt = session.finished_at ? Date.parse(session.finished_at) : Date.parse(session.ends_at);
        if (session.status === "completed" && finishedAt < completionCutoff && session.user_id !== currentUserIdRef.current) continue;
        if (!sessionBySeat.has(session.seat_no)) sessionBySeat.set(session.seat_no, session);
      }

      const nextOccupants: Record<number, Occupant> = {};
      for (const seat of seatRows) {
        if (!seat.occupant_id || seat.state === "available") continue;
        const profile = profileById.get(seat.occupant_id);
        const session = sessionBySeat.get(seat.seat_no);
        const avatar = avatarOptions.find((option) => option.id === profile?.avatar_id) ?? avatarOptions[1];
        nextOccupants[seat.seat_no] = {
          name: profile?.username ?? "Cafe friend",
          avatar: avatar.src,
          userId: seat.occupant_id,
          task: session?.status === "cancelled" ? undefined : session?.task_name,
          endsAt: session?.status === "cancelled" ? undefined : session?.ends_at,
          status: session?.status === "completed" ? "completed" : "active",
        };
      }
      setOccupants(nextOccupants);
      setRoomMessage("");
    }

    async function connect() {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!active) return;
      if (userError) {
        console.error("The current sign-in state could not be verified; loading the public café preview instead:", userError);
        authenticated = false;
        currentUserIdRef.current = null;
        setUserId(null);
      } else if (userData.user) {
        authenticated = true;
        currentUserIdRef.current = userData.user.id;
        setUserId(userData.user.id);
        const { data: moderator, error: moderatorError } = await supabase.from("chat_moderators")
          .select("user_id")
          .eq("user_id", userData.user.id)
          .maybeSingle();
        if (!active) return;
        if (moderatorError) {
          setModerationError(userFacingError(moderatorError, "We couldn't check chat moderation access."));
        } else {
          setIsModerator(Boolean(moderator));
        }

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select("username,avatar_id")
          .eq("id", userData.user.id)
          .single();
        const profile = profileData as unknown as Pick<ProfileRow, "username" | "avatar_id"> | null;
        if (profileError) setRoomMessage(userFacingError(profileError, "We couldn't load your profile. Please try again."));
        if (profile) {
          setName(profile.username);
          const avatar = avatarOptions.find((option) => option.id === profile.avatar_id);
          if (avatar) setSelectedAvatar(avatar.src);
        }
      }

      const { data: room, error: roomError } = await supabase.from("rooms")
        .select("id,capacity")
        .eq("slug", "cafe-vi")
        .single();
      if (!active) return;
      if (roomError || !room) {
        setRoomMessage(roomError ? userFacingError(roomError, "The café room isn't ready yet. Please try again later.") : "The café room isn't ready yet. Please try again later.");
        setBackendReady(true);
        return;
      }

      currentRoomId = room.id;
      currentRoomCapacity = room.capacity;
      setRoomId(room.id);
      setRoomCapacity(room.capacity);
      if (!authenticated) {
        await refreshRoom(room.id);
        if (!active) return;
        startGuestRefresh(room.id);
        setBackendReady(true);
        return;
      }

      await refreshRoom(room.id);
      if (!active) return;
      roomChannel = supabase.channel(`cafe-room:${room.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "seats", filter: `room_id=eq.${room.id}` }, () => { void refreshRoom(room.id); })
        .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => { void refreshRoom(room.id); })
        .on("postgres_changes", { event: "*", schema: "public", table: "work_sessions", filter: `room_id=eq.${room.id}` }, () => { void refreshRoom(room.id); })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages", filter: `room_id=eq.${room.id}` }, async (event: { new: unknown }) => {
          const payload = event.new;
          if (!isChatMessageIdentity(payload)) return;
          const { data: messageData, error: messageError } = await supabase.from("chat_messages")
            .select("id,room_id,user_id,content,created_at,profiles!chat_messages_user_id_fkey(username)")
            .eq("id", payload.id)
            .single();
          if (!active) return;
          if (messageError) {
            console.error("New chat message could not be loaded:", messageError);
            setChatError(userFacingError(messageError, "A new chat message couldn't be loaded."));
            return;
          }
          const message = parseChatMessage(messageData);
          if (!message) {
            setChatError("A new chat message couldn't be displayed. Please reopen the chat.");
            return;
          }
          setChatMessages((current) => mergeChatMessages(current, [message]));
          if (!chatOpenRef.current && message.user_id !== currentUserIdRef.current) {
            setUnreadChatCount((current) => current + 1);
          }
        })
        .on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_messages" }, (event: { old: unknown }) => {
          if (!isChatMessageId(event.old)) return;
          const deletedId = event.old.id;
          setChatMessages((current) => current.filter((message) => message.id !== deletedId));
        })
        .on("broadcast", { event: "room-reaction" }, ({ payload }: { payload: unknown }) => {
          if (!isRoomReaction(payload)) return;
          const reaction = payload;
          setReactions((current) => [...current.filter((item) => item.id !== reaction.id), {
            id: reaction.id,
            seat: reaction.seat,
            emoji: reaction.emoji,
            createdAt: Date.now(),
          }]);
        })
        .subscribe();
      reactionChannel.current = roomChannel;
      if (authenticated) {
        void sendHeartbeat();
        heartbeatTimer = window.setInterval(() => { void sendHeartbeat(); }, 5_000);
        visibilityChangeHandler = () => {
          if (document.visibilityState === "visible") void sendHeartbeat();
        };
        document.addEventListener("visibilitychange", visibilityChangeHandler);
        onlineHandler = () => { void sendHeartbeat(); };
        window.addEventListener("online", onlineHandler);
        pageHideHandler = () => {
          const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
          const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
          if (!exitAccessToken || !supabaseUrl || !supabaseKey) {
            console.error("The current sign-in session could not be ended on page exit because auth configuration was unavailable.");
            return;
          }
          const supabaseApiUrl = supabaseUrl.replace(/\/+$/, "");
          const headers = {
            apikey: supabaseKey,
            Authorization: `Bearer ${exitAccessToken}`,
          };
          void fetch(`${supabaseApiUrl}/rest/v1/rpc/leave_cafe`, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: "{}",
            keepalive: true,
          }).then((response) => {
            if (!response.ok) console.error("The café seat could not be released on page exit:", response.status);
          }, (error: unknown) => {
            console.error("The café seat could not be released on page exit:", error);
          }).then(() => {
            return fetch(`${supabaseApiUrl}/auth/v1/logout?scope=local`, {
              method: "POST",
              headers,
              keepalive: true,
            });
          }).then((response) => {
            if (!response.ok) console.error("The current sign-in session could not be ended on page exit:", response.status);
          }).catch((error: unknown) => {
            console.error("The current sign-in session could not be ended on page exit:", error);
          });
        };
        window.addEventListener("pagehide", pageHideHandler);
      }
      setBackendReady(true);
    }

    const { data } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      exitAccessToken = session?.access_token ?? null;
      if (event === "SIGNED_OUT" && active) {
        authenticated = false;
        currentUserIdRef.current = null;
        if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
        setUserId(null);
        setIsModerator(false);
        setRoomMessage("");
        void refreshRoom(currentRoomId ?? "");
        startGuestRefresh(currentRoomId ?? "");
      }
    });
    authSubscription = data.subscription;
    void connect();

    return () => {
      active = false;
      authSubscription?.unsubscribe();
      if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
      if (guestRefreshTimer !== null) window.clearInterval(guestRefreshTimer);
      if (visibilityChangeHandler) document.removeEventListener("visibilitychange", visibilityChangeHandler);
      if (onlineHandler) window.removeEventListener("online", onlineHandler);
      if (pageHideHandler) window.removeEventListener("pagehide", pageHideHandler);
      if (roomChannel) void supabase.removeChannel(roomChannel);
      reactionChannel.current = null;
    };
  }, []);

  function toggleChatRoom() {
    const shouldOpen = !chatOpenRef.current;
    chatOpenRef.current = shouldOpen;
    setLeaderboardOpen(false);
    if (shouldOpen) setUnreadChatCount(0);
    setChatOpen(shouldOpen);
  }

  function toggleLeaderboard() {
    const shouldOpen = !leaderboardOpen;
    if (shouldOpen) {
      chatOpenRef.current = false;
      setChatOpen(false);
    }
    setLeaderboardOpen(shouldOpen);
  }

  async function signOut() {
    setSigningOut(true);
    setRoomMessage("");
    try {
      if (userId) {
        const { error: leaveError } = await createClient().rpc("leave_cafe");
        if (leaveError) {
          setRoomMessage(userFacingError(leaveError, "We couldn't release your seat. Please try again before signing out."));
          return;
        }
        setOccupants((current) => Object.fromEntries(
          Object.entries(current).filter(([, occupant]) => occupant.userId !== userId),
        ));
        setLocalSeat(null);
      }

      const { error } = await createClient().auth.signOut({ scope: "local" });
      if (error) {
        setRoomMessage(userFacingError(error, "We couldn't sign you out. Please try again."));
        return;
      }

      setUserId(null);
      setIsModerator(false);
    } catch (error) {
      setRoomMessage(userFacingError(error, "We couldn't sign you out. Please try again."));
    } finally {
      setSigningOut(false);
    }
  }

  async function claimSeat(seat: number) {
    if (occupants[seat] || busy) return;
    setRoomMessage("");
    if (backendConfigured) {
      if (!backendReady || !userId) return;
      setBusy(true);
      try {
        const supabase = createClient();
        const { data: attemptId, error: attemptError } = await supabase.rpc("begin_seat_claim", { p_seat_no: seat });
        if (attemptError) {
          setRoomMessage(userFacingError(attemptError, "failed to claim seat, please try again."));
          return;
        }
        if (typeof attemptId !== "string") {
          setRoomMessage("failed to claim seat, please try again.");
          return;
        }

        await new Promise((resolve) => window.setTimeout(resolve, 250));
        const { error } = await supabase.rpc("claim_seat", { p_seat_no: seat, p_attempt_id: attemptId });
        if (error) {
          setRoomMessage(userFacingError(error, "failed to claim seat, please try again."));
          return;
        }
      } catch (error) {
        setRoomMessage(userFacingError(error, "failed to claim seat, please try again."));
        return;
      } finally {
        setBusy(false);
      }
    }
    setSelected(seat);
  }

  async function cancelSeatClaim() {
    const wasEditingTask = editingTask;
    setSelected(null);
    setTask("");
    setRoomMessage("");
    setEditingTask(false);
    if (wasEditingTask) return;
    if (retakingTask) {
      setRetakingTask(false);
      return;
    }
    if (backendConfigured) {
      const { error } = await createClient().rpc("leave_cafe");
      if (error) setRoomMessage(userFacingError(error, "We couldn't release your seat. Please try again."));
    }
  }

  async function startSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected === null || !name.trim() || !task.trim() || busy) return;
    setRoomMessage("");

    // Read the submitted form values directly and treat an empty unit as zero.
    const submittedTime = new FormData(event.currentTarget);
    const submittedHours = String(submittedTime.get("durationHours") ?? "").trim();
    const submittedMinutes = String(submittedTime.get("durationMinutes") ?? "").trim();
    const hourCount = submittedHours === "" ? 0 : Number(submittedHours);
    const minuteCount = submittedMinutes === "" ? 0 : Number(submittedMinutes);
    if (!Number.isInteger(hourCount) || !Number.isInteger(minuteCount)
      || hourCount < 0 || hourCount > 24 || minuteCount < 0 || minuteCount > 59
      || hourCount * 60 + minuteCount < 1 || hourCount * 60 + minuteCount > 1440) {
      const enteredHours = submittedHours || "0";
      const enteredMinutes = submittedMinutes || "0";
      setRoomMessage(`The entered time (${enteredHours} hours, ${enteredMinutes} minutes) is invalid. Enter a whole duration from 1 minute to 24 hours; for 1 minute, use 0 hours and 1 minute.`);
      return;
    }
    const durationMinutes = hourCount * 60 + minuteCount;
    setLocalSeat(selected);

    if (backendConfigured && userId) {
      const avatar = avatarOptions.find((option) => option.src === selectedAvatar) ?? avatarOptions[1];
      setBusy(true);
      const supabase = createClient();
      const { error: profileError } = await supabase.from("profiles")
        .update({ username: name.trim(), avatar_id: avatar.id })
        .eq("id", userId);
      if (profileError) {
        setBusy(false);
        setRoomMessage(userFacingError(profileError, "We couldn't save your profile. Please try again."));
        return;
      }
      const { data, error } = editingTask
        ? await supabase.rpc("update_work_session", { p_task_name: task.trim(), p_duration_minutes: durationMinutes })
        : await supabase.rpc("start_work_session", { p_task_name: task.trim(), p_duration_minutes: durationMinutes });
      setBusy(false);
      if (error) {
        if (error.message.toLowerCase().includes("seat_required")) {
          dismissReleasedSeatFlow(selected);
          return;
        }
        setRoomMessage(userFacingError(error, "We couldn't start your task. Please check the details and try again."));
        return;
      }
      const session = data as unknown as { ends_at: string };
      setOccupants((current) => ({
        ...current,
        [selected]: { name: name.trim(), avatar: avatar.src, userId, task: task.trim(), endsAt: session.ends_at, status: "active" },
      }));
    } else {
      setOccupants((current) => ({
        ...current,
        [selected]: { name: name.trim(), avatar: selectedAvatar, task: task.trim(), minutes: durationMinutes, endsAt: new Date(Date.now() + durationMinutes * 60_000).toISOString(), status: "active" },
      }));
    }

    setSelected(null);
    setTask("");
    setRetakingTask(false);
    setEditingTask(false);
  }

  function editOwnTask(seat: number) {
    const occupant = occupants[seat];
    if (!occupant || !(backendConfigured ? occupant.userId === userId : seat === localSeat)) return;
    const remaining = occupant.endsAt ? Math.max(1, Math.ceil((new Date(occupant.endsAt).getTime() - Date.now()) / 60_000)) : occupant.minutes ?? 25;
    setTask(occupant.task ?? "");
    setHours(String(Math.floor(remaining / 60)));
    setMinutes(String(remaining % 60));
    setEditingTask(true);
    setRetakingTask(false);
    setSelected(seat);
  }

  async function leaveSeat(seat: number) {
    const occupant = occupants[seat];
    if (backendConfigured) {
      if (!occupant || occupant.userId !== userId) return;
      const { error } = await createClient().rpc("leave_cafe");
      if (error) {
        setRoomMessage(userFacingError(error, "We couldn't release your seat. Please try again."));
        return;
      }
    }
    setOccupants((current) => {
      const next = { ...current };
      delete next[seat];
      return next;
    });
    setLocalSeat((current) => current === seat ? null : current);
  }

  async function startAnotherTask() {
    if (completionPromptSeat === null || busy) return;
    const seat = completionPromptSeat;
    const occupant = occupants[seat];
    const ownsDisplayedSeat = backendConfigured
      ? Boolean(occupant && userId && occupant.userId === userId)
      : Boolean(occupant && localSeat === seat);
    if (!ownsDisplayedSeat) {
      dismissReleasedSeatFlow(seat);
      return;
    }

    if (backendConfigured) {
      if (!userId || !roomId) {
        dismissReleasedSeatFlow(seat);
        return;
      }
      setBusy(true);
      try {
        const supabase = createClient();
        const { error: heartbeatError } = await supabase.rpc("heartbeat_cafe_presence");
        if (heartbeatError) {
          setRoomMessage(userFacingError(heartbeatError, "We couldn't confirm your seat. Please try again."));
          return;
        }
        const { data, error } = await supabase.from("seats")
          .select("seat_no")
          .eq("room_id", roomId)
          .eq("seat_no", seat)
          .eq("occupant_id", userId)
          .eq("state", "occupied")
          .maybeSingle();
        if (error) {
          setRoomMessage(userFacingError(error, "We couldn't confirm your seat. Please try again."));
          return;
        }
        if (!data) {
          dismissReleasedSeatFlow(seat);
          return;
        }
      } catch (error) {
        setRoomMessage(userFacingError(error, "We couldn't confirm your seat. Please try again."));
        return;
      } finally {
        setBusy(false);
      }
    }

    setTask("");
    setRetakingTask(true);
    setCompletionPromptSeat(null);
    setSelected(seat);
  }

  async function leaveAfterTaskCompletion() {
    if (completionPromptSeat === null || busy) return;
    const seat = completionPromptSeat;
    setCompletionPromptSeat(null);
    setBusy(true);
    try {
      await leaveSeat(seat);
    } finally {
      setBusy(false);
    }
  }

  async function sendChatMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = chatDraft.trim();
    if (!content || content.length > 500 || chatBusy || !roomId || !userId) return;
    setChatBusy(true);
    setChatError("");
    try {
      const { data, error } = await createClient().from("chat_messages")
        .insert({ room_id: roomId, user_id: userId, content })
        .select("id,room_id,user_id,content,created_at,profiles!chat_messages_user_id_fkey(username)")
        .single();
      if (error) {
        setChatError(userFacingError(error, "We couldn't send your message. Please try again."));
        return;
      }
      const message = parseChatMessage(data, name.trim() || "Cafe friend");
      if (!message) {
        setChatError("Your message was sent, but couldn't be displayed. Please reopen the chat.");
        setChatDraft("");
        return;
      }
      setChatMessages((current) => mergeChatMessages(current, [message]));
      setChatDraft("");
    } catch (error) {
      setChatError(userFacingError(error, "We couldn't send your message. Please check your connection and try again."));
    } finally {
      setChatBusy(false);
    }
  }

  async function deleteChatMessage(messageId: string) {
    if (!isModerator || deletingChatMessageId) return;
    setDeletingChatMessageId(messageId);
    setChatError("");
    try {
      const { data, error } = await createClient().from("chat_messages")
        .delete()
        .eq("id", messageId)
        .select("id")
        .single();
      if (error) {
        setChatError(userFacingError(error, "We couldn't delete that chat message. Please try again."));
        return;
      }
      if (!data) {
        setChatError("That message was not deleted. Your moderator access may have changed.");
        return;
      }
      setChatMessages((current) => current.filter((message) => message.id !== messageId));
    } catch (error) {
      setChatError(userFacingError(error, "We couldn't delete that chat message. Please check your connection and try again."));
    } finally {
      setDeletingChatMessageId(null);
    }
  }

  function getOwnSeat() {
    if (!backendConfigured) return localSeat;
    const ownOccupant = Object.entries(occupants).find(([, occupant]) => occupant.userId === userId);
    return ownOccupant ? Number(ownOccupant[0]) : null;
  }

  function sendReaction(emoji: ReactionId) {
    if (reactionCooldown) return;
    const ownSeat = getOwnSeat();
    if (ownSeat === null) return;
    setReactionCooldown(true);
    reactionCooldownTimer.current = window.setTimeout(() => {
      setReactionCooldown(false);
      reactionCooldownTimer.current = null;
    }, 1000);
    const reaction: RoomReaction = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, seat: ownSeat, emoji, createdAt: Date.now() };
    setReactions((current) => [...current, reaction]);
    void reactionChannel.current?.send({ type: "broadcast", event: "room-reaction", payload: reaction });
  }

  function showRoomTreat(kind: RoomTreat["kind"]) {
    if (getOwnSeat() === null) return;
    setRoomTreat({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, kind });
    try {
      window.sessionStorage.setItem(roomTreatStorageKey, kind);
    } catch (error) {
      console.error("The room treat could not be saved for this tab:", error);
    }
  }

  return (
    <main className={styles.page}>
      <header className={`${styles.topbar} cafe-banner`}>
        <div className={styles.topLeft}>
          <Link className={styles.profile} href="/profile" aria-label="Profile">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7v1H4z" />
            </svg>
          </Link>
          <button
            type="button"
            className={styles.infoButton}
            onClick={() => setWelcomeNoticeOpen(true)}
            aria-label="About Cafe-Vi"
            title="About Cafe-Vi"
          >
            i
          </button>
        </div>
        <div className={styles.bannerActions}>
          <div className={styles.chatDock}>
            <button
              type="button"
              className={`${styles.chatTab} ${styles.leaderboardTab} ${leaderboardOpen ? styles.chatTabOpen : ""}`}
              onClick={toggleLeaderboard}
              aria-expanded={leaderboardOpen}
              aria-controls="cafe-leaderboard-panel"
            >Leaderboard</button>
            <section className={styles.leaderboardPanel} id="cafe-leaderboard-panel" aria-label="Monthly task streak leaderboard" hidden={!leaderboardOpen}>
              <header className={styles.leaderboardHeader}>
                <div className={styles.leaderboardTitle}>
                  <h2>Monthly leaderboard</h2>
                  <p>{new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/Los_Angeles" }).format(now)}</p>
                </div>
              </header>
              <div className={styles.leaderboardContent} aria-live="polite">
                {!backendConfigured ? <p className={styles.leaderboardNotice}>Connect the café database to view the live leaderboard.</p>
                  : !userId ? <p className={styles.leaderboardNotice}>Sign in to view this month&apos;s leaderboard.</p>
                    : !backendReady ? <p className={styles.leaderboardNotice}>Connecting to the café…</p>
                      : leaderboardLoading && leaderboardRows.length === 0 ? <p className={styles.leaderboardNotice}>Loading the leaderboard…</p>
                        : leaderboardError ? <p className={styles.leaderboardNotice} role="alert">{leaderboardError}</p>
                          : leaderboardRows.length === 0 ? <p className={styles.leaderboardNotice}>No completed task days this month yet.</p>
                            : <ol className={styles.leaderboardList}>
                              {leaderboardRows.map((row) => {
                                const avatar = avatarOptions.find((option) => option.id === row.avatar_id) ?? avatarOptions[1];
                                return <li className={styles.leaderboardEntry} key={row.leaderboard_rank}>
                                  <span className={styles.leaderboardRank}>{row.leaderboard_rank}</span>
                                  <Image className={styles.leaderboardAvatar} src={avatar.src} alt="" width={34} height={34} />
                                  <span className={styles.leaderboardName}>{row.username}</span>
                                  <span className={styles.leaderboardStreak}>{row.daily_task_streak} {row.daily_task_streak === 1 ? "day" : "days"}</span>
                                </li>;
                              })}
                            </ol>}
              </div>
              <p className={styles.leaderboardFootnote}>Complete at least one task session each day to extend your streak.</p>
            </section>
          </div>
          <div className={styles.chatDock}>
            <button
              type="button"
              className={`${styles.chatTab} ${chatOpen ? styles.chatTabOpen : ""}`}
              onClick={toggleChatRoom}
              aria-expanded={chatOpen}
              aria-controls="cafe-chat-panel"
            >
              Chatroom
              {unreadChatCount > 0 && <span className={styles.chatUnreadBadge} aria-label={`${unreadChatCount} new ${unreadChatCount === 1 ? "message" : "messages"}`} aria-live="polite">{unreadChatCount > 99 ? "99+" : unreadChatCount}</span>}
            </button>
            <section className={styles.chatPanel} id="cafe-chat-panel" aria-label="Chatroom" hidden={!chatOpen}>
              <header className={styles.chatHeader}>
                <div>
                  <h2>Chatroom</h2>
                  <p>A cozy little place to say hello.</p>
                </div>
              </header>
              <p className={styles.chatModerationNotice}>Chats will be moderated and deleted if inappropriate, be mindful!</p>
              <div className={styles.chatMessages} role="log" aria-live="polite" aria-relevant="additions text">
                {!backendConfigured ? (
                  <p className={styles.chatNotice}>Connect the café account to join the live chat.</p>
                ) : !backendReady ? (
                  <p className={styles.chatNotice}>Opening the chat…</p>
                ) : !userId ? (
                  <p className={styles.chatNotice}>Sign in to join the conversation.</p>
                ) : chatLoading && chatMessages.length === 0 ? (
                  <p className={styles.chatNotice}>Gathering the latest messages…</p>
                ) : chatMessages.length ? (
                  chatMessages.map((message) => {
                    const ownMessage = message.user_id === userId;
                    return <div key={message.id} className={`${styles.chatMessage} ${ownMessage ? styles.chatOwn : styles.chatOther}`}>
                      <span className={styles.chatUsername}>{message.username}</span>
                      <div className={styles.chatBubbleRow}>
                        <p className={styles.chatBubble}>{message.content}</p>
                        {isModerator && <button
                          type="button"
                          className={styles.chatDelete}
                          disabled={deletingChatMessageId !== null}
                          onClick={() => void deleteChatMessage(message.id)}
                          aria-label={`Delete message from ${message.username}`}
                          title={`Delete message from ${message.username}`}
                        >×</button>}
                      </div>
                    </div>;
                  })
                ) : (
                  <p className={styles.chatNotice}>It&apos;s quiet here. Say hello!</p>
                )}
                <div ref={chatMessagesEndRef} />
              </div>
              {(chatError || moderationError) && <p className={styles.chatError} role="alert">{chatError || moderationError}</p>}
              {backendConfigured && userId && <form className={styles.chatForm} onSubmit={(event) => void sendChatMessage(event)}>
                <input
                  value={chatDraft}
                  onChange={(event) => setChatDraft(event.target.value)}
                  maxLength={500}
                  aria-label="Write a chat message"
                  placeholder="Write a little message…"
                />
                <button type="submit" disabled={!chatDraft.trim() || chatBusy}>{chatBusy ? "…" : "Send"}</button>
              </form>}
            </section>
          </div>
          <div className={styles.topRight}>
            <span className={styles.capacity}><b className={styles.vacancyCount}>{availableSeats}</b><span>SEATS<br />AVAILABLE</span></span>
            {userId ? (
              <button className={styles.signIn} type="button" onClick={() => void signOut()} disabled={signingOut}>
                {signingOut ? "SIGNING OUT..." : "SIGN OUT"}
              </button>
            ) : (
              <Link className={styles.signIn} href="/login">SIGN IN / SIGN UP</Link>
            )}
          </div>
        </div>
      </header>

      <section className={styles.intro}>
        <Image className={styles.cafeSign} src="/brand/cafeViSign.png" alt="Cafe-Vi" width={1600} height={600} priority />
        <div className={styles.tagSlot} aria-hidden="true" />
      </section>

      <div className={styles.roomStage}>
      <section className={styles.room} id="room" aria-label="Shared café seating">
        <div className={styles.wallLeft} aria-hidden="true" />
        <div className={styles.wallRight} aria-hidden="true" />
        <svg className={styles.windowLightStreams} viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="leftWindowLight" x1="0" y1="0" x2="0.35" y2="1">
              <stop offset="0" stopColor="#fff0bd" stopOpacity=".36" />
              <stop offset=".48" stopColor="#ffe6a5" stopOpacity=".20" />
              <stop offset="1" stopColor="#ffe6a5" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="rightWindowLight" x1="1" y1="0" x2="0.65" y2="1">
              <stop offset="0" stopColor="#fff0bd" stopOpacity=".36" />
              <stop offset=".48" stopColor="#ffe6a5" stopOpacity=".20" />
              <stop offset="1" stopColor="#ffe6a5" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M160 285 L405 162 L535 525 L365 600 Z" fill="url(#leftWindowLight)" />
          <path d="M215 270 L266 244 L465 584 L414 610 Z" fill="url(#leftWindowLight)" opacity=".65" />
          <path d="M595 162 L840 285 L635 600 L465 525 Z" fill="url(#rightWindowLight)" />
          <path d="M734 244 L785 270 L586 610 L535 584 Z" fill="url(#rightWindowLight)" opacity=".65" />
        </svg>
        <svg className={styles.wallWindows} viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <g vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round">
            <path d="M150 190 L420 55 L420 155 L150 300 Z" fill="#f6df91" stroke="#50371f" strokeWidth="16" />
            <path d="M150 190 L420 55 L420 155 L150 300 Z" fill="none" stroke="#bd8748" strokeWidth="7" />
            <path d="M285 123 L285 228 M152 245 L418 105" fill="none" stroke="#704824" strokeWidth="9" />
            <path d="M580 55 L850 190 L850 300 L580 155 Z" fill="#f6df91" stroke="#50371f" strokeWidth="16" />
            <path d="M580 55 L850 190 L850 300 L580 155 Z" fill="none" stroke="#bd8748" strokeWidth="7" />
            <path d="M715 123 L715 228 M582 105 L848 245" fill="none" stroke="#704824" strokeWidth="9" />
          </g>
        </svg>
        <svg className={styles.wallTrim} viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <path d="M 0 410 L 500 140 L 1000 410" fill="none" stroke="#67452d" strokeWidth="10" vectorEffect="non-scaling-stroke" />
          <path d="M 500 0 L 1000 250 L 1000 750 L 500 1000 L 0 750 L 0 250 Z" fill="none" stroke="#67452d" strokeWidth="10" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className={`${styles.frameCluster} ${styles.frameClusterLeft}`} aria-hidden="true">
          <span className={`${styles.emptyFrame} ${styles.frameRust}`} />
          <span className={`${styles.emptyFrame} ${styles.frameGreen}`} />
          <span className={`${styles.emptyFrame} ${styles.frameBrown}`} />
        </div>
        <div className={`${styles.frameCluster} ${styles.frameClusterRight}`} aria-hidden="true">
          <span className={`${styles.emptyFrame} ${styles.frameBrown}`} />
          <span className={`${styles.emptyFrame} ${styles.frameRust}`} />
        </div>
        <svg className={`${styles.hangingPlant} ${styles.hangingPlantLeft}`} viewBox="0 0 100 150" aria-hidden="true">
          <path d="M50 0v30M35 30h30" fill="none" stroke="#67452d" strokeWidth="3" strokeLinecap="round" />
          <path d="M35 30h30l-5 24H40z" fill="#a8754e" stroke="#67452d" strokeWidth="2" strokeLinejoin="round" />
          <path d="M43 52c-1 16-5 31-4 62M50 53c1 20 0 39 1 65M57 52c3 18 7 37 6 62M47 54c-5 17-10 32-10 49M54 54c7 15 12 30 12 45" fill="none" stroke="#526742" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M42 64c-9-8-13 0-6 5 3 2 5 0 6-5Zm-1 13c-9-7-13 1-6 5 3 2 5 0 6-5Zm-1 14c-8-6-12 1-5 5 3 1 5-1 5-5Zm12-28c-8-8-13 0-6 5 3 2 5 0 6-5Zm0 15c-9-7-13 1-6 5 3 2 5 0 6-5Zm1 15c-8-7-12 1-5 5 3 2 5 0 5-5Zm11-27c9-7 13 1 6 5-3 2-5 0-6-5Zm1 14c9-7 13 1 6 5-3 2-5 0-6-5Zm0 14c8-6 12 1 5 5-3 1-5-1-5-5Zm-27-1c-8-6-12 1-5 5 3 1 5-1 5-5Zm29 1c8-6 12 1 5 5-3 1-5-1-5-5Z" fill="#87966b" stroke="#40553a" strokeWidth="1" strokeLinejoin="round" />
          <path d="M44 57c-2 17-3 36-2 79m5-80c-2 23-3 41-2 71m11-73c1 25 2 45 4 76m3-73c4 22 5 38 6 63M49 58c-7 21-9 37-10 59M55 58c8 19 11 35 13 55" fill="none" stroke="#526742" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M43 73c-5-5-9-2-6 2 2 2 4 1 6-2Zm-1 12c-6-4-9 0-5 3 2 1 4 0 5-3Zm0 13c-5-4-8 0-4 3 2 1 4 0 4-3Zm0 13c-5-3-7 1-3 3 2 1 3 0 3-3Zm5-39c-5-5-9-2-6 2 2 2 4 1 6-2Zm-1 13c-6-4-9 0-5 3 2 1 4 0 5-3Zm1 14c-5-4-8 0-4 3 2 1 4 0 4-3Zm0 13c-4-3-7 1-3 3 2 1 3 0 3-3Zm9-38c5-4 8 0 4 3-2 1-4 0-4-3Zm2 13c6-4 9 0 5 3-2 1-4 0-5-3Zm1 14c5-4 8 0 4 3-2 1-4 0-4-3Zm1 13c4-3 7 1 3 3-2 1-3 0-3-3Zm-6-51c5-4 8 0 4 3-2 1-4 0-4-3Zm9 17c6-4 9 0 5 3-2 1-4 0-5-3Zm2 14c5-4 8 0 4 3-2 1-4 0-4-3Z" fill="#a2b47b" stroke="#617c50" strokeWidth=".7" strokeLinejoin="round" />
          <path d="M38 43h24" stroke="#d7a66e" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <svg className={`${styles.hangingPlant} ${styles.hangingPlantRight}`} viewBox="0 0 100 150" aria-hidden="true">
          <path d="M50 0v30M35 30h30" fill="none" stroke="#67452d" strokeWidth="3" strokeLinecap="round" />
          <path d="M35 30h30l-5 24H40z" fill="#a8754e" stroke="#67452d" strokeWidth="2" strokeLinejoin="round" />
          <path d="M43 52c-1 16-5 31-4 62M50 53c1 20 0 39 1 65M57 52c3 18 7 37 6 62M47 54c-5 17-10 32-10 49M54 54c7 15 12 30 12 45" fill="none" stroke="#526742" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M42 64c-9-8-13 0-6 5 3 2 5 0 6-5Zm-1 13c-9-7-13 1-6 5 3 2 5 0 6-5Zm-1 14c-8-6-12 1-5 5 3 1 5-1 5-5Zm12-28c-8-8-13 0-6 5 3 2 5 0 6-5Zm0 15c-9-7-13 1-6 5 3 2 5 0 6-5Zm1 15c-8-7-12 1-5 5 3 2 5 0 5-5Zm11-27c9-7 13 1 6 5-3 2-5 0-6-5Zm1 14c9-7 13 1 6 5-3 2-5 0-6-5Zm0 14c8-6 12 1 5 5-3 1-5-1-5-5Zm-27-1c-8-6-12 1-5 5 3 1 5-1 5-5Zm29 1c8-6 12 1 5 5-3 1-5-1-5-5Z" fill="#87966b" stroke="#40553a" strokeWidth="1" strokeLinejoin="round" />
          <path d="M44 57c-2 17-3 36-2 79m5-80c-2 23-3 41-2 71m11-73c1 25 2 45 4 76m3-73c4 22 5 38 6 63M49 58c-7 21-9 37-10 59M55 58c8 19 11 35 13 55" fill="none" stroke="#526742" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M43 73c-5-5-9-2-6 2 2 2 4 1 6-2Zm-1 12c-6-4-9 0-5 3 2 1 4 0 5-3Zm0 13c-5-4-8 0-4 3 2 1 4 0 4-3Zm0 13c-5-3-7 1-3 3 2 1 3 0 3-3Zm5-39c-5-5-9-2-6 2 2 2 4 1 6-2Zm-1 13c-6-4-9 0-5 3 2 1 4 0 5-3Zm1 14c-5-4-8 0-4 3 2 1 4 0 4-3Zm0 13c-4-3-7 1-3 3 2 1 3 0 3-3Zm9-38c5-4 8 0 4 3-2 1-4 0-4-3Zm2 13c6-4 9 0 5 3-2 1-4 0-5-3Zm1 14c5-4 8 0 4 3-2 1-4 0-4-3Zm1 13c4-3 7 1 3 3-2 1-3 0-3-3Zm-6-51c5-4 8 0 4 3-2 1-4 0-4-3Zm9 17c6-4 9 0 5 3-2 1-4 0-5-3Zm2 14c5-4 8 0 4 3-2 1-4 0-4-3Z" fill="#a2b47b" stroke="#617c50" strokeWidth=".7" strokeLinejoin="round" />
          <path d="M38 43h24" stroke="#d7a66e" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <svg className={`${styles.cornerPlant} ${styles.cornerPlantLeft}`} viewBox="0 0 120 130" aria-hidden="true">
          <path d="M60 90C47 77 29 76 19 67 11 60 16 50 25 51 15 43 19 32 29 31 38 30 43 41 44 50 41 36 49 27 57 31 68 36 65 55 60 90Zm0 0C56 69 52 50 54 36 56 24 68 22 73 32 82 25 91 31 87 42 99 40 103 51 96 59 103 69 88 81 60 90Zm0 0C71 75 84 64 96 62 108 60 112 71 103 77 111 86 103 96 93 93 86 103 72 98 60 90Z" fill="#87966b" stroke="#40553a" strokeWidth="2" strokeLinejoin="round" />
          <path d="M34 43c3-2 6 1 6 5l-2 5c-4-1-6-5-4-10Zm28-6c4-2 7 1 7 5l-2 5c-4-1-6-5-5-10Zm25 29c4-1 6 2 5 5l-3 4c-4-1-5-4-2-9Z" fill="#617c50" />
          <path d="M31 40c5 4 8 9 11 15m16-13c1 12 1 28 2 48m32-17c-9 5-19 11-32 17" fill="none" stroke="#b5c78b" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M32 54c3 2 5 5 6 8m16-24c3 2 5 5 6 9m26 27c4-2 7-3 10-3" fill="none" stroke="#617c50" strokeWidth="3" strokeLinecap="round" />
          <path d="M42 86h36l-5 34H47z" fill="#a8754e" stroke="#67452d" strokeWidth="2" strokeLinejoin="round" />
          <path d="M40 86h40v8H40z" fill="#c18b5f" stroke="#67452d" strokeWidth="2" />
          <path d="M49 103h22" stroke="#d7a66e" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <svg className={`${styles.cornerPlant} ${styles.cornerPlantRight}`} viewBox="0 0 120 130" aria-hidden="true">
          <path d="M60 90C47 77 29 76 19 67 11 60 16 50 25 51 15 43 19 32 29 31 38 30 43 41 44 50 41 36 49 27 57 31 68 36 65 55 60 90Zm0 0C56 69 52 50 54 36 56 24 68 22 73 32 82 25 91 31 87 42 99 40 103 51 96 59 103 69 88 81 60 90Zm0 0C71 75 84 64 96 62 108 60 112 71 103 77 111 86 103 96 93 93 86 103 72 98 60 90Z" fill="#87966b" stroke="#40553a" strokeWidth="2" strokeLinejoin="round" />
          <path d="M34 43c3-2 6 1 6 5l-2 5c-4-1-6-5-4-10Zm28-6c4-2 7 1 7 5l-2 5c-4-1-6-5-5-10Zm25 29c4-1 6 2 5 5l-3 4c-4-1-5-4-2-9Z" fill="#617c50" />
          <path d="M31 40c5 4 8 9 11 15m16-13c1 12 1 28 2 48m32-17c-9 5-19 11-32 17" fill="none" stroke="#b5c78b" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M32 54c3 2 5 5 6 8m16-24c3 2 5 5 6 9m26 27c4-2 7-3 10-3" fill="none" stroke="#617c50" strokeWidth="3" strokeLinecap="round" />
          <path d="M42 86h36l-5 34H47z" fill="#a8754e" stroke="#67452d" strokeWidth="2" strokeLinejoin="round" />
          <path d="M40 86h40v8H40z" fill="#c18b5f" stroke="#67452d" strokeWidth="2" />
          <path d="M49 103h22" stroke="#d7a66e" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <svg className={`${styles.cornerPlant} ${styles.cornerPlantBack}`} viewBox="0 0 120 130" aria-hidden="true">
          <path d="M60 90C47 77 29 76 19 67 11 60 16 50 25 51 15 43 19 32 29 31 38 30 43 41 44 50 41 36 49 27 57 31 68 36 65 55 60 90Zm0 0C56 69 52 50 54 36 56 24 68 22 73 32 82 25 91 31 87 42 99 40 103 51 96 59 103 69 88 81 60 90Zm0 0C71 75 84 64 96 62 108 60 112 71 103 77 111 86 103 96 93 93 86 103 72 98 60 90Z" fill="#87966b" stroke="#40553a" strokeWidth="2" strokeLinejoin="round" />
          <path d="M34 43c3-2 6 1 6 5l-2 5c-4-1-6-5-4-10Zm28-6c4-2 7 1 7 5l-2 5c-4-1-6-5-5-10Zm25 29c4-1 6 2 5 5l-3 4c-4-1-5-4-2-9Z" fill="#617c50" />
          <path d="M31 40c5 4 8 9 11 15m16-13c1 12 1 28 2 48m32-17c-9 5-19 11-32 17" fill="none" stroke="#b5c78b" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M32 54c3 2 5 5 6 8m16-24c3 2 5 5 6 9m26 27c4-2 7-3 10-3" fill="none" stroke="#617c50" strokeWidth="3" strokeLinecap="round" />
          <path d="M42 86h36l-5 34H47z" fill="#a8754e" stroke="#67452d" strokeWidth="2" strokeLinejoin="round" />
          <path d="M40 86h40v8H40z" fill="#c18b5f" stroke="#67452d" strokeWidth="2" />
          <path d="M49 103h22" stroke="#d7a66e" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <div className={styles.tables}>
          {roomTables.map((table) => (
            <div key={table.id} className={`${styles.tableGroup} ${styles[`table${table.type}`]} ${styles[`position${table.position}`]}`}>
              <div className={styles.table}><span>✿</span><span className={styles.tableCup}>◌</span></div>
              {table.seatIds.filter((seat) => seat <= roomCapacity).map((seat, seatIndex) => {
                const occupant = occupants[seat];
                  const isOwnTask = Boolean(occupant && (backendConfigured ? occupant.userId === userId : seat === localSeat));
                  const taskCardVisible = isOwnTask || showInitialTaskCards || revealedTaskSeat === seat;
                return <div key={seat} className={`${styles.seat} ${styles[`seatPosition${seatIndex + 1}`]} ${occupant ? styles.taken : styles.available}`}>
                    {occupant ? <div
                      className={`${styles.person} ${isOwnTask ? styles.ownPerson : ""}`}
                      title={`${occupant.name}${occupant.task ? ` — ${occupant.task}` : ""}`}
                      aria-label={occupant.task ? `${occupant.name}. Task: ${occupant.task}. Remaining ${formatRemaining(occupant, now)}.` : occupant.name}
                      tabIndex={occupant.task ? 0 : undefined}
                      onMouseEnter={() => { if (occupant.task) setRevealedTaskSeat(seat); }}
                      onMouseLeave={(event) => { if (!event.currentTarget.contains(document.activeElement)) setRevealedTaskSeat((current) => current === seat ? null : current); }}
                      onFocus={() => { if (occupant.task) setRevealedTaskSeat(seat); }}
                      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !event.currentTarget.matches(":hover")) setRevealedTaskSeat((current) => current === seat ? null : current); }}
                    >
                      {reactions.filter((reaction) => reaction.seat === seat).map((reaction) => {
                        const emoji = reactionOptions.find((option) => option.id === reaction.emoji)!;
                        return <span className={styles.reactionBubble} key={reaction.id}><Image src={emoji.src} alt={emoji.label} width={54} height={54} /></span>;
                      })}
                      {isOwnTask && roomTreat && <span className={styles.roomTreatBubble} key={roomTreat.id} aria-hidden="true">{roomTreat.kind === "coffee" ? <CoffeeCupIcon /> : <CookieIcon />}</span>}
                      {occupant.task && <div className={`${styles.taskCard} ${taskCardVisible ? styles.taskCardVisible : ""}`} aria-hidden={!taskCardVisible}>
                        <span className={styles.taskName}>{occupant.task}</span>
                        <span className={styles.taskTime}>{occupant.status === "completed" ? "DONE" : formatRemaining(occupant, now)}</span>
                        {isOwnTask && occupant.status === "active" && <button type="button" className={styles.editTask} onClick={(event) => { event.stopPropagation(); editOwnTask(seat); }} aria-label="Edit your task" title="Edit task"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m3 14.8-.8 3 3-.8L16.8 5.4a1.4 1.4 0 0 0-2-2L3 14.8Z"/><path d="m13.8 4.4 2 2"/></svg></button>}
                      </div>}
                      <span className={styles.avatar}><Image src={occupant.avatar} alt="" width={58} height={58} /></span>
                      <span className={styles.personName}>{occupant.name}</span>
                      {(!backendConfigured || occupant.userId === userId) && <button className={styles.leave} onClick={() => void leaveSeat(seat)} aria-label={`Leave seat ${seat}`}>×</button>}
                    </div> : <button className={styles.emptySeat} disabled={backendConfigured && (!backendReady || !userId)} onClick={() => void claimSeat(seat)} aria-label={`Claim available seat ${seat}`}><span>+</span></button>}
                </div>;
              })}
            </div>
          ))}
        </div>
        <div className={styles.treatStation}>
          <div className={`${styles.table} ${styles.treatTable}`}>
            <button type="button" onClick={() => showRoomTreat("cookie")} disabled={getOwnSeat() === null} aria-label="Enjoy a cookie" title={getOwnSeat() === null ? "Claim a seat to enjoy treats" : "Enjoy a cookie"}><CookieIcon /></button>
            <button type="button" onClick={() => showRoomTreat("coffee")} disabled={getOwnSeat() === null} aria-label="Enjoy a coffee" title={getOwnSeat() === null ? "Claim a seat to enjoy treats" : "Enjoy a coffee"}><CoffeeCupIcon /></button>
          </div>
        </div>
        <div className={styles.roomFooter}>
          <span>✦ &nbsp;A GOOD DAY TO BEGIN</span>
        </div>
      </section>
      </div>
      <div className={styles.ambienceControl}>
        <audio ref={ambienceAudioRef} src={ambienceOptions.find((option) => option.id === ambienceTrack)?.src ?? ambienceOptions[0].src} loop preload="none" onPlay={() => setAmbiencePlaying(true)} onPause={() => setAmbiencePlaying(false)} onError={() => setAmbienceError(true)} />
        <div className={styles.ambienceSelectLabel} ref={ambienceSelectRef}>
          <span>CHOOSE AUDIO</span>
          <button type="button" ref={ambienceTriggerRef} className={styles.ambienceSelectButton} aria-label="Choose audio" aria-haspopup="listbox" aria-expanded={ambienceMenuOpen} aria-controls="cafe-audio-options" onClick={() => setAmbienceMenuOpen((open) => !open)}>
            <span>{ambienceOptions.find((option) => option.id === ambienceTrack)?.label}</span><span aria-hidden="true">⌃</span>
          </button>
          {ambienceMenuOpen && <div className={styles.ambienceOptions} id="cafe-audio-options" role="listbox" aria-label="Audio choices">
            {ambienceOptions.map((option, index) => <button key={option.id} type="button" role="option" aria-selected={ambienceTrack === option.id} className={styles.ambienceOption} onClick={() => { chooseAmbience(option.id); setAmbienceMenuOpen(false); ambienceTriggerRef.current?.focus(); }} onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const options = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role='option']");
                const nextIndex = (index + (event.key === "ArrowDown" ? 1 : ambienceOptions.length - 1)) % ambienceOptions.length;
                options?.[nextIndex]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setAmbienceMenuOpen(false);
                ambienceTriggerRef.current?.focus();
              }
            }}>{option.label}<small>{option.credit}</small></button>)}
          </div>}
        </div>
        <details className={styles.ambienceCredits}>
          <summary>Track credits</summary>
          <div className={styles.ambienceCreditsList}>
            {ambienceOptions.map((option) => <section key={option.id}>
              <b>{option.label}</b>
              <p>{option.credits.map((credit, index) => <span key={`${option.id}-credit-${index}`}>
                {credit.href ? <a href={credit.href} target="_blank" rel="noreferrer">{credit.text}</a> : credit.text}{index < option.credits.length - 1 ? " · " : ""}
              </span>)}</p>
            </section>)}
          </div>
        </details>
        <div className={styles.ambienceActions}>
          <button type="button" className={styles.ambienceToggle} onClick={() => void toggleAmbience()} aria-label={ambiencePlaying ? "Pause café ambience" : "Play café ambience"} aria-pressed={ambiencePlaying}>
            <span aria-hidden="true">{ambiencePlaying ? "Ⅱ" : "▶"}</span><span>{ambiencePlaying ? "PAUSE" : "PLAY"}</span>
          </button>
          <label className={styles.ambienceVolume}>
            <span>VOL</span>
            <input type="range" min="0" max="1" step="0.01" value={ambienceVolume} onChange={(event) => setAmbienceVolume(Number(event.target.value))} aria-label="Ambience volume" />
          </label>
        </div>
        {ambienceError && <span className={styles.ambienceError} role="status">Audio could not be played</span>}
      </div>

      <aside className={styles.emojiPanel} aria-label="Room reactions">
        <span className={styles.emojiPanelTitle}>SEND A REACTION</span>
        <div className={styles.emojiButtons}>{reactionOptions.map((emoji) => <button key={emoji.id} type="button" onClick={() => sendReaction(emoji.id)} disabled={reactionCooldown || (backendConfigured ? !Object.values(occupants).some((occupant) => occupant.userId === userId) : localSeat === null)} aria-label={emoji.label} title={reactionCooldown ? "Please wait a moment before sending another reaction" : emoji.label}><Image src={emoji.src} alt="" width={38} height={38} /></button>)}</div>
      </aside>

      {completionPromptSeat === null && selected === null && (availableSeats <= 0
        ? <p className={styles.roomFullNotice} role="status" aria-live="polite">The room is now full</p>
        : displayedRoomMessage && <p className={styles.roomMessage} role="status">{displayedRoomMessage}</p>)}

      {welcomeNoticeOpen && <div className={styles.welcomeBackdrop}>
        <div className={`${styles.welcomeTreat} ${styles.welcomeDrink}`} aria-hidden="true">
          <svg viewBox="0 0 64 72">
            <path d="M17 25h30l-3 36H20z" fill="#f2dfbb" stroke="#67452d" strokeWidth="3" strokeLinejoin="round" />
            <path d="M47 31h5a8 8 0 0 1 0 16h-7" fill="none" stroke="#67452d" strokeWidth="3" />
            <path d="M23 18c-4-5 4-6 0-11m12 11c-4-5 4-6 0-11m12 11c-4-5 4-6 0-11" fill="none" stroke="#a8754e" strokeWidth="3" strokeLinecap="round" />
            <path d="M21 34h23" stroke="#a8754e" strokeWidth="4" strokeLinecap="round" />
            <path d="M23 55h19" stroke="#c18b5f" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
        <div className={`${styles.welcomeTreat} ${styles.welcomePastry}`} aria-hidden="true">
          <svg viewBox="0 0 76 58">
            <path d="M10 40c2-16 13-27 28-27s26 11 28 27c-7 6-16 9-28 9S17 46 10 40Z" fill="#d5a15f" stroke="#67452d" strokeWidth="3" strokeLinejoin="round" />
            <path d="M22 39c1-10 7-18 16-21m0 22c1-12 6-20 14-22m-4 24c2-8 6-13 12-15" fill="none" stroke="#f2d69a" strokeWidth="4" strokeLinecap="round" />
            <path d="M18 45c11 5 29 6 41 0" fill="none" stroke="#a8754e" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
        <section className={styles.welcomeNotice} role="dialog" aria-modal="true" aria-labelledby="welcomeTitle" aria-describedby="welcomeDescription">
          <p className={styles.welcomeEyebrow}>WELCOME TO CAFE-VI</p>
          <h1 id="welcomeTitle">A cozy place to focus together.</h1>
          <p id="welcomeDescription">Cafe-Vi is a shared virtual café for focused work sessions. Pick a seat, set a task and timer, and settle in alongside other café guests.</p>
          <div className={styles.welcomeGuides}>
            <div>
              <div className={styles.welcomeGuideVisual}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <path d="M12 30h24v7H12zM16 30V19h16v11M15 37v4m18-4v4" />
                  <path d="M37 10v10m-5-5h10" />
                </svg>
                <span className={styles.welcomeNumber}>01</span>
              </div>
              <p><b>Claim a seat</b>Choose any open seat marked with a +. Sign in or create an account first, then enter your task and focus duration.</p>
            </div>
            <div>
              <div className={styles.welcomeGuideVisual}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <circle cx="24" cy="17" r="8" />
                  <path d="M9 41c1-8 7-13 15-13s14 5 15 13z" />
                  <circle cx="37" cy="11" r="6" />
                  <path d="m34.5 11 1.7 1.7 3.4-3.5" />
                </svg>
                <span className={styles.welcomeNumber}>02</span>
              </div>
              <p><b>Edit your profile</b>Use the profile icon in the upper-left corner to change your username or avatar. Sign in to save your profile.</p>
            </div>
            <div>
              <div className={styles.welcomeGuideVisual}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <circle cx="24" cy="25" r="16" />
                  <path d="M24 15v11l8 5M18 5h12M24 5v4" />
                  <path d="M36 9l3 3" />
                </svg>
                <span className={styles.welcomeNumber}>03</span>
              </div>
              <p><b>Focus together</b>Work on your own task, keep your session timer running, and enjoy the company of others in the room.</p>
            </div>
            <div>
              <div className={styles.welcomeGuideVisual}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <path d="M18 32c0-3 3.6-5.5 8-5.5s8 1.5 8 4.5-3.6 5.5-8 5.5-8-1.5-8-4.5Zm14-2V10l7-2v3l-4 1v18" />
                </svg>
                <span className={styles.welcomeNumber}>04</span>
              </div>
              <p><b>Set the sound</b>Choose background noise and adjust the volume to create a focus-friendly atmosphere.</p>
            </div>
            <div>
              <div className={styles.welcomeGuideVisual}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <path d="M8 10h32v24H21l-9 7v-7H8z" />
                  <path d="M15 19h18m-18 7h12" />
                </svg>
                <span className={styles.welcomeNumber}>05</span>
              </div>
              <p><b>Take a chat break</b>Open the Chatroom tab to say hello and chat with other café guests between focus sessions.</p>
            </div>
            <div>
              <div className={styles.welcomeGuideVisual}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <rect x="8" y="10" width="32" height="30" rx="3" />
                  <path d="M15 7v7m18-7v7M8 18h32M15 25h5m8 0h5m-18 7h5m8 0h5" />
                </svg>
                <span className={styles.welcomeNumber}>06</span>
              </div>
              <p><b>Track your café days</b>Visit your profile calendar to review work time and leave a daily note, or check the Leaderboard tab for this month&apos;s top task streaks.</p>
            </div>
          </div>
          <button className={styles.welcomeDismiss} type="button" onClick={dismissWelcomeNotice} autoFocus>Enter the cafe</button>
        </section>
      </div>}

      {completionPromptSeat !== null && selected === null && <div className={styles.backdrop}>
        <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="completionPromptTitle">
          <h2 id="completionPromptTitle">Would you like to start another task?</h2>
          <p className={styles.smallNote}>You can keep your seat for another focus session, or leave the cafe.</p>
          {roomMessage && <p className={styles.smallNote} role="alert">{roomMessage}</p>}
          <div className={styles.completionActions}>
            <button className={styles.startButton} type="button" onClick={() => void startAnotherTask()} disabled={busy}>{busy ? "CHECKING YOUR SEAT…" : <>YES, START ANOTHER TASK <span>↗</span></>}</button>
            <button className={styles.leaveCafeButton} type="button" onClick={() => void leaveAfterTaskCompletion()} disabled={busy}>NO, LEAVE THE CAFE</button>
          </div>
        </section>
      </div>}

      {selected !== null && <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) void cancelSeatClaim(); }}>
        <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="dialogTitle">
          <button className={styles.close} onClick={() => void cancelSeatClaim()} aria-label="Close">×</button>
          <h2 id="dialogTitle">{editingTask ? "Edit your task" : "Task for this session"}</h2>
          {roomMessage && <p className={styles.formError} role="alert">{roomMessage}</p>}
          <form onSubmit={(event) => void startSession(event)}>
            <label>Your name<input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} /></label>
            <label>What are you working on?<input autoFocus value={task} maxLength={80} placeholder="A small thing, a big thing…" onChange={(event) => setTask(event.target.value)} /></label>
            <div className={styles.dialogRow}>
              <div className={styles.durationControl}>
                <span>Focus time</span>
                <div className={styles.durationInputs}>
                  <label>Hours<input name="durationHours" type="number" inputMode="numeric" min="0" max="24" step="1" value={hours} onChange={(event) => setHours(event.target.value)} /></label>
                  <span aria-hidden="true">:</span>
                  <label>Minutes<input name="durationMinutes" type="number" inputMode="numeric" min="0" max="59" step="1" value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
                </div>
                <small>Whole numbers · leave either field blank to count it as 0</small>
              </div>
            </div>
            <button className={styles.startButton} type="submit" disabled={!name.trim() || !task.trim() || busy}>{busy ? "SAVING…" : editingTask ? "SAVE CHANGES" : "TAKE A SEAT"} <span>↗</span></button>
          </form>
          <p className={styles.smallNote}>{backendConfigured ? "Your seat and timer sync with everyone in the café." : "Local preview only — your session stays on this device."}</p>
        </section>
      </div>}
    </main>
  );
}
