import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  ShoppingBag,
  Heart,
  Star,
  RefreshCw,
  X,
  Plus,
  Minus,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  SlidersHorizontal,
  Tag,
  HandCoins,
  ImagePlus,
  Trash2,
} from 'lucide-react';
import { sound } from '../../services/sound';
import { cookieService } from '../../services/cookieService';
import {
  COMMON_CATEGORIES,
  type PresetImageKey,
  type ShopPricingMode,
  type ShopProduct,
  type ShopState,
  broadcastShopUpdate,
  fetchShopState,
  formatUsd,
  getTotalStock,
  getVariantKeys,
  subscribeShopUpdates,
} from '../../services/shopClient';
import { SHOP_HERO_IMAGE, resolveItemImage } from './shopAssets';

interface ShopAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  onOpenAdminShop?: () => void;
}

type ShopNavTab = 'home' | 'all' | 'best_offer' | 'saved';
type VariantPresetMode = 'standard' | 'apparel' | 'footwear' | 'custom';

const PRESET_VARIANTS: Record<Exclude<VariantPresetMode, 'custom'>, string[]> = {
  standard: ['Standard'],
  apparel: ['S', 'M', 'L', 'XL', 'XXL'],
  footwear: ['7', '8', '9', '10', '11', '12'],
};

interface CartEntry {
  productId: string;
  variant: string;
  quantity: number;
}

function getMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'IT';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

function getPricingLabel(product: ShopProduct): string {
  const mode = product.pricingMode || 'fixed';
  if (mode === 'best_offer') return 'Best Offer';
  if (mode === 'price_or_offer' || product.acceptsOffers) {
    return `${formatUsd(product.priceCents)} or Best Offer`;
  }
  return formatUsd(product.priceCents);
}

export const ShopApp: React.FC<ShopAppProps> = ({ onNotify, onOpenAdminShop }) => {
  const [shopState, setShopState] = useState<ShopState | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [navTab, setNavTab] = useState<ShopNavTab>('home');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('novaos_shop_saved_v1');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string>('Standard');

  const [checkingOut, setCheckingOut] = useState(false);
  const [purchaseDoneSummary, setPurchaseDoneSummary] = useState<string | null>(null);

  // Public "List an Item" modal state (available to all users)
  const [isListModalOpen, setIsListModalOpen] = useState(false);
  const [submittingListing, setSubmittingListing] = useState(false);
  const currentClientId = useMemo(() => cookieService.getOrCreateClientId(), []);
  const defaultUserLabel = useMemo(() => {
    const uname = cookieService.getChosenUsername();
    if (uname && uname.trim()) return uname.trim();
    return cookieService.isGuestMode() ? 'Guest Seller' : 'Community Seller';
  }, []);

  const [listTitle, setListTitle] = useState('');
  const [listSellerName, setListSellerName] = useState(defaultUserLabel);
  const [listCategoryPreset, setListCategoryPreset] = useState<string>('Electronics');
  const [listCustomCategory, setListCustomCategory] = useState('');
  const [listPricingMode, setListPricingMode] = useState<ShopPricingMode>('price_or_offer');
  const [listPriceUsd, setListPriceUsd] = useState('45');
  const [listSpecs, setListSpecs] = useState('Gently Used · Clean');
  const [listColorway, setListColorway] = useState('Matte Black');
  const [listDescription, setListDescription] = useState('');
  const [listImageKey, setListImageKey] = useState<PresetImageKey>('studio_card');
  const [listCustomImageUrl, setListCustomImageUrl] = useState('');
  const [listVariantMode, setListVariantMode] = useState<VariantPresetMode>('standard');
  const [listCustomVariantsText, setListCustomVariantsText] = useState('Standard');
  const [listStockDraft, setListStockDraft] = useState<Record<string, string>>({
    Standard: '1',
    S: '2',
    M: '2',
    L: '2',
    XL: '1',
    XXL: '1',
    '7': '1',
    '8': '1',
    '9': '2',
    '10': '2',
    '11': '1',
    '12': '1',
  });

  // Offer submission & response state inside product modal
  const [offerAmountUsd, setOfferAmountUsd] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [submittingOffer, setSubmittingOffer] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });

  const activeListVariants = useMemo(() => {
    if (listVariantMode !== 'custom') {
      return PRESET_VARIANTS[listVariantMode];
    }
    const parsed = listCustomVariantsText
      .split(',')
      .map((v) => v.trim().slice(0, 24))
      .filter(Boolean);
    return parsed.length > 0 ? Array.from(new Set(parsed)).slice(0, 8) : ['Standard'];
  }, [listVariantMode, listCustomVariantsText]);

  const loadState = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setErrorMsg(null);
    try {
      const next = await fetchShopState();
      setShopState(next);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load storefront.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
    const unsub = subscribeShopUpdates((incoming) => {
      if (incoming) {
        setShopState(incoming);
      } else {
        void loadState(true);
      }
    });
    const onFocus = () => void loadState(true);
    const onAdminCheck = () => {
      try {
        setIsAdminUnlocked(localStorage.getItem('novaos_messages_admin') === 'true');
      } catch {
        setIsAdminUnlocked(false);
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('novaos:admin-granted', onAdminCheck);
    window.addEventListener('app:admin-mode', onAdminCheck);
    return () => {
      unsub();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('novaos:admin-granted', onAdminCheck);
      window.removeEventListener('app:admin-mode', onAdminCheck);
    };
  }, [loadState]);

  useEffect(() => {
    try {
      localStorage.setItem('novaos_shop_saved_v1', JSON.stringify(savedIds));
    } catch {}
  }, [savedIds]);

  const products = shopState?.products || [];

  const categoryFilters = useMemo(() => {
    const uniqueCats = Array.from(
      new Set(products.map((p) => p.category.trim()).filter(Boolean))
    );
    return ['All', ...uniqueCats, 'Sold Out'];
  }, [products]);

  useEffect(() => {
    if (!categoryFilters.includes(categoryFilter)) {
      setCategoryFilter('All');
    }
  }, [categoryFilters, categoryFilter]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  useEffect(() => {
    if (!selectedProduct) return;
    const keys = getVariantKeys(selectedProduct);
    const firstAvail = keys.find((v) => (selectedProduct.stockByVariant[v] || 0) > 0);
    setSelectedVariant(firstAvail || keys[0] || 'Standard');
    setOfferAmountUsd(
      selectedProduct.priceCents > 0
        ? String(Math.max(1, Math.round((selectedProduct.priceCents / 100) * 0.85)))
        : '25'
    );
    setOfferNote('');
  }, [selectedProduct?.id]);

  const toggleSaved = (productId: string) => {
    sound.playClick();
    setSavedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setNavTab('all');
    }
  };

  const filteredProducts = useMemo(() => {
    let list = products;
    if (navTab === 'saved') {
      list = list.filter((p) => savedIds.includes(p.id));
    } else if (navTab === 'best_offer') {
      list = list.filter(
        (p) => p.pricingMode === 'best_offer' || p.pricingMode === 'price_or_offer' || p.acceptsOffers
      );
    }
    if (categoryFilter === 'Sold Out') {
      list = list.filter((p) => getTotalStock(p) === 0);
    } else if (categoryFilter !== 'All') {
      list = list.filter((p) => p.category.toLowerCase() === categoryFilter.toLowerCase());
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.merchant.toLowerCase().includes(q) ||
          (p.sellerName || '').toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.colorway.toLowerCase().includes(q) ||
          p.specs.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q)
      );
    }
    return list;
  }, [products, navTab, savedIds, categoryFilter, searchQuery]);

  const handleListImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_200_000) {
      onNotify?.('Please select an image smaller than 1.2 MB', 'info');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setListCustomImageUrl(reader.result);
        setListImageKey('custom');
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePublishListing = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = listTitle.trim();
    if (!cleanTitle || submittingListing) return;
    sound.playClick();
    setSubmittingListing(true);

    const finalCategory =
      listCategoryPreset === '__custom__'
        ? listCustomCategory.trim() || 'General'
        : listCategoryPreset;

    const priceCents =
      listPricingMode === 'best_offer'
        ? 0
        : Math.max(100, Math.round((Number(listPriceUsd) || 25) * 100));

    const stockByVariant: Record<string, number> = {};
    for (const v of activeListVariants) {
      const rawQty = listStockDraft[v] ?? '1';
      stockByVariant[v] = Math.max(0, Math.floor(Number(rawQty) || 0));
    }

    try {
      const cleanSeller = listSellerName.trim() || defaultUserLabel;
      const res = await fetch('/api/shop/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanTitle,
          merchant: cleanSeller,
          sellerName: cleanSeller,
          sellerClientId: currentClientId,
          category: finalCategory,
          specs: listSpecs.trim() || 'Standard',
          colorway: listColorway.trim() || 'Default',
          description: listDescription.trim() || undefined,
          priceCents,
          pricingMode: listPricingMode,
          acceptsOffers: listPricingMode !== 'fixed',
          imageKey: listCustomImageUrl.trim() ? 'custom' : listImageKey,
          customImageUrl: listCustomImageUrl.trim() || null,
          stockByVariant,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        onNotify?.(data?.error || 'Could not publish listing.', 'info');
        return;
      }
      if (data.state) {
        setShopState(data.state as ShopState);
        broadcastShopUpdate(data.state as ShopState);
      }
      sound.playNotification();
      onNotify?.(`Listed "${cleanTitle}" on Shop Marketplace`, 'success');
      setListTitle('');
      setListDescription('');
      setListCustomImageUrl('');
      setListImageKey('studio_card');
      setIsListModalOpen(false);
    } catch {
      onNotify?.('Connection failed while publishing listing.', 'info');
    } finally {
      setSubmittingListing(false);
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent, product: ShopProduct) => {
    e.preventDefault();
    if (submittingOffer) return;
    const amountCents = Math.round((Number(offerAmountUsd) || 0) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 100) {
      onNotify?.('Enter an offer of at least $1.00.', 'info');
      return;
    }
    sound.playClick();
    setSubmittingOffer(true);
    try {
      const buyerName =
        cookieService.getChosenUsername()?.trim() ||
        (cookieService.isGuestMode() ? 'Guest Buyer' : 'Buyer');
      const res = await fetch('/api/shop/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          buyerName,
          buyerClientId: currentClientId,
          amountCents,
          note: offerNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        onNotify?.(data?.error || 'Could not submit offer.', 'info');
        return;
      }
      if (data.state) {
        setShopState(data.state as ShopState);
        broadcastShopUpdate(data.state as ShopState);
      }
      sound.playNotification();
      setOfferNote('');
      onNotify?.(`Submitted ${formatUsd(amountCents)} offer on "${product.name}"`, 'success');
    } catch {
      onNotify?.('Could not reach marketplace server.', 'info');
    } finally {
      setSubmittingOffer(false);
    }
  };

  const handleRespondOffer = async (
    productId: string,
    offerId: string,
    decision: 'accept' | 'decline'
  ) => {
    sound.playClick();
    setBusyActionId(offerId);
    try {
      const res = await fetch(`/api/shop/offers/${encodeURIComponent(offerId)}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-client-id': currentClientId,
          ...(isAdminUnlocked ? { 'x-novaos-admin': 'true' } : {}),
        },
        body: JSON.stringify({ productId, decision, clientId: currentClientId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        onNotify?.(data?.error || 'Unable to update offer.', 'info');
        return;
      }
      if (data.state) {
        setShopState(data.state as ShopState);
        broadcastShopUpdate(data.state as ShopState);
      }
      sound.playNotification();
      onNotify?.(
        decision === 'accept' ? 'Offer accepted — inventory updated' : 'Offer declined',
        'success'
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteListing = async (product: ShopProduct) => {
    sound.playClick();
    setBusyActionId(`del-${product.id}`);
    try {
      const res = await fetch(`/api/shop/listings/${encodeURIComponent(product.id)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-client-id': currentClientId,
          ...(isAdminUnlocked ? { 'x-novaos-admin': 'true' } : {}),
        },
        body: JSON.stringify({ clientId: currentClientId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        onNotify?.(data?.error || 'Unable to remove listing.', 'info');
        return;
      }
      if (data.state) {
        setShopState(data.state as ShopState);
        broadcastShopUpdate(data.state as ShopState);
      }
      setSelectedProductId(null);
      onNotify?.(`Removed listing "${product.name}"`, 'success');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleAddToCart = (product: ShopProduct, variant: string) => {
    if (product.pricingMode === 'best_offer' || product.priceCents <= 0) {
      setSelectedProductId(product.id);
      return;
    }
    const avail = product.stockByVariant[variant] || 0;
    if (avail <= 0) {
      onNotify?.(`${product.name} (${variant}) is currently sold out`, 'info');
      return;
    }
    sound.playClick();
    setCart((prev) => {
      const existing = prev.find((it) => it.productId === product.id && it.variant === variant);
      if (existing) {
        const nextQty = Math.min(avail, existing.quantity + 1);
        return prev.map((it) =>
          it.productId === product.id && it.variant === variant ? { ...it, quantity: nextQty } : it
        );
      }
      return [...prev, { productId: product.id, variant, quantity: 1 }];
    });
    setSelectedProductId(null);
    setPurchaseDoneSummary(null);
    setIsCartOpen(true);
    onNotify?.(`Added ${product.name} (${variant}) to bag`, 'success');
  };

  const cartResolved = useMemo(() => {
    return cart
      .map((entry) => {
        const product = products.find((p) => p.id === entry.productId);
        if (!product || product.pricingMode === 'best_offer' || product.priceCents <= 0) {
          return null;
        }
        const maxAvail = product.stockByVariant[entry.variant] || 0;
        return {
          ...entry,
          product,
          maxAvail,
          lineCents: product.priceCents * entry.quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [cart, products]);

  const cartCount = cartResolved.reduce((acc, it) => acc + it.quantity, 0);
  const cartSubtotalCents = cartResolved.reduce((acc, it) => acc + it.lineCents, 0);

  const handleCheckout = async () => {
    if (cartResolved.length === 0 || checkingOut) return;
    setCheckingOut(true);
    try {
      const res = await fetch('/api/shop/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cartResolved.map((it) => ({
            productId: it.productId,
            variant: it.variant,
            quantity: it.quantity,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        onNotify?.(data?.error || 'Checkout declined.', 'info');
        await loadState(true);
        return;
      }
      sound.playNotification();
      setShopState(data.state as ShopState);
      broadcastShopUpdate(data.state as ShopState);
      setCart([]);
      setPurchaseDoneSummary(
        `Completed ${data.totalUnits} item${data.totalUnits === 1 ? '' : 's'} (${formatUsd(data.totalCents)}). Stock updated live.`
      );
      onNotify?.('Purchase complete — stock updated', 'success');
    } catch {
      onNotify?.('Checkout connection failed.', 'info');
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="relative h-full w-full flex flex-col bg-white text-[#111827] overflow-hidden select-text">
      {/* Top Navigation Header */}
      <header className="shrink-0 bg-white border-b border-zinc-200 px-5 h-15 flex items-center justify-between gap-4 z-20">
        {/* Zone 1: shop wordmark + primary nav links */}
        <div className="flex items-center gap-6 shrink-0">
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              setNavTab('home');
              setCategoryFilter('All');
            }}
            className="flex items-center gap-1.5"
          >
            <span className="text-[26px] font-black tracking-[-0.045em] leading-none text-[#5433EB]">
              shop
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-5 text-[13px] font-medium text-zinc-600">
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'all', label: 'All Items' },
                { id: 'best_offer', label: 'Best Offer' },
                { id: 'saved', label: `Saved (${savedIds.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  sound.playClick();
                  setNavTab(item.id);
                }}
                className={`whitespace-nowrap pb-0.5 transition-colors border-b-2 ${
                  navTab === item.id
                    ? 'text-[#111827] border-[#5433EB] font-semibold'
                    : 'border-transparent hover:text-[#111827]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Zone 2: Rounded Search Bar */}
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-md relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search items, sellers, or categories..."
            className="w-full h-9.5 pl-10 pr-9 rounded-full bg-[#F5F5F7] border border-zinc-200/80 focus:bg-white focus:border-[#5433EB] text-[13px] text-[#111827] placeholder:text-zinc-500 outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </form>

        {/* Zone 3: Public List an Item + Optional Admin Shortcut + Bag */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              setIsListModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#111827] hover:bg-zinc-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>List an Item</span>
          </button>

          {isAdminUnlocked && onOpenAdminShop && (
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onOpenAdminShop();
              }}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#F5F5F7] hover:bg-zinc-200/80 border border-zinc-200 text-xs font-semibold text-zinc-800 whitespace-nowrap shrink-0 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#5433EB]" />
              <span>Admin Inventory</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              sound.playClick();
              setIsCartOpen(true);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#5433EB] hover:bg-[#4323D8] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors shadow-xs"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span className="tabular-nums">Bag ({cartCount})</span>
          </button>
        </div>
      </header>

      {/* Scrollable Storefront Main Workspace */}
      <main className="flex-1 overflow-y-auto bg-white">
        {loading && products.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-sm text-zinc-500 gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#5433EB]" />
            <span>Loading Shop marketplace...</span>
          </div>
        ) : errorMsg ? (
          <div className="max-w-lg mx-auto my-12 p-5 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700 text-center space-y-3">
            <p>{errorMsg}</p>
            <button
              type="button"
              onClick={() => loadState()}
              className="px-4 py-2 rounded-full bg-[#5433EB] text-white text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="max-w-6xl mx-auto px-6 py-6 space-y-8">
            {/* Section 1: Marketplace Hero Banner */}
            {navTab === 'home' && !searchQuery.trim() && (
              <section className="rounded-3xl bg-[#F5F5F7] border border-zinc-200/70 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-center">
                <div className="lg:col-span-5 p-7 lg:p-9 space-y-4">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5433EB]">
                    Global Open Marketplace · Price or Best Offer
                  </div>
                  <h1 className="text-3xl lg:text-[34px] font-bold tracking-[-0.03em] leading-[1.1] text-[#111827]">
                    Buy, Sell, or Make Your Best Offer.
                  </h1>
                  <p className="text-sm text-zinc-600 leading-relaxed max-w-md">
                    Anyone on NovaOS can list apparel, electronics, collectibles, and gear in seconds—set a fixed price, accept best offers, or let buyers bid.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        setIsListModalOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#5433EB] hover:bg-[#4323D8] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>List an Item</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        setNavTab('all');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white hover:bg-zinc-100 border border-zinc-300 text-xs font-semibold text-[#111827] whitespace-nowrap shrink-0 transition-colors"
                    >
                      <span>Browse All Items</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#5433EB]" />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 h-56 sm:h-64 lg:h-72 relative bg-zinc-100">
                  <img
                    src={SHOP_HERO_IMAGE}
                    alt="Architectural storefront display counter"
                    className="w-full h-full object-cover"
                  />
                </div>
              </section>
            )}

            {/* Section 2: Dynamic Category Filter Bar + Live Sync Refresh */}
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {categoryFilters.map((cat) => {
                    const active = categoryFilter === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          setCategoryFilter(cat);
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-[#111827] text-white'
                            : 'bg-[#F5F5F7] text-zinc-700 hover:bg-zinc-200/80'
                        }`}
                      >
                        {cat === 'All' ? 'All Items' : cat}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-3 text-xs text-zinc-500">
                  <span className="tabular-nums">
                    {filteredProducts.length} listing{filteredProducts.length === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadState(true)}
                    className="inline-flex items-center gap-1 text-zinc-600 hover:text-[#111827] font-medium whitespace-nowrap"
                    title="Sync latest listings and offers"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Section 3: Uniform 3-Column Storefront Grid or Clean Empty State */}
              {filteredProducts.length === 0 ? (
                <div className="rounded-2xl bg-[#F5F5F7] border border-zinc-200/80 p-12 text-center space-y-3">
                  <ShoppingBag className="w-9 h-9 text-zinc-400 mx-auto" />
                  <div className="text-base font-bold text-[#111827]">
                    {products.length === 0
                      ? 'No items listed yet'
                      : navTab === 'saved'
                      ? 'No saved items'
                      : navTab === 'best_offer'
                      ? 'No Best Offer listings yet'
                      : 'No matching items'}
                  </div>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto leading-relaxed">
                    {products.length === 0
                      ? 'Be the first to list something on the marketplace with a fixed price or open to best offers.'
                      : 'Try clearing your search, switching categories, or list a new item.'}
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        setIsListModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#5433EB] hover:bg-[#4323D8] text-white text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>List an Item</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredProducts.map((product) => {
                    const totalStock = getTotalStock(product);
                    const soldOut = totalStock === 0;
                    const isSaved = savedIds.includes(product.id);
                    const imgUrl = resolveItemImage(product.imageKey, product.customImageUrl);
                    const variants = getVariantKeys(product);
                    const isSingleStandard = variants.length === 1 && variants[0] === 'Standard';
                    const isBestOfferOnly = product.pricingMode === 'best_offer';
                    const acceptsOffers =
                      isBestOfferOnly ||
                      product.pricingMode === 'price_or_offer' ||
                      Boolean(product.acceptsOffers);
                    const pendingOffersCount = (product.offers || []).filter(
                      (o) => o.status === 'pending'
                    ).length;

                    return (
                      <article
                        key={product.id}
                        className="group flex flex-col bg-white rounded-2xl border border-zinc-200/80 overflow-hidden hover:border-zinc-300 transition-colors"
                      >
                        <div
                          onClick={() => {
                            sound.playClick();
                            setSelectedProductId(product.id);
                          }}
                          className="relative aspect-[4/3] w-full bg-[#F4F4F5] overflow-hidden cursor-pointer"
                        >
                          {imgUrl ? (
                            <img
                              src={imgUrl}
                              alt={product.name}
                              className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                                soldOut ? 'opacity-65 grayscale-[25%]' : ''
                              }`}
                            />
                          ) : (
                            <div
                              className={`w-full h-full p-5 flex flex-col justify-between bg-[#F4F4F5] transition-colors group-hover:bg-[#ECECEF] ${
                                soldOut ? 'opacity-60' : ''
                              }`}
                            >
                              <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500 truncate pr-8">
                                {product.category}
                              </div>
                              <div className="text-4xl font-black tracking-[-0.05em] text-[#111827] select-none">
                                {getMonogram(product.name)}
                              </div>
                              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                                <span>{product.sku}</span>
                                <span className="truncate max-w-[55%]">{product.specs}</span>
                              </div>
                            </div>
                          )}

                          {acceptsOffers && (
                            <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 border border-zinc-200 text-[10px] font-semibold text-[#5433EB] shadow-xs">
                              <HandCoins className="w-3 h-3" />
                              <span>{isBestOfferOnly ? 'Best Offer' : 'Or Best Offer'}</span>
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSaved(product.id);
                            }}
                            aria-label={isSaved ? 'Remove from saved' : 'Save item'}
                            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/90 hover:bg-white border border-zinc-200 flex items-center justify-center text-zinc-700 transition-colors shadow-xs"
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                isSaved ? 'fill-[#5433EB] text-[#5433EB]' : ''
                              }`}
                            />
                          </button>
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div
                            onClick={() => {
                              sound.playClick();
                              setSelectedProductId(product.id);
                            }}
                            className="cursor-pointer space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                              <span className="truncate">
                                {product.sellerName || product.merchant} · {product.category}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-zinc-700 tabular-nums shrink-0">
                                <Star className="w-3 h-3 fill-[#111827] text-[#111827]" />
                                {product.rating.toFixed(1)}
                              </span>
                            </div>
                            <h2 className="text-[15px] font-semibold text-[#111827] leading-snug line-clamp-1">
                              {product.name}
                            </h2>
                            <div className="flex items-baseline justify-between gap-2 pt-0.5">
                              <div className="flex items-baseline gap-2 font-mono tabular-nums min-w-0">
                                <span className="text-sm font-bold text-[#111827] truncate">
                                  {getPricingLabel(product)}
                                </span>
                              </div>
                              <span
                                className={`text-[11px] font-mono tabular-nums shrink-0 ${
                                  soldOut
                                    ? 'text-rose-600 font-semibold'
                                    : totalStock <= 5
                                    ? 'text-amber-600 font-semibold'
                                    : 'text-zinc-500'
                                }`}
                              >
                                {soldOut
                                  ? 'Sold out'
                                  : pendingOffersCount > 0
                                  ? `${totalStock} left · ${pendingOffersCount} offer${
                                      pendingOffersCount === 1 ? '' : 's'
                                    }`
                                  : `${totalStock} left`}
                              </span>
                            </div>
                          </div>

                          <div className="pt-1 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                sound.playClick();
                                setSelectedProductId(product.id);
                              }}
                              className={`flex-1 h-9 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                                soldOut
                                  ? 'bg-[#F5F5F7] text-zinc-600 hover:bg-zinc-200'
                                  : 'bg-[#5433EB] hover:bg-[#4323D8] text-white'
                              }`}
                            >
                              {soldOut
                                ? 'Sold Out — View Details'
                                : isBestOfferOnly
                                ? 'Make Best Offer'
                                : acceptsOffers
                                ? 'Buy or Make Offer'
                                : isSingleStandard
                                ? 'View & Buy'
                                : 'Select Option & Buy'}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 4: Clean Storefront Footer */}
            <footer className="border-t border-zinc-200 pt-6 pb-4 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
              <div className="flex items-center gap-3">
                <span className="text-base font-black tracking-tight text-[#5433EB]">shop</span>
                <span>·</span>
                <span>NovaOS Global Open Marketplace</span>
              </div>
              <div className="font-mono tabular-nums">
                {products.length} active listing{products.length === 1 ? '' : 's'}
              </div>
            </footer>
          </div>
        )}
      </main>

      {/* Public List an Item Modal */}
      {isListModalOpen && (
        <div
          onClick={() => setIsListModalOpen(false)}
          className="fixed inset-0 bg-black/45 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handlePublishListing}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-zinc-200 p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5433EB] flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5" />
                  <span>Open Marketplace Listing</span>
                </div>
                <h2 className="text-lg font-bold text-[#111827] mt-0.5">
                  List Anything for Price or Best Offer
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsListModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500"
                aria-label="Close list modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2 space-y-1">
                <label className="font-semibold text-zinc-700">Item Title</label>
                <input
                  type="text"
                  required
                  value={listTitle}
                  onChange={(e) => setListTitle(e.target.value)}
                  placeholder="e.g. Mechanical Keyboard, Vintage Jacket, Wireless Headphones"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">Seller Name</label>
                <input
                  type="text"
                  value={listSellerName}
                  onChange={(e) => setListSellerName(e.target.value)}
                  placeholder="Your name or handle"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">Category</label>
                <select
                  value={listCategoryPreset}
                  onChange={(e) => {
                    const cat = e.target.value;
                    setListCategoryPreset(cat);
                    if (cat === 'Apparel') setListVariantMode('apparel');
                    else if (cat === 'Footwear') setListVariantMode('footwear');
                    else if (listVariantMode === 'apparel' || listVariantMode === 'footwear') {
                      setListVariantMode('standard');
                    }
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 outline-none"
                >
                  {COMMON_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__custom__">Custom Category...</option>
                </select>
              </div>

              {listCategoryPreset === '__custom__' && (
                <div className="sm:col-span-2 space-y-1">
                  <label className="font-semibold text-zinc-700">Custom Category Name</label>
                  <input
                    type="text"
                    value={listCustomCategory}
                    onChange={(e) => setListCustomCategory(e.target.value)}
                    placeholder="e.g. Musical Gear"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] outline-none"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">Pricing Format</label>
                <select
                  value={listPricingMode}
                  onChange={(e) => setListPricingMode(e.target.value as ShopPricingMode)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 outline-none"
                >
                  <option value="price_or_offer">Buy Now Price or Best Offer</option>
                  <option value="best_offer">Best Offer Only (No Set Price)</option>
                  <option value="fixed">Fixed Price Only</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">
                  {listPricingMode === 'best_offer' ? 'Price' : 'Asking Price (USD)'}
                </label>
                {listPricingMode === 'best_offer' ? (
                  <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-medium">
                    Buyers submit offers
                  </div>
                ) : (
                  <input
                    type="number"
                    min="1"
                    max="99999"
                    value={listPriceUsd}
                    onChange={(e) => setListPriceUsd(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] font-mono outline-none"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">Condition / Specs</label>
                <input
                  type="text"
                  value={listSpecs}
                  onChange={(e) => setListSpecs(e.target.value)}
                  placeholder="e.g. Brand New, Mint, Box Included"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">Color / Finish</label>
                <input
                  type="text"
                  value={listColorway}
                  onChange={(e) => setListColorway(e.target.value)}
                  placeholder="e.g. Silver, Washed Navy"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] outline-none"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="font-semibold text-zinc-700">Description</label>
                <textarea
                  rows={2}
                  value={listDescription}
                  onChange={(e) => setListDescription(e.target.value)}
                  placeholder="Describe condition, included accessories, or offer notes..."
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] outline-none resize-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">Card Style or Image URL</label>
                <input
                  type="url"
                  value={listCustomImageUrl.startsWith('data:') ? '' : listCustomImageUrl}
                  onChange={(e) => {
                    setListCustomImageUrl(e.target.value);
                    if (e.target.value.trim()) setListImageKey('custom');
                  }}
                  placeholder={
                    listCustomImageUrl.startsWith('data:')
                      ? 'Uploaded image attached'
                      : 'Optional photo URL (https://...)'
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F5F5F7] border border-zinc-200 focus:bg-white focus:border-[#5433EB] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-zinc-700">Upload Photo</label>
                <label className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F5F5F7] hover:bg-zinc-200/70 border border-zinc-200 text-zinc-800 cursor-pointer font-medium">
                  <ImagePlus className="w-4 h-4 text-[#5433EB]" />
                  <span>{listCustomImageUrl ? 'Replace Photo' : 'Choose Image File'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleListImageUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {/* Variants & Stock */}
            <div className="p-3.5 rounded-2xl bg-[#F5F5F7] border border-zinc-200/80 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-zinc-700 mr-1">Options:</span>
                {(
                  [
                    { id: 'standard', label: 'Single / One Size' },
                    { id: 'apparel', label: 'Sizes (S-XXL)' },
                    { id: 'footwear', label: 'Shoes (7-12)' },
                    { id: 'custom', label: 'Custom' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setListVariantMode(m.id)}
                    className={`px-2.5 py-1 rounded-full font-semibold transition-colors ${
                      listVariantMode === m.id
                        ? 'bg-[#5433EB] text-white'
                        : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {listVariantMode === 'custom' && (
                <input
                  type="text"
                  value={listCustomVariantsText}
                  onChange={(e) => setListCustomVariantsText(e.target.value)}
                  placeholder="Comma-separated options (e.g. Standard, Mint Boxed)"
                  className="w-full px-3 py-1.5 rounded-xl bg-white border border-zinc-200 outline-none"
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-zinc-600 font-medium">Quantity:</span>
                {activeListVariants.map((v) => (
                  <label
                    key={v}
                    className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 rounded-lg px-2 py-1"
                  >
                    <span className="font-mono text-[11px] text-zinc-700">{v}</span>
                    <input
                      type="number"
                      min="0"
                      max="999"
                      value={listStockDraft[v] ?? '1'}
                      onChange={(e) =>
                        setListStockDraft((prev) => ({ ...prev, [v]: e.target.value }))
                      }
                      className="w-11 text-right font-mono text-xs text-[#111827] outline-none tabular-nums"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsListModalOpen(false)}
                className="px-4 py-2 rounded-full bg-[#F5F5F7] hover:bg-zinc-200 text-xs font-semibold text-zinc-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!listTitle.trim() || submittingListing}
                className="px-5 py-2 rounded-full bg-[#5433EB] hover:bg-[#4323D8] disabled:opacity-45 text-xs font-semibold text-white"
              >
                {submittingListing ? 'Publishing...' : 'Publish Listing'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Product Detail Quick-View Modal + Best Offers */}
      {selectedProduct && (() => {
        const modalImgUrl = resolveItemImage(
          selectedProduct.imageKey,
          selectedProduct.customImageUrl
        );
        const variants = getVariantKeys(selectedProduct);
        const isSingleStandard = variants.length === 1 && variants[0] === 'Standard';
        const selectedStock = selectedProduct.stockByVariant[selectedVariant] || 0;
        const totalStock = getTotalStock(selectedProduct);
        const isBestOfferOnly = selectedProduct.pricingMode === 'best_offer';
        const acceptsOffers =
          isBestOfferOnly ||
          selectedProduct.pricingMode === 'price_or_offer' ||
          Boolean(selectedProduct.acceptsOffers);
        const isOwner =
          Boolean(selectedProduct.sellerClientId) &&
          selectedProduct.sellerClientId === currentClientId;
        const canManage = isOwner || isAdminUnlocked;
        const offers = selectedProduct.offers || [];

        return (
          <div
            onClick={() => setSelectedProductId(null)}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs z-40 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-zinc-200 overflow-hidden grid grid-cols-1 md:grid-cols-2"
            >
              <div className="bg-[#F4F4F5] aspect-square md:aspect-auto flex items-center justify-center">
                {modalImgUrl ? (
                  <img
                    src={modalImgUrl}
                    alt={selectedProduct.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[240px] p-8 flex flex-col justify-between bg-[#F4F4F5]">
                    <div className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500">
                      {selectedProduct.category}
                    </div>
                    <div className="text-6xl font-black tracking-[-0.05em] text-[#111827]">
                      {getMonogram(selectedProduct.name)}
                    </div>
                    <div className="text-xs font-mono text-zinc-500">
                      {selectedProduct.sku} · {selectedProduct.specs}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-6 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5433EB]">
                        {selectedProduct.sellerName || selectedProduct.merchant} ·{' '}
                        {selectedProduct.category} · {selectedProduct.sku}
                      </div>
                      <h2 className="text-xl font-bold text-[#111827] leading-tight mt-1">
                        {selectedProduct.name}
                      </h2>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {canManage && (
                        <button
                          type="button"
                          disabled={Boolean(busyActionId)}
                          onClick={() => void handleDeleteListing(selectedProduct)}
                          className="p-1.5 rounded-full hover:bg-rose-50 text-zinc-400 hover:text-rose-600"
                          title="Delete Listing"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedProductId(null)}
                        className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500"
                        aria-label="Close product modal"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                    <span className="text-lg font-bold text-[#111827]">
                      {getPricingLabel(selectedProduct)}
                    </span>
                  </div>

                  <p className="text-xs text-zinc-600 leading-relaxed">
                    {selectedProduct.description}
                  </p>

                  <div className="text-[11px] text-zinc-500 flex flex-wrap gap-x-4 gap-y-1">
                    <span>{selectedProduct.specs}</span>
                    <span>{selectedProduct.colorway}</span>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#111827]">
                        {isSingleStandard ? 'Availability' : 'Select Option'}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                        {selectedStock > 0
                          ? `${selectedStock} units available (${selectedVariant})`
                          : `${selectedVariant} sold out`}
                      </span>
                    </div>

                    {!isSingleStandard && (
                      <div
                        className={`grid gap-2 ${
                          variants.length <= 2
                            ? 'grid-cols-2'
                            : variants.length === 3
                            ? 'grid-cols-3'
                            : variants.length === 4
                            ? 'grid-cols-4'
                            : 'grid-cols-3 sm:grid-cols-5'
                        }`}
                      >
                        {variants.map((v) => {
                          const stock = selectedProduct.stockByVariant[v] || 0;
                          const active = selectedVariant === v;
                          return (
                            <button
                              key={v}
                              type="button"
                              onClick={() => {
                                sound.playClick();
                                setSelectedVariant(v);
                              }}
                              className={`py-2 px-1.5 rounded-xl border text-xs font-semibold truncate transition-colors ${
                                active
                                  ? 'bg-[#111827] text-white border-[#111827]'
                                  : stock === 0
                                  ? 'bg-zinc-50 text-zinc-400 border-zinc-200 line-through'
                                  : 'bg-white text-[#111827] border-zinc-300 hover:border-[#111827]'
                              }`}
                            >
                              {v}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Best Offer Submission & Offers Feed */}
                  {acceptsOffers && totalStock > 0 && (
                    <form
                      onSubmit={(e) => void handleSubmitOffer(e, selectedProduct)}
                      className="p-3 rounded-2xl bg-[#F5F5F7] border border-zinc-200/80 space-y-2 text-xs"
                    >
                      <div className="font-semibold text-[#111827] flex items-center gap-1.5">
                        <HandCoins className="w-3.5 h-3.5 text-[#5433EB]" />
                        <span>Make a Best Offer</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="relative w-28 shrink-0">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-zinc-500">
                            $
                          </span>
                          <input
                            type="number"
                            min="1"
                            max="99999"
                            step="1"
                            value={offerAmountUsd}
                            onChange={(e) => setOfferAmountUsd(e.target.value)}
                            className="w-full pl-6 pr-2 py-1.5 rounded-xl bg-white border border-zinc-200 font-mono text-xs outline-none focus:border-[#5433EB]"
                            required
                          />
                        </div>
                        <input
                          type="text"
                          value={offerNote}
                          onChange={(e) => setOfferNote(e.target.value)}
                          placeholder="Optional message to seller..."
                          className="flex-1 px-3 py-1.5 rounded-xl bg-white border border-zinc-200 text-xs outline-none focus:border-[#5433EB]"
                        />
                        <button
                          type="submit"
                          disabled={submittingOffer}
                          className="px-3.5 py-1.5 rounded-full bg-[#111827] hover:bg-zinc-800 disabled:opacity-45 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                        >
                          {submittingOffer ? 'Sending...' : 'Send Offer'}
                        </button>
                      </div>
                    </form>
                  )}

                  {offers.length > 0 && (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                      <div className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wide">
                        Recent Offers ({offers.length})
                      </div>
                      {offers.map((offer) => (
                        <div
                          key={offer.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200/80 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#111827] truncate">
                              {offer.buyerName} ·{' '}
                              <span className="font-mono">{formatUsd(offer.amountCents)}</span>
                            </div>
                            {offer.note && (
                              <div className="text-[11px] text-zinc-500 truncate">{offer.note}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {offer.status === 'pending' && canManage ? (
                              <>
                                <button
                                  type="button"
                                  disabled={Boolean(busyActionId)}
                                  onClick={() =>
                                    void handleRespondOffer(
                                      selectedProduct.id,
                                      offer.id,
                                      'accept'
                                    )
                                  }
                                  className="px-2 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                                >
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(busyActionId)}
                                  onClick={() =>
                                    void handleRespondOffer(
                                      selectedProduct.id,
                                      offer.id,
                                      'decline'
                                    )
                                  }
                                  className="px-2 py-1 rounded-full bg-zinc-200 hover:bg-zinc-300 text-zinc-800 text-[11px] font-semibold"
                                >
                                  Decline
                                </button>
                              </>
                            ) : (
                              <span
                                className={`text-[11px] font-semibold capitalize px-2 py-0.5 rounded-full ${
                                  offer.status === 'accepted'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : offer.status === 'declined'
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {offer.status}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {totalStock === 0 ? (
                    <div className="space-y-2">
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                        Sold out.
                      </div>
                      {isAdminUnlocked && onOpenAdminShop && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProductId(null);
                            onOpenAdminShop();
                          }}
                          className="w-full h-10 rounded-full bg-[#111827] hover:bg-zinc-800 text-white text-xs font-semibold"
                        >
                          Restock in Admin Dashboard
                        </button>
                      )}
                    </div>
                  ) : !isBestOfferOnly ? (
                    <button
                      type="button"
                      disabled={selectedStock === 0}
                      onClick={() => handleAddToCart(selectedProduct, selectedVariant)}
                      className="w-full h-11 rounded-full bg-[#5433EB] hover:bg-[#4323D8] disabled:bg-zinc-200 disabled:text-zinc-500 text-white text-xs font-semibold transition-colors"
                    >
                      {selectedStock === 0
                        ? `${selectedVariant} Sold Out`
                        : `Add to Bag · ${formatUsd(selectedProduct.priceCents)}`}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Slide-Over Shopping Bag Drawer */}
      {isCartOpen && (
        <div
          onClick={() => setIsCartOpen(false)}
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-50 flex justify-end"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-white shadow-2xl border-l border-zinc-200 flex flex-col justify-between"
          >
            <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#5433EB]" />
                <h2 className="text-sm font-bold text-[#111827]">
                  Your Bag ({cartCount})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500"
                aria-label="Close bag"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {purchaseDoneSummary && cartResolved.length === 0 ? (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    <span>Purchase Complete</span>
                  </div>
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    {purchaseDoneSummary}
                  </p>
                </div>
              ) : cartResolved.length === 0 ? (
                <div className="h-48 flex flex-col items-center justify-center text-center space-y-2 text-zinc-500">
                  <ShoppingBag className="w-8 h-8 text-zinc-300" />
                  <div className="text-sm font-semibold text-zinc-700">Your bag is empty</div>
                  <p className="text-xs max-w-xs">
                    Select any marketplace item to add it to your bag or send a best offer.
                  </p>
                </div>
              ) : (
                cartResolved.map((entry) => {
                  const thumb = resolveItemImage(
                    entry.product.imageKey,
                    entry.product.customImageUrl
                  );
                  return (
                    <div
                      key={`${entry.productId}-${entry.variant}`}
                      className="flex gap-3.5 pb-4 border-b border-zinc-100"
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={entry.product.name}
                          className="w-20 h-16 rounded-xl object-cover bg-[#F4F4F5] shrink-0"
                        />
                      ) : (
                        <div className="w-20 h-16 rounded-xl bg-[#F4F4F5] border border-zinc-200/80 flex items-center justify-center font-black text-base text-[#111827] shrink-0">
                          {getMonogram(entry.product.name)}
                        </div>
                      )}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="text-[11px] font-semibold text-zinc-500 uppercase truncate">
                          {entry.product.sellerName || entry.product.merchant} ·{' '}
                          {entry.product.category}
                        </div>
                        <div className="text-xs font-semibold text-[#111827] truncate">
                          {entry.product.name}
                        </div>
                        <div className="text-[11px] text-zinc-500">Option: {entry.variant}</div>
                        <div className="flex items-center justify-between pt-1">
                          <div className="inline-flex items-center border border-zinc-200 rounded-full h-7 px-1">
                            <button
                              type="button"
                              onClick={() => {
                                sound.playClick();
                                setCart((prev) =>
                                  prev
                                    .map((it) =>
                                      it.productId === entry.productId &&
                                      it.variant === entry.variant
                                        ? { ...it, quantity: it.quantity - 1 }
                                        : it
                                    )
                                    .filter((it) => it.quantity > 0)
                                );
                              }}
                              className="p-1 text-zinc-600 hover:text-[#111827]"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-2 text-xs font-mono tabular-nums">
                              {entry.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                sound.playClick();
                                setCart((prev) =>
                                  prev.map((it) =>
                                    it.productId === entry.productId &&
                                    it.variant === entry.variant
                                      ? { ...it, quantity: Math.min(entry.maxAvail, it.quantity + 1) }
                                      : it
                                  )
                                );
                              }}
                              className="p-1 text-zinc-600 hover:text-[#111827]"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="text-xs font-bold font-mono tabular-nums text-[#111827]">
                            {formatUsd(entry.lineCents)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {cartResolved.length > 0 && (
              <div className="p-6 border-t border-zinc-200 bg-[#FAFAFA] space-y-4">
                <div className="flex justify-between text-sm font-bold text-[#111827]">
                  <span>Total</span>
                  <div className="text-right font-mono tabular-nums">
                    <div>{formatUsd(cartSubtotalCents)}</div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={checkingOut}
                  onClick={() => void handleCheckout()}
                  className="w-full h-11 rounded-full bg-[#5433EB] hover:bg-[#4323D8] disabled:opacity-50 text-white text-xs font-bold tracking-wide flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {checkingOut
                      ? 'Completing...'
                      : `Pay with Shop Pay · ${formatUsd(cartSubtotalCents)}`}
                  </span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
