export type PresetImageKey =
  | 'studio_card'
  | 'obsidian_boxy'
  | 'glitch_graphic'
  | 'washed_cream'
  | 'crimson_signal'
  | 'custom';

export type ShopPricingMode = 'fixed' | 'best_offer' | 'price_or_offer';

export interface ShopOffer {
  id: string;
  buyerName: string;
  buyerClientId?: string;
  amountCents: number;
  note?: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
}

export interface ShopProduct {
  id: string;
  sku: string;
  name: string;
  merchant: string;
  sellerName?: string;
  sellerClientId?: string;
  category: string;
  description: string;
  specs: string;
  colorway: string;
  priceCents: number;
  pricingMode?: ShopPricingMode;
  acceptsOffers?: boolean;
  offers?: ShopOffer[];
  compareAtCents?: number | null;
  imageKey: PresetImageKey;
  customImageUrl?: string | null;
  stockByVariant: Record<string, number>;
  rating: number;
  updatedAt: number;
}

export interface ShopModes {
  stateNotice: string;
}

export interface ShopState {
  version: number;
  updatedAt: number;
  modes: ShopModes;
  products: ShopProduct[];
}

export const COMMON_CATEGORIES = [
  'Apparel',
  'Footwear',
  'Accessories',
  'Electronics',
  'Home & Living',
  'Collectibles',
  'General',
] as const;

const CHANNEL_NAME = 'novaos_shop_sync_v1';
const WINDOW_EVENT_NAME = 'novaos:shop-updated';

export function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function getVariantKeys(product: ShopProduct): string[] {
  const keys = Object.keys(product.stockByVariant || {});
  return keys.length > 0 ? keys : ['Standard'];
}

export function getTotalStock(product: ShopProduct): number {
  return Object.values(product.stockByVariant || {}).reduce((acc, qty) => acc + (qty || 0), 0);
}

export function broadcastShopUpdate(state?: ShopState): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(WINDOW_EVENT_NAME, { detail: state || null }));
  try {
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'shop_updated', state: state || null, ts: Date.now() });
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel failures
  }
}

export function subscribeShopUpdates(handler: (state: ShopState | null) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const onWindowEvent = (e: Event) => {
    const detail = (e as CustomEvent<ShopState | null>).detail || null;
    handler(detail);
  };
  window.addEventListener(WINDOW_EVENT_NAME, onWindowEvent);

  let channel: BroadcastChannel | null = null;
  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (msg) => {
        if (msg?.data?.type === 'shop_updated') {
          handler((msg.data.state as ShopState | null) || null);
        }
      };
    }
  } catch {
    channel = null;
  }

  return () => {
    window.removeEventListener(WINDOW_EVENT_NAME, onWindowEvent);
    if (channel) {
      try {
        channel.close();
      } catch {}
    }
  };
}

export async function fetchShopState(): Promise<ShopState> {
  const res = await fetch('/api/shop/state');
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Failed to load Shop storefront');
  }
  return data as ShopState;
}
