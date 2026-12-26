import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  Film,
  Image as ImageIcon,
  Lock,
  Music,
  Search,
  ShoppingBag,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {
  checkoutMarketplaceProduct,
  fetchMarketplaceProducts,
  fetchMyPurchases,
  fetchProviderStatus,
  formatMoney,
  requestProductSignedUrl,
} from '../lib/marketplaceClient';
import type {
  MarketplaceProductItem,
  MarketplacePurchaseItem,
  PaymentProviderStatusInfo,
} from '../types/models';
import { SlidingTabs } from './SlidingTabs';
import { useToast } from './ToastProvider';

interface MarketplaceViewProps {
  isAdmin: boolean;
  onOpenAdminMarketplace?: () => void;
}

type MarketplaceTab = 'all' | 'free' | 'premium' | 'purchases';

const KIND_ICONS = {
  image: ImageIcon,
  video: Film,
  audio: Music,
  animation: Sparkles,
  document: Tag,
};

export function MarketplaceView({ isAdmin, onOpenAdminMarketplace }: MarketplaceViewProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<MarketplaceTab>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');

  const [products, setProducts] = useState<MarketplaceProductItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [purchases, setPurchases] = useState<MarketplacePurchaseItem[]>([]);
  const [providerStatus, setProviderStatus] = useState<PaymentProviderStatusInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [selected, setSelected] = useState<MarketplaceProductItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<{ url: string; mimeType: string; title: string } | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadProducts = useCallback(async (cursor?: string) => {
    if (cursor) setLoadingMore(true);
    else setLoading(true);
    try {
      const res = await fetchMarketplaceProducts({
        q: debouncedSearch || undefined,
        category,
        accessType: tab === 'free' || tab === 'premium' ? tab : 'all',
        cursor,
        limit: 24,
      });
      setProducts((prev) => (cursor ? [...prev, ...res.items] : res.items));
      setNextCursor(res.nextCursor);
    } catch {
      if (!cursor) setProducts([]);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [debouncedSearch, category, tab]);

  const loadPurchases = useCallback(async () => {
    setLoading(true);
    try {
      setPurchases(await fetchMyPurchases());
    } catch {
      setPurchases([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchProviderStatus()
      .then((res) => setProviderStatus(res.payment))
      .catch(() => setProviderStatus(null));
  }, []);

  useEffect(() => {
    if (tab === 'purchases') void loadPurchases();
    else void loadProducts();
  }, [tab, loadProducts, loadPurchases]);

  async function handleUnlock(product: MarketplaceProductItem) {
    setBusyId(product.id);
    try {
      const mode =
        product.accessType === 'free' ? 'sandbox_test' : providerStatus?.liveConfigured ? 'live' : 'sandbox_test';
      const result = await checkoutMarketplaceProduct(product.id, mode);
      notify(result.isTestMode ? 'Demo unlock complete' : 'Unlocked', 'success');
      await loadProducts();
      setSelected((prev) =>
        prev && prev.id === product.id ? { ...prev, hasEntitlement: true } : prev
      );
    } catch (err) {
      notify('Could not unlock', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  }

  async function handleOpen(product: MarketplaceProductItem, download = false) {
    setBusyId(product.id);
    try {
      const signed = await requestProductSignedUrl(product.id, download);
      if (download) {
        const a = document.createElement('a');
        a.href = signed.url;
        a.download = product.title;
        document.body.appendChild(a);
        a.click();
        a.remove();
        notify('Download started', 'success', product.title);
      } else {
        setPreviewMedia({ url: signed.url, mimeType: signed.mimeType, title: product.title });
      }
    } catch (err) {
      notify('Unavailable', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  }

  const categories = ['all', 'cover', 'video', 'motion', 'artwork', 'audio'];

  return (
    <div className="space-y-6 clean-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Store
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Free and premium covers, motion loops, videos, and creative packs.
          </p>
        </div>
        {isAdmin && onOpenAdminMarketplace && (
          <button
            type="button"
            onClick={onOpenAdminMarketplace}
            className="clay-btn clay-btn-amber px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2 self-start sm:self-auto"
          >
            <ShoppingBag className="h-4 w-4" />
            Manage Store
          </button>
        )}
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <SlidingTabs<MarketplaceTab>
          value={tab}
          onChange={setTab}
          layoutId="marketplace-tabs"
          options={[
            { id: 'all', label: 'All' },
            { id: 'free', label: 'Free' },
            { id: 'premium', label: 'Premium' },
            { id: 'purchases', label: 'My Library' },
          ]}
        />

        {tab !== 'purchases' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-none sm:w-64">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search covers, videos..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white/85 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0891B2]/30"
              />
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Category"
              className="px-3 py-2 text-sm rounded-xl bg-white/85 border border-slate-200 text-slate-700"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'all' ? 'All Categories' : cat.charAt(0).toUpperCase() + cat.slice(1)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {tab === 'purchases' ? (
        loading ? (
          <div className="space-y-3">
            {[1, 2].map((k) => <div key={k} className="h-20 rounded-2xl bg-white/60 animate-pulse" />)}
          </div>
        ) : purchases.length === 0 ? (
          <div className="clay-card rounded-3xl p-12 text-center">
            <ShoppingBag className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <h2 className="font-display text-lg font-semibold text-slate-800">Nothing unlocked yet</h2>
            <p className="mt-1 text-sm text-slate-500">Items you claim or unlock will appear here.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {purchases.map((pur) => (
              <div key={pur.id} className="clay-card rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-slate-900">{pur.productTitle}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {new Date(pur.createdAt).toLocaleDateString()}
                    {pur.isTestEntitlement ? ' · Demo checkout' : ''}
                  </p>
                </div>
                <span className="text-sm font-semibold text-slate-900 tabular-nums">
                  {pur.amountMinor === 0 ? 'Free' : formatMoney(pur.amountMinor, pur.currency)}
                </span>
              </div>
            ))}
          </div>
        )
      ) : loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((k) => <div key={k} className="h-72 rounded-3xl bg-white/60 animate-pulse" />)}
        </div>
      ) : products.length === 0 ? (
        <div className="clay-card rounded-3xl p-12 text-center">
          <Sparkles className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-800">Store drops coming soon</h2>
          <p className="mt-1 text-sm text-slate-500">
            {isAdmin ? 'Add your first cover, video, or pack in Manage Store.' : 'Fresh releases will appear here shortly.'}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {products.map((prod) => {
              const Icon = KIND_ICONS[prod.mediaKind] || ImageIcon;
              const unlocked = Boolean(prod.hasEntitlement || prod.accessType === 'free');
              return (
                <article key={prod.id} className="clay-card rounded-3xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5">
                  <div>
                    <div className="h-44 bg-gradient-to-br from-slate-100 via-sky-50 to-amber-50 flex flex-col items-center justify-center relative p-6 border-b border-slate-200/60">
                      <Icon className="h-10 w-10 text-slate-400" />
                      <span className="mt-2 text-xs font-medium uppercase tracking-wider text-slate-500">
                        {prod.category}
                      </span>
                      <span className={`absolute top-3.5 left-3.5 text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                        prod.accessType === 'free' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {prod.accessType === 'free' ? 'FREE' : formatMoney(prod.priceMinor, prod.currency)}
                      </span>
                      {!unlocked && (
                        <span className="absolute top-3.5 right-3.5 p-1.5 rounded-full bg-white/90 text-slate-700 shadow-sm">
                          <Lock className="h-3.5 w-3.5" />
                        </span>
                      )}
                      {prod.hasEntitlement && prod.accessType === 'premium' && (
                        <span className="absolute top-3.5 right-3.5 inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full bg-cyan-100 text-cyan-800">
                          <CheckCircle2 className="h-3 w-3" /> Owned
                        </span>
                      )}
                    </div>
                    <div className="p-5">
                      <h3 className="font-display font-semibold text-base text-slate-900 line-clamp-1">{prod.title}</h3>
                      <p className="mt-1 text-sm text-slate-600 line-clamp-2">{prod.description}</p>
                    </div>
                  </div>
                  <div className="px-5 pb-5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelected(prod)}
                      className="clay-btn clay-btn-surface flex-1 py-2 text-xs font-semibold text-slate-800"
                    >
                      Details
                    </button>
                    {unlocked ? (
                      <button
                        type="button"
                        disabled={busyId === prod.id || !prod.hasDeliveryAsset}
                        onClick={() => void handleOpen(prod, false)}
                        className="clay-btn clay-btn-cyan px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Eye className="h-3.5 w-3.5" /> Open
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === prod.id}
                        onClick={() => void handleUnlock(prod)}
                        className="clay-btn clay-btn-amber px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                      >
                        {busyId === prod.id ? '...' : 'Unlock'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          {nextCursor && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadProducts(nextCursor)}
                className="clay-btn clay-btn-surface px-5 py-2.5 text-sm font-semibold text-slate-700"
              >
                {loadingMore ? 'Loading...' : 'Load More'}
              </button>
            </div>
          )}
        </>
      )}

      {selected && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
          <div className="clay-island rounded-3xl w-full max-w-lg p-6 space-y-4 relative max-h-[90vh] overflow-y-auto">
            <button type="button" onClick={() => setSelected(null)} aria-label="Close" className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500">
              <X className="h-4 w-4" />
            </button>
            <div className="pr-8">
              <p className="text-xs uppercase tracking-wider text-slate-500 font-medium">{selected.category}</p>
              <h2 className="font-display text-xl font-bold text-slate-900">{selected.title}</h2>
            </div>
            {selected.description && <p className="text-sm text-slate-600 whitespace-pre-wrap">{selected.description}</p>}
            <div className="rounded-2xl bg-slate-100/80 p-4 flex items-center justify-between text-sm">
              <span className="text-slate-600">Price</span>
              <span className="font-bold text-slate-900">
                {selected.accessType === 'free' ? 'Free' : formatMoney(selected.priceMinor, selected.currency)}
              </span>
            </div>
            {selected.accessType === 'premium' && !providerStatus?.liveConfigured && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Demo checkout — no real charge.
              </p>
            )}
            <div className="flex gap-2">
              {selected.hasEntitlement || selected.accessType === 'free' ? (
                <>
                  <button
                    type="button"
                    disabled={busyId === selected.id || !selected.hasDeliveryAsset}
                    onClick={() => void handleOpen(selected, false)}
                    className="clay-btn clay-btn-cyan flex-1 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Eye className="h-4 w-4" /> Preview
                  </button>
                  <button
                    type="button"
                    disabled={busyId === selected.id || !selected.hasDeliveryAsset}
                    onClick={() => void handleOpen(selected, true)}
                    className="clay-btn clay-btn-surface flex-1 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" /> Download
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busyId === selected.id}
                  onClick={() => void handleUnlock(selected)}
                  className="clay-btn clay-btn-amber w-full py-2.5 text-sm font-semibold"
                >
                  {busyId === selected.id
                    ? 'Unlocking...'
                    : `Unlock for ${formatMoney(selected.priceMinor, selected.currency)}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {previewMedia && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="clay-island rounded-3xl w-full max-w-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-slate-900">{previewMedia.title}</h3>
              <button type="button" onClick={() => setPreviewMedia(null)} aria-label="Close" className="p-2 rounded-xl hover:bg-slate-200/60 text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-2xl overflow-hidden bg-slate-900 flex items-center justify-center max-h-[65vh]">
              {previewMedia.mimeType.startsWith('video/') ? (
                <video src={previewMedia.url} controls className="max-h-[65vh] w-full" />
              ) : previewMedia.mimeType.startsWith('audio/') ? (
                <audio src={previewMedia.url} controls className="m-8 w-full max-w-md" />
              ) : (
                <img src={previewMedia.url} alt={previewMedia.title} className="max-h-[65vh] object-contain" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
