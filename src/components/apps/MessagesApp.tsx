import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Hash,
  MessageSquare,
  Send,
  Plus,
  Search,
  ChevronLeft,
  Pencil,
  Trash2,
  Reply,
  SmilePlus,
  RefreshCw,
  Check,
  X,
  Users,
  UserPlus,
  WifiOff,
  ShieldCheck,
  ShieldAlert,
  Crown,
  Eye,
  Lock,
  Ban,
  Clock,
} from 'lucide-react';
import { sound } from '../../services/sound';
import { cookieService } from '../../services/cookieService';
import {
  ModerationAccessStatus,
  emitModerationStatus,
  emitRemoteControlCommand,
  fetchAccessStatus,
  formatBlockRemaining,
  type RemoteControlCommand,
} from '../../services/userTelemetryClient';

export interface ChatMessage {
  id: string;
  clientMsgId?: string;
  roomId: string;
  senderId: string;
  senderHandle: string;
  senderColor: string;
  text: string;
  replyToId?: string | null;
  reactions: Record<string, string[]>;
  createdAt: number;
  editedAt?: number | null;
  deletedAt?: number | null;
  pending?: boolean;
}

export interface ChatRoom {
  id: string;
  kind: 'channel' | 'dm';
  name: string;
  customName?: string;
  topic: string;
  createdBy: string;
  createdAt: number;
  participants?: string[];
  participantHandles?: Record<string, string>;
  lastMessageAt: number;
}

export interface OnlinePeer {
  clientId: string;
  handle: string;
  statusText: string;
  avatarColor: string;
  connectedAt: number;
  activeConnections: number;
}

interface StoredIdentity {
  clientId: string;
  handle: string;
  statusText: string;
}

interface MessagesAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

const IDENTITY_STORAGE_KEY = 'novaos_messages_identity_v1';
const QUICK_EMOJIS = ['👍', '❤️', '🔥', '👀', '✅', '🎉'];

function createRandomHex(bytesLen: number): string {
  const bytes = new Uint8Array(bytesLen);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytesLen; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function saveIdentity(identity: StoredIdentity) {
  const serialized = JSON.stringify(identity);
  try {
    localStorage.setItem(IDENTITY_STORAGE_KEY, serialized);
  } catch {
    // ignore
  }
  cookieService.setCookie(IDENTITY_STORAGE_KEY, serialized, 3650);
}

function loadOrCreateIdentity(): StoredIdentity {
  const chosenCookieUsername = cookieService.getChosenUsername();
  const candidates: Array<string | null> = [];
  try {
    candidates.push(localStorage.getItem(IDENTITY_STORAGE_KEY));
  } catch {
    // ignore
  }
  candidates.push(cookieService.getCookie(IDENTITY_STORAGE_KEY));

  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as Partial<StoredIdentity>;
      if (parsed.clientId && (chosenCookieUsername || parsed.handle)) {
        const restored: StoredIdentity = {
          clientId: String(parsed.clientId).slice(0, 64),
          handle: String(chosenCookieUsername || parsed.handle).slice(0, 32),
          statusText: String(parsed.statusText || 'Available').slice(0, 48),
        };
        saveIdentity(restored);
        return restored;
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const idHex = createRandomHex(6);
  const fresh: StoredIdentity = {
    clientId: `usr_${idHex}`,
    handle: chosenCookieUsername || `Member-${idHex.slice(0, 4).toUpperCase()}`,
    statusText: 'Available',
  };
  saveIdentity(fresh);
  return fresh;
}

function formatMessageTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDateDivider(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const parts = clean.split(/[\s_-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const MessagesApp: React.FC<MessagesAppProps> = ({ onNotify }) => {
  const initialIdentity = useMemo(() => loadOrCreateIdentity(), []);
  const [self, setSelf] = useState<{
    clientId: string;
    handle: string;
    statusText: string;
    avatarColor: string;
  }>({
    ...initialIdentity,
    avatarColor: '#38bdf8',
  });

  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });

  const [isAdminBroadcast, setIsAdminBroadcast] = useState(false);
  const [confirmPurgeArmed, setConfirmPurgeArmed] = useState(false);

  const [wsState, setWsState] = useState<'connecting' | 'connected' | 'reconnecting' | 'offline'>('connecting');
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [messagesByRoom, setMessagesByRoom] = useState<Record<string, ChatMessage[]>>({});
  const [peers, setPeers] = useState<OnlinePeer[]>([]);
  const [typingByRoom, setTypingByRoom] = useState<Record<string, Array<{ clientId: string; handle: string }>>>({});
  const [unreadByRoom, setUnreadByRoom] = useState<Record<string, number>>({});
  const [activeRoomId, setActiveRoomId] = useState<string>('channel:general');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [moderationStatus, setModerationStatus] = useState<ModerationAccessStatus | null>(null);
  const [moderationNowTs, setModerationNowTs] = useState<number>(() => Date.now());

  // Responsive layout detection (< 640px switches between directory panel & active thread)
  const containerRef = useRef<HTMLDivElement>(null);
  const [isCompactLayout, setIsCompactLayout] = useState(false);
  const [mobilePane, setMobilePane] = useState<'rooms' | 'thread'>('rooms');

  // Navigation & creation UI state
  const [sidebarFilter, setSidebarFilter] = useState('');
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelTopic, setNewChannelTopic] = useState('');
  const [showCreateDmModal, setShowCreateDmModal] = useState(false);
  const [targetDmUserId, setTargetDmUserId] = useState('');
  const [selectedDmPeerIds, setSelectedDmPeerIds] = useState<string[]>([]);
  const [dmGroupName, setDmGroupName] = useState('');
  const [dmAddBaseRoomId, setDmAddBaseRoomId] = useState<string | null>(null);
  const [adminIncludeSelfInDm, setAdminIncludeSelfInDm] = useState(true);

  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [draftHandle, setDraftHandle] = useState(initialIdentity.handle);
  const [draftStatus, setDraftStatus] = useState(initialIdentity.statusText);

  // Composer & message action state
  const [draftMessage, setDraftMessage] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [emojiMenuMessageId, setEmojiMenuMessageId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [focusedMessageId, setFocusedMessageId] = useState<string | null>(null);

  // Refs synced for WS event handler closures
  const wsRef = useRef<WebSocket | null>(null);
  const isMountedRef = useRef(true);
  const wasDeletedRef = useRef(false);
  const isAuthenticatedRef = useRef(false);
  const pendingQueueRef = useRef<Array<{ event: string; payload: unknown }>>([]);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOpenRoomRef = useRef<string | null>(null);
  const activeRoomIdRef = useRef(activeRoomId);
  const selfRef = useRef(self);
  const roomsRef = useRef(rooms);
  const lastTypingEmitRef = useRef<number>(0);
  const stopTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const messageRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  useEffect(() => {
    selfRef.current = self;
  }, [self]);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  // Listen for admin activation & one-time username selection
  useEffect(() => {
    const onAdminGranted = () => {
      setIsAdmin(true);
      try {
        localStorage.setItem('novaos_messages_admin', 'true');
      } catch {}
      sendSocketEvent('admin:activate', { isAdmin: true });
      onNotify?.('⚡ Admin Access Unlocked! You can inspect all DMs, delete any message, and broadcast alerts.', 'success');
    };
    const onUsernameChanged = () => {
      const next = cookieService.getChosenUsername();
      if (next) {
        setSelf((prev) => ({ ...prev, handle: next }));
        setDraftHandle(next);
        sendSocketEvent('auth:join', {
          clientId: selfRef.current.clientId,
          handle: next,
          statusText: selfRef.current.statusText,
          isAdmin: localStorage.getItem('novaos_messages_admin') === 'true',
        });
      }
    };
    window.addEventListener('novaos:admin-granted', onAdminGranted);
    window.addEventListener('novaos:username-changed', onUsernameChanged);
    return () => {
      window.removeEventListener('novaos:admin-granted', onAdminGranted);
      window.removeEventListener('novaos:username-changed', onUsernameChanged);
    };
  }, [onNotify]);

  useEffect(() => {
    const onModUpdated = (e: Event) => {
      const detail = (e as CustomEvent<ModerationAccessStatus>).detail;
      if (detail) {
        setModerationStatus(detail);
      }
    };
    window.addEventListener('novaos:moderation-updated', onModUpdated);
    return () => window.removeEventListener('novaos:moderation-updated', onModUpdated);
  }, []);

  useEffect(() => {
    const activeTimed = [
      moderationStatus?.hardBlocked,
      moderationStatus?.messagingBlocked,
      moderationStatus?.softBlocked,
      moderationStatus?.partialBlocked,
      moderationStatus?.usernameViolation,
    ].find((b) => b && b.durationMode === 'timed' && b.expiresAt);
    if (!activeTimed || !activeTimed.expiresAt) return;
    const expiry = activeTimed.expiresAt;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setModerationNowTs(now);
      if (now >= expiry) {
        void fetchAccessStatus();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [moderationStatus]);

  // Monitor container width so narrow windows & touch screens get single-pane navigation
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setIsCompactLayout(entry.contentRect.width < 640);
      }
    });
    ro.observe(el);
    setIsCompactLayout(el.clientWidth < 640);
    return () => ro.disconnect();
  }, []);

  const sendSocketEvent = useCallback((event: string, payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && isAuthenticatedRef.current) {
      ws.send(JSON.stringify({ event, payload }));
      return true;
    }
    pendingQueueRef.current.push({ event, payload });
    return false;
  }, []);

  const getRoomParticipants = useCallback(
    (room: ChatRoom): Array<{ clientId: string; handle: string; isSelf: boolean }> => {
      const participants = room.participants || [];
      return participants.map((pid) => {
        const live = peers.find((p) => p.clientId === pid);
        const handle =
          pid === selfRef.current.clientId
            ? selfRef.current.handle
            : live?.handle || room.participantHandles?.[pid] || pid;
        return {
          clientId: pid,
          handle,
          isSelf: pid === selfRef.current.clientId,
        };
      });
    },
    [peers]
  );

  const getRoomDisplayName = useCallback(
    (room: ChatRoom): string => {
      if (room.kind === 'channel') return `#${room.name}`;
      if (room.customName) return room.customName;
      const members = getRoomParticipants(room);
      if (members.length === 0) return room.name;
      const others =
        members.some((m) => m.isSelf) && members.length > 1
          ? members.filter((m) => !m.isSelf)
          : members;
      return others.map((m) => m.handle).join(', ') || room.name;
    },
    [getRoomParticipants]
  );

  const connectWebSocket = useCallback(() => {
    if (!isMountedRef.current) return;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    const existing = wsRef.current;
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/messages/ws`;
    setWsState(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      setWsState('offline');
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      if (!isMountedRef.current || wsRef.current !== ws) {
        ws.close();
        return;
      }
      isAuthenticatedRef.current = false;
      const currentIdentity = loadOrCreateIdentity();
      const currentAdmin = localStorage.getItem('novaos_messages_admin') === 'true';
      ws.send(
        JSON.stringify({
          event: 'auth:join',
          payload: {
            clientId: currentIdentity.clientId,
            handle: currentIdentity.handle,
            statusText: currentIdentity.statusText,
            isAdmin: currentAdmin,
          },
        })
      );
    };

    ws.onmessage = (ev) => {
      if (!isMountedRef.current || typeof ev.data !== 'string') return;
      let packet: { event?: string; payload?: any };
      try {
        packet = JSON.parse(ev.data);
      } catch {
        return;
      }
      const { event, payload } = packet || {};
      if (!event) return;

      if (event === 'init:state') {
        isAuthenticatedRef.current = true;
        reconnectAttemptRef.current = 0;
        setWsState('connected');
        setErrorBanner(null);

        const incomingAdmin = payload?.isAdmin !== undefined ? Boolean(payload.isAdmin) : isAdmin;
        if (payload?.isAdmin !== undefined) {
          setIsAdmin(incomingAdmin);
        }

        let shouldEnforceRename = false;
        if (payload?.moderation) {
          const mod = payload.moderation as ModerationAccessStatus;
          setModerationStatus(mod);
          emitModerationStatus(mod);
          shouldEnforceRename = Boolean(
            mod.requiresRename &&
              (!incomingAdmin || mod.explicitUsernameViolation || Boolean(mod.usernameRuleViolation))
          );
          if (shouldEnforceRename) {
            cookieService.clearUsernameForViolation(payload?.self?.handle);
          }
        }

        if (payload?.self) {
          setSelf(payload.self);
          setDraftHandle(payload.self.handle);
          setDraftStatus(payload.self.statusText);
          if (!shouldEnforceRename) {
            saveIdentity({
              clientId: payload.self.clientId,
              handle: payload.self.handle,
              statusText: payload.self.statusText,
            });
          }
        }

        const nextRooms: ChatRoom[] = Array.isArray(payload?.rooms) ? payload.rooms : [];
        setRooms(nextRooms);
        setMessagesByRoom((prev) => {
          const incoming: Record<string, ChatMessage[]> = payload?.messages || {};
          const merged: Record<string, ChatMessage[]> = { ...incoming };
          for (const [rid, prevList] of Object.entries(prev)) {
            const localPending = prevList.filter((m) => m.pending);
            if (localPending.length > 0) {
              const target = [...(merged[rid] || [])];
              for (const pm of localPending) {
                if (!target.some((sm) => sm.clientMsgId && sm.clientMsgId === pm.clientMsgId)) {
                  target.push(pm);
                }
              }
              merged[rid] = target;
            }
          }
          return merged;
        });
        setPeers(Array.isArray(payload?.peers) ? payload.peers : []);
        setTypingByRoom(payload?.typing || {});

        setActiveRoomId((cur) => {
          if (pendingOpenRoomRef.current && nextRooms.some((r) => r.id === pendingOpenRoomRef.current)) {
            const target = pendingOpenRoomRef.current;
            pendingOpenRoomRef.current = null;
            return target;
          }
          if (cur && nextRooms.some((r) => r.id === cur)) return cur;
          return nextRooms[0]?.id || 'channel:general';
        });

        while (pendingQueueRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
          const item = pendingQueueRef.current.shift();
          if (item) {
            ws.send(JSON.stringify(item));
          }
        }
        return;
      }

      if (event === 'messages:purged') {
        setMessagesByRoom((prev) => {
          const cleared: Record<string, ChatMessage[]> = {};
          for (const rid of Object.keys(prev)) {
            cleared[rid] = [];
          }
          return cleared;
        });
        setRooms((prev) => prev.map((r) => ({ ...r, lastMessageAt: 0 })));
        setUnreadByRoom({});
        setReplyTo(null);
        setEditingMessageId(null);
        onNotify?.(
          payload?.reason ||
            '🕒 12:00 AM HST Daily Purge: All messages erased (DM threads & channels kept intact).',
          'info'
        );
        return;
      }

      if (event === 'profile:ack') {
        if (payload?.clientId) {
          setSelf(payload);
          setDraftHandle(payload.handle);
          setDraftStatus(payload.statusText);
          saveIdentity({
            clientId: payload.clientId,
            handle: payload.handle,
            statusText: payload.statusText,
          });
        }
        return;
      }

      if (event === 'presence:update') {
        setPeers(Array.isArray(payload?.peers) ? payload.peers : []);
        return;
      }

      if (event === 'room:created' || event === 'room:updated') {
        const room: ChatRoom | undefined = payload?.room;
        if (!room) return;
        setRooms((prev) => {
          const idx = prev.findIndex((r) => r.id === room.id);
          if (idx === -1) return [...prev, room];
          const copy = [...prev];
          copy[idx] = room;
          return copy;
        });
        setMessagesByRoom((prev) => (prev[room.id] ? prev : { ...prev, [room.id]: [] }));
        if (
          event === 'room:created' &&
          (pendingOpenRoomRef.current === room.id ||
            (pendingOpenRoomRef.current === '__NEXT_DM__' && room.kind === 'dm'))
        ) {
          pendingOpenRoomRef.current = null;
          setActiveRoomId(room.id);
          setUnreadByRoom((u) => ({ ...u, [room.id]: 0 }));
          setMobilePane('thread');
        }
        return;
      }

      if (event === 'room:deleted') {
        const deletedRoomId = String(payload?.roomId || '').trim();
        if (!deletedRoomId) return;
        setRooms((prev) => prev.filter((r) => r.id !== deletedRoomId));
        setMessagesByRoom((prev) => {
          if (!(deletedRoomId in prev)) return prev;
          const next = { ...prev };
          delete next[deletedRoomId];
          return next;
        });
        if (activeRoomIdRef.current === deletedRoomId) {
          setActiveRoomId('channel:general');
        }
        return;
      }

      if (event === 'message:created') {
        const msg: ChatMessage | undefined = payload?.message;
        if (!msg) return;

        setMessagesByRoom((prev) => {
          const curList = prev[msg.roomId] || [];
          const existingIdx = curList.findIndex(
            (m) => m.id === msg.id || (msg.clientMsgId && m.clientMsgId === msg.clientMsgId)
          );
          let nextList: ChatMessage[];
          if (existingIdx !== -1) {
            nextList = [...curList];
            nextList[existingIdx] = { ...msg, pending: false };
          } else {
            nextList = [...curList, { ...msg, pending: false }];
          }
          return { ...prev, [msg.roomId]: nextList };
        });

        setRooms((prev) =>
          prev.map((r) => (r.id === msg.roomId ? { ...r, lastMessageAt: Math.max(r.lastMessageAt, msg.createdAt) } : r))
        );

        const isFromOther = msg.senderId !== selfRef.current.clientId;
        const isBackgroundRoom = msg.roomId !== activeRoomIdRef.current;
        if (isFromOther && isBackgroundRoom) {
          setUnreadByRoom((prev) => ({
            ...prev,
            [msg.roomId]: (prev[msg.roomId] || 0) + 1,
          }));
          sound.playNotification();
          const targetRoom = roomsRef.current.find((r) => r.id === msg.roomId);
          const roomLabel = targetRoom
            ? targetRoom.kind === 'channel'
              ? `#${targetRoom.name}`
              : (targetRoom.participants?.length || 0) > 2
              ? targetRoom.customName || targetRoom.name
              : msg.senderHandle
            : 'Messages';
          onNotify?.(`${msg.senderHandle} in ${roomLabel}: ${msg.text.slice(0, 60)}`, 'info');
        }
        return;
      }

      if (event === 'message:updated') {
        const msg: ChatMessage | undefined = payload?.message;
        if (!msg) return;
        setMessagesByRoom((prev) => {
          const curList = prev[msg.roomId] || [];
          const idx = curList.findIndex((m) => m.id === msg.id);
          if (idx === -1) return prev;
          const copy = [...curList];
          copy[idx] = msg;
          return { ...prev, [msg.roomId]: copy };
        });
        return;
      }

      if (event === 'typing:update') {
        const { roomId, users } = payload || {};
        if (roomId && Array.isArray(users)) {
          setTypingByRoom((prev) => ({ ...prev, [roomId]: users }));
        }
        return;
      }

      if (event === 'moderation:update') {
        const mod = payload as ModerationAccessStatus;
        setModerationStatus(mod);
        emitModerationStatus(mod);
        const shouldEnforceRename = Boolean(
          mod?.requiresRename &&
            (!isAdmin || mod.explicitUsernameViolation || Boolean(mod.usernameRuleViolation))
        );
        if (shouldEnforceRename) {
          cookieService.clearUsernameForViolation(mod.forcedHandle);
        }
        return;
      }

      if (event === 'control:command' && payload) {
        emitRemoteControlCommand(payload as RemoteControlCommand);
        return;
      }

      if (event === 'moderation:blocked') {
        setErrorBanner(payload?.message || 'Action blocked by moderation policy.');
        void fetchAccessStatus();
        return;
      }

      if (event === 'account:renamed') {
        const nextHandle = String(payload?.username || '').trim();
        if (nextHandle) {
          cookieService.forceRename(nextHandle);
          setSelf((prev) => {
            const updated = { ...prev, handle: nextHandle };
            saveIdentity({
              clientId: updated.clientId,
              handle: nextHandle,
              statusText: updated.statusText,
            });
            return updated;
          });
          setDraftHandle(nextHandle);
        }
        return;
      }

      if (event === 'account:deleted') {
        wasDeletedRef.current = true;
        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        cookieService.wipeDeletedAccountSession();
        try {
          ws.close(1000, 'Account deleted');
        } catch {}
        return;
      }

      if (event === 'error') {
        setErrorBanner(payload?.message || 'Server request error');
      }
    };

    ws.onclose = () => {
      wsRef.current = null;
      isAuthenticatedRef.current = false;
      if (!isMountedRef.current || wasDeletedRef.current) return;

      const attempt = reconnectAttemptRef.current + 1;
      reconnectAttemptRef.current = attempt;
      setWsState(attempt > 1 ? 'offline' : 'reconnecting');

      const delay = Math.min(1000 * Math.pow(1.5, attempt), 10000);
      reconnectTimerRef.current = setTimeout(() => {
        connectWebSocket();
      }, delay);
    };

    ws.onerror = () => {
      // onclose handles reconnect cleanly
    };
  }, [onNotify]);

  useEffect(() => {
    isMountedRef.current = true;
    connectWebSocket();

    const onBrowserOnline = () => {
      connectWebSocket();
    };
    window.addEventListener('online', onBrowserOnline);

    return () => {
      isMountedRef.current = false;
      window.removeEventListener('online', onBrowserOnline);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (stopTypingTimerRef.current) clearTimeout(stopTypingTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connectWebSocket]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) || rooms[0] || null,
    [rooms, activeRoomId]
  );

  const activeMessages = useMemo(
    () => (activeRoom ? messagesByRoom[activeRoom.id] || [] : []),
    [messagesByRoom, activeRoom]
  );

  useEffect(() => {
    const el = timelineScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeRoom?.id, activeMessages.length]);

  useEffect(() => {
    if (activeRoom?.id) {
      setUnreadByRoom((prev) => (prev[activeRoom.id] ? { ...prev, [activeRoom.id]: 0 } : prev));
    }
  }, [activeRoom?.id]);

  useEffect(() => {
    if (!emojiMenuMessageId) return;
    const close = () => setEmojiMenuMessageId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [emojiMenuMessageId]);

  const handleSelectRoom = (roomId: string) => {
    sound.playClick();
    setActiveRoomId(roomId);
    setUnreadByRoom((prev) => ({ ...prev, [roomId]: 0 }));
    setReplyTo(null);
    setEditingMessageId(null);
    setEmojiMenuMessageId(null);
    if (isCompactLayout) {
      setMobilePane('thread');
    }
  };

  const isUsernameLocked = cookieService.hasChosenUsername();

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const nextHandle = isUsernameLocked
      ? self.handle
      : draftHandle.trim().slice(0, 32) || self.handle;
    const nextStatus = draftStatus.trim().slice(0, 48) || 'Available';
    sound.playClick();
    saveIdentity({
      clientId: self.clientId,
      handle: nextHandle,
      statusText: nextStatus,
    });
    sendSocketEvent('profile:update', { handle: nextHandle, statusText: nextStatus });
    setShowProfileEditor(false);
    onNotify?.(
      isUsernameLocked ? 'Updated status message' : `Updated profile handle to ${nextHandle}`,
      'success'
    );
  };

  const handleCreateChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newChannelName
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    if (!cleaned) {
      setErrorBanner('Enter a valid channel name (letters or numbers).');
      return;
    }
    sound.playClick();
    const expectedId = `channel:${cleaned}`;
    pendingOpenRoomRef.current = expectedId;
    sendSocketEvent('channel:create', { name: cleaned, topic: newChannelTopic.trim() });
    setNewChannelName('');
    setNewChannelTopic('');
    setShowCreateChannel(false);
  };

  const openNewDmModal = (baseRoomId: string | null = null) => {
    sound.playClick();
    setDmAddBaseRoomId(baseRoomId);
    setSelectedDmPeerIds([]);
    setTargetDmUserId('');
    setDmGroupName('');
    setAdminIncludeSelfInDm(true);
    setShowCreateDmModal(true);
  };

  const toggleDmPeerSelection = (clientId: string) => {
    setSelectedDmPeerIds((prev) =>
      prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId]
    );
  };

  const handleCreateDm = (e: React.FormEvent) => {
    e.preventDefault();
    const typedEntries = targetDmUserId
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const combinedTargets = Array.from(new Set([...selectedDmPeerIds, ...typedEntries]));
    if (combinedTargets.length === 0) {
      setErrorBanner('Select or enter at least one person to add to the DM.');
      return;
    }

    sound.playClick();
    pendingOpenRoomRef.current = '__NEXT_DM__';

    if (dmAddBaseRoomId) {
      sendSocketEvent('dm:add_participants', {
        roomId: dmAddBaseRoomId,
        targetClientIds: combinedTargets,
        name: dmGroupName.trim() || undefined,
      });
    } else if (isAdmin && !adminIncludeSelfInDm) {
      if (combinedTargets.length < 2) {
        setErrorBanner('Select at least 2 participants when creating a DM without yourself.');
        pendingOpenRoomRef.current = null;
        return;
      }
      sendSocketEvent('dm:admin_open', {
        participantIds: combinedTargets,
        name: dmGroupName.trim() || undefined,
      });
    } else {
      sendSocketEvent('dm:open', {
        participantIds: Array.from(new Set([self.clientId, ...combinedTargets])),
        name: dmGroupName.trim() || undefined,
      });
    }

    setTargetDmUserId('');
    setSelectedDmPeerIds([]);
    setDmGroupName('');
    setDmAddBaseRoomId(null);
    setShowCreateDmModal(false);
  };

  const handleOpenDmWithPeer = (peer: OnlinePeer) => {
    if (peer.clientId === self.clientId) {
      setShowProfileEditor(true);
      return;
    }
    sound.playClick();
    const dmId = `dm:${[self.clientId, peer.clientId].sort().join('__')}`;
    pendingOpenRoomRef.current = dmId;
    sendSocketEvent('dm:open', { targetClientId: peer.clientId, targetHandle: peer.handle });
  };

  const emitTypingStop = useCallback(
    (roomId: string) => {
      if (stopTypingTimerRef.current) {
        clearTimeout(stopTypingTimerRef.current);
        stopTypingTimerRef.current = null;
      }
      lastTypingEmitRef.current = 0;
      sendSocketEvent('typing:stop', { roomId });
    },
    [sendSocketEvent]
  );

  const handleDraftChange = (value: string) => {
    setDraftMessage(value);
    if (!activeRoom) return;
    if (!value.trim()) {
      emitTypingStop(activeRoom.id);
      return;
    }
    const now = Date.now();
    if (now - lastTypingEmitRef.current > 2000) {
      lastTypingEmitRef.current = now;
      sendSocketEvent('typing:start', { roomId: activeRoom.id });
    }
    if (stopTypingTimerRef.current) clearTimeout(stopTypingTimerRef.current);
    stopTypingTimerRef.current = setTimeout(() => {
      if (activeRoom) {
        sendSocketEvent('typing:stop', { roomId: activeRoom.id });
      }
    }, 3200);
  };

  const handleSendMessage = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeRoom) return;
    const text = draftMessage.replace(/\r\n/g, '\n').trim();
    if (!text) return;

    const clientMsgId = `cmsg_${Date.now()}_${createRandomHex(4)}`;
    const replyId = replyTo?.id || null;
    const isSystemAdmin = isAdmin && isAdminBroadcast;

    const optimistic: ChatMessage = {
      id: clientMsgId,
      clientMsgId,
      roomId: activeRoom.id,
      senderId: self.clientId,
      senderHandle: isSystemAdmin ? '⚡ SYSTEM ADMIN' : self.handle,
      senderColor: isSystemAdmin ? '#f59e0b' : self.avatarColor,
      text,
      replyToId: replyId,
      reactions: {},
      createdAt: Date.now(),
      pending: true,
    };

    setMessagesByRoom((prev) => ({
      ...prev,
      [activeRoom.id]: [...(prev[activeRoom.id] || []), optimistic],
    }));

    setDraftMessage('');
    setReplyTo(null);
    emitTypingStop(activeRoom.id);
    sound.playClick();

    sendSocketEvent('message:send', {
      roomId: activeRoom.id,
      text,
      replyToId: replyId,
      clientMsgId,
      isSystemAdmin,
    });
  };

  const handleSaveEdit = (messageId: string) => {
    if (!activeRoom) return;
    const next = editingText.replace(/\r\n/g, '\n').trim();
    if (!next) return;
    sound.playClick();
    sendSocketEvent('message:edit', {
      roomId: activeRoom.id,
      messageId,
      text: next,
      isAdmin,
    });
    setEditingMessageId(null);
  };

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      if (!activeRoom?.id) return;
      sound.playClick();
      sendSocketEvent('message:delete', {
        roomId: activeRoom.id,
        messageId,
        isAdmin,
      });
    },
    [activeRoom?.id, isAdmin, sendSocketEvent]
  );

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      if (!activeRoom?.id) return;
      sound.playClick();
      sendSocketEvent('message:react', {
        roomId: activeRoom.id,
        messageId,
        emoji,
      });
    },
    [activeRoom?.id, sendSocketEvent]
  );

  const jumpToMessage = useCallback((messageId: string) => {
    const el = messageRowRefs.current[messageId];
    const container = timelineScrollRef.current;
    if (el && container) {
      container.scrollTop = Math.max(0, el.offsetTop - container.clientHeight / 2);
      setFocusedMessageId(messageId);
      setTimeout(() => setFocusedMessageId(null), 2500);
    }
  }, []);

  const channelRooms = useMemo(() => {
    const filter = sidebarFilter.trim().toLowerCase();
    return rooms.filter(
      (r) => r.kind === 'channel' && (!filter || r.name.toLowerCase().includes(filter))
    );
  }, [rooms, sidebarFilter]);

  const dmRooms = useMemo(() => {
    const filter = sidebarFilter.trim().toLowerCase();
    return rooms.filter((r) => {
      if (r.kind !== 'dm') return false;
      if (!filter) return true;
      const label = getRoomDisplayName(r);
      return label.toLowerCase().includes(filter);
    });
  }, [rooms, sidebarFilter, getRoomDisplayName]);

  const activeTypingPeers = useMemo(() => {
    if (!activeRoom?.id) return [];
    const raw = typingByRoom[activeRoom.id] || [];
    return raw.filter((u) => u.clientId !== self.clientId);
  }, [typingByRoom, activeRoom, self.clientId]);

  const showSidebar = !isCompactLayout || mobilePane === 'rooms';
  const showThread = !isCompactLayout || mobilePane === 'thread';

  const statusColorClass =
    wsState === 'connected'
      ? 'bg-emerald-400'
      : wsState === 'offline'
      ? 'bg-rose-400'
      : 'bg-amber-400';
  const statusLabel =
    wsState === 'connected' ? 'Connected' : wsState === 'offline' ? 'Offline' : 'Reconnecting';

  const allowModerationBypass = !isAdmin;
  const blockedByHard =
    moderationStatus?.hardBlocked &&
    (allowModerationBypass || moderationStatus?.explicitHardBlocked)
      ? moderationStatus.hardBlocked
      : null;
  const blockedByMessaging =
    moderationStatus?.messagingBlocked &&
    (allowModerationBypass || moderationStatus?.explicitMessagingBlocked)
      ? moderationStatus.messagingBlocked
      : null;
  const partialMessagesBlock =
    moderationStatus?.partialBlocked &&
    (allowModerationBypass || moderationStatus?.explicitPartialBlocked) &&
    (moderationStatus?.blockedApps || []).includes('messages')
      ? moderationStatus.partialBlocked
      : null;
  const activeHardOrMsgBlock = blockedByHard || blockedByMessaging || partialMessagesBlock;

  const activeSoftBlock =
    moderationStatus?.softBlocked &&
    (allowModerationBypass || moderationStatus?.explicitSoftBlocked)
      ? moderationStatus.softBlocked
      : null;
  const activeMessagingSendBlock =
    moderationStatus?.partialBlocked &&
    (allowModerationBypass || moderationStatus?.explicitPartialBlocked) &&
    (moderationStatus?.blockedCapabilities || []).includes('messaging_send')
      ? moderationStatus.partialBlocked
      : null;
  const requiresRenameLock = Boolean(
    moderationStatus?.requiresRename &&
      (allowModerationBypass ||
        moderationStatus?.explicitUsernameViolation ||
        Boolean(moderationStatus?.usernameRuleViolation))
  );
  const isComposerRestricted = Boolean(
    activeHardOrMsgBlock || activeSoftBlock || activeMessagingSendBlock || requiresRenameLock
  );

  return (
    <div
      ref={containerRef}
      className="relative flex flex-col h-full w-full bg-[#0d1117] text-slate-100 font-sans overflow-hidden select-text"
    >
      {/* Nova Messaging / Hard / Partial Block Overlay */}
      {activeHardOrMsgBlock && (
        <div className="absolute inset-0 z-40 bg-[#070a0f]/95 backdrop-blur-md flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-[#11161f] border border-rose-500/40 shadow-2xl p-6 space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <Ban className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-[10px] font-bold uppercase tracking-wider text-rose-300">
                <ShieldAlert className="w-3 h-3" />
                <span>
                  {activeHardOrMsgBlock.type === 'hard_block'
                    ? 'OS Hard Block Active'
                    : activeHardOrMsgBlock.type === 'partial_block'
                    ? 'Partial Block · Nova Messages'
                    : 'Nova Messaging Blocked'}
                </span>
              </div>
              <h2 className="text-lg font-bold text-white pt-1">
                Messaging Access Suspended
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                {activeHardOrMsgBlock.reason}
              </p>
            </div>

            <div className="rounded-xl bg-slate-950/90 border border-slate-800 p-3.5 text-left space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Duration</span>
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-300">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {activeHardOrMsgBlock.durationMode === 'indefinite'
                      ? 'Indefinite'
                      : `Timed · ${formatBlockRemaining(activeHardOrMsgBlock.expiresAt, moderationNowTs)}`}
                  </span>
                </span>
              </div>
              {activeHardOrMsgBlock.expiresAt && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Expires At</span>
                  <span className="font-mono text-[11px] text-slate-300">
                    {new Date(activeHardOrMsgBlock.expiresAt).toLocaleString()}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void fetchAccessStatus()}
              className="w-full py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Check Block Status</span>
            </button>
          </div>
        </div>
      )}
      {/* 12:00 AM HST Daily Purge Disclosure Banner */}
      <div className="px-3.5 py-1.5 bg-sky-950/60 border-b border-sky-800/60 text-[11px] text-sky-300 flex items-center justify-between gap-2 shrink-0 select-none font-mono">
        <div className="flex items-center gap-2 truncate">
          <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="truncate">
            Daily Retention Disclosure: All messages across ALL channels &amp; DMs are erased at 12:00 AM HST (DMs remain intact).
          </span>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold flex items-center gap-1">
              <Crown className="w-3 h-3 text-amber-400" />
              <span>SUPER ADMIN</span>
            </span>
            {confirmPurgeArmed ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmPurgeArmed(false);
                    sendSocketEvent('message:admin_purge_all', { isAdmin: true });
                  }}
                  className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold transition-colors"
                >
                  Confirm Erase
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPurgeArmed(false)}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmPurgeArmed(true)}
                className="px-2.5 py-0.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white text-[10px] font-semibold transition-colors"
              >
                Purge Messages Now
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT NAVIGATION RAIL (Channels, Direct Messages, Live Online Peers) */}
        {showSidebar && (
          <aside
            className={`${
              isCompactLayout ? 'w-full' : 'w-64 shrink-0 border-r border-slate-800/90'
            } bg-[#0b0f14] flex flex-col h-full min-h-0`}
          >
            {/* App Brand + Connection Telemetry */}
            <div className="px-3.5 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-white tracking-tight truncate flex items-center gap-1.5">
                    <span>Nova Messages</span>
                    {isAdmin && (
                      <span className="text-[10px] bg-amber-500/20 border border-amber-500/50 text-amber-300 font-mono font-bold px-1.5 py-0.2 rounded shrink-0">
                        ADMIN
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${statusColorClass}`} />
                    <span>{statusLabel}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>{peers.length} online</span>
                  </div>
                </div>
              </div>

              {wsState !== 'connected' && (
                <button
                  type="button"
                  onClick={() => {
                    reconnectAttemptRef.current = 0;
                    connectWebSocket();
                  }}
                  className="p-2 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white transition-colors shrink-0 min-h-[36px] min-w-[36px] flex items-center justify-center"
                  title="Reconnect"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Search Bar */}
            <div className="px-3 py-2.5 border-b border-slate-800/60 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={sidebarFilter}
                  onChange={(e) => setSidebarFilter(e.target.value)}
                  placeholder="Filter channels & peers..."
                  className="w-full bg-[#131922] border border-slate-800 focus:border-sky-500/70 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 outline-none transition-colors"
                />
              </div>
            </div>

            {/* Scrollable Directory */}
            <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-5">
              {/* CHANNELS SECTION */}
              <section>
                <div className="px-2 mb-1 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Channels
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCreateChannel((v) => !v)}
                    className="p-1.5 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                    title="New channel"
                    aria-label="Create channel"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {showCreateChannel && (
                  <form
                    onSubmit={handleCreateChannel}
                    className="mx-1 mb-2 p-2.5 rounded-lg bg-[#131922] border border-slate-800 space-y-2"
                  >
                    <input
                      type="text"
                      value={newChannelName}
                      onChange={(e) => setNewChannelName(e.target.value)}
                      placeholder="channel-name"
                      maxLength={32}
                      autoFocus
                      className="w-full bg-[#0b0f14] border border-slate-700 focus:border-sky-500 rounded-md px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                    />
                    <input
                      type="text"
                      value={newChannelTopic}
                      onChange={(e) => setNewChannelTopic(e.target.value)}
                      placeholder="Topic (optional)"
                      maxLength={120}
                      className="w-full bg-[#0b0f14] border border-slate-700 focus:border-sky-500 rounded-md px-2.5 py-1.5 text-xs text-slate-300 outline-none"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowCreateChannel(false)}
                        className="px-2.5 py-1 rounded-md text-[11px] text-slate-400 hover:text-white hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-sky-600 hover:bg-sky-500 text-white"
                      >
                        Create
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-0.5">
                  {channelRooms.map((room) => {
                    const isActive = activeRoom?.id === room.id && (!isCompactLayout || mobilePane === 'thread');
                    const unread = unreadByRoom[room.id] || 0;
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => handleSelectRoom(room.id)}
                        className={`w-full min-h-[40px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                          isActive
                            ? 'bg-slate-800/90 text-white font-medium'
                            : 'text-slate-400 hover:bg-slate-900/80 hover:text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Hash className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-sky-400' : 'text-slate-500'}`} />
                          <span className="text-[13px] truncate">{room.name}</span>
                        </div>
                        {unread > 0 && (
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-400 shrink-0">
                            {unread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* DIRECT MESSAGES SECTION */}
              <section>
                <div className="px-2 mb-1 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <span>Direct Messages</span>
                    {isAdmin && (
                      <span title="Admin Inspection Active">
                        <Eye className="w-3 h-3 text-amber-400" />
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => openNewDmModal(null)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono flex items-center gap-1 transition-colors ${
                      isAdmin
                        ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                        : 'hover:bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                    title={isAdmin ? 'Setup DM or Group DM' : 'New Direct or Group Message'}
                    aria-label="New direct message"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{isAdmin ? 'DM Setup' : 'New DM'}</span>
                  </button>
                </div>

                <div className="space-y-0.5">
                  {dmRooms.length === 0 ? (
                    <div className="px-2.5 py-1.5 text-[11px] text-slate-500 italic">No DMs active</div>
                  ) : (
                    dmRooms.map((room) => {
                      const isActive = activeRoom?.id === room.id && (!isCompactLayout || mobilePane === 'thread');
                      const unread = unreadByRoom[room.id] || 0;
                      const label = getRoomDisplayName(room);
                      const memberCount = room.participants?.length || 0;
                      const isGroupDm = memberCount > 2;
                      return (
                        <button
                          key={room.id}
                          type="button"
                          onClick={() => handleSelectRoom(room.id)}
                          className={`w-full min-h-[40px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                            isActive
                              ? 'bg-slate-800/90 text-white font-medium'
                              : 'text-slate-400 hover:bg-slate-900/80 hover:text-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-semibold shrink-0 ${
                                isGroupDm
                                  ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                                  : 'bg-slate-800 border-slate-700 text-slate-200'
                              }`}
                            >
                              {isGroupDm ? <Users className="w-3 h-3" /> : getInitials(label)}
                            </div>
                            <span className="text-[13px] truncate">{label}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isGroupDm && (
                              <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700/70">
                                {memberCount}
                              </span>
                            )}
                            {unread > 0 && (
                              <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-400">
                                {unread}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              {/* LIVE ONLINE PEERS SECTION */}
              <section>
                <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                  <span>Online Peers</span>
                  <span className="font-mono text-slate-400 font-normal">{peers.length}</span>
                </div>
                <div className="space-y-0.5">
                  {peers.map((peer) => {
                    const isSelfPeer = peer.clientId === self.clientId;
                    return (
                      <button
                        key={peer.clientId}
                        type="button"
                        onClick={() => handleOpenDmWithPeer(peer)}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-900/80 flex items-center justify-between gap-2 text-left transition-colors group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            style={{
                              backgroundColor: `${peer.avatarColor || '#38bdf8'}22`,
                              borderColor: `${peer.avatarColor || '#38bdf8'}66`,
                              color: peer.avatarColor || '#38bdf8',
                            }}
                            className="w-6 h-6 rounded-full border flex items-center justify-center text-[10px] font-semibold shrink-0"
                          >
                            {getInitials(peer.handle)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[12px] text-slate-200 group-hover:text-white truncate font-medium flex items-center gap-1">
                              <span>{peer.handle}</span>
                              {isSelfPeer && <span className="text-[10px] text-slate-500 font-mono">(you)</span>}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">{peer.statusText}</div>
                          </div>
                        </div>
                        <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* User Profile Bar */}
            <div className="p-3 border-t border-slate-800/80 bg-[#090d11] shrink-0 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraftHandle(self.handle);
                  setDraftStatus(self.statusText);
                  setShowProfileEditor((v) => !v);
                }}
                className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 transition-opacity"
                title="Click to edit handle or status"
              >
                <div
                  style={{
                    backgroundColor: `${self.avatarColor}22`,
                    borderColor: `${self.avatarColor}66`,
                    color: self.avatarColor,
                  }}
                  className="w-7 h-7 rounded-full border flex items-center justify-center text-[11px] font-semibold shrink-0"
                >
                  {getInitials(self.handle)}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{self.handle}</div>
                  <div className="text-[10px] text-slate-400 truncate">{self.statusText}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDraftHandle(self.handle);
                  setDraftStatus(self.statusText);
                  setShowProfileEditor((v) => !v);
                }}
                className="p-1.5 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white transition-colors shrink-0"
                title="Edit identity"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
          </aside>
        )}

        {/* MULTI-USER DM / GROUP DM CREATION MODAL */}
        {showCreateDmModal && (
          <div className="absolute inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3">
            <div className="w-full max-w-md bg-[#131922] border border-slate-800 rounded-2xl shadow-2xl p-4 space-y-3 max-h-full flex flex-col">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800 shrink-0">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-bold text-white">
                    {dmAddBaseRoomId
                      ? 'Add People to DM'
                      : isAdmin
                      ? 'Create Direct / Group DM (Admin)'
                      : 'New Direct / Group DM'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateDmModal(false);
                    setDmAddBaseRoomId(null);
                  }}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateDm} className="space-y-3 flex-1 min-h-0 flex flex-col">
                <div className="text-[11px] text-slate-400 shrink-0">
                  {dmAddBaseRoomId
                    ? 'Select one or more additional users to start a group DM thread with all members.'
                    : 'Select 1 person for a 1-on-1 DM, or multiple people for a multi-person Group DM.'}
                </div>

                {isAdmin && !dmAddBaseRoomId && (
                  <label className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={adminIncludeSelfInDm}
                      onChange={(e) => setAdminIncludeSelfInDm(e.target.checked)}
                      className="rounded border-amber-500/50 bg-[#0b0f14] text-amber-500 focus:ring-0"
                    />
                    <span>Include myself ({self.handle}) in this DM</span>
                  </label>
                )}

                {/* Selectable Peers Checklist */}
                <div className="flex-1 min-h-[100px] max-h-44 overflow-y-auto bg-[#0b0f14] border border-slate-800 rounded-xl p-1.5 space-y-1">
                  {(() => {
                    const existingIds = dmAddBaseRoomId
                      ? rooms.find((r) => r.id === dmAddBaseRoomId)?.participants || []
                      : [];
                    const candidatePeers = peers.filter((p) => {
                      if (dmAddBaseRoomId && existingIds.includes(p.clientId)) return false;
                      if (!isAdmin && p.clientId === self.clientId) return false;
                      if (isAdmin && adminIncludeSelfInDm && p.clientId === self.clientId) return false;
                      return true;
                    });
                    if (candidatePeers.length === 0) {
                      return (
                        <div className="py-4 text-center text-[11px] text-slate-500 italic">
                          No other online peers detected. Enter handles or IDs below.
                        </div>
                      );
                    }
                    return candidatePeers.map((peer) => {
                      const checked = selectedDmPeerIds.includes(peer.clientId);
                      return (
                        <button
                          key={peer.clientId}
                          type="button"
                          onClick={() => toggleDmPeerSelection(peer.clientId)}
                          className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                            checked
                              ? 'bg-sky-500/15 border border-sky-500/50 text-white'
                              : 'hover:bg-slate-900 border border-transparent text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              style={{
                                backgroundColor: `${peer.avatarColor || '#38bdf8'}22`,
                                borderColor: `${peer.avatarColor || '#38bdf8'}66`,
                                color: peer.avatarColor || '#38bdf8',
                              }}
                              className="w-6 h-6 rounded-full border flex items-center justify-center text-[10px] font-semibold shrink-0"
                            >
                              {getInitials(peer.handle)}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{peer.handle}</div>
                              <div className="text-[10px] text-slate-500 font-mono truncate">{peer.clientId}</div>
                            </div>
                          </div>
                          <div
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-sky-500 border-sky-400 text-white'
                                : 'border-slate-600 bg-slate-900'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </div>
                        </button>
                      );
                    });
                  })()}
                </div>

                <div className="space-y-2 shrink-0">
                  <input
                    type="text"
                    value={targetDmUserId}
                    onChange={(e) => setTargetDmUserId(e.target.value)}
                    placeholder="Or type User IDs / Handles (comma-separated, e.g. Alice, Bob)"
                    className="w-full bg-[#0b0f14] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                  />

                  <input
                    type="text"
                    value={dmGroupName}
                    onChange={(e) => setDmGroupName(e.target.value)}
                    maxLength={48}
                    placeholder="Group DM name (optional)"
                    className="w-full bg-[#0b0f14] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
                  <span className="text-[11px] font-mono text-slate-400">
                    {selectedDmPeerIds.length} peer{selectedDmPeerIds.length === 1 ? '' : 's'} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateDmModal(false);
                        setDmAddBaseRoomId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white shadow transition-all"
                    >
                      {dmAddBaseRoomId ? 'Add & Open DM' : 'Open DM'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* PROFILE EDITOR MODAL POPOVER */}
        {showProfileEditor && (
          <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#131922] border border-slate-800 rounded-2xl shadow-2xl p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <h3 className="text-sm font-bold text-white">Your Identity</h3>
                <button
                  type="button"
                  onClick={() => setShowProfileEditor(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div>
                  <label className="flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                    <span>One-Time Username</span>
                    {isUsernameLocked && (
                      <span className="inline-flex items-center gap-1 text-[9px] text-emerald-400 font-normal">
                        <Lock className="w-2.5 h-2.5" />
                        Locked by cookie
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={isUsernameLocked ? self.handle : draftHandle}
                    readOnly={isUsernameLocked}
                    onChange={(e) => {
                      if (!isUsernameLocked) setDraftHandle(e.target.value);
                    }}
                    maxLength={32}
                    placeholder="Display name"
                    className={`w-full bg-[#0b0f14] border rounded-lg px-3 py-2 text-xs outline-none ${
                      isUsernameLocked
                        ? 'border-slate-800 text-slate-400 cursor-not-allowed'
                        : 'border-slate-700 focus:border-sky-500 text-white'
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                    Status Message
                  </label>
                  <input
                    type="text"
                    value={draftStatus}
                    onChange={(e) => setDraftStatus(e.target.value)}
                    maxLength={48}
                    placeholder="What are you working on?"
                    className="w-full bg-[#0b0f14] border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowProfileEditor(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white shadow transition-all"
                  >
                    Save
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MAIN CHAT THREAD VIEW */}
        {showThread && (
          <main className="flex-1 flex flex-col h-full min-w-0 bg-[#0d1117] relative">
            {/* Thread Header */}
            <header className="px-4 py-3 border-b border-slate-800/80 bg-[#0b0f14] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                {isCompactLayout && (
                  <button
                    type="button"
                    onClick={() => setMobilePane('rooms')}
                    className="p-1.5 -ml-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
                    aria-label="Back to channels and direct messages"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}

                <div className="w-8 h-8 rounded-lg bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-sky-400 shrink-0">
                  {activeRoom?.kind === 'dm' ? <Users className="w-4 h-4" /> : <Hash className="w-4 h-4" />}
                </div>

                <div className="min-w-0">
                  <div className="text-sm font-bold text-white tracking-tight truncate flex items-center gap-2">
                    <span className="truncate">{activeRoom ? getRoomDisplayName(activeRoom) : 'Select a conversation'}</span>
                    {activeRoom?.kind === 'dm' && (activeRoom.participants?.length || 0) > 2 && (
                      <span className="text-[10px] bg-sky-500/15 border border-sky-500/40 text-sky-300 font-mono px-1.5 py-0.2 rounded shrink-0">
                        {activeRoom.participants?.length} members
                      </span>
                    )}
                    {activeRoom?.kind === 'dm' && isAdmin && (
                      <span className="text-[10px] bg-amber-500/20 border border-amber-500/50 text-amber-300 font-mono font-bold px-1.5 py-0.2 rounded shrink-0">
                        INSPECTING DM
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {activeRoom?.kind === 'dm'
                      ? `Members: ${getRoomParticipants(activeRoom)
                          .map((m) => (m.isSelf ? `${m.handle} (you)` : m.handle))
                          .join(', ')}`
                      : activeRoom?.topic || 'Real-time WebSocket thread · Auto-purges daily at 12:00 AM HST'}
                  </div>
                </div>
              </div>

              {activeRoom?.kind === 'dm' && (
                <button
                  type="button"
                  onClick={() => openNewDmModal(activeRoom.id)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors shrink-0"
                  title="Add more people to this DM"
                >
                  <UserPlus className="w-3.5 h-3.5 text-sky-400" />
                  <span className="hidden sm:inline">Add People</span>
                </button>
              )}
            </header>

            {/* Soft Block / Partial Messaging Read-Only Notice */}
            {(activeSoftBlock || activeMessagingSendBlock) && (() => {
              const noticeBlk = activeSoftBlock || activeMessagingSendBlock!;
              return (
                <div className="px-4 py-2 bg-amber-950/70 border-b border-amber-700/60 text-xs text-amber-200 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">
                      <strong>
                        {activeSoftBlock
                          ? 'Soft Block (Read-Only):'
                          : 'Partial Block (Read-Only Messaging):'}
                      </strong>{' '}
                      {noticeBlk.reason}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-amber-300 shrink-0">
                    {noticeBlk.durationMode === 'indefinite'
                      ? 'Indefinite'
                      : formatBlockRemaining(noticeBlk.expiresAt, moderationNowTs)}
                  </span>
                </div>
              );
            })()}

            {/* Error / System Banner */}
            {errorBanner && (
              <div className="px-4 py-2 bg-rose-950/80 border-b border-rose-800 text-xs text-rose-200 flex items-center justify-between shrink-0">
                <span>{errorBanner}</span>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Message Timeline */}
            <div ref={timelineScrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
              {activeMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 max-w-md mx-auto select-none">
                  <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-sky-400 mb-3">
                    {activeRoom?.kind === 'dm' ? <Users className="w-5 h-5" /> : <Hash className="w-5 h-5" />}
                  </div>
                  <div className="text-sm font-semibold text-white mb-1">
                    {activeRoom?.kind === 'dm'
                      ? `Start messaging ${activeRoom ? getRoomDisplayName(activeRoom) : ''}`
                      : `No messages in ${activeRoom ? `#${activeRoom.name}` : 'this channel'} yet`}
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Real-time WebSocket relay active. All messages automatically erase at 12:00 AM HST daily while your DMs &amp; channels stay intact.
                  </p>
                </div>
              ) : (
                activeMessages.map((msg, idx) => {
                  const prev = idx > 0 ? activeMessages[idx - 1] : null;
                  const showDateDivider =
                    !prev || new Date(prev.createdAt).toDateString() !== new Date(msg.createdAt).toDateString();
                  const isGrouped =
                    !showDateDivider &&
                    !msg.replyToId &&
                    prev &&
                    prev.senderId === msg.senderId &&
                    msg.createdAt - prev.createdAt < 5 * 60 * 1000;

                  const isOwn = msg.senderId === self.clientId;
                  const replyParent = msg.replyToId
                    ? activeMessages.find((m) => m.id === msg.replyToId) || null
                    : null;
                  const reactionEntries = Object.entries(msg.reactions || {}).filter(
                    ([, users]) => Array.isArray(users) && users.length > 0
                  );
                  const isEditingThis = editingMessageId === msg.id;

                  return (
                    <React.Fragment key={msg.id}>
                      {showDateDivider && (
                        <div className="flex items-center gap-3 py-3 select-none">
                          <div className="h-px flex-1 bg-slate-800/80" />
                          <span className="text-[11px] font-medium text-slate-500">
                            {formatDateDivider(msg.createdAt)}
                          </span>
                          <div className="h-px flex-1 bg-slate-800/80" />
                        </div>
                      )}

                      <div
                        ref={(el) => {
                          messageRowRefs.current[msg.id] = el;
                        }}
                        onClick={() =>
                          setSelectedMessageId((cur) => (cur === msg.id ? null : msg.id))
                        }
                        className={`group relative flex gap-3 px-2.5 py-1 rounded-lg transition-colors ${
                          focusedMessageId === msg.id
                            ? 'bg-sky-500/15'
                            : 'hover:bg-slate-900/60'
                        } ${isGrouped ? 'mt-0' : 'mt-2.5 pt-1.5'}`}
                      >
                        {/* Avatar Column */}
                        <div className="w-8 shrink-0 flex justify-center">
                          {!isGrouped ? (
                            <div
                              style={{
                                backgroundColor: `${msg.senderColor || '#38bdf8'}22`,
                                borderColor: `${msg.senderColor || '#38bdf8'}66`,
                                color: msg.senderColor || '#38bdf8',
                              }}
                              className="w-8 h-8 rounded-full border flex items-center justify-center text-[11px] font-semibold mt-0.5"
                            >
                              {getInitials(msg.senderHandle)}
                            </div>
                          ) : (
                            <span className="text-[10px] font-mono tabular-nums text-slate-600 opacity-0 group-hover:opacity-100 leading-5">
                              {formatMessageTime(msg.createdAt)}
                            </span>
                          )}
                        </div>

                        {/* Message Content Column */}
                        <div className="flex-1 min-w-0">
                          {!isGrouped && (
                            <div className="flex items-baseline gap-2 mb-0.5">
                              <span className="text-[13px] font-semibold text-white">
                                {msg.senderHandle}
                              </span>
                              {isOwn && (
                                <span className="text-[10px] text-slate-500">you</span>
                              )}
                              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                                {formatMessageTime(msg.createdAt)}
                              </span>
                              {msg.pending && (
                                <span className="text-[10px] text-slate-500 font-mono">sending...</span>
                              )}
                            </div>
                          )}

                          {msg.replyToId && (
                            <button
                              type="button"
                              onClick={() => replyParent && jumpToMessage(replyParent.id)}
                              className="mb-1.5 max-w-full flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#131922] border border-slate-800 hover:border-slate-700 text-left text-xs text-slate-400 transition-colors"
                            >
                              <Reply className="w-3 h-3 text-sky-400 shrink-0" />
                              <span className="font-medium text-slate-300 shrink-0">
                                {replyParent ? replyParent.senderHandle : 'Message'}
                              </span>
                              <span className="truncate text-slate-500">
                                {replyParent
                                  ? replyParent.deletedAt
                                    ? 'Message deleted'
                                    : replyParent.text
                                  : 'Unavailable'}
                              </span>
                            </button>
                          )}

                          {msg.deletedAt ? (
                            <p className="text-xs italic text-slate-500 py-0.5">
                              This message was deleted.
                            </p>
                          ) : isEditingThis ? (
                            <div className="mt-1 space-y-1.5">
                              <textarea
                                value={editingText}
                                onChange={(e) => setEditingText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSaveEdit(msg.id);
                                  } else if (e.key === 'Escape') {
                                    setEditingMessageId(null);
                                  }
                                }}
                                rows={2}
                                autoFocus
                                className="w-full bg-[#131922] border border-sky-500/70 rounded-lg px-3 py-2 text-[13px] text-white outline-none resize-none"
                              />
                              <div className="flex items-center gap-2 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => handleSaveEdit(msg.id)}
                                  className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-medium"
                                >
                                  Save Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingMessageId(null)}
                                  className="px-2.5 py-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="text-[13px] text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                              {msg.text}
                              {msg.editedAt && (
                                <span className="ml-1.5 text-[10px] text-slate-500 font-mono">
                                  (edited)
                                </span>
                              )}
                            </div>
                          )}

                          {/* Existing Emoji Reactions */}
                          {reactionEntries.length > 0 && !msg.deletedAt && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              {reactionEntries.map(([emoji, users]) => {
                                const reacted = users.includes(self.clientId);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(msg.id, emoji)}
                                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-xs font-mono tabular-nums transition-colors ${
                                      reacted
                                        ? 'bg-sky-950/60 border-sky-500/60 text-sky-300'
                                        : 'bg-[#131922] border-slate-800 hover:border-slate-700 text-slate-300'
                                    }`}
                                  >
                                    <span>{emoji}</span>
                                    <span className="text-[11px]">{users.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Message Hover / Focus / Tap Actions Toolbar */}
                        {!msg.deletedAt && !isEditingThis && !msg.pending && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`${
                              selectedMessageId === msg.id || emojiMenuMessageId === msg.id
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                            } transition-opacity absolute -top-3 right-2 bg-[#131922] border border-slate-800 rounded-lg shadow-lg flex items-center p-0.5 z-10`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEmojiMenuMessageId((cur) => (cur === msg.id ? null : msg.id));
                              }}
                              className="p-1.5 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white"
                              title="Add reaction"
                            >
                              <SmilePlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyTo(msg)}
                              className="p-1.5 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white"
                              title="Reply"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>

                            {(isOwn || isAdmin) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMessageId(msg.id);
                                    setEditingText(msg.text);
                                  }}
                                  className="p-1.5 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white"
                                  title="Edit message"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMessage(msg.id)}
                                  className="p-1.5 rounded-md hover:bg-red-950/60 text-slate-400 hover:text-red-400"
                                  title={isAdmin && !isOwn ? 'Admin Delete Message' : 'Delete message'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}

                        {/* Quick Emoji Picker Popover */}
                        {emojiMenuMessageId === msg.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-2 top-5 z-20 bg-[#131922] border border-slate-700 rounded-lg shadow-xl p-1.5 flex items-center gap-1"
                          >
                            {QUICK_EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleToggleReaction(msg.id, emoji)}
                                className="w-8 h-8 rounded-md hover:bg-slate-800 flex items-center justify-center text-base transition-colors"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </React.Fragment>
                  );
                })
              )}
            </div>

            {/* Typing Status & Message Composer */}
            <footer className="px-4 pb-3 pt-1.5 shrink-0 bg-[#0d1117]">
              <div className="h-5 px-1 text-[11px] text-slate-400 truncate flex items-center justify-between">
                <div>
                  {activeTypingPeers.length > 0 && (
                    <span>
                      {activeTypingPeers.map((u) => u.handle).join(', ')}{' '}
                      {activeTypingPeers.length === 1 ? 'is typing...' : 'are typing...'}
                    </span>
                  )}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setIsAdminBroadcast((v) => !v)}
                    className={`text-[10px] font-mono px-2 py-0.5 rounded transition-colors ${
                      isAdminBroadcast
                        ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/50'
                        : 'text-slate-500 hover:text-amber-400'
                    }`}
                  >
                    {isAdminBroadcast ? '⚡ SYSTEM ADMIN MODE' : '+ Post as System Admin'}
                  </button>
                )}
              </div>

              {/* Reply Target Banner */}
              {replyTo && (
                <div className="mb-1.5 px-3 py-1.5 rounded-lg bg-[#131922] border border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0 text-slate-300">
                    <Reply className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">
                      Replying to <strong className="text-white">{replyTo.senderHandle}</strong>:{' '}
                      <span className="text-slate-400">{replyTo.text}</span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="p-1 text-slate-400 hover:text-white shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSendMessage}
                className="flex items-end gap-2 bg-[#131922] border border-slate-800 focus-within:border-sky-500/70 rounded-xl p-1.5 transition-colors"
              >
                <textarea
                  value={draftMessage}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={
                    isComposerRestricted
                      ? 'Messaging is restricted due to active moderation.'
                      : isAdmin && isAdminBroadcast
                      ? 'Broadcast official System Admin announcement...'
                      : activeRoom
                      ? activeRoom.kind === 'channel'
                        ? `Message #${activeRoom.name}`
                        : `Message ${getRoomDisplayName(activeRoom)}`
                      : 'Write a message...'
                  }
                  rows={1}
                  disabled={!activeRoom || isComposerRestricted}
                  className="flex-1 min-h-[38px] max-h-32 bg-transparent px-2.5 py-2 text-[13px] text-white placeholder:text-slate-500 outline-none resize-none leading-snug disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!activeRoom || !draftMessage.trim() || isComposerRestricted}
                  className={`min-w-[40px] min-h-[40px] px-3 rounded-lg ${
                    isAdmin && isAdminBroadcast
                      ? 'bg-amber-600 hover:bg-amber-500 text-white font-bold'
                      : 'bg-sky-600 hover:bg-sky-500 text-white font-medium'
                  } disabled:bg-slate-800 disabled:text-slate-500 flex items-center justify-center gap-1.5 text-xs transition-colors shrink-0`}
                  aria-label="Send message"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </footer>
          </main>
        )}
      </div>
    </div>
  );
};
