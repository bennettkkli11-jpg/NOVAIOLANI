export type ModerationBlockType =
  | 'hard_block'
  | 'soft_block'
  | 'partial_block'
  | 'username_violation'
  | 'messaging_block';

export type ModerationDurationMode = 'indefinite' | 'timed';

export type PartialCapability =
  | 'web_browsing'
  | 'file_uploads'
  | 'file_downloads'
  | 'messaging_send'
  | 'support_tickets'
  | 'suggestions_post'
  | 'shop_checkout'
  | 'admin_tools';

export const ALL_PARTIAL_CAPABILITIES: PartialCapability[] = [
  'web_browsing',
  'file_uploads',
  'file_downloads',
  'messaging_send',
  'support_tickets',
  'suggestions_post',
  'shop_checkout',
  'admin_tools',
];

export const PARTIAL_CAPABILITY_META: Record<
  PartialCapability,
  { id: PartialCapability; label: string; description: string }
> = {
  web_browsing: {
    id: 'web_browsing',
    label: 'Web Browsing & Proxy',
    description: 'Blocks Nova Surf proxy, web search, and Chromium browser sessions.',
  },
  file_uploads: {
    id: 'file_uploads',
    label: 'File Share Uploads',
    description: 'Prevents uploading new files or ZIP archives to Nova Share.',
  },
  file_downloads: {
    id: 'file_downloads',
    label: 'File Share Downloads',
    description: 'Prevents downloading or extracting files from Nova Share.',
  },
  messaging_send: {
    id: 'messaging_send',
    label: 'Send Messages (Read-Only)',
    description: 'Allows opening Messages to read, but blocks sending, editing, reacting, and creating rooms.',
  },
  support_tickets: {
    id: 'support_tickets',
    label: 'Support Requests',
    description: 'Blocks submitting new support tickets or posting replies.',
  },
  suggestions_post: {
    id: 'suggestions_post',
    label: 'Global Suggestions Writes',
    description: 'Blocks posting new suggestions, commenting, or upvoting.',
  },
  shop_checkout: {
    id: 'shop_checkout',
    label: 'Shop Checkout',
    description: 'Blocks placing orders in Shop while still allowing browsing.',
  },
  admin_tools: {
    id: 'admin_tools',
    label: 'Admin Dashboard & APIs',
    description: 'Blocks access to Admin Dashboard and privileged admin API endpoints.',
  },
};

export interface ModerationBlockRecord {
  id: string;
  type: ModerationBlockType;
  targetClientId: string | null;
  targetUsername: string | null;
  targetIp: string | null;
  matchIp: boolean;
  durationMode: ModerationDurationMode;
  durationMinutes: number | null;
  reason: string;
  issuedBy: string;
  createdAt: number;
  expiresAt: number | null; // null = indefinite
  revokedAt: number | null;
  revokedBy: string | null;
  forcedHandle?: string | null;
  resolvedAt?: number | null;
  blockedApps?: string[];
  blockedCapabilities?: PartialCapability[];
}

export type RemoteControlActionType =
  | 'close_all_windows'
  | 'close_app'
  | 'open_app'
  | 'force_logout'
  | 'send_notice'
  | 'set_theme';

export interface RemoteControlCommand {
  id: string;
  action: RemoteControlActionType;
  appId?: string | null;
  message?: string | null;
  theme?: 'dark' | 'light' | null;
  targetClientId: string | null;
  targetUsername: string | null;
  targetIp: string | null;
  matchIp: boolean;
  issuedBy: string;
  createdAt: number;
  expiresAt: number;
}

export type TrueAdminLevel = 'bureaucrat' | 'granted_admin' | 'none';

export interface TrueAdminVerification {
  isTrueAdmin: boolean;
  level: TrueAdminLevel;
  adminGrantStatus: 'active' | 'revoked' | 'none';
  blockedByModeration: boolean;
  randomAccessEnabled: boolean;
}

