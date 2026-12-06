import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';

export interface AdminEncryptedPacketRecord {
  id: string;
  channel: string;
  keyFingerprint: string;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  hmacB64: string;
  createdAt: number;
}

interface PersistedAdminEncryptedStore {
  version: 1;
  packets: AdminEncryptedPacketRecord[];
}

const STORE_FILE = path.resolve(process.cwd(), '.novaos-admin-e2ee.json');
const MAX_PACKETS = 600;
const BASE64_PATTERN = /^[A-Za-z0-9+/=]{8,65536}$/;

function sanitizeChannel(raw: unknown): string {
  const cleaned = String(raw || 'ops-command')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);
  return cleaned || 'ops-command';
}

function sanitizeFingerprint(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-F0-9-]/g, '')
    .slice(0, 24);
  return cleaned || 'UNKNOWN';
}

class AdminEncryptedMessagesService {
  private packets: AdminEncryptedPacketRecord[] = [];

  constructor() {
    this.load();
  }

  private load() {
    try {
      if (!fs.existsSync(STORE_FILE)) {
        this.packets = [];
        return;
      }
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedAdminEncryptedStore;
      if (Array.isArray(parsed.packets)) {
        this.packets = parsed.packets
          .filter(
            (p) =>
              p &&
              typeof p.id === 'string' &&
              typeof p.ciphertextB64 === 'string' &&
              typeof p.ivB64 === 'string' &&
              typeof p.saltB64 === 'string' &&
              typeof p.hmacB64 === 'string'
          )
          .slice(-MAX_PACKETS);
      }
    } catch {
      this.packets = [];
    }
  }

  private save() {
    try {
      const payload: PersistedAdminEncryptedStore = {
        version: 1,
        packets: this.packets.slice(-MAX_PACKETS),
      };
      const tmp = `${STORE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, STORE_FILE);
    } catch (err) {
      console.error('[AdminE2EE] Failed to persist encrypted packets:', err);
    }
  }

  public listPackets(channel?: string): {
    packets: AdminEncryptedPacketRecord[];
    channels: string[];
  } {
    const channelSet = new Set<string>(['ops-command', 'security-alerts', 'vault-audit']);
    for (const pkt of this.packets) {
      channelSet.add(pkt.channel);
    }

    const filtered = channel
      ? this.packets.filter((p) => p.channel === sanitizeChannel(channel))
      : this.packets;

    return {
      packets: filtered.slice().sort((a, b) => a.createdAt - b.createdAt),
      channels: Array.from(channelSet),
    };
  }

  public addPacket(input: {
    channel?: unknown;
    keyFingerprint?: unknown;
    saltB64?: unknown;
    ivB64?: unknown;
    ciphertextB64?: unknown;
    hmacB64?: unknown;
  }): AdminEncryptedPacketRecord {
    const saltB64 = String(input.saltB64 || '').trim();
    const ivB64 = String(input.ivB64 || '').trim();
    const ciphertextB64 = String(input.ciphertextB64 || '').trim();
    const hmacB64 = String(input.hmacB64 || '').trim();

    if (
      !BASE64_PATTERN.test(saltB64) ||
      !BASE64_PATTERN.test(ivB64) ||
      !BASE64_PATTERN.test(ciphertextB64) ||
      !BASE64_PATTERN.test(hmacB64)
    ) {
      throw new Error('Malformed encrypted packet fields. Expected valid WebCrypto base64 envelopes.');
    }

    const record: AdminEncryptedPacketRecord = {
      id: `e2ee_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      channel: sanitizeChannel(input.channel),
      keyFingerprint: sanitizeFingerprint(input.keyFingerprint),
      saltB64,
      ivB64,
      ciphertextB64,
      hmacB64,
      createdAt: Date.now(),
    };

    this.packets.push(record);
    if (this.packets.length > MAX_PACKETS) {
      this.packets = this.packets.slice(-MAX_PACKETS);
    }
    this.save();
    return record;
  }

  public deletePacket(id: string): boolean {
    const before = this.packets.length;
    this.packets = this.packets.filter((p) => p.id !== id);
    if (this.packets.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  public purgeChannel(channel?: string): number {
    const before = this.packets.length;
    if (channel) {
      const target = sanitizeChannel(channel);
      this.packets = this.packets.filter((p) => p.channel !== target);
    } else {
      this.packets = [];
    }
    const removed = before - this.packets.length;
    if (removed > 0) {
      this.save();
    }
    return removed;
  }
}

export const adminEncryptedMessagesService = new AdminEncryptedMessagesService();

export function registerAdminEncryptedMessageRoutes(app: express.Application): void {
  app.get('/api/admin/encrypted-messages', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const channel = typeof req.query.channel === 'string' ? req.query.channel : undefined;
    return res.json(adminEncryptedMessagesService.listPackets(channel));
  });

  app.post('/api/admin/encrypted-messages', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const packet = adminEncryptedMessagesService.addPacket({
        channel: req.body?.channel,
        keyFingerprint: req.body?.keyFingerprint,
        saltB64: req.body?.saltB64,
        ivB64: req.body?.ivB64,
        ciphertextB64: req.body?.ciphertextB64,
        hmacB64: req.body?.hmacB64,
      });
      return res.status(201).json({ packet });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Invalid encrypted message envelope' });
    }
  });

  app.delete('/api/admin/encrypted-messages/:id', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const removed = adminEncryptedMessagesService.deletePacket(req.params.id);
    if (!removed) {
      return res.status(404).json({ error: 'Encrypted message not found' });
    }
    return res.json({ ok: true });
  });

  app.delete('/api/admin/encrypted-messages', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const channel = typeof req.query.channel === 'string' ? req.query.channel : undefined;
    const deletedCount = adminEncryptedMessagesService.purgeChannel(channel);
    return res.json({ ok: true, deletedCount });
  });
}
