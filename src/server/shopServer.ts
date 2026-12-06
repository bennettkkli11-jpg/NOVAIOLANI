import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';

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

const DEFAULT_STORE_FILE = path.resolve(process.cwd(), '.novaos-shop.json');

function createInitialState(): ShopState {
  return {
    version: 1,
    updatedAt: Date.now(),
    modes: {
      stateNotice: 'NOVAOS GLOBAL OPEN MARKETPLACE · LIST ANY ITEM FOR PRICE OR BEST OFFER',
    },
    products: [],
  };
}

function clampStock(n: unknown): number {
  const val = Math.floor(Number(n));
  if (!Number.isFinite(val) || val < 0) return 0;
  return Math.min(9999, val);
}

function sanitizeVariantMap(raw: unknown): Record<string, number> {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, number> = {};
  for (const [rawKey, rawVal] of Object.entries(obj)) {
    const cleanKey = String(rawKey || '').trim().slice(0, 24);
    if (!cleanKey) continue;
    out[cleanKey] = clampStock(rawVal);
  }
  if (Object.keys(out).length === 0) {
    out.Standard = 10;
  }
  return out;
}

function sanitizeCustomImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(https?:\/\/|data:image\/(png|jpeg|jpg|webp|gif);base64,)/i.test(trimmed)) {
    return trimmed.slice(0, 2_000_000);
  }
  return null;
}

function sanitizeOffers(raw: unknown): ShopOffer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object'))
    .map((o) => ({
      id: String(o.id || `off-${Date.now().toString(36)}`),
      buyerName: String(o.buyerName || 'Buyer').trim().slice(0, 48) || 'Buyer',
      buyerClientId: o.buyerClientId ? String(o.buyerClientId).slice(0, 64) : undefined,
      amountCents: Math.max(100, Math.min(99_999_00, Math.round(Number(o.amountCents) || 100))),
      note: o.note ? String(o.note).trim().slice(0, 180) : undefined,
      status:
        o.status === 'accepted' || o.status === 'declined' ? o.status : ('pending' as const),
      createdAt: Number(o.createdAt) || Date.now(),
    }))
    .slice(0, 50);
}

function normalizePricingMode(
  rawMode: unknown,
  acceptsOffersRaw: unknown,
  priceCents: number
): ShopPricingMode {
  if (rawMode === 'best_offer' || rawMode === 'price_or_offer' || rawMode === 'fixed') {
    return rawMode;
  }
  if (acceptsOffersRaw) {
    return priceCents > 0 ? 'price_or_offer' : 'best_offer';
  }
  return 'fixed';
}

export class ShopStoreService {
  private filePath: string;
  private state: ShopState;

  constructor(storeFilePath = DEFAULT_STORE_FILE) {
    this.filePath = storeFilePath;
    this.state = this.load();
  }

  private load(): ShopState {
    try {
      if (!fs.existsSync(this.filePath)) {
        const fresh = createInitialState();
        this.saveState(fresh);
        return fresh;
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Omit<Partial<ShopState>, 'products'> & {
        products?: Array<Record<string, any>>;
      };
      const fallback = createInitialState();
      const products: ShopProduct[] = Array.isArray(parsed.products)
        ? parsed.products.map((p: Record<string, any>) => {
            const rawPrice = Math.max(0, Number(p.priceCents) || 0);
            const pricingMode = normalizePricingMode(p.pricingMode, p.acceptsOffers, rawPrice);
            const priceCents =
              pricingMode === 'best_offer' ? 0 : Math.max(100, rawPrice || 2500);
            return {
              id: String(p.id || `itm-${Date.now().toString(36)}`),
              sku: String(p.sku || 'CUS-ITM-001'),
              name: String(p.name || 'Custom Item'),
              merchant: String(p.merchant || p.sellerName || 'GLOBAL MARKETPLACE'),
              sellerName: p.sellerName ? String(p.sellerName).slice(0, 48) : undefined,
              sellerClientId: p.sellerClientId ? String(p.sellerClientId).slice(0, 64) : undefined,
              category: String(p.category || p.collection || 'All Items'),
              description: String(p.description || ''),
              specs: String(p.specs || p.fabricWeight || 'Standard'),
              colorway: String(p.colorway || 'Default'),
              priceCents,
              pricingMode,
              acceptsOffers:
                pricingMode === 'best_offer' ||
                pricingMode === 'price_or_offer' ||
                Boolean(p.acceptsOffers),
              offers: sanitizeOffers(p.offers),
              compareAtCents: p.compareAtCents ? Number(p.compareAtCents) : null,
              imageKey: (p.imageKey as PresetImageKey) || 'studio_card',
              customImageUrl: sanitizeCustomImageUrl(p.customImageUrl),
              stockByVariant: sanitizeVariantMap(p.stockByVariant || p.stockBySize),
              rating: Number(p.rating) || 5.0,
              updatedAt: Number(p.updatedAt) || Date.now(),
            };
          })
        : [];
      const rawNotice =
        typeof parsed.modes?.stateNotice === 'string' ? parsed.modes.stateNotice.trim() : '';
      const cleanNotice =
        rawNotice && !/pyongyang|dprk|north korea/i.test(rawNotice)
          ? rawNotice.slice(0, 140)
          : fallback.modes.stateNotice;
      const modes: ShopModes = {
        stateNotice: cleanNotice,
      };
      return {
        version: Number(parsed.version) || 1,
        updatedAt: Number(parsed.updatedAt) || Date.now(),
        modes,
        products,
      };
    } catch {
      const fresh = createInitialState();
      this.saveState(fresh);
      return fresh;
    }
  }

  private saveState(next: ShopState) {
    try {
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[ShopStore] Failed to persist storefront state:', err);
    }
  }

  private bump() {
    this.state.version += 1;
    this.state.updatedAt = Date.now();
    this.saveState(this.state);
  }

  public getState(): ShopState {
    return JSON.parse(JSON.stringify(this.state)) as ShopState;
  }

  public updateModes(patch: Partial<ShopModes>): ShopState {
    if (typeof patch.stateNotice === 'string' && patch.stateNotice.trim()) {
      this.state.modes.stateNotice = patch.stateNotice.trim().slice(0, 140);
    }
    this.bump();
    return this.getState();
  }

  public restockProduct(params: {
    productId?: string;
    variant?: string;
    size?: string;
    delta?: number;
    setExact?: number;
    onlySoldOut?: boolean;
  }): { state: ShopState; unitsAdded: number; touchedSkus: number } {
    const { productId, delta, setExact, onlySoldOut } = params;
    const rawVariant = (params.variant ?? params.size ?? 'ALL').trim();
    const targets = productId
      ? this.state.products.filter((p) => p.id === productId)
      : this.state.products;

    if (productId && targets.length === 0) {
      throw new Error('Product not found.');
    }

    let unitsAdded = 0;
    let touchedSkus = 0;

    for (const prod of targets) {
      const keys = Object.keys(prod.stockByVariant);
      const currentTotal = keys.reduce((acc, k) => acc + (prod.stockByVariant[k] || 0), 0);
      if (onlySoldOut && currentTotal > 0) continue;

      const isAll = rawVariant.toUpperCase() === 'ALL' || !rawVariant;
      const targetKeys = isAll
        ? keys
        : keys.filter((k) => k.toLowerCase() === rawVariant.toLowerCase());

      if (targetKeys.length === 0) {
        if (!isAll) {
          throw new Error(`Invalid option "${rawVariant}" for ${prod.name}.`);
        }
        continue;
      }

      let modified = false;
      for (const k of targetKeys) {
        const before = prod.stockByVariant[k] || 0;
        const after =
          typeof setExact === 'number'
            ? clampStock(setExact)
            : clampStock(before + (typeof delta === 'number' ? Math.round(delta) : 10));
        if (after !== before) {
          prod.stockByVariant[k] = after;
          unitsAdded += after - before;
          modified = true;
        }
      }
      if (modified) {
        prod.updatedAt = Date.now();
        touchedSkus += 1;
      }
    }

    if (touchedSkus > 0) {
      this.bump();
    }
    return { state: this.getState(), unitsAdded, touchedSkus };
  }

  public upsertProduct(input: {
    id?: string;
    name: string;
    merchant?: string;
    sellerName?: string;
    sellerClientId?: string;
    category?: string;
    collection?: string;
    description?: string;
    specs?: string;
    colorway?: string;
    priceCents?: number;
    pricingMode?: ShopPricingMode;
    acceptsOffers?: boolean;
    compareAtCents?: number | null;
    imageKey?: PresetImageKey;
    customImageUrl?: string | null;
    stockByVariant?: Record<string, number>;
    stockBySize?: Record<string, number>;
  }): { product: ShopProduct; state: ShopState } {
    const cleanName = String(input.name || '').trim().slice(0, 80);
    if (!cleanName) {
      throw new Error('Item name is required.');
    }
    const cleanSeller = String(input.sellerName || input.merchant || 'Community Seller')
      .trim()
      .slice(0, 40);
    const cleanMerchant = String(input.merchant || cleanSeller || 'GLOBAL MARKETPLACE')
      .trim()
      .slice(0, 40);
    const cleanCategory =
      String(input.category || input.collection || 'General').trim().slice(0, 36) || 'General';

    const rawPrice = Math.round(Number(input.priceCents) || 0);
    const pricingMode = normalizePricingMode(input.pricingMode, input.acceptsOffers, rawPrice);
    const acceptsOffers =
      pricingMode === 'best_offer' ||
      pricingMode === 'price_or_offer' ||
      Boolean(input.acceptsOffers);
    const priceCents =
      pricingMode === 'best_offer'
        ? 0
        : Math.max(100, Math.min(9_999_900, rawPrice || 2500));

    const customImageUrl = sanitizeCustomImageUrl(input.customImageUrl);
    const validPresetKeys: PresetImageKey[] = [
      'studio_card',
      'obsidian_boxy',
      'glitch_graphic',
      'washed_cream',
      'crimson_signal',
      'custom',
    ];
    const imageKey: PresetImageKey = customImageUrl
      ? 'custom'
      : validPresetKeys.includes(input.imageKey as PresetImageKey)
      ? (input.imageKey as PresetImageKey)
      : 'studio_card';

    const existing = input.id
      ? this.state.products.find((p) => p.id === input.id)
      : undefined;

    const incomingStock = input.stockByVariant || input.stockBySize;

    if (existing) {
      existing.name = cleanName;
      existing.merchant = cleanMerchant;
      if (input.sellerName) existing.sellerName = cleanSeller;
      existing.category = cleanCategory;
      if (input.description !== undefined) {
        existing.description = String(input.description).trim().slice(0, 300);
      }
      if (input.specs !== undefined) {
        existing.specs = String(input.specs).trim().slice(0, 60);
      }
      if (input.colorway !== undefined) {
        existing.colorway = String(input.colorway).trim().slice(0, 60);
      }
      existing.priceCents = priceCents;
      existing.pricingMode = pricingMode;
      existing.acceptsOffers = acceptsOffers;
      if (input.compareAtCents !== undefined) {
        existing.compareAtCents =
          input.compareAtCents && input.compareAtCents > priceCents
            ? Math.round(input.compareAtCents)
            : null;
      }
      existing.imageKey = imageKey;
      existing.customImageUrl = customImageUrl ?? existing.customImageUrl ?? null;
      if (incomingStock) {
        existing.stockByVariant = sanitizeVariantMap(incomingStock);
      }
      existing.updatedAt = Date.now();
      this.bump();
      return { product: { ...existing }, state: this.getState() };
    }

    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);
    const id = `itm-${slug || 'custom'}-${Date.now().toString(36).slice(-4)}`;
    const nextNum = this.state.products.length + 1;
    const product: ShopProduct = {
      id,
      sku: `CUS-ITM-${String(nextNum).padStart(3, '0')}`,
      name: cleanName,
      merchant: cleanMerchant,
      sellerName: cleanSeller,
      sellerClientId: input.sellerClientId ? String(input.sellerClientId).slice(0, 64) : undefined,
      category: cleanCategory,
      description:
        String(input.description || '').trim().slice(0, 300) ||
        'Listed on NovaOS Global Open Marketplace.',
      specs: String(input.specs || 'Standard').trim().slice(0, 60),
      colorway: String(input.colorway || 'Default').trim().slice(0, 60),
      priceCents,
      pricingMode,
      acceptsOffers,
      offers: [],
      compareAtCents:
        input.compareAtCents && input.compareAtCents > priceCents
          ? Math.round(input.compareAtCents)
          : null,
      imageKey,
      customImageUrl,
      stockByVariant: sanitizeVariantMap(incomingStock || { Standard: 1 }),
      rating: 5.0,
      updatedAt: Date.now(),
    };

    this.state.products.unshift(product);
    this.bump();
    return { product: { ...product }, state: this.getState() };
  }

  public submitOffer(input: {
    productId: string;
    buyerName?: string;
    buyerClientId?: string;
    amountCents: number;
    note?: string;
  }): { offer: ShopOffer; product: ShopProduct; state: ShopState } {
    const product = this.state.products.find((p) => p.id === input.productId);
    if (!product) {
      throw new Error('Listing not found.');
    }
    if (!product.acceptsOffers && product.pricingMode === 'fixed') {
      throw new Error('This listing only accepts direct checkout at the listed price.');
    }
    const totalStock = Object.values(product.stockByVariant).reduce((a, b) => a + (b || 0), 0);
    if (totalStock <= 0) {
      throw new Error('This listing is currently sold out.');
    }
    const amountCents = Math.round(Number(input.amountCents) || 0);
    if (!Number.isFinite(amountCents) || amountCents < 100) {
      throw new Error('Offer amount must be at least $1.00.');
    }
    if (amountCents > 9_999_900) {
      throw new Error('Offer amount exceeds maximum limit.');
    }

    const offer: ShopOffer = {
      id: `off-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      buyerName: String(input.buyerName || 'Guest Buyer').trim().slice(0, 48) || 'Guest Buyer',
      buyerClientId: input.buyerClientId ? String(input.buyerClientId).slice(0, 64) : undefined,
      amountCents,
      note: input.note ? String(input.note).trim().slice(0, 180) : undefined,
      status: 'pending',
      createdAt: Date.now(),
    };

    if (!Array.isArray(product.offers)) product.offers = [];
    product.offers.unshift(offer);
    product.offers = product.offers.slice(0, 50);
    product.updatedAt = Date.now();
    this.bump();
    return { offer, product: { ...product }, state: this.getState() };
  }

  public respondToOffer(input: {
    productId: string;
    offerId: string;
    decision: 'accept' | 'decline';
    requesterClientId?: string;
    isAdmin?: boolean;
  }): { offer: ShopOffer; state: ShopState } {
    const product = this.state.products.find((p) => p.id === input.productId);
    if (!product) {
      throw new Error('Listing not found.');
    }
    const isOwner =
      Boolean(product.sellerClientId) &&
      Boolean(input.requesterClientId) &&
      product.sellerClientId === input.requesterClientId;
    if (!input.isAdmin && !isOwner) {
      throw new Error('Only the seller or an administrator can respond to offers.');
    }
    const offers = Array.isArray(product.offers) ? product.offers : [];
    const offer = offers.find((o) => o.id === input.offerId);
    if (!offer) {
      throw new Error('Offer not found.');
    }
    if (offer.status !== 'pending') {
      throw new Error(`Offer has already been ${offer.status}.`);
    }

    offer.status = input.decision === 'accept' ? 'accepted' : 'declined';
    if (input.decision === 'accept') {
      const firstInStockKey = Object.keys(product.stockByVariant).find(
        (k) => (product.stockByVariant[k] || 0) > 0
      );
      if (firstInStockKey) {
        product.stockByVariant[firstInStockKey] = Math.max(
          0,
          product.stockByVariant[firstInStockKey] - 1
        );
      }
    }
    product.updatedAt = Date.now();
    this.bump();
    return { offer, state: this.getState() };
  }

  public deleteProduct(
    productId: string,
    opts?: { requesterClientId?: string; isAdmin?: boolean }
  ): ShopState {
    const target = this.state.products.find((p) => p.id === productId);
    if (!target) {
      throw new Error('Product not found.');
    }
    if (opts && !opts.isAdmin) {
      const isOwner =
        Boolean(target.sellerClientId) &&
        Boolean(opts.requesterClientId) &&
        target.sellerClientId === opts.requesterClientId;
      if (!isOwner) {
        throw new Error('Only the seller or an administrator can remove this listing.');
      }
    }
    this.state.products = this.state.products.filter((p) => p.id !== productId);
    this.bump();
    return this.getState();
  }

  public purchaseCart(input: {
    items: Array<{ productId: string; variant?: string; size?: string; quantity: number }>;
  }): { totalCents: number; totalUnits: number; state: ShopState } {
    const items = Array.isArray(input.items) ? input.items : [];
    if (items.length === 0) {
      throw new Error('Your shopping bag is empty.');
    }

    const decrements: Array<{ product: ShopProduct; variantKey: string; qty: number }> = [];
    let totalCents = 0;
    let totalUnits = 0;

    for (const raw of items) {
      const product = this.state.products.find((p) => p.id === raw.productId);
      if (!product) {
        throw new Error(`Item "${raw.productId}" is no longer available.`);
      }
      if (product.pricingMode === 'best_offer' || product.priceCents <= 0) {
        throw new Error(`"${product.name}" is Best Offer only — submit an offer on its listing.`);
      }
      const requestedVariant = String(raw.variant ?? raw.size ?? '').trim();
      const matchedKey =
        Object.keys(product.stockByVariant).find(
          (k) => k.toLowerCase() === requestedVariant.toLowerCase()
        ) || (requestedVariant === '' ? Object.keys(product.stockByVariant)[0] : undefined);

      if (!matchedKey) {
        throw new Error(`Invalid option "${requestedVariant}" for ${product.name}.`);
      }
      const qty = Math.max(1, Math.min(50, Math.floor(Number(raw.quantity) || 1)));
      const avail = product.stockByVariant[matchedKey] || 0;
      if (avail < qty) {
        throw new Error(
          avail === 0
            ? `${product.name} (${matchedKey}) is currently sold out.`
            : `Only ${avail} left for ${product.name} (${matchedKey}).`
        );
      }
      decrements.push({ product, variantKey: matchedKey, qty });
      totalCents += product.priceCents * qty;
      totalUnits += qty;
    }

    for (const d of decrements) {
      d.product.stockByVariant[d.variantKey] = Math.max(
        0,
        d.product.stockByVariant[d.variantKey] - d.qty
      );
      d.product.updatedAt = Date.now();
    }

    this.bump();
    return { totalCents, totalUnits, state: this.getState() };
  }

  public clearCatalog(): ShopState {
    this.state.products = [];
    this.bump();
    return this.getState();
  }
}

export const shopStoreService = new ShopStoreService();

export function registerShopRoutes(app: express.Application): void {
  app.get('/api/shop/state', (_req, res) => {
    return res.json(shopStoreService.getState());
  });

  // Public listing creation: ANY user can list an item for a fixed price, price or best offer, or best offer only
  app.post('/api/shop/listings', (req, res) => {
    try {
      const result = shopStoreService.upsertProduct({
        name: String(req.body?.name || ''),
        merchant: String(req.body?.merchant || req.body?.sellerName || 'Community Seller'),
        sellerName: req.body?.sellerName ? String(req.body.sellerName) : undefined,
        sellerClientId: req.body?.sellerClientId ? String(req.body.sellerClientId) : undefined,
        category: req.body?.category ? String(req.body.category) : undefined,
        collection: req.body?.collection ? String(req.body.collection) : undefined,
        description: req.body?.description,
        specs: req.body?.specs,
        colorway: req.body?.colorway,
        priceCents: req.body?.priceCents !== undefined ? Number(req.body.priceCents) : 0,
        pricingMode: req.body?.pricingMode,
        acceptsOffers: Boolean(req.body?.acceptsOffers),
        compareAtCents:
          req.body?.compareAtCents !== undefined ? Number(req.body.compareAtCents) : undefined,
        imageKey: req.body?.imageKey,
        customImageUrl: req.body?.customImageUrl,
        stockByVariant: req.body?.stockByVariant,
      });
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Unable to list item' });
    }
  });

  // Public listing removal (seller matching sellerClientId or admin)
  app.delete('/api/shop/listings/:id', (req, res) => {
    const isAdmin = req.headers['x-novaos-admin'] === 'true';
    const requesterClientId = String(
      req.headers['x-novaos-client-id'] || req.body?.clientId || ''
    ).trim();
    try {
      const state = shopStoreService.deleteProduct(String(req.params.id), {
        requesterClientId,
        isAdmin,
      });
      return res.json({ ok: true, state });
    } catch (err: any) {
      return res.status(403).json({ ok: false, error: err?.message || 'Unable to delete listing' });
    }
  });

  // Submit a Best Offer on any listing that accepts offers
  app.post('/api/shop/offers', (req, res) => {
    try {
      const result = shopStoreService.submitOffer({
        productId: String(req.body?.productId || ''),
        buyerName: req.body?.buyerName ? String(req.body.buyerName) : undefined,
        buyerClientId: req.body?.buyerClientId ? String(req.body.buyerClientId) : undefined,
        amountCents: Number(req.body?.amountCents),
        note: req.body?.note ? String(req.body.note) : undefined,
      });
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Unable to submit offer' });
    }
  });

  // Seller or Admin responds to an offer
  app.post('/api/shop/offers/:offerId/respond', (req, res) => {
    const isAdmin = req.headers['x-novaos-admin'] === 'true';
    const requesterClientId = String(
      req.headers['x-novaos-client-id'] || req.body?.clientId || ''
    ).trim();
    const decision = req.body?.decision === 'accept' ? 'accept' : 'decline';
    try {
      const result = shopStoreService.respondToOffer({
        productId: String(req.body?.productId || ''),
        offerId: String(req.params.offerId),
        decision,
        requesterClientId,
        isAdmin,
      });
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Unable to update offer' });
    }
  });

  app.post('/api/shop/checkout', (req, res) => {
    try {
      const result = shopStoreService.purchaseCart({
        items: req.body?.items,
      });
      return res.json({
        ok: true,
        totalCents: result.totalCents,
        totalUnits: result.totalUnits,
        state: result.state,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Purchase failed.' });
    }
  });

  app.post('/api/shop/admin/restock', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const result = shopStoreService.restockProduct({
        productId: req.body?.productId ? String(req.body.productId) : undefined,
        variant: req.body?.variant ? String(req.body.variant) : undefined,
        size: req.body?.size ? String(req.body.size) : undefined,
        delta: req.body?.delta !== undefined ? Number(req.body.delta) : undefined,
        setExact: req.body?.setExact !== undefined ? Number(req.body.setExact) : undefined,
        onlySoldOut: Boolean(req.body?.onlySoldOut),
      });
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Restock failed' });
    }
  });

  app.post('/api/shop/admin/product', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const result = shopStoreService.upsertProduct({
        id: req.body?.id ? String(req.body.id) : undefined,
        name: String(req.body?.name || ''),
        merchant: String(req.body?.merchant || 'GLOBAL MARKETPLACE'),
        sellerName: req.body?.sellerName ? String(req.body.sellerName) : undefined,
        sellerClientId: req.body?.sellerClientId ? String(req.body.sellerClientId) : undefined,
        category: req.body?.category ? String(req.body.category) : undefined,
        collection: req.body?.collection ? String(req.body.collection) : undefined,
        description: req.body?.description,
        specs: req.body?.specs,
        colorway: req.body?.colorway,
        priceCents: req.body?.priceCents !== undefined ? Number(req.body.priceCents) : 0,
        pricingMode: req.body?.pricingMode,
        acceptsOffers: req.body?.acceptsOffers,
        compareAtCents:
          req.body?.compareAtCents !== undefined ? Number(req.body.compareAtCents) : undefined,
        imageKey: req.body?.imageKey,
        customImageUrl: req.body?.customImageUrl,
        stockByVariant: req.body?.stockByVariant,
        stockBySize: req.body?.stockBySize,
      });
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Unable to save item' });
    }
  });

  app.delete('/api/shop/admin/product/:id', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const state = shopStoreService.deleteProduct(String(req.params.id), { isAdmin: true });
      return res.json({ ok: true, state });
    } catch (err: any) {
      return res.status(404).json({ error: err?.message || 'Product not found' });
    }
  });

  app.patch('/api/shop/admin/modes', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const state = shopStoreService.updateModes({
      stateNotice:
        typeof req.body?.stateNotice === 'string' ? req.body.stateNotice : undefined,
    });
    return res.json({ ok: true, state });
  });

  app.post('/api/shop/admin/clear', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const state = shopStoreService.clearCatalog();
    return res.json({ ok: true, state });
  });
}
