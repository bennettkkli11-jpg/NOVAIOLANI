import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { moderationService } from './moderationServer.ts';
import type { RemoteControlCommand } from '../shared/moderationTypes.ts';

export interface MessageReaction {
  emoji: string;
  userIds: string[];
}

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

interface StoredProfile {
  handle: string;
  statusText: string;
  handleLocked?: boolean;
}

interface PersistedStore {
  version: 1;
  rooms: ChatRoom[];
  messages: Record<string, ChatMessage[]>;
  profiles?: Record<string, StoredProfile>;
  lastPurgedHstDay?: string;
}

interface ClientConn {
  socket: WebSocket;
  connId: string;
  clientId: string;
  handle: string;
  statusText: string;
  avatarColor: string;
  ipAddress: string;
  connectedAt: number;
  isAdmin?: boolean;
}

const DATA_FILE = path.resolve(process.cwd(), '.novaos-messages.json');
const MAX_MESSAGES_PER_ROOM = 400;
const TYPING_TTL_MS = 4500;

const PEER_COLORS = [
  '#38bdf8', // sky
  '#34d399', // emerald
  '#a78bfa', // violet
  '#fbbf24', // amber
  '#fb7185', // rose
  '#2dd4bf', // teal
  '#60a5fa', // blue
  '#f472b6', // pink
];

function pickColorForClient(clientId: string): string {
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) {
    hash = (hash * 31 + clientId.charCodeAt(i)) >>> 0;
  }
  return PEER_COLORS[hash % PEER_COLORS.length];
}

function sanitizeHandle(raw: unknown, fallback = 'Guest'): string {
  const s = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);
  return s || fallback;
}

function sanitizeChannelName(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function makeDmRoomId(participantIds: string[]): string {
  const sorted = Array.from(new Set(participantIds.map((id) => id.trim()).filter(Boolean))).sort();
  return `dm:${sorted.join('__')}`;
}

function getHSTDayString(ts: number = Date.now()): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Pacific/Honolulu',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts - 10 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
}

function defaultSeedStore(): PersistedStore {
  const now = Date.now();
  return {
    version: 1,
    lastPurgedHstDay: getHSTDayString(now),
    rooms: [
      {
        id: 'channel:general',
        kind: 'channel',
        name: 'general',
        topic: 'Workspace coordination and open conversation',
        createdBy: 'system',
        createdAt: now,
        lastMessageAt: 0,
      },
      {
        id: 'channel:engineering',
        kind: 'channel',
        name: 'engineering',
        topic: 'Builds, protocols, architecture notes, and debugging',
        createdBy: 'system',
        createdAt: now,
        lastMessageAt: 0,
      },
      {
        id: 'channel:random',
        kind: 'channel',
        name: 'random',
        topic: 'Off-topic threads, quick links, and hallway chatter',
        createdBy: 'system',
        createdAt: now,
        lastMessageAt: 0,
      },
    ],
    messages: {
      'channel:general': [],
      'channel:engineering': [],
      'channel:random': [],
    },
  };
}

export class MessagesHub {
  private wss: WebSocketServer;
  private store: PersistedStore;
  private roomsMap = new Map<string, ChatRoom>();
  private messagesMap = new Map<string, ChatMessage[]>();
  private profilesMap = new Map<string, StoredProfile>();
  private connections = new Set<ClientConn>();
  private typingState = new Map<string, Map<string, { handle: string; expiresAt: number }>>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private typingSweepTimer: ReturnType<typeof setInterval>;
  private hstPurgeTimer: ReturnType<typeof setInterval>;
  private lastPurgedHstDay: string;
  private onUserAuthenticated?: (info: {
    clientId: string;
    handle: string;
    ipAddress: string;
    isAdmin: boolean;
  }) => void;

  constructor() {
    this.wss = new WebSocketServer({ noServer: true });
    this.store = this.loadStore();
    this.lastPurgedHstDay = this.store.lastPurgedHstDay || getHSTDayString();
    for (const room of this.store.rooms) {
      this.roomsMap.set(room.id, room);
      this.messagesMap.set(room.id, this.store.messages[room.id] || []);
    }
    if (this.store.profiles) {
      for (const [cid, prof] of Object.entries(this.store.profiles)) {
        if (cid && prof?.handle) {
          this.profilesMap.set(cid, {
            handle: sanitizeHandle(prof.handle, `User-${cid.slice(-4)}`),
            statusText: String(prof.statusText || 'Available').trim().slice(0, 48) || 'Available',
            handleLocked: Boolean(prof.handleLocked),
          });
        }
      }
    }
    this.wss.on('connection', (socket) => this.handleConnection(socket));
    this.typingSweepTimer = setInterval(() => this.sweepExpiredTyping(), 1500);
    this.typingSweepTimer.unref();

    this.hstPurgeTimer = setInterval(() => this.checkDailyHstPurge(), 10000);
    this.hstPurgeTimer.unref();
    this.checkDailyHstPurge();
  }

  public setOnUserAuthenticated(
    cb: (info: { clientId: string; handle: string; ipAddress: string; isAdmin: boolean }) => void
  ) {
    this.onUserAuthenticated = cb;
  }

  private loadStore(): PersistedStore {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf8');
        const parsed = JSON.parse(raw) as PersistedStore;
        if (parsed && Array.isArray(parsed.rooms) && parsed.messages) {
          return parsed;
        }
      }
    } catch {
      // fall through to fresh structural channels
    }
    return defaultSeedStore();
  }

  private schedulePersist() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeStoreSnapshot();
    }, 150);
  }

  public handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
    const xff = req.headers['x-forwarded-for'];
    const rawIp =
      typeof xff === 'string' && xff.trim()
        ? xff.split(',')[0].trim()
        : Array.isArray(xff) && xff.length > 0
        ? String(xff[0]).split(',')[0].trim()
        : String(req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      (ws as any).__clientIp = rawIp.slice(0, 64);
      this.wss.emit('connection', ws, req);
    });
  }

  public getHealthStats() {
    return {
      rooms: this.roomsMap.size,
      activeSockets: this.connections.size,
      onlinePeers: this.buildPeerList().length,
      lastPurgedHstDay: this.lastPurgedHstDay,
    };
  }

  public getAdminOverview() {
    const onlinePeers = this.buildPeerList();
    const onlineIds = new Set(onlinePeers.map((p) => p.clientId));

    let totalMessages = 0;
    const rooms = Array.from(this.roomsMap.values())
      .map((room) => {
        const msgList = this.messagesMap.get(room.id) || [];
        const activeCount = msgList.filter((m) => !m.deletedAt).length;
        totalMessages += activeCount;
        return {
          id: room.id,
          kind: room.kind,
          name: room.customName || room.name,
          topic: room.topic,
          participants: room.participants || [],
          participantHandles: room.participantHandles || {},
          messageCount: activeCount,
          lastMessageAt: room.lastMessageAt,
        };
      })
      .sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));

    const registeredUsers = Array.from(this.profilesMap.entries())
      .map(([clientId, prof]) => ({
        clientId,
        handle: prof.handle,
        statusText: prof.statusText,
        handleLocked: Boolean(prof.handleLocked),
        online: onlineIds.has(clientId),
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.handle.localeCompare(b.handle));

    return {
      stats: {
        totalRooms: rooms.length,
        channelCount: rooms.filter((r) => r.kind === 'channel').length,
        dmCount: rooms.filter((r) => r.kind === 'dm').length,
        totalMessages,
        onlinePeers: onlinePeers.length,
        registeredUsers: registeredUsers.length,
        activeSockets: this.connections.size,
        lastPurgedHstDay: this.lastPurgedHstDay,
      },
      rooms,
      registeredUsers,
      onlinePeers,
    };
  }

  private checkDailyHstPurge() {
    const now = Date.now();
    const currentHstDay = getHSTDayString(now);
    if (!this.lastPurgedHstDay) {
      this.lastPurgedHstDay = currentHstDay;
      return;
    }
    if (this.lastPurgedHstDay !== currentHstDay) {
      this.lastPurgedHstDay = currentHstDay;
      this.purgeAllMessagesDailyHST('12:00 AM HST Daily Purge executed for zero-trace security.');
    }
  }

  private writeStoreSnapshot() {
    try {
      const snapshot: PersistedStore = {
        version: 1,
        lastPurgedHstDay: this.lastPurgedHstDay,
        rooms: Array.from(this.roomsMap.values()),
        messages: Object.fromEntries(this.messagesMap.entries()),
        profiles: Object.fromEntries(this.profilesMap.entries()),
      };
      const tmpFile = `${DATA_FILE}.tmp.${process.pid}`;
      fs.writeFileSync(tmpFile, JSON.stringify(snapshot), 'utf8');
      fs.renameSync(tmpFile, DATA_FILE);
    } catch {
      // ignore disk write issues in ephemeral environments
    }
  }

  public purgeAllMessagesDailyHST(
    reason = 'All messages across all threads automatically erased at 12:00 AM HST (DMs & channels kept intact).'
  ) {
    // Erase all messages in every channel and DM, while keeping all DM rooms & channels intact
    for (const roomId of this.roomsMap.keys()) {
      this.messagesMap.set(roomId, []);
    }
    for (const roomId of this.messagesMap.keys()) {
      this.messagesMap.set(roomId, []);
    }
    for (const room of this.roomsMap.values()) {
      room.lastMessageAt = 0;
    }
    this.writeStoreSnapshot();
    this.broadcastAll('messages:purged', {
      reason,
      purgedAt: Date.now(),
      timeZone: 'HST (Pacific/Honolulu)',
      keepRoomsIntact: true,
    });
  }

  private sendJson(ws: WebSocket, event: string, payload: unknown) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ event, payload }));
      } catch {
        // ignore broken pipe
      }
    }
  }

  private canAccessRoom(room: ChatRoom, clientId: string, isAdmin = false): boolean {
    if (room.kind === 'channel') return true;
    if (isAdmin) return true; // Admins can inspect & view ALL DM threads!
    return Array.isArray(room.participants) && room.participants.includes(clientId);
  }

  private broadcastToRoom(room: ChatRoom, event: string, payload: unknown) {
    for (const conn of this.connections) {
      if (conn.clientId && this.canAccessRoom(room, conn.clientId, conn.isAdmin)) {
        this.sendJson(conn.socket, event, payload);
      }
    }
  }

  private broadcastAll(event: string, payload: unknown) {
    for (const conn of this.connections) {
      if (conn.clientId) {
        this.sendJson(conn.socket, event, payload);
      }
    }
  }

  private buildPeerList(): OnlinePeer[] {
    const byClient = new Map<string, OnlinePeer>();
    for (const conn of this.connections) {
      if (!conn.clientId) continue;
      const existing = byClient.get(conn.clientId);
      if (existing) {
        existing.activeConnections += 1;
        existing.handle = conn.handle;
        existing.statusText = conn.statusText;
      } else {
        byClient.set(conn.clientId, {
          clientId: conn.clientId,
          handle: conn.handle,
          statusText: conn.statusText,
          avatarColor: conn.avatarColor,
          connectedAt: conn.connectedAt,
          activeConnections: 1,
        });
      }
    }
    return Array.from(byClient.values()).sort((a, b) => a.handle.localeCompare(b.handle));
  }

  private buildTypingSnapshot(): Record<string, Array<{ clientId: string; handle: string }>> {
    const now = Date.now();
    const result: Record<string, Array<{ clientId: string; handle: string }>> = {};
    for (const [roomId, entries] of this.typingState.entries()) {
      const active: Array<{ clientId: string; handle: string }> = [];
      for (const [cid, meta] of entries.entries()) {
        if (meta.expiresAt > now) {
          active.push({ clientId: cid, handle: meta.handle });
        } else {
          entries.delete(cid);
        }
      }
      if (active.length > 0) {
        result[roomId] = active;
      }
    }
    return result;
  }

  private buildInitStateForClient(clientId: string, isAdmin = false) {
    const visibleRooms = Array.from(this.roomsMap.values())
      .filter((r) => this.canAccessRoom(r, clientId, isAdmin))
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'channel' ? -1 : 1;
        if (a.kind === 'channel' && b.kind === 'channel') return a.createdAt - b.createdAt;
        return (b.lastMessageAt || b.createdAt) - (a.lastMessageAt || a.createdAt);
      });

    const messages: Record<string, ChatMessage[]> = {};
    for (const r of visibleRooms) {
      messages[r.id] = (this.messagesMap.get(r.id) || []).slice(-MAX_MESSAGES_PER_ROOM);
    }

    const moderation = moderationService.evaluateAccess({
      clientId,
      username: this.profilesMap.get(clientId)?.handle,
    });

    return {
      rooms: visibleRooms,
      messages,
      peers: this.buildPeerList(),
      typing: this.buildTypingSnapshot(),
      isAdmin: Boolean(isAdmin),
      moderation,
    };
  }

  public enforceUsernameReset(
    clientId?: string | null,
    username?: string | null,
    replacementHandle?: string | null
  ) {
    const now = Date.now();
    const targetCid = clientId ? clientId.trim().slice(0, 64) : '';
    const targetNameLower = username ? username.trim().toLowerCase() : '';
    const matchedIds = new Set<string>();

    if (targetCid) matchedIds.add(targetCid);
    if (targetNameLower) {
      for (const [cid, prof] of this.profilesMap.entries()) {
        if (prof.handle.toLowerCase() === targetNameLower) {
          matchedIds.add(cid);
        }
      }
    }

    for (const cid of matchedIds) {
      const safeFallback =
        replacementHandle && replacementHandle.trim()
          ? sanitizeHandle(replacementHandle, `User-${cid.slice(-4)}`)
          : `User-${cid.slice(-4).toUpperCase().padStart(4, '0')}`;
      const prev = this.profilesMap.get(cid);
      this.profilesMap.set(cid, {
        handle: safeFallback,
        statusText: prev?.statusText || 'Available',
        handleLocked: false,
      });

      for (const c of this.connections) {
        if (c.clientId === cid) {
          c.handle = safeFallback;
        }
      }
      for (const room of this.roomsMap.values()) {
        if (room.kind === 'dm' && room.participants?.includes(cid)) {
          room.participantHandles = {
            ...(room.participantHandles || {}),
            [cid]: safeFallback,
          };
          this.broadcastToRoom(room, 'room:updated', { room });
        }
      }
    }

    if (matchedIds.size > 0 && now > 0) {
      this.schedulePersist();
      this.broadcastPresence();
    }
  }

  public pushModerationState(target?: { clientId?: string | null; username?: string | null }) {
    const cleanCid = target?.clientId ? target.clientId.trim() : '';
    const cleanUname = target?.username ? target.username.trim().toLowerCase() : '';

    for (const conn of this.connections) {
      if (!conn.clientId) continue;
      if (
        (cleanCid && conn.clientId !== cleanCid) &&
        (!cleanUname || conn.handle.toLowerCase() !== cleanUname)
      ) {
        if (cleanCid || cleanUname) continue;
      }
      const evaluation = moderationService.evaluateAccess({
        clientId: conn.clientId,
        username: conn.handle,
        ipAddress: conn.ipAddress,
      });
      this.sendJson(conn.socket, 'moderation:update', evaluation);
    }
  }

  public pushRemoteControl(cmd: RemoteControlCommand) {
    const targetCid = cmd.targetClientId ? cmd.targetClientId.trim() : '';
    const targetName = cmd.targetUsername ? cmd.targetUsername.trim().toLowerCase() : '';
    const syntheticName =
      targetCid.startsWith('name:') ? targetCid.slice(5).trim().toLowerCase() : '';

    for (const conn of this.connections) {
      if (!conn.clientId) continue;
      const cidMatch = Boolean(targetCid && conn.clientId === targetCid);
      const nameMatch = Boolean(
        (targetName && conn.handle.toLowerCase() === targetName) ||
          (syntheticName && conn.handle.toLowerCase() === syntheticName)
      );
      const ipMatch = Boolean(
        cmd.matchIp &&
          cmd.targetIp &&
          conn.ipAddress &&
          conn.ipAddress !== 'unknown' &&
          conn.ipAddress === cmd.targetIp
      );
      if (cidMatch || nameMatch || ipMatch) {
        this.sendJson(conn.socket, 'control:command', cmd);
      }
    }
  }

  private broadcastPresence() {
    this.broadcastAll('presence:update', { peers: this.buildPeerList() });
  }

  private clearTyping(roomId: string, clientId: string) {
    const roomTyping = this.typingState.get(roomId);
    if (!roomTyping || !roomTyping.has(clientId)) return;
    roomTyping.delete(clientId);
    const room = this.roomsMap.get(roomId);
    if (room) {
      this.broadcastToRoom(room, 'typing:update', {
        roomId,
        users: Array.from(roomTyping.entries()).map(([cid, info]) => ({
          clientId: cid,
          handle: info.handle,
        })),
      });
    }
  }

  private sweepExpiredTyping() {
    const now = Date.now();
    for (const [roomId, entries] of this.typingState.entries()) {
      let changed = false;
      for (const [cid, meta] of entries.entries()) {
        if (meta.expiresAt <= now) {
          entries.delete(cid);
          changed = true;
        }
      }
      if (changed) {
        const room = this.roomsMap.get(roomId);
        if (room) {
          this.broadcastToRoom(room, 'typing:update', {
            roomId,
            users: Array.from(entries.entries()).map(([cid, info]) => ({
              clientId: cid,
              handle: info.handle,
            })),
          });
        }
      }
    }
  }

  private handleConnection(socket: WebSocket) {
    const conn: ClientConn = {
      socket,
      connId: crypto.randomUUID(),
      clientId: '',
      handle: 'Guest',
      statusText: 'Available',
      avatarColor: '#38bdf8',
      ipAddress: String((socket as any).__clientIp || 'unknown'),
      connectedAt: Date.now(),
      isAdmin: false,
    };
    this.connections.add(conn);

    socket.on('message', (raw) => {
      let parsed: { event?: string; payload?: any };
      try {
        parsed = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (!parsed || typeof parsed.event !== 'string') return;
      this.dispatchEvent(conn, parsed.event, parsed.payload || {});
    });

    socket.on('close', () => {
      this.connections.delete(conn);
      if (conn.clientId) {
        const stillConnected = Array.from(this.connections).some((c) => c.clientId === conn.clientId);
        if (!stillConnected) {
          for (const roomId of this.typingState.keys()) {
            this.clearTyping(roomId, conn.clientId);
          }
        }
        this.broadcastPresence();
      }
    });

    socket.on('error', () => {
      this.connections.delete(conn);
    });
  }

  public getLockedUsername(clientId?: string | null): string | null {
    if (!clientId) return null;
    const profile = this.profilesMap.get(clientId.trim().slice(0, 64));
    if (!profile) return null;
    const isAuto = /^(Member|User)-.+$/i.test(profile.handle);
    if (profile.handleLocked && !isAuto) {
      return profile.handle;
    }
    return null;
  }

  public lockUsernameForClient(
    clientId: string,
    rawUsername: string
  ): { ok: true; username: string } | { ok: false; error: string; existing?: string } {
    const cleanId = clientId.trim().slice(0, 64);
    const existing = this.getLockedUsername(cleanId);
    if (existing) {
      return {
        ok: false,
        error: 'Username has already been chosen once and cannot be changed.',
        existing,
      };
    }
    const cleanHandle = sanitizeHandle(rawUsername, '');
    if (!cleanHandle || /^(Member|User)-[A-Fa-f0-9]{4}$/i.test(cleanHandle)) {
      return { ok: false, error: 'Invalid username' };
    }
    const ruleViolation = moderationService.checkUsernameRule(cleanHandle);
    if (ruleViolation) {
      return { ok: false, error: `Username blocked: ${ruleViolation.reason}` };
    }
    const prev = this.profilesMap.get(cleanId);
    this.profilesMap.set(cleanId, {
      handle: cleanHandle,
      statusText: prev?.statusText || 'Available',
      handleLocked: true,
    });
    for (const c of this.connections) {
      if (c.clientId === cleanId) {
        c.handle = cleanHandle;
      }
    }
    for (const room of this.roomsMap.values()) {
      if (room.kind === 'dm' && room.participants?.includes(cleanId)) {
        room.participantHandles = {
          ...(room.participantHandles || {}),
          [cleanId]: cleanHandle,
        };
        this.broadcastToRoom(room, 'room:updated', { room });
      }
    }
    this.schedulePersist();
    this.broadcastPresence();
    return { ok: true, username: cleanHandle };
  }

  public adminRenameAccount(
    clientId: string,
    rawUsername: string
  ): { ok: true; username: string } | { ok: false; error: string } {
    const cleanId = clientId.trim().slice(0, 64);
    if (!cleanId) {
      return { ok: false, error: 'Target clientId is required.' };
    }
    const cleanHandle = sanitizeHandle(rawUsername, '');
    if (cleanHandle.length < 3 || cleanHandle.length > 24) {
      return { ok: false, error: 'Username must be between 3 and 24 characters.' };
    }
    if (!/^[a-zA-Z0-9 ._-]+$/.test(cleanHandle)) {
      return {
        ok: false,
        error: 'Use only letters, numbers, spaces, dots (.), underscores (_), or hyphens (-).',
      };
    }
    if (!/[a-zA-Z0-9]/.test(cleanHandle)) {
      return { ok: false, error: 'Username must include at least one letter or number.' };
    }
    if (/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(cleanHandle)) {
      return { ok: false, error: 'Please choose a custom personal username.' };
    }
    const ruleViolation = moderationService.checkUsernameRule(cleanHandle);
    if (ruleViolation) {
      return { ok: false, error: `Username blocked: ${ruleViolation.reason}` };
    }

    const prev = this.profilesMap.get(cleanId);
    this.profilesMap.set(cleanId, {
      handle: cleanHandle,
      statusText: prev?.statusText || 'Available',
      handleLocked: true,
    });

    for (const c of this.connections) {
      if (c.clientId === cleanId) {
        c.handle = cleanHandle;
        this.sendJson(c.socket, 'account:renamed', {
          clientId: cleanId,
          username: cleanHandle,
        });
      }
    }

    for (const room of this.roomsMap.values()) {
      if (room.kind === 'dm' && room.participants?.includes(cleanId)) {
        room.participantHandles = {
          ...(room.participantHandles || {}),
          [cleanId]: cleanHandle,
        };
        this.broadcastToRoom(room, 'room:updated', { room });
      }
    }

    this.schedulePersist();
    this.broadcastPresence();
    return { ok: true, username: cleanHandle };
  }

  public adminDeleteAccount(clientId: string, username?: string | null): boolean {
    const cleanId = clientId.trim().slice(0, 64);
    if (!cleanId) return false;

    const rawName = String(username || '').trim().toLowerCase();
    const extractedName = cleanId.startsWith('name:') ? cleanId.slice(5).trim().toLowerCase() : '';
    const matchNameLower = rawName || extractedName;
    const isGenericName =
      !matchNameLower ||
      matchNameLower === 'anonymous' ||
      matchNameLower === 'guest' ||
      matchNameLower === 'support user';

    const matchedIds = new Set<string>([cleanId]);
    for (const [cid, prof] of this.profilesMap.entries()) {
      if (cid === cleanId || (!isGenericName && prof.handle.toLowerCase() === matchNameLower)) {
        matchedIds.add(cid);
      }
    }
    for (const c of this.connections) {
      if (
        c.clientId &&
        (c.clientId === cleanId || (!isGenericName && c.handle.toLowerCase() === matchNameLower))
      ) {
        matchedIds.add(c.clientId);
      }
    }

    for (const mid of matchedIds) {
      this.profilesMap.delete(mid);
    }

    // Remove DMs left with <2 participants and purge all messages sent by the deleted account
    for (const [roomId, room] of Array.from(this.roomsMap.entries())) {
      const includesDeletedParticipant = Boolean(
        room.kind === 'dm' && room.participants?.some((pid) => matchedIds.has(pid))
      );

      if (includesDeletedParticipant && room.participants) {
        const remainingParticipants = room.participants.filter((pid) => !matchedIds.has(pid));
        if (remainingParticipants.length < 2) {
          this.roomsMap.delete(roomId);
          this.messagesMap.delete(roomId);
          this.typingState.delete(roomId);
          this.broadcastAll('room:deleted', { roomId });
          continue;
        }
        room.participants = remainingParticipants;
        if (room.participantHandles) {
          const nextHandles = { ...room.participantHandles };
          for (const mid of matchedIds) delete nextHandles[mid];
          room.participantHandles = nextHandles;
        }
        if (!room.customName) {
          room.name = remainingParticipants
            .map((pid) => room.participantHandles?.[pid] || pid)
            .join(' · ');
        }
        room.topic =
          remainingParticipants.length > 2
            ? `Group Direct Message · ${remainingParticipants.length} members`
            : 'Direct message';
        this.broadcastToRoom(room, 'room:updated', { room });
      }

      const existingMsgs = this.messagesMap.get(roomId);
      if (existingMsgs && existingMsgs.length > 0) {
        const filteredMsgs = existingMsgs.filter((m) => !matchedIds.has(m.senderId));
        if (filteredMsgs.length !== existingMsgs.length) {
          this.messagesMap.set(roomId, filteredMsgs);
          room.lastMessageAt =
            filteredMsgs.length > 0 ? filteredMsgs[filteredMsgs.length - 1].createdAt : 0;
        }
      }
    }

    for (const c of Array.from(this.connections)) {
      if (matchedIds.has(c.clientId)) {
        this.sendJson(c.socket, 'account:deleted', {
          clientId: c.clientId,
          reason: 'Your account was deleted by an Administrator.',
        });
        setTimeout(() => {
          try {
            c.socket.close(1000, 'Account deleted');
          } catch {}
        }, 100).unref?.();
        this.connections.delete(c);
      }
    }

    for (const roomId of this.typingState.keys()) {
      for (const mid of matchedIds) {
        this.clearTyping(roomId, mid);
      }
    }

    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.writeStoreSnapshot();
    this.broadcastPresence();
    return true;
  }

  public userLogout(clientId?: string | null, username?: string | null): void {
    const cleanId = clientId ? clientId.trim().slice(0, 64) : '';
    const cleanName = username ? username.trim().toLowerCase() : '';
    const syntheticName = cleanId.startsWith('name:') ? cleanId.slice(5).trim().toLowerCase() : '';
    const matchName = cleanName || syntheticName;
    if (!cleanId && !matchName) return;

    const matchedIds = new Set<string>();
    if (cleanId && this.profilesMap.has(cleanId)) matchedIds.add(cleanId);
    if (matchName && matchName !== 'guest' && matchName !== 'anonymous') {
      for (const [cid, prof] of this.profilesMap.entries()) {
        if (prof.handle.toLowerCase() === matchName) matchedIds.add(cid);
      }
    }
    for (const c of this.connections) {
      if (
        c.clientId &&
        ((cleanId && c.clientId === cleanId) ||
          (matchName && matchName !== 'guest' && c.handle.toLowerCase() === matchName))
      ) {
        matchedIds.add(c.clientId);
      }
    }

    let changed = false;
    for (const mid of matchedIds) {
      const prev = this.profilesMap.get(mid);
      const fallback = `User-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      if (prev) {
        this.profilesMap.set(mid, {
          handle: fallback,
          statusText: 'Available',
          handleLocked: false,
        });
        changed = true;
      }
      for (const c of this.connections) {
        if (c.clientId === mid) {
          c.handle = fallback;
          this.sendJson(c.socket, 'account:logged_out', { clientId: mid });
        }
      }
    }
    if (changed) {
      this.schedulePersist();
      this.broadcastPresence();
    }
  }

  public listGuestClientIds(): string[] {
    const ids = new Set<string>();
    for (const [cid, prof] of this.profilesMap.entries()) {
      if (prof.handle.trim().toLowerCase() === 'guest') {
        ids.add(cid);
      }
    }
    for (const c of this.connections) {
      if (c.clientId && c.handle.trim().toLowerCase() === 'guest') {
        ids.add(c.clientId);
      }
    }
    return Array.from(ids);
  }

  public broadcastMidnightLogout(day: string, purgedGuestCount = 0): void {
    const guestSet = new Set(this.listGuestClientIds());
    for (const cid of guestSet) {
      this.adminDeleteAccount(cid, 'Guest');
    }
    for (const c of this.connections) {
      this.sendJson(c.socket, 'account:midnight_logout', {
        day,
        purgedGuestCount,
      });
    }
  }

  private dispatchEvent(conn: ClientConn, event: string, payload: any) {
    if (event === 'auth:join') {
      const requestedId = String(payload.clientId || '').trim().slice(0, 64);
      if (requestedId && moderationService.isAccountDeleted(requestedId)) {
        this.sendJson(conn.socket, 'account:deleted', {
          clientId: requestedId,
          reason: 'Your account was deleted by an Administrator.',
        });
        setTimeout(() => {
          try {
            conn.socket.close(1000, 'Account deleted');
          } catch {}
        }, 50).unref?.();
        return;
      }

      const clientId = requestedId || `usr_${crypto.randomBytes(6).toString('hex')}`;
      const existingProfile = this.profilesMap.get(clientId);
      const rawIncomingHandle = payload.handle ? sanitizeHandle(payload.handle, '') : '';
      const incomingViolation = rawIncomingHandle ? moderationService.checkUsernameRule(rawIncomingHandle) : null;
      const incomingHandle = incomingViolation ? '' : rawIncomingHandle;
      const isAutoGeneratedIncoming = /^(Member|User)-[A-Fa-f0-9]{4}$/i.test(incomingHandle);
      const existingIsLocked = Boolean(
        existingProfile &&
          (existingProfile.handleLocked || !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(existingProfile.handle))
      );

      const resolvedHandle = existingIsLocked
        ? existingProfile!.handle
        : existingProfile && (!incomingHandle || isAutoGeneratedIncoming)
        ? existingProfile.handle
        : incomingHandle || existingProfile?.handle || `User-${clientId.slice(-4)}`;
      const resolvedLocked = existingIsLocked || Boolean(incomingHandle && !isAutoGeneratedIncoming);
      const resolvedStatus =
        String(payload.statusText || existingProfile?.statusText || 'Available').trim().slice(0, 48) || 'Available';

      conn.clientId = clientId;
      conn.handle = resolvedHandle;
      conn.statusText = resolvedStatus;
      conn.avatarColor = pickColorForClient(clientId);
      const joinAdminEval = moderationService.evaluateTrueAdmin({
        clientId,
        username: resolvedHandle,
        ipAddress: conn.ipAddress,
        bureaucratToken: typeof payload.bureaucratToken === 'string' ? payload.bureaucratToken : null,
      });
      if (joinAdminEval.isTrueAdmin) {
        conn.isAdmin = true;
      } else if (joinAdminEval.adminGrantStatus === 'revoked' || joinAdminEval.blockedByModeration) {
        conn.isAdmin = false;
      } else if (payload.isAdmin !== undefined) {
        conn.isAdmin = Boolean(payload.isAdmin);
      }

      if (
        !existingProfile ||
        existingProfile.handle !== resolvedHandle ||
        existingProfile.statusText !== resolvedStatus ||
        Boolean(existingProfile.handleLocked) !== resolvedLocked
      ) {
        this.profilesMap.set(clientId, {
          handle: resolvedHandle,
          statusText: resolvedStatus,
          handleLocked: resolvedLocked,
        });
        this.schedulePersist();
      }

      let roomsUpdated = false;
      for (const room of this.roomsMap.values()) {
        if (room.kind === 'dm' && room.participants?.includes(clientId)) {
          room.participantHandles = {
            ...(room.participantHandles || {}),
            [clientId]: conn.handle,
          };
          roomsUpdated = true;
        }
      }
      if (roomsUpdated) {
        this.schedulePersist();
      }

      if (
        resolvedHandle &&
        !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(resolvedHandle) &&
        !moderationService.isAccountDeleted(conn.clientId)
      ) {
        this.onUserAuthenticated?.({
          clientId: conn.clientId,
          handle: resolvedHandle,
          ipAddress: conn.ipAddress,
          isAdmin: Boolean(conn.isAdmin),
        });
      }

      this.sendJson(conn.socket, 'init:state', {
        self: {
          clientId: conn.clientId,
          handle: conn.handle,
          statusText: conn.statusText,
          avatarColor: conn.avatarColor,
        },
        ...this.buildInitStateForClient(clientId, conn.isAdmin),
      });
      this.broadcastPresence();
      return;
    }

    if (event === 'admin:activate') {
      const activateEval = moderationService.evaluateTrueAdmin({
        clientId: conn.clientId,
        username: conn.handle,
        ipAddress: conn.ipAddress,
        bureaucratToken: typeof payload?.bureaucratToken === 'string' ? payload.bureaucratToken : null,
      });
      if (activateEval.adminGrantStatus === 'revoked' || activateEval.blockedByModeration) {
        conn.isAdmin = false;
        this.sendJson(conn.socket, 'error', { message: 'Administrator privileges revoked or blocked.' });
        return;
      }
      conn.isAdmin = true;
      this.sendJson(conn.socket, 'init:state', {
        self: {
          clientId: conn.clientId,
          handle: conn.handle,
          statusText: conn.statusText,
          avatarColor: conn.avatarColor,
        },
        ...this.buildInitStateForClient(conn.clientId, true),
      });
      return;
    }

    if (!conn.clientId) {
      this.sendJson(conn.socket, 'error', { message: 'Authenticate with auth:join first' });
      return;
    }

    if (event === 'profile:update') {
      const accessCheck = moderationService.evaluateAccess({
        clientId: conn.clientId,
        username: conn.handle,
        ipAddress: conn.ipAddress,
      });
      if (accessCheck.hardBlocked && (!conn.isAdmin || accessCheck.explicitHardBlocked)) {
        this.sendJson(conn.socket, 'moderation:blocked', { block: accessCheck.hardBlocked });
        return;
      }

      const existingProfile = this.profilesMap.get(conn.clientId);
      const isLocked = Boolean(
        existingProfile &&
          (existingProfile.handleLocked || !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(existingProfile.handle))
      );
      const incomingHandle = sanitizeHandle(payload.handle, conn.handle);
      if (!isLocked && moderationService.checkUsernameRule(incomingHandle)) {
        const rule = moderationService.checkUsernameRule(incomingHandle)!;
        this.sendJson(conn.socket, 'error', { message: `Username blocked: ${rule.reason}` });
        return;
      }
      const nextHandle = isLocked ? conn.handle : incomingHandle;
      const nextLocked = isLocked || !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(nextHandle);
      const nextStatus = String(payload.statusText ?? conn.statusText).trim().slice(0, 48) || 'Available';

      this.profilesMap.set(conn.clientId, {
        handle: nextHandle,
        statusText: nextStatus,
        handleLocked: nextLocked,
      });

      for (const c of this.connections) {
        if (c.clientId === conn.clientId) {
          c.handle = nextHandle;
          c.statusText = nextStatus;
        }
      }

      for (const room of this.roomsMap.values()) {
        if (room.kind === 'dm' && room.participants?.includes(conn.clientId)) {
          room.participantHandles = {
            ...(room.participantHandles || {}),
            [conn.clientId]: nextHandle,
          };
          this.broadcastToRoom(room, 'room:updated', { room });
        }
      }
      this.schedulePersist();
      this.sendJson(conn.socket, 'profile:ack', {
        clientId: conn.clientId,
        handle: nextHandle,
        statusText: nextStatus,
        avatarColor: conn.avatarColor,
      });
      this.broadcastPresence();
      return;
    }

    if (event === 'state:sync') {
      if (payload.isAdmin !== undefined) {
        conn.isAdmin = Boolean(payload.isAdmin);
      }
      this.sendJson(conn.socket, 'init:state', {
        self: {
          clientId: conn.clientId,
          handle: conn.handle,
          statusText: conn.statusText,
          avatarColor: conn.avatarColor,
        },
        ...this.buildInitStateForClient(conn.clientId, conn.isAdmin),
      });
      return;
    }

    const messagingActionEvents = new Set([
      'channel:create',
      'dm:open',
      'dm:add_participants',
      'dm:rename',
      'message:send',
      'message:edit',
      'message:react',
      'typing:start',
    ]);
    if (messagingActionEvents.has(event)) {
      const accessCheck = moderationService.evaluateAccess({
        clientId: conn.clientId,
        username: conn.handle,
        ipAddress: conn.ipAddress,
      });
      const enforceHard = accessCheck.hardBlocked && (!conn.isAdmin || accessCheck.explicitHardBlocked);
      const enforceSoft =
        event !== 'typing:start' &&
        accessCheck.softBlocked &&
        (!conn.isAdmin || accessCheck.explicitSoftBlocked);
      const enforceMsg =
        accessCheck.messagingBlocked && (!conn.isAdmin || accessCheck.explicitMessagingBlocked);
      const enforcePartial =
        accessCheck.partialBlocked &&
        (!conn.isAdmin || accessCheck.explicitPartialBlocked) &&
        (accessCheck.blockedApps.includes('messages') ||
          accessCheck.blockedCapabilities.includes('messaging_send'));

      const blockingRecord =
        (enforceHard ? accessCheck.hardBlocked : null) ||
        (enforceMsg ? accessCheck.messagingBlocked : null) ||
        (enforceSoft ? accessCheck.softBlocked : null) ||
        (enforcePartial ? accessCheck.partialBlocked : null);

      if (blockingRecord) {
        this.sendJson(conn.socket, 'moderation:blocked', { block: blockingRecord });
        this.sendJson(conn.socket, 'moderation:update', accessCheck);
        this.sendJson(conn.socket, 'error', { message: blockingRecord.reason });
        return;
      }
      if (
        accessCheck.requiresRename &&
        (!conn.isAdmin || accessCheck.explicitUsernameViolation || Boolean(accessCheck.usernameRuleViolation))
      ) {
        const msg =
          accessCheck.usernameViolation?.reason ||
          'Username policy violation active. Please rename your username first.';
        this.sendJson(conn.socket, 'moderation:update', accessCheck);
        this.sendJson(conn.socket, 'error', { message: msg });
        return;
      }
    }

    if (event === 'channel:create') {
      const name = sanitizeChannelName(payload.name);
      if (!name) {
        this.sendJson(conn.socket, 'error', { message: 'Channel name must include letters or numbers' });
        return;
      }
      const roomId = `channel:${name}`;
      const existing = this.roomsMap.get(roomId);
      if (existing) {
        this.sendJson(conn.socket, 'room:created', { room: existing });
        return;
      }
      const topic = String(payload.topic || '').trim().slice(0, 120) || 'Channel discussion';
      const room: ChatRoom = {
        id: roomId,
        kind: 'channel',
        name,
        topic,
        createdBy: conn.clientId,
        createdAt: Date.now(),
        lastMessageAt: 0,
      };
      this.roomsMap.set(roomId, room);
      this.messagesMap.set(roomId, []);
      this.schedulePersist();
      this.broadcastAll('room:created', { room });
      return;
    }

    if (event === 'dm:open' || event === 'dm:admin_open' || event === 'dm:add_participants') {
      const peers = this.buildPeerList();
      const resolveIdentifier = (raw: string, explicitHandle?: string): { clientId: string; handle: string } | null => {
        const cleaned = String(raw || '').trim().slice(0, 64);
        if (!cleaned) return null;

        if (cleaned === conn.clientId) {
          return { clientId: conn.clientId, handle: conn.handle };
        }

        const peerById = peers.find((p) => p.clientId === cleaned);
        if (peerById) {
          return { clientId: peerById.clientId, handle: peerById.handle };
        }

        const lower = cleaned.toLowerCase();
        const peerByHandle = peers.find((p) => p.handle.toLowerCase() === lower);
        if (peerByHandle) {
          return { clientId: peerByHandle.clientId, handle: peerByHandle.handle };
        }

        for (const existingRoom of this.roomsMap.values()) {
          if (existingRoom.kind !== 'dm' || !existingRoom.participantHandles) continue;
          if (existingRoom.participantHandles[cleaned]) {
            return { clientId: cleaned, handle: existingRoom.participantHandles[cleaned] };
          }
          for (const [cid, h] of Object.entries(existingRoom.participantHandles)) {
            if (h.toLowerCase() === lower) {
              return { clientId: cid, handle: h };
            }
          }
        }

        const fallbackHandle = sanitizeHandle(explicitHandle || cleaned, `User-${cleaned.slice(-4)}`);
        return { clientId: cleaned, handle: fallbackHandle };
      };

      const resolvedMap = new Map<string, string>();
      const addResolved = (item: { clientId: string; handle: string } | null) => {
        if (item && item.clientId) {
          resolvedMap.set(item.clientId, item.handle);
        }
      };

      if (event === 'dm:add_participants') {
        const baseRoomId = String(payload.roomId || '').trim();
        const baseRoom = this.roomsMap.get(baseRoomId);
        if (!baseRoom || baseRoom.kind !== 'dm' || !this.canAccessRoom(baseRoom, conn.clientId, conn.isAdmin)) {
          this.sendJson(conn.socket, 'error', { message: 'DM thread not found or inaccessible' });
          return;
        }
        for (const pid of baseRoom.participants || []) {
          addResolved(resolveIdentifier(pid, baseRoom.participantHandles?.[pid]));
        }
      }

      if (Array.isArray(payload.participantIds)) {
        for (const entry of payload.participantIds) {
          addResolved(resolveIdentifier(String(entry || '')));
        }
      }

      if (Array.isArray(payload.targetClientIds)) {
        for (const entry of payload.targetClientIds) {
          addResolved(resolveIdentifier(String(entry || '')));
        }
      }

      if (typeof payload.targetClientId === 'string' && payload.targetClientId.trim()) {
        const parts = payload.targetClientId.split(',').map((s: string) => s.trim()).filter(Boolean);
        for (const part of parts) {
          addResolved(
            resolveIdentifier(
              part,
              parts.length === 1 && payload.targetHandle ? String(payload.targetHandle) : undefined
            )
          );
        }
      }

      if (conn.isAdmin && payload.sourceClientId) {
        addResolved(resolveIdentifier(String(payload.sourceClientId), payload.sourceHandle ? String(payload.sourceHandle) : undefined));
      }

      // Include the caller when using standard dm:open, or when admin only entered 1 recipient
      if (event === 'dm:open' || (event === 'dm:admin_open' && resolvedMap.size < 2 && !Array.isArray(payload.participantIds))) {
        resolvedMap.set(conn.clientId, conn.handle);
      }

      const participants = Array.from(resolvedMap.keys()).sort();
      if (participants.length < 2) {
        this.sendJson(conn.socket, 'error', { message: 'Select at least 2 participants for a direct message.' });
        return;
      }

      const participantHandles: Record<string, string> = {};
      for (const pid of participants) {
        participantHandles[pid] = resolvedMap.get(pid) || `User-${pid.slice(-4)}`;
      }

      const customName = typeof payload.name === 'string' ? payload.name.trim().replace(/[\r\n\t]+/g, ' ').slice(0, 48) : '';
      const defaultName = participants.map((pid) => participantHandles[pid]).join(' · ');
      const roomId = makeDmRoomId(participants);
      let room = this.roomsMap.get(roomId);

      if (!room) {
        room = {
          id: roomId,
          kind: 'dm',
          name: customName || defaultName,
          ...(customName ? { customName } : {}),
          topic: participants.length > 2 ? `Group Direct Message · ${participants.length} members` : 'Direct message',
          createdBy: conn.clientId,
          createdAt: Date.now(),
          participants,
          participantHandles,
          lastMessageAt: 0,
        };
        this.roomsMap.set(roomId, room);
        this.messagesMap.set(roomId, []);
        this.schedulePersist();
        this.broadcastToRoom(room, 'room:created', { room });
      } else {
        room.participantHandles = {
          ...(room.participantHandles || {}),
          ...participantHandles,
        };
        if (customName) {
          room.customName = customName;
          room.name = customName;
          this.schedulePersist();
          this.broadcastToRoom(room, 'room:updated', { room });
        }
        this.sendJson(conn.socket, 'room:created', { room });
      }
      return;
    }

    if (event === 'dm:rename') {
      const roomId = String(payload.roomId || '').trim();
      const nextName = String(payload.name || '').trim().replace(/[\r\n\t]+/g, ' ').slice(0, 48);
      const room = this.roomsMap.get(roomId);
      if (!room || room.kind !== 'dm' || !this.canAccessRoom(room, conn.clientId, conn.isAdmin)) return;
      room.customName = nextName || undefined;
      if (nextName) {
        room.name = nextName;
      } else if (room.participants) {
        room.name = room.participants.map((pid) => room.participantHandles?.[pid] || pid).join(' · ');
      }
      this.schedulePersist();
      this.broadcastToRoom(room, 'room:updated', { room });
      return;
    }

    if (event === 'message:send') {
      const roomId = String(payload.roomId || '').trim();
      const rawText = String(payload.text || '').replace(/\r\n/g, '\n').trim();
      const clientMsgId = payload.clientMsgId ? String(payload.clientMsgId).slice(0, 96) : undefined;

      if (!roomId || !rawText || rawText.length > 4000) return;
      const room = this.roomsMap.get(roomId);
      if (!room || !this.canAccessRoom(room, conn.clientId, conn.isAdmin)) {
        this.sendJson(conn.socket, 'error', { message: 'Room unavailable' });
        return;
      }

      const list = this.messagesMap.get(roomId) || [];
      if (clientMsgId) {
        const dup = list.find((m) => m.clientMsgId === clientMsgId);
        if (dup) {
          this.sendJson(conn.socket, 'message:created', { message: dup });
          return;
        }
      }

      const replyToId = payload.replyToId ? String(payload.replyToId).slice(0, 96) : null;
      const validReply = replyToId && list.some((m) => m.id === replyToId) ? replyToId : null;

      const senderHandle = conn.isAdmin && payload.isSystemAdmin
        ? '⚡ SYSTEM ADMIN'
        : conn.handle;

      const senderColor = conn.isAdmin && payload.isSystemAdmin
        ? '#f59e0b'
        : conn.avatarColor;

      const msg: ChatMessage = {
        id: `msg_${crypto.randomBytes(8).toString('hex')}`,
        clientMsgId,
        roomId,
        senderId: conn.clientId,
        senderHandle,
        senderColor,
        text: rawText,
        replyToId: validReply,
        reactions: {},
        createdAt: Date.now(),
        editedAt: null,
        deletedAt: null,
      };

      list.push(msg);
      if (list.length > MAX_MESSAGES_PER_ROOM) {
        list.splice(0, list.length - MAX_MESSAGES_PER_ROOM);
      }
      this.messagesMap.set(roomId, list);
      room.lastMessageAt = msg.createdAt;

      this.clearTyping(roomId, conn.clientId);
      this.schedulePersist();
      this.broadcastToRoom(room, 'message:created', { message: msg });
      return;
    }

    if (event === 'message:edit') {
      const roomId = String(payload.roomId || '').trim();
      const messageId = String(payload.messageId || '').trim();
      const nextText = String(payload.text || '').replace(/\r\n/g, '\n').trim();

      if (!roomId || !messageId || !nextText || nextText.length > 4000) return;
      const room = this.roomsMap.get(roomId);
      if (!room || !this.canAccessRoom(room, conn.clientId, conn.isAdmin)) return;

      const list = this.messagesMap.get(roomId) || [];
      const msg = list.find((m) => m.id === messageId);
      if (!msg || msg.deletedAt) return;
      if (!conn.isAdmin && msg.senderId !== conn.clientId) return;

      msg.text = nextText;
      msg.editedAt = Date.now();
      this.schedulePersist();
      this.broadcastToRoom(room, 'message:updated', { message: msg });
      return;
    }

    if (event === 'message:delete') {
      const roomId = String(payload.roomId || '').trim();
      const messageId = String(payload.messageId || '').trim();
      const isReqAdmin = Boolean(payload.isAdmin) || Boolean(conn.isAdmin);

      if (!roomId || !messageId) return;
      const room = this.roomsMap.get(roomId);
      if (!room || !this.canAccessRoom(room, conn.clientId, isReqAdmin)) return;

      const list = this.messagesMap.get(roomId) || [];
      const msg = list.find((m) => m.id === messageId);
      if (!msg || msg.deletedAt) return;
      if (!isReqAdmin && msg.senderId !== conn.clientId) return;

      msg.deletedAt = Date.now();
      msg.text = '';
      msg.reactions = {};
      this.schedulePersist();
      this.broadcastToRoom(room, 'message:updated', { message: msg });
      return;
    }

    if (event === 'message:admin_purge_all') {
      if (!conn.isAdmin && !payload.isAdmin) {
        this.sendJson(conn.socket, 'error', { message: 'Admin privileges required' });
        return;
      }
      this.purgeAllMessagesDailyHST('All message threads manually purged by Super Admin.');
      return;
    }

    if (event === 'message:react') {
      const roomId = String(payload.roomId || '').trim();
      const messageId = String(payload.messageId || '').trim();
      const emoji = String(payload.emoji || '').trim().slice(0, 12);

      if (!roomId || !messageId || !emoji) return;
      const room = this.roomsMap.get(roomId);
      if (!room || !this.canAccessRoom(room, conn.clientId, conn.isAdmin)) return;

      const list = this.messagesMap.get(roomId) || [];
      const msg = list.find((m) => m.id === messageId);
      if (!msg || msg.deletedAt) return;

      const currentUsers = Array.isArray(msg.reactions[emoji]) ? [...msg.reactions[emoji]] : [];
      const idx = currentUsers.indexOf(conn.clientId);
      if (idx === -1) {
        currentUsers.push(conn.clientId);
      } else {
        currentUsers.splice(idx, 1);
      }

      if (currentUsers.length === 0) {
        delete msg.reactions[emoji];
      } else {
        msg.reactions[emoji] = currentUsers;
      }

      this.schedulePersist();
      this.broadcastToRoom(room, 'message:updated', { message: msg });
      return;
    }

    if (event === 'typing:start' || event === 'typing:stop') {
      const roomId = String(payload.roomId || '').trim();
      const room = this.roomsMap.get(roomId);
      if (!room || !this.canAccessRoom(room, conn.clientId, conn.isAdmin)) return;

      let roomTyping = this.typingState.get(roomId);
      if (!roomTyping) {
        roomTyping = new Map();
        this.typingState.set(roomId, roomTyping);
      }

      if (event === 'typing:stop') {
        if (!roomTyping.has(conn.clientId)) return;
        roomTyping.delete(conn.clientId);
      } else {
        roomTyping.set(conn.clientId, {
          handle: conn.handle,
          expiresAt: Date.now() + TYPING_TTL_MS,
        });
      }

      this.broadcastToRoom(room, 'typing:update', {
        roomId,
        users: Array.from(roomTyping.entries()).map(([cid, info]) => ({
          clientId: cid,
          handle: info.handle,
        })),
      });
    }
  }
}
