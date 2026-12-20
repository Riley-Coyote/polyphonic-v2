export type MessagingPlatform = 'telegram' | 'discord' | 'slack' | 'whatsapp';

export type MessagingLinkStatus = 'pending_pair' | 'active' | 'paused' | 'revoked';

export interface MessagingChannelLink {
  id: string;
  user_id: string;
  agent_id: string;
  platform: MessagingPlatform;
  external_account_id: string;
  external_workspace_id: string | null;
  external_channel_id: string | null;
  external_username: string | null;
  status: MessagingLinkStatus;
  dm_only: boolean;
  allow_group_mentions: boolean;
  proactive_delivery_enabled: boolean;
  quiet_hours_respected: boolean;
  created_at: string;
  updated_at: string;
}

export interface PendingPairCodeMeta {
  agent_id: string;
  platform: MessagingPlatform;
  expires_at: string;
  created_at: string;
}

export interface ChannelMindOption {
  id: string;
  name: string;
  role: string;
}

export interface PlatformReadiness {
  configured: boolean;
  webhook_url: string;
  bot_handle: string | null;
}

export interface ListLinksResponse {
  ok: true;
  links: MessagingChannelLink[];
  pending_codes: PendingPairCodeMeta[];
  minds: ChannelMindOption[];
  platforms: Record<MessagingPlatform, PlatformReadiness>;
}

export interface GeneratePairCodeResponse {
  ok: true;
  platform: MessagingPlatform;
  agent_id: string;
  pair_code: string;
  expires_at: string;
  ttl_seconds: number;
}

export interface UpdateLinkInput {
  link_id: string;
  agent_id?: string;
  dm_only?: boolean;
  allow_group_mentions?: boolean;
  proactive_delivery_enabled?: boolean;
  quiet_hours_respected?: boolean;
}

export interface PlatformDescriptor {
  id: MessagingPlatform;
  name: string;
  tagline: string;
  pairCommandPrefix: string;
  supportsGroups: boolean;
  setupSteps: readonly string[];
  policyNote?: string;
}

export const MESSAGING_PLATFORM_CATALOG: readonly PlatformDescriptor[] = [
  {
    id: 'telegram',
    name: 'Telegram',
    tagline: 'Direct chats, photos, and voice notes through your Telegram bot.',
    pairCommandPrefix: '/pair',
    supportsGroups: true,
    setupSteps: [
      'Generate a 15-minute single-use pairing code below.',
      'Open a direct message with the Polyphonic Telegram bot.',
      'Send the /pair command to bind your Telegram account to the chosen companion.',
    ],
  },
  {
    id: 'discord',
    name: 'Discord',
    tagline: 'Private DMs or @mention slash commands with Ed25519-verified interactions.',
    pairCommandPrefix: '/pair',
    supportsGroups: true,
    setupSteps: [
      'Generate a 15-minute single-use pairing code below.',
      'Run the /pair slash command in Discord (replies stay ephemeral and private).',
      'Use /ask or /chat in DMs, or enable group mentions below for server channels.',
    ],
  },
  {
    id: 'slack',
    name: 'Slack',
    tagline: 'Threaded DMs and optional channel mentions in your Slack workspace.',
    pairCommandPrefix: '/pair',
    supportsGroups: true,
    setupSteps: [
      'Generate a 15-minute single-use pairing code below.',
      'Message the Polyphonic app directly in Slack with the /pair command.',
      'Replies stay threaded and inherit your companion’s memory and quiet hours.',
    ],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    tagline: 'Everyday messaging, photos, and voice notes via Meta WhatsApp Cloud API.',
    pairCommandPrefix: 'pair',
    supportsGroups: false,
    policyNote: 'WhatsApp replies obey Meta’s 24-hour customer-service reply window.',
    setupSteps: [
      'Generate a 15-minute single-use pairing code below.',
      'Send the pair command to your configured WhatsApp Cloud API line.',
      'Only paired numbers receive replies; unknown senders see only a pairing prompt.',
    ],
  },
];
