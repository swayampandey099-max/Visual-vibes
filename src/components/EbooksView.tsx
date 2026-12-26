import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  adminCreateEbook,
  adminDeleteEbook,
  adminFetchMediaObjects,
  checkoutEbook,
  fetchEbooks,
  formatMoney,
  requestEbookReadUrl,
} from '../lib/marketplaceClient';
import { formatBytes } from '../shared/mediaConfig';
import type { EbookItem, ServerMediaObjectItem } from '../types/models';
import { useToast } from './ToastProvider';

interface EbooksViewProps {
  isAdmin: boolean;
  onGoToUploads?: () => void;
}

export function EbooksView({ isAdmin, onGoToUploads }: EbooksViewProps) {
  const { notify } = useToast();
  const [books, setBooks] = useState<EbookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');

  const [selected, setSelected] = useState<EbookItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reader, setReader] = useState<{ url: string; title: string; mimeType: string } | null>(null);

  // Admin publish modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [mediaObjects, setMediaObjects] = useState<ServerMediaObjectItem[]>([]);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('Visual Vibes');
  const [bookCategory, setBookCategory] = useState('Guide');
  const [price, setPrice] = useState('299');
  const [pageCount, setPageCount] = useState('');
  const [coverFileId, setCoverFileId] = useState('');
  const [bookFileId, setBookFileId] = useState('');
  const [description, setDescription] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [tags, setTags] = useState('');
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadBooks = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchEbooks({ q: debouncedSearch || undefined, category });
      setBooks(list);
    } catch {
      setBooks([]);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, category]);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  useEffect(() => {
    if (composerOpen && isAdmin) {
      void adminFetchMediaObjects()
        .then(setMediaObjects)
        .catch(() => setMediaObjects([]));
    }
  }, [composerOpen, isAdmin]);

  async function handleUnlock(book: EbookItem) {
    setBusyId(book.id);
    try {
      const res = await checkoutEbook(book.id);
      notify(res.message, 'success');
      await loadBooks();
      setSelected((prev) => (prev && prev.id === book.id ? { ...prev, hasAccess: true, isTestEntitlement: Boolean(res.isTestMode) } : prev));
    } catch (err) {
      notify('Could not unlock e-book', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRead(book: EbookItem, download = false) {
    setBusyId(book.id);
    try {
      const res = await requestEbookReadUrl(book.id, download);
      if (download) {
        const a = document.createElement('a');
        a.href = res.url;
        a.download = res.originalName || `${book.title}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        notify('Download started', 'success', book.title);
      } else {
        setReader({ url: res.url, title: book.title, mimeType: res.mimeType });
      }
    } catch (err) {
      notify('Unavailable', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  }

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    setPublishing(true);
    try {
      await adminCreateEbook({
        title: title.trim(),
        author: author.trim() || 'Visual Vibes',
        category: bookCategory.trim() || 'Guide',
        description: description.trim(),
        excerpt: excerpt.trim(),
        priceMinor: Math.round(Math.max(0, Number(price || 0)) * 100),
        currency: 'INR',
        pageCount: pageCount.trim() ? Math.max(1, Math.round(Number(pageCount))) : null,
        coverFileId: coverFileId || undefined,
        bookFileId: bookFileId || undefined,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        isPublished: true,
      });
      notify('E-book published', 'success', title.trim());
      setComposerOpen(false);
      setTitle('');
      setDescription('');
      setExcerpt('');
      setCoverFileId('');
      setBookFileId('');
      setTags('');
      await loadBooks();
    } catch (err) {
      notify('Could not publish e-book', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setPublishing(false);
    }
  }

  const categories = ['all', 'Guide', 'Artbook', 'Photography', 'Design', 'Story', 'Business'];
  const imageFiles = mediaObjects.filter((m) => m.mediaType === 'image');

  return (
    <div className="space-y-6 clean-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            E-Books
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Curated digital guides, artbooks, and exclusive stories ready to read inside Visual Vibes.
          </p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            {onGoToUploads && (
              <button
                type="button"
                onClick={onGoToUploads}
                className="clay-btn clay-btn-surface px-4 py-2.5 text-sm font-semibold text-slate-800"
              >
                Upload PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="clay-btn clay-btn-amber px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2"
            >
              <Plus className="h-4 w-4" />
              Add E-Book
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search titles or authors..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white/85 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0891B2]/30"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                category === cat
                  ? 'clay-btn clay-btn-cyan'
                  : 'bg-white/70 hover:bg-white text-slate-600 border border-slate-200/70'
              }`}
            >
              {cat === 'all' ? 'All' : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-80 rounded-3xl bg-white/60 animate-pulse" />
          ))}
        </div>
      ) : books.length === 0 ? (
        <div className="clay-card rounded-3xl p-14 text-center">
          <BookOpen className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-800">No e-books published yet</h2>
          <p className="mt-1 text-sm text-slate-500">
            {isAdmin ? 'Add your first paid or free e-book using the button above.' : 'New releases will appear here soon.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {books.map((book) => (
            <article key={book.id} className="clay-card rounded-3xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5">
              <div>
                <div className="aspect-[3/4] relative bg-gradient-to-br from-slate-800 via-slate-700 to-cyan-900 flex items-center justify-center overflow-hidden">
                  {book.coverUrl ? (
                    <img src={book.coverUrl} alt={book.title} className="h-full w-full object-cover" />
                  ) : (
                    <div className="p-6 text-center text-white space-y-2">
                      <BookOpen className="h-10 w-10 mx-auto text-cyan-300/80" />
                      <p className="font-display font-bold text-lg leading-snug">{book.title}</p>
                      <p className="text-xs text-white/75">{book.author}</p>
                    </div>
                  )}
                  <span className={`absolute top-3 left-3 text-[11px] font-bold px-2.5 py-1 rounded-full shadow-sm ${
                    book.priceMinor === 0 ? 'bg-emerald-500 text-white' : 'bg-[#D96B0F] text-white'
                  }`}>
                    {book.priceMinor === 0 ? 'FREE' : formatMoney(book.priceMinor, book.currency)}
                  </span>
                  {book.hasAccess && book.priceMinor > 0 && (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/90 text-emerald-700 shadow-sm">
                      <CheckCircle2 className="h-3 w-3" /> Owned
                    </span>
                  )}
                  {!book.hasAccess && (
                    <span className="absolute top-3 right-3 p-1.5 rounded-full bg-black/50 text-white backdrop-blur-sm">
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
                <div className="p-4 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0891B2]">
                    {book.category}{book.pageCount ? ` · ${book.pageCount} pages` : ''}
                  </p>
                  <h3 className="font-display font-bold text-base text-slate-900 line-clamp-1">{book.title}</h3>
                  <p className="text-xs text-slate-500">By {book.author}</p>
                </div>
              </div>
              <div className="px-4 pb-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(book)}
                  className="clay-btn clay-btn-surface flex-1 py-2 text-xs font-semibold text-slate-800"
                >
                  Details
                </button>
                {book.hasAccess ? (
                  <button
                    type="button"
                    disabled={!book.hasBookFile || busyId === book.id}
                    onClick={() => void handleRead(book, false)}
                    className="clay-btn clay-btn-cyan px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <BookOpen className="h-3.5 w-3.5" /> Read
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === book.id}
                    onClick={() => void handleUnlock(book)}
                    className="clay-btn clay-btn-amber px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    {busyId === book.id ? '...' : 'Unlock'}
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    aria-label="Delete e-book"
                    onClick={async () => {
                      await adminDeleteEbook(book.id);
                      notify('E-book removed', 'info');
                      await loadBooks();
                    }}
                    className="p-2 rounded-xl text-rose-500 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Details & Preview Modal */}
      {selected && (
        <div className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="clay-island rounded-3xl w-full max-w-lg p-6 space-y-4 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Close"
              className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="pr-8">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#0891B2]">{selected.category}</p>
              <h2 className="font-display text-xl font-bold text-slate-900 mt-0.5">{selected.title}</h2>
              <p className="text-xs text-slate-500">By {selected.author}{selected.pageCount ? ` · ${selected.pageCount} pages` : ''}</p>
            </div>
            {selected.description && (
              <p className="text-sm text-slate-700 whitespace-pre-wrap">{selected.description}</p>
            )}
            {selected.excerpt && (
              <div className="rounded-2xl bg-white/85 border border-slate-200 p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Sample Excerpt</p>
                <p className="text-sm text-slate-700 italic whitespace-pre-wrap">{selected.excerpt}</p>
              </div>
            )}
            <div className="flex items-center justify-between rounded-2xl bg-slate-100/80 px-4 py-3 text-sm">
              <span className="text-slate-600">Edition Price</span>
              <span className="font-bold text-slate-900">
                {selected.priceMinor === 0 ? 'Free' : formatMoney(selected.priceMinor, selected.currency)}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {selected.hasAccess ? (
                <>
                  <button
                    type="button"
                    disabled={!selected.hasBookFile}
                    onClick={() => void handleRead(selected, false)}
                    className="clay-btn clay-btn-cyan flex-1 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <BookOpen className="h-4 w-4" /> Read Now
                  </button>
                  <button
                    type="button"
                    disabled={!selected.hasBookFile}
                    onClick={() => void handleRead(selected, true)}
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

      {/* Built-in Reader Modal */}
      {reader && (
        <div className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display font-bold text-slate-900 truncate">{reader.title}</h3>
              <button
                type="button"
                onClick={() => setReader(null)}
                aria-label="Close reader"
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 bg-slate-100">
              <iframe src={reader.url} title={reader.title} className="w-full h-full border-0" />
            </div>
          </div>
        </div>
      )}

      {/* Admin Add E-Book Modal */}
      {composerOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handlePublish} className="clay-island rounded-3xl w-full max-w-xl p-6 space-y-3.5 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              aria-label="Close"
              className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="font-display text-xl font-bold text-slate-900">Publish E-Book</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required placeholder="Book Title *" value={title} onChange={(e) => setTitle(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input placeholder="Author" value={author} onChange={(e) => setAuthor(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <select value={bookCategory} onChange={(e) => setBookCategory(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                {categories.filter((c) => c !== 'all').map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input type="number" min="0" placeholder="Price in INR (0 = Free)" value={price} onChange={(e) => setPrice(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input type="number" min="1" placeholder="Pages (optional)" value={pageCount} onChange={(e) => setPageCount(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input placeholder="Tags (comma separated)" value={tags} onChange={(e) => setTags(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                Cover Image (optional)
                <select value={coverFileId} onChange={(e) => setCoverFileId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                  <option value="">Default cover</option>
                  {imageFiles.map((m) => (
                    <option key={m.fileId} value={m.fileId}>{m.fileName}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                E-Book File (PDF / media)
                <select value={bookFileId} onChange={(e) => setBookFileId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                  <option value="">Attach a file...</option>
                  {mediaObjects.map((m) => (
                    <option key={m.fileId} value={m.fileId}>
                      {m.fileName} ({formatBytes(m.sizeBytes)})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <textarea rows={2} placeholder="Short description" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            <textarea rows={2} placeholder="Free sample excerpt (optional)" value={excerpt} onChange={(e) => setExcerpt(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setComposerOpen(false)} className="clay-btn clay-btn-surface px-4 py-2 text-sm font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={publishing} className="clay-btn clay-btn-amber px-5 py-2 text-sm font-semibold disabled:opacity-50">
                {publishing ? 'Publishing...' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
