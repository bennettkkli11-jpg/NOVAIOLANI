import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ImagePlus,
  PackagePlus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Store,
  Trash2,
} from 'lucide-react';
import { sound } from '../../services/sound';
import {
  COMMON_CATEGORIES,
  type PresetImageKey,
  type ShopPricingMode,
  type ShopState,
  broadcastShopUpdate,
  fetchShopState,
  formatUsd,
  getTotalStock,
  getVariantKeys,
  subscribeShopUpdates,
} from '../../services/shopClient';
import { resolveItemImage } from './shopAssets';

interface AdminShopPanelProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

type VariantPresetMode = 'standard' | 'apparel' | 'footwear' | 'custom';

const PRESET_VARIANTS: Record<Exclude<VariantPresetMode, 'custom'>, string[]> = {
  standard: ['Standard'],
  apparel: ['S', 'M', 'L', 'XL', 'XXL'],
  footwear: ['7', '8', '9', '10', '11', '12'],
};

export const AdminShopPanel: React.FC<AdminShopPanelProps> = ({ onNotify }) => {
  const [shopState, setShopState] = useState<ShopState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noticeDraft, setNoticeDraft] = useState('');

  // Custom Addition Builder Form State (All Items)
  const [newName, setNewName] = useState('');
  const [newMerchant, setNewMerchant] = useState('NOVA STUDIO');
  const [newPricingMode, setNewPricingMode] = useState<ShopPricingMode>('price_or_offer');
  const [newPriceUsd, setNewPriceUsd] = useState('65');
  const [categoryPreset, setCategoryPreset] = useState<string>('Electronics');
  const [customCategory, setCustomCategory] = useState('');
  const [newSpecs, setNewSpecs] = useState('Mint Condition');
  const [newColorway, setNewColorway] = useState('Matte Obsidian');
  const [newImageKey, setNewImageKey] = useState<PresetImageKey>('studio_card');
  const [newCustomImageUrl, setNewCustomImageUrl] = useState('');
  const [newDescription, setNewDescription] = useState('');

  const [variantMode, setVariantMode] = useState<VariantPresetMode>('standard');
  const [customVariantsText, setCustomVariantsText] = useState('128GB, 256GB, 512GB');
  const [variantStockDraft, setVariantStockDraft] = useState<Record<string, string>>({
    Standard: '20',
    S: '10',
    M: '15',
    L: '15',
    XL: '10',
    XXL: '5',
    '7': '6',
    '8': '10',
    '9': '12',
    '10': '10',
    '11': '8',
    '12': '4',
  });

  const activeVariantList = useMemo(() => {
    if (variantMode !== 'custom') {
      return PRESET_VARIANTS[variantMode];
    }
    const parsed = customVariantsText
      .split(',')
      .map((v) => v.trim().slice(0, 24))
      .filter(Boolean);
    return parsed.length > 0 ? Array.from(new Set(parsed)).slice(0, 8) : ['Standard'];
  }, [variantMode, customVariantsText]);

  const loadShop = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const next = await fetchShopState();
      setShopState(next);
      setNoticeDraft(next.modes.stateNotice);
    } catch (err: any) {
      onNotify?.(err?.message || 'Unable to load storefront inventory', 'info');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadShop();
    return subscribeShopUpdates((incoming) => {
      if (incoming) {
        setShopState(incoming);
        setNoticeDraft(incoming.modes.stateNotice);
      } else {
        void loadShop(true);
      }
    });
  }, [loadShop]);

  const applyServerState = (next: ShopState, toastMsg?: string) => {
    setShopState(next);
    setNoticeDraft(next.modes.stateNotice);
    broadcastShopUpdate(next);
    if (toastMsg) onNotify?.(toastMsg, 'success');
  };

  const handleRestock = async (payload: {
    productId?: string;
    variant?: string;
    delta?: number;
    setExact?: number;
    onlySoldOut?: boolean;
    label: string;
  }) => {
    sound.playClick();
    setBusyId(payload.productId || 'global');
    try {
      const res = await fetch('/api/shop/admin/restock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify?.(data?.error || 'Restock failed', 'info');
        return;
      }
      if (data.state) {
        applyServerState(
          data.state as ShopState,
          `${payload.label} (${data.unitsAdded >= 0 ? `+${data.unitsAdded}` : data.unitsAdded} units across ${data.touchedSkus ?? 0} SKU)`
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleMode = async (patch: Record<string, unknown>, message: string) => {
    sound.playClick();
    setBusyId('modes');
    try {
      const res = await fetch('/api/shop/admin/modes', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (res.ok && data.state) {
        applyServerState(data.state as ShopState, message);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_200_000) {
      onNotify?.('Please select an image smaller than 1.2 MB', 'info');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNewCustomImageUrl(reader.result);
        setNewImageKey('custom');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRespondOffer = async (
    productId: string,
    offerId: string,
    decision: 'accept' | 'decline'
  ) => {
    sound.playClick();
    setBusyId(offerId);
    try {
      const res = await fetch(`/api/shop/offers/${encodeURIComponent(offerId)}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({ productId, decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify?.(data?.error || 'Could not update offer', 'info');
        return;
      }
      if (data.state) {
        applyServerState(
          data.state as ShopState,
          decision === 'accept' ? 'Offer accepted and inventory updated' : 'Offer declined'
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    sound.playClick();
    setBusyId('create');

    const finalCategory =
      categoryPreset === '__custom__'
        ? customCategory.trim() || 'Custom'
        : categoryPreset;

    const priceCents =
      newPricingMode === 'best_offer'
        ? 0
        : Math.max(100, Math.round((Number(newPriceUsd) || 25) * 100));
    const stockByVariant: Record<string, number> = {};
    for (const v of activeVariantList) {
      const rawQty = variantStockDraft[v] ?? '10';
      stockByVariant[v] = Math.max(0, Math.floor(Number(rawQty) || 0));
    }

    try {
      const res = await fetch('/api/shop/admin/product', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          name: trimmed,
          merchant: newMerchant.trim() || 'NOVA STUDIO',
          sellerName: newMerchant.trim() || 'Admin Storefront',
          category: finalCategory,
          specs: newSpecs.trim() || 'Mint Condition',
          colorway: newColorway.trim() || 'Default',
          description: newDescription.trim() || undefined,
          priceCents,
          pricingMode: newPricingMode,
          acceptsOffers: newPricingMode !== 'fixed',
          imageKey: newCustomImageUrl.trim() ? 'custom' : newImageKey,
          customImageUrl: newCustomImageUrl.trim() || null,
          stockByVariant,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify?.(data?.error || 'Could not publish custom item', 'info');
        return;
      }
      if (data.state) {
        applyServerState(data.state as ShopState, `Published "${trimmed}" to Shop storefront`);
      }
      setNewName('');
      setNewDescription('');
      setNewCustomImageUrl('');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProduct = async (id: string, name: string) => {
    sound.playClick();
    setBusyId(id);
    try {
      const res = await fetch(`/api/shop/admin/product/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      const data = await res.json();
      if (res.ok && data.state) {
        applyServerState(data.state as ShopState, `Removed ${name}`);
      }
    } finally {
      setBusyId(null);
    }
  };

  if (loading && !shopState) {
    return (
      <div className="p-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>Loading Shop storefront inventory...</span>
      </div>
    );
  }

  const products = shopState?.products || [];
  const modes = shopState?.modes;
  const totalUnits = products.reduce((sum, p) => sum + getTotalStock(p), 0);
  const soldOutSkus = products.filter((p) => getTotalStock(p) === 0).length;

  return (
    <div className="space-y-5">
      {/* Top Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400">Custom Item SKUs</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white">
            {products.length}
          </div>
          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
            {soldOutSkus} sold out
          </div>
        </div>
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400">Live Stock Units</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
            {totalUnits}
          </div>
          <div className="text-[11px] text-slate-500 font-mono">All Categories &amp; Variants</div>
        </div>
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400">Marketplace Status</div>
          <div className="text-lg font-bold font-mono text-emerald-400">
            ONLINE
          </div>
          <div className="text-[11px] text-slate-500 font-mono">Global Open Catalog</div>
        </div>
      </div>

      {/* Add Custom Item Form (Any Category & Variant) */}
      <form
        onSubmit={handleCreateProduct}
        className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#A78BFA]" />
              <span>Add Custom Item to Storefront</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Publish any product (electronics, apparel, footwear, accessories, collectibles) for a fixed price, price or best offer, or best offer only.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(new CustomEvent('novaos:open-app', { detail: { appId: 'shop' } }))
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5433EB] hover:bg-[#4323D8] text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Open Shop App</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Item Title (e.g. Studio Headphones, Boxy Tee, Runner Sneakers)"
            className="lg:col-span-2 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-sky-500"
            required
          />
          <input
            type="text"
            value={newMerchant}
            onChange={(e) => setNewMerchant(e.target.value)}
            placeholder="Brand / Seller Name"
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-sky-500"
          />
          <select
            value={newPricingMode}
            onChange={(e) => setNewPricingMode(e.target.value as ShopPricingMode)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none"
          >
            <option value="price_or_offer">Price or Best Offer</option>
            <option value="fixed">Fixed Price Only</option>
            <option value="best_offer">Best Offer Only</option>
          </select>
          {newPricingMode === 'best_offer' ? (
            <div className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-amber-300 font-mono flex items-center">
              Open to Offers
            </div>
          ) : (
            <input
              type="number"
              min="1"
              max="99999"
              value={newPriceUsd}
              onChange={(e) => setNewPriceUsd(e.target.value)}
              placeholder="Price (USD)"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono outline-none focus:border-sky-500"
            />
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <select
            value={categoryPreset}
            onChange={(e) => {
              const cat = e.target.value;
              setCategoryPreset(cat);
              if (cat === 'Apparel') {
                setVariantMode('apparel');
              } else if (cat === 'Footwear') {
                setVariantMode('footwear');
              } else if (variantMode === 'apparel' || variantMode === 'footwear') {
                setVariantMode('standard');
              }
            }}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none"
          >
            {COMMON_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                Category: {c}
              </option>
            ))}
            <option value="__custom__">Category: Custom...</option>
          </select>

          {categoryPreset === '__custom__' ? (
            <input
              type="text"
              value={customCategory}
              onChange={(e) => setCustomCategory(e.target.value)}
              placeholder="Custom category name"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          ) : (
            <input
              type="text"
              value={newSpecs}
              onChange={(e) => setNewSpecs(e.target.value)}
              placeholder="Specs / Material (e.g. ANC Wireless, 320 GSM)"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-sky-500"
            />
          )}

          <input
            type="text"
            value={newColorway}
            onChange={(e) => setNewColorway(e.target.value)}
            placeholder="Colorway / Finish"
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-sky-500"
          />

          <select
            value={newImageKey}
            onChange={(e) => {
              const k = e.target.value as PresetImageKey;
              setNewImageKey(k);
              if (k !== 'custom') setNewCustomImageUrl('');
            }}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none"
          >
            <option value="studio_card">Card: Clean Studio Tile (Any Item)</option>
            <option value="obsidian_boxy">Preset: Obsidian Apparel Photo</option>

            <option value="washed_cream">Preset: Washed Cream Photo</option>
            <option value="crimson_signal">Preset: Crimson Signal Photo</option>
            <option value="glitch_graphic">Preset: Chalk White Graphic Photo</option>
            <option value="custom">Custom Image URL / Upload</option>
          </select>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-xs">
          <input
            type="text"
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            placeholder="Item description & details..."
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-sky-500"
          />
          <input
            type="url"
            value={newCustomImageUrl.startsWith('data:') ? '' : newCustomImageUrl}
            onChange={(e) => {
              setNewCustomImageUrl(e.target.value);
              if (e.target.value.trim()) setNewImageKey('custom');
            }}
            placeholder={
              newCustomImageUrl.startsWith('data:')
                ? 'Uploaded item image ready'
                : 'Custom item photo URL (https://...)'
            }
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white outline-none focus:border-sky-500"
          />
          <label className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 cursor-pointer whitespace-nowrap">
            <ImagePlus className="w-3.5 h-3.5 text-sky-400" />
            <span>Upload Item Photo</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageFileSelect}
              className="hidden"
            />
          </label>
        </div>

        {/* Dynamic Variant Option Config + Per-Variant Initial Stock */}
        <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400 font-medium">Variant Options:</span>
              {(
                [
                  { id: 'standard', label: 'Standard / One Size' },
                  { id: 'apparel', label: 'Apparel (S-XXL)' },
                  { id: 'footwear', label: 'Footwear (7-12)' },
                  { id: 'custom', label: 'Custom Variants' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setVariantMode(m.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    variantMode === m.id
                      ? 'bg-[#5433EB] text-white'
                      : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={!newName.trim() || Boolean(busyId)}
              className="px-4 py-1.5 rounded-lg bg-[#5433EB] hover:bg-[#4323D8] disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap"
            >
              Publish Custom Item
            </button>
          </div>

          {variantMode === 'custom' && (
            <input
              type="text"
              value={customVariantsText}
              onChange={(e) => setCustomVariantsText(e.target.value)}
              placeholder="Comma-separated options (e.g. Black, Silver, 256GB, EU 42)"
              className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-sky-500"
            />
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400 text-[11px]">Initial Stock:</span>
            {activeVariantList.map((v) => (
              <label
                key={v}
                className="inline-flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1"
              >
                <span className="font-mono text-[11px] text-slate-300">{v}</span>
                <input
                  type="number"
                  min="0"
                  max="9999"
                  value={variantStockDraft[v] ?? '10'}
                  onChange={(e) =>
                    setVariantStockDraft((prev) => ({ ...prev, [v]: e.target.value }))
                  }
                  className="w-12 bg-transparent font-mono text-xs text-white text-right outline-none tabular-nums"
                />
              </label>
            ))}
          </div>
        </div>
      </form>

      {/* Global Restock Controls */}
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Store className="w-4 h-4 text-[#5433EB]" />
              <span>Bulk Restocks &amp; Inventory</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Instant inventory adjustments and stock updates live to Shop storefront.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(busyId) || products.length === 0}
              onClick={() =>
                handleRestock({ onlySoldOut: true, delta: 15, label: 'Restocked sold-out items' })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              <span>Restock Sold-Out (+15)</span>
            </button>
            <button
              type="button"
              disabled={Boolean(busyId) || products.length === 0}
              onClick={() => handleRestock({ delta: 10, label: 'Global +10 restock' })}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              +10 All SKUs
            </button>
            {products.length > 0 && (
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={async () => {
                  sound.playClick();
                  const res = await fetch('/api/shop/admin/clear', {
                    method: 'POST',
                    headers: { 'x-novaos-admin': 'true' },
                  });
                  const data = await res.json();
                  if (res.ok && data.state) {
                    applyServerState(data.state as ShopState, 'Cleared storefront catalog');
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-rose-950/60 border border-slate-800 text-xs text-slate-300 hover:text-rose-200 whitespace-nowrap shrink-0"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={noticeDraft}
            onChange={(e) => setNoticeDraft(e.target.value)}
            placeholder="Global Marketplace announcement banner..."
            className="flex-1 bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
          />
          <button
            type="button"
            onClick={() =>
              handleToggleMode({ stateNotice: noticeDraft }, 'Updated marketplace banner notice')
            }
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white whitespace-nowrap shrink-0"
          >
            Save Banner
          </button>
        </div>
      </div>

      {/* Custom Item Inventory & Per-Variant Restock Queue */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-xs font-bold text-white">Custom Item Inventory &amp; Restocks</h3>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            v{shopState?.version ?? 1}
          </span>
        </div>

        {products.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No custom items added yet. Use the form above to publish any item category to Shop.
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {products.map((prod) => {
              const total = getTotalStock(prod);
              const imgUrl = resolveItemImage(prod.imageKey, prod.customImageUrl);
              const variants = getVariantKeys(prod);
              return (
                <div
                  key={prod.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-950/50 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={prod.name}
                        className="w-16 h-12 rounded-lg object-cover bg-slate-950 border border-slate-800 shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-12 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center font-bold text-xs text-slate-300 font-mono shrink-0">
                        {prod.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-white">
                        <span className="truncate">{prod.name}</span>
                        <span className="font-mono text-[10px] text-sky-400 shrink-0">
                          {prod.category}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {prod.sku}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2 mt-0.5 font-mono tabular-nums">
                        <span>{prod.sellerName || prod.merchant}</span>
                        <span>·</span>
                        <span className="text-slate-200">
                          {prod.pricingMode === 'best_offer'
                            ? 'Best Offer Only'
                            : prod.pricingMode === 'price_or_offer' || prod.acceptsOffers
                            ? `${formatUsd(prod.priceCents)} or Best Offer`
                            : formatUsd(prod.priceCents)}
                        </span>
                        {(prod.offers?.filter((o) => o.status === 'pending').length || 0) > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-amber-400 font-semibold">
                              {prod.offers!.filter((o) => o.status === 'pending').length} pending offer(s)
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span
                          className={
                            total === 0
                              ? 'text-rose-400 font-semibold'
                              : total <= 5
                              ? 'text-amber-400 font-semibold'
                              : 'text-emerald-400 font-semibold'
                          }
                        >
                          {total === 0 ? 'SOLD OUT' : `${total} units`}
                        </span>
                      </div>
                      {Array.isArray(prod.offers) &&
                        prod.offers.some((o) => o.status === 'pending') && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {prod.offers
                              .filter((o) => o.status === 'pending')
                              .map((offer) => (
                                <div
                                  key={offer.id}
                                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-950 border border-amber-500/30 text-[11px]"
                                >
                                  <span className="text-slate-200 font-medium">
                                    {offer.buyerName}: {formatUsd(offer.amountCents)}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={Boolean(busyId)}
                                    onClick={() =>
                                      void handleRespondOffer(prod.id, offer.id, 'accept')
                                    }
                                    className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                                  >
                                    Accept
                                  </button>
                                  <button
                                    type="button"
                                    disabled={Boolean(busyId)}
                                    onClick={() =>
                                      void handleRespondOffer(prod.id, offer.id, 'decline')
                                    }
                                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-300"
                                  >
                                    Decline
                                  </button>
                                </div>
                              ))}
                          </div>
                        )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="flex flex-wrap items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 font-mono text-[11px] tabular-nums">
                      {variants.map((v) => {
                        const qty = prod.stockByVariant[v] || 0;
                        return (
                          <button
                            key={v}
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() =>
                              handleRestock({
                                productId: prod.id,
                                variant: v,
                                delta: 5,
                                label: `Restocked ${prod.name} (${v})`,
                              })
                            }
                            title={`Click to +5 option ${v}`}
                            className={`px-1.5 py-0.5 rounded transition-colors ${
                              qty === 0
                                ? 'text-rose-400 hover:bg-rose-950/60'
                                : 'text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            {v}:{qty}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        handleRestock({
                          productId: prod.id,
                          delta: 10,
                          label: `Restocked ${prod.name}`,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap"
                    >
                      +10 All
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        handleRestock({
                          productId: prod.id,
                          delta: 25,
                          label: `Heavy restock ${prod.name}`,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap"
                    >
                      +25 All
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() =>
                        handleRestock({
                          productId: prod.id,
                          setExact: 0,
                          label: `Marked ${prod.name} Sold Out`,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 border border-slate-700 text-[11px] text-slate-300 hover:text-rose-200 whitespace-nowrap"
                    >
                      Zero Out
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => handleDeleteProduct(prod.id, prod.name)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300"
                      title="Delete SKU"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
