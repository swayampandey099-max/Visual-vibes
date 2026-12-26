import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Lock,
  Minus,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { uploadFileChunked } from '../lib/apiClient';
import {
  adminCreateEbook,
  adminDeleteEbook,
  adminFetchMediaObjects,
  checkoutEbook,
  fetchEbooks,
  formatMoney,
  requestEbookReadUrl,
} from '../lib/marketplaceClient';
import {
  estimatePageCount,
  estimateReadingMinutes,
  extractTextFromPdf,
} from '../lib/pdfToText';
import { formatBytes } from '../shared/mediaConfig';
import type { EbookItem, ServerMediaObjectItem } from '../types/models';
import { MediaGridSkeleton } from './SkeletonLoaders';
import { useToast } from './ToastProvider';

interface EbooksViewProps {
  isAdmin: boolean;
  onGoToUploads?: () => void;
}

type BookSourceMode = 'upload' | 'write' | 'library';
type PdfPublishMode = 'convert_txt' | 'keep_pdf';
type ReaderTheme = 'paper' | 'sepia' | 'night';

const READER_THEME_STYLES: Record<ReaderTheme, { bg: string; text: string; bar: string; border: string; muted: string }> = {
  paper: {
    bg: 'bg-[#fcfcfd]',
    text: 'text-slate-900',
    bar: 'bg-white',
    border: 'border-slate-200',
    muted: 'text-slate-500',
  },
  sepia: {
    bg: 'bg-[#f6efe2]',
    text: 'text-[#3b2f21]',
    bar: 'bg-[#efe4d0]',
    border: 'border-[#dfd0b8]',
    muted: 'text-[#7b674f]',
  },
  night: {
    bg: 'bg-[#0f172a]',
    text: 'text-slate-100',
    bar: 'bg-[#172036]',
    border: 'border-slate-800',
    muted: 'text-slate-400',
  },
};

export function EbooksView({ isAdmin }: EbooksViewProps) {
  const { notify } = useToast();
  const [books, setBooks] = useState<EbookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');

  const [selected, setSelected] = useState<EbookItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Built-in Reader state
  const [reader, setReader] = useState<{
    id: string;
    url: string;
    title: string;
    author: string;
    mimeType: string;
    originalName: string;
    isText: boolean;
  } | null>(null);
  const [readerText, setReaderText] = useState('');
  const [readerLoadingText, setReaderLoadingText] = useState(false);
  const [readerError, setReaderError] = useState('');
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('paper');
  const [readerFontSize, setReaderFontSize] = useState(17);
  const [readerProgress, setReaderProgress] = useState(0);
  const readerScrollRef = useRef<HTMLDivElement | null>(null);

  // Admin publish modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [mediaObjects, setMediaObjects] = useState<ServerMediaObjectItem[]>([]);
  const [sourceMode, setSourceMode] = useState<BookSourceMode>('upload');
  const [pdfPublishMode, setPdfPublishMode] = useState<PdfPublishMode>('convert_txt');

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('Visual Vibes');
  const [bookCategory, setBookCategory] = useState('Guide');
  const [price, setPrice] = useState('0');
  const [pageCount, setPageCount] = useState('');
  const [coverFileId, setCoverFileId] = useState('');
  const [coverLocalFile, setCoverLocalFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState('');
  const [bookFileId, setBookFileId] = useState('');
  const [description, setDescription] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [tags, setTags] = useState('');

  // Upload / PDF -> TXT conversion state
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null);
  const [selectedTxtFile, setSelectedTxtFile] = useState<File | null>(null);
  const [extractedText, setExtractedText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{ current: number; total: number } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState('');
  const [uploadPct, setUploadPct] = useState(0);

  const bookInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!coverLocalFile) {
      setCoverPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(coverLocalFile);
    setCoverPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverLocalFile]);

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

  // Fetch plain text whenever a TXT e-book opens in the reader
  useEffect(() => {
    if (!reader || !reader.isText) {
      setReaderText('');
      setReaderError('');
      setReaderProgress(0);
      return;
    }
    let cancelled = false;
    setReaderLoadingText(true);
    setReaderError('');
    setReaderProgress(0);
    fetch(reader.url)
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load e-book text.');
        return res.text();
      })
      .then((text) => {
        if (!cancelled) setReaderText(text);
      })
      .catch((err) => {
        if (!cancelled) setReaderError(err instanceof Error ? err.message : 'Unable to load text.');
      })
      .finally(() => {
        if (!cancelled) setReaderLoadingText(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reader]);

  const extractedWordCount = useMemo(
    () => (extractedText.trim() ? extractedText.trim().split(/\s+/).length : 0),
    [extractedText]
  );

  const readerWordCount = useMemo(
    () => (readerText.trim() ? readerText.trim().split(/\s+/).length : 0),
    [readerText]
  );

  function resetComposer() {
    setSourceMode('upload');
    setPdfPublishMode('convert_txt');
    setTitle('');
    setAuthor('Visual Vibes');
    setBookCategory('Guide');
    setPrice('0');
    setPageCount('');
    setCoverFileId('');
    setCoverLocalFile(null);
    setBookFileId('');
    setDescription('');
    setExcerpt('');
    setTags('');
    setSelectedPdfFile(null);
    setSelectedTxtFile(null);
    setExtractedText('');
    setExtractProgress(null);
    setPublishStatus('');
    setUploadPct(0);
  }

  async function handleBookFileSelected(file: File | null) {
    if (!file) return;
    const lower = file.name.toLowerCase();

    if (!title.trim()) {
      const cleanTitle = file.name.replace(/\.(pdf|txt)$/i, '').replace(/[_-]+/g, ' ').trim();
      if (cleanTitle) setTitle(cleanTitle);
    }

    if (lower.endsWith('.txt') || file.type === 'text/plain') {
      setSelectedPdfFile(null);
      setSelectedTxtFile(file);
      try {
        const content = await file.text();
        setExtractedText(content);
        if (!pageCount.trim()) {
          setPageCount(String(estimatePageCount(content)));
        }
        if (!excerpt.trim()) {
          setExcerpt(content.trim().slice(0, 280));
        }
      } catch {
        notify('Could not read text file', 'error');
      }
      return;
    }

    if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
      setSelectedPdfFile(file);
      setSelectedTxtFile(null);
      setExtractedText('');
      setExtracting(true);
      setExtractProgress({ current: 0, total: 1 });
      try {
        const res = await extractTextFromPdf(file, (current, total) => {
          setExtractProgress({ current, total });
        });
        setExtractedText(res.text);
        setSelectedTxtFile(res.txtFile);
        setPageCount(String(res.pageCount));
        if (!excerpt.trim() && res.text.trim()) {
          const cleanPreview = res.text.replace(/--- Page \d+ ---/g, '').trim();
          setExcerpt(cleanPreview.slice(0, 280));
        }
        if (res.text.trim()) {
          setPdfPublishMode('convert_txt');
          notify(
            'Converted PDF to TXT',
            'success',
            `${res.pageCount} pages · ${res.wordCount.toLocaleString()} words extracted`
          );
        } else {
          setPdfPublishMode('keep_pdf');
          notify(
            'Scanned PDF detected',
            'info',
            'No selectable text found. You can publish the original PDF instead.'
          );
        }
      } catch (err) {
        setPdfPublishMode('keep_pdf');
        notify(
          'Could not extract PDF text',
          'error',
          err instanceof Error ? err.message : 'Publishing the original PDF is still available.'
        );
      } finally {
        setExtracting(false);
      }
      return;
    }

    notify('Unsupported file', 'error', 'Please choose a .pdf or .txt file.');
  }

  function downloadDraftTxt() {
    const content = extractedText.trim();
    if (!content) return;
    const base = (title.trim() || selectedPdfFile?.name.replace(/\.pdf$/i, '') || 'ebook')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base || 'ebook'}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleUnlock(book: EbookItem) {
    setBusyId(book.id);
    try {
      const res = await checkoutEbook(book.id);
      notify(res.message, 'success');
      await loadBooks();
      setSelected((prev) =>
        prev && prev.id === book.id
          ? { ...prev, hasAccess: true, isTestEntitlement: Boolean(res.isTestMode) }
          : prev
      );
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
      const isText =
        book.bookFormat === 'TXT' ||
        res.mimeType.toLowerCase().startsWith('text/plain') ||
        (res.originalName || '').toLowerCase().endsWith('.txt');

      if (download) {
        const a = document.createElement('a');
        a.href = res.url;
        a.download = res.originalName || `${book.title}.${isText ? 'txt' : 'pdf'}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        notify('Download started', 'success', book.title);
      } else {
        setReader({
          id: book.id,
          url: res.url,
          title: book.title,
          author: book.author,
          mimeType: res.mimeType,
          originalName: res.originalName || `${book.title}.${isText ? 'txt' : 'pdf'}`,
          isText,
        });
      }
    } catch (err) {
      notify('Unavailable', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId(null);
    }
  }

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      notify('Enter a book title', 'error');
      return;
    }

    setPublishing(true);
    setUploadPct(0);
    const controller = new AbortController();

    try {
      let resolvedBookFileId = sourceMode === 'library' ? bookFileId : '';
      let resolvedCoverFileId = coverFileId;

      // Upload cover image if selected from device
      if (coverLocalFile) {
        setPublishStatus('Uploading cover image...');
        const uploadedCover = await uploadFileChunked({
          file: coverLocalFile,
          signal: controller.signal,
          onProgress: (uploaded) => {
            setUploadPct(Math.round((uploaded / Math.max(1, coverLocalFile.size)) * 100));
          },
        });
        resolvedCoverFileId = uploadedCover.fileId;
      }

      // Prepare & upload book file based on mode
      if (sourceMode === 'upload') {
        let fileToUpload: File | null = null;
        if (selectedPdfFile && pdfPublishMode === 'keep_pdf') {
          fileToUpload = selectedPdfFile;
        } else if (extractedText.trim()) {
          const safeBase =
            (title.trim() || selectedTxtFile?.name.replace(/\.txt$/i, '') || selectedPdfFile?.name.replace(/\.pdf$/i, '') || 'ebook')
              .replace(/[^\w\s-]/g, '')
              .trim()
              .replace(/\s+/g, '-') || 'ebook';
          fileToUpload = new File([extractedText], `${safeBase}.txt`, {
            type: 'text/plain;charset=utf-8',
          });
        } else if (selectedTxtFile) {
          fileToUpload = selectedTxtFile;
        }

        if (!fileToUpload) {
          notify('Attach a PDF or TXT file first', 'error');
          setPublishing(false);
          setPublishStatus('');
          return;
        }

        setPublishStatus(`Uploading ${fileToUpload.name}...`);
        setUploadPct(0);
        const uploadedBook = await uploadFileChunked({
          file: fileToUpload,
          signal: controller.signal,
          onProgress: (uploaded) => {
            setUploadPct(Math.round((uploaded / Math.max(1, fileToUpload!.size)) * 100));
          },
        });
        resolvedBookFileId = uploadedBook.fileId;
      } else if (sourceMode === 'write') {
        const cleanBody = extractedText.trim();
        if (!cleanBody) {
          notify('Write or paste your e-book text first', 'error');
          setPublishing(false);
          setPublishStatus('');
          return;
        }
        const safeBase =
          title
            .trim()
            .replace(/[^\w\s-]/g, '')
            .trim()
            .replace(/\s+/g, '-') || 'ebook';
        const txtFile = new File([cleanBody], `${safeBase}.txt`, {
          type: 'text/plain;charset=utf-8',
        });
        setPublishStatus('Saving TXT e-book...');
        setUploadPct(0);
        const uploadedBook = await uploadFileChunked({
          file: txtFile,
          signal: controller.signal,
          onProgress: (uploaded) => {
            setUploadPct(Math.round((uploaded / Math.max(1, txtFile.size)) * 100));
          },
        });
        resolvedBookFileId = uploadedBook.fileId;
      }

      setPublishStatus('Publishing e-book...');
      await adminCreateEbook({
        title: title.trim(),
        author: author.trim() || 'Visual Vibes',
        category: bookCategory.trim() || 'Guide',
        description: description.trim(),
        excerpt: excerpt.trim(),
        priceMinor: Math.round(Math.max(0, Number(price || 0)) * 100),
        currency: 'INR',
        pageCount: pageCount.trim()
          ? Math.max(1, Math.round(Number(pageCount)))
          : extractedText.trim()
          ? estimatePageCount(extractedText)
          : null,
        coverFileId: resolvedCoverFileId || undefined,
        bookFileId: resolvedBookFileId || undefined,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        isPublished: true,
      });

      notify('E-book published', 'success', title.trim());
      setComposerOpen(false);
      resetComposer();
      await loadBooks();
    } catch (err) {
      notify('Could not publish e-book', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setPublishing(false);
      setPublishStatus('');
      setUploadPct(0);
    }
  }

  const categories = ['all', 'Guide', 'Artbook', 'Photography', 'Design', 'Story', 'Business'];
  const imageFiles = mediaObjects.filter((m) => m.mediaType === 'image');
  const documentFiles = mediaObjects.filter((m) => m.mediaType === 'pdf');
  const theme = READER_THEME_STYLES[readerTheme];

  return (
    <div className="space-y-6 clean-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            E-Books
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Digital guides, stories, and artbooks in TXT and PDF editions.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              resetComposer();
              setComposerOpen(true);
            }}
            className="clay-btn clay-btn-amber px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 self-start sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            Upload E-Book
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search titles or authors..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white/90 border border-slate-900/12 shadow-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]/30"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                category === cat
                  ? 'clay-btn clay-btn-cyan'
                  : 'clay-btn clay-btn-surface text-slate-700'
              }`}
            >
              {cat === 'all' ? 'All' : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <MediaGridSkeleton
          count={4}
          columnsClass="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          aspectClass="aspect-[3/4]"
        />
      ) : books.length === 0 ? (
        <div className="clay-card rounded-3xl p-14 text-center">
          <BookOpen className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-800">
            No e-books published yet
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {isAdmin
              ? 'Upload a TXT file, convert a PDF to TXT, or write a new edition.'
              : 'New releases will appear here soon.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {books.map((book) => (
            <article
              key={book.id}
              className="clay-card rounded-3xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="aspect-[3/4] relative bg-gradient-to-br from-slate-800 via-slate-700 to-cyan-900 flex items-center justify-center overflow-hidden">
                  {book.coverUrl ? (
                    <img
                      src={book.coverUrl}
                      alt={book.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="p-6 text-center text-white space-y-2">
                      <BookOpen className="h-9 w-9 mx-auto text-cyan-200/80" />
                      <p className="font-display font-bold text-lg leading-snug line-clamp-3">
                        {book.title}
                      </p>
                      <p className="text-xs text-white/75">{book.author}</p>
                    </div>
                  )}
                  <span
                    className={`absolute top-3 left-3 text-[11px] font-bold px-2.5 py-1 rounded-full shadow-sm ${
                      book.priceMinor === 0
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#D96B0F] text-white'
                    }`}
                  >
                    {book.priceMinor === 0
                      ? 'FREE'
                      : formatMoney(book.priceMinor, book.currency)}
                  </span>
                  {book.bookFormat && (
                    <span className="absolute bottom-3 left-3 text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-md bg-slate-950/75 text-white backdrop-blur-sm border border-white/15">
                      {book.bookFormat}
                    </span>
                  )}
                  {book.hasAccess && book.priceMinor > 0 && (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/95 text-emerald-700 shadow-sm">
                      <CheckCircle2 className="h-3 w-3" /> Owned
                    </span>
                  )}
                  {!book.hasAccess && (
                    <span className="absolute top-3 right-3 p-1.5 rounded-full bg-black/55 text-white backdrop-blur-sm">
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
                <div className="p-4 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0891B2]">
                    {book.category}
                    {book.pageCount ? ` · ${book.pageCount} pages` : ''}
                  </p>
                  <h3 className="font-display font-bold text-base text-slate-900 line-clamp-1">
                    {book.title}
                  </h3>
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
                    className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 cursor-pointer"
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
          <div className="clay-card rounded-3xl w-full max-w-lg p-6 space-y-4 relative max-h-[90vh] overflow-y-auto bg-white/95">
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Close"
              className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="pr-8 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#0891B2]">
                  {selected.category}
                </span>
                {selected.bookFormat && (
                  <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 rounded bg-slate-900 text-white">
                    {selected.bookFormat}
                  </span>
                )}
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                {selected.title}
              </h2>
              <p className="text-xs text-slate-500">
                By {selected.author}
                {selected.pageCount ? ` · ${selected.pageCount} pages` : ''}
              </p>
            </div>
            {selected.description && (
              <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                {selected.description}
              </p>
            )}
            {selected.excerpt && (
              <div className="rounded-2xl bg-slate-50 border border-slate-900/10 p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Sample Excerpt
                </p>
                <p className="text-sm text-slate-700 italic whitespace-pre-wrap leading-relaxed">
                  {selected.excerpt}
                </p>
              </div>
            )}
            <div className="flex items-center justify-between rounded-2xl bg-slate-100/85 border border-slate-900/8 px-4 py-3 text-sm">
              <span className="text-slate-600">Edition Price</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {selected.priceMinor === 0
                  ? 'Free'
                  : formatMoney(selected.priceMinor, selected.currency)}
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

      {/* Built-in Reader Modal (supports TXT reading themes + PDF embed) */}
      {reader && (
        <div className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
          <div
            className={`${theme.bg} rounded-3xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-900/20`}
          >
            {/* Top Reader Bar */}
            <div
              className={`px-4 sm:px-6 py-3 ${theme.bar} border-b ${theme.border} flex flex-wrap items-center justify-between gap-3`}
            >
              <div className="min-w-0">
                <h3 className={`font-display font-bold text-sm sm:text-base truncate ${theme.text}`}>
                  {reader.title}
                </h3>
                <p className={`text-[11px] truncate ${theme.muted}`}>
                  {reader.author}
                  {reader.isText && readerWordCount > 0
                    ? ` · ${readerWordCount.toLocaleString()} words · ~${estimateReadingMinutes(readerWordCount)} min read`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {reader.isText && (
                  <>
                    <div className="inline-flex items-center rounded-full border border-slate-400/30 p-0.5">
                      {(['paper', 'sepia', 'night'] as ReaderTheme[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setReaderTheme(mode)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                            readerTheme === mode
                              ? 'bg-[#0891B2] text-white'
                              : theme.muted
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                    <div className="hidden sm:inline-flex items-center gap-1 rounded-full border border-slate-400/30 px-1.5 py-0.5">
                      <button
                        type="button"
                        aria-label="Decrease font size"
                        onClick={() => setReaderFontSize((s) => Math.max(13, s - 1))}
                        className={`p-1 rounded-full cursor-pointer ${theme.muted}`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className={`text-[11px] font-mono w-6 text-center ${theme.text}`}>
                        {readerFontSize}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase font size"
                        onClick={() => setReaderFontSize((s) => Math.min(24, s + 1))}
                        className={`p-1 rounded-full cursor-pointer ${theme.muted}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
                <a
                  href={reader.url}
                  download={reader.originalName}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-400/35 text-xs font-semibold hover:bg-black/5 transition-colors"
                  style={{ color: readerTheme === 'night' ? '#f1f5f9' : '#0f172a' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setReader(null)}
                  aria-label="Close reader"
                  className={`p-2 rounded-xl hover:bg-black/10 cursor-pointer ${theme.text}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Reading progress bar for TXT */}
            {reader.isText && (
              <div className="h-[3px] w-full bg-slate-300/30 shrink-0">
                <div
                  className="h-full bg-[#0891B2] transition-[width] duration-150"
                  style={{ width: `${readerProgress}%` }}
                />
              </div>
            )}

            {/* Reader Content */}
            {reader.isText ? (
              <div
                ref={readerScrollRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const max = el.scrollHeight - el.clientHeight;
                  setReaderProgress(max > 0 ? Math.min(100, Math.round((el.scrollTop / max) * 100)) : 100);
                }}
                className={`flex-1 overflow-y-auto px-6 sm:px-10 py-8 sm:py-12 ${theme.bg}`}
              >
                {readerLoadingText ? (
                  <div className="max-w-2xl mx-auto space-y-4">
                    {[1, 2, 3, 4, 5, 6].map((k) => (
                      <div key={k} className="h-4 rounded-full vv-skeleton" style={{ width: k % 3 === 0 ? '68%' : '100%' }} />
                    ))}
                  </div>
                ) : readerError ? (
                  <div className="max-w-md mx-auto py-16 text-center space-y-2">
                    <p className={`text-sm font-medium ${theme.text}`}>{readerError}</p>
                  </div>
                ) : (
                  <article
                    className={`max-w-2xl mx-auto whitespace-pre-wrap leading-[1.82] font-serif ${theme.text}`}
                    style={{ fontSize: `${readerFontSize}px` }}
                  >
                    {readerText || 'This e-book has no readable text yet.'}
                  </article>
                )}
              </div>
            ) : (
              <div className="flex-1 bg-slate-100">
                <iframe src={reader.url} title={reader.title} className="w-full h-full border-0" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Upload / Publish E-Book Modal (PDF -> TXT, TXT upload, Write, Cover Upload) */}
      {composerOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handlePublish}
            className="bg-white/95 backdrop-blur-xl border border-slate-900/15 shadow-2xl rounded-3xl w-full max-w-2xl p-5 sm:p-7 space-y-4 relative max-h-[92vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              aria-label="Close"
              className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/70 text-slate-500 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                Publish E-Book
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Upload a PDF to automatically convert into a clean TXT edition, upload a TXT directly, or write chapters.
              </p>
            </div>

            {/* Source Mode Switch */}
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'upload', label: 'PDF / TXT File' },
                { id: 'write', label: 'Write / Paste' },
                { id: 'library', label: 'From Library' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceMode(opt.id)}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    sourceMode === opt.id
                      ? 'clay-btn clay-btn-cyan'
                      : 'clay-btn clay-btn-surface text-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Book Source Area */}
            {sourceMode === 'upload' && (
              <div className="space-y-3">
                <input
                  ref={bookInputRef}
                  type="file"
                  accept=".pdf,.txt,application/pdf,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    void handleBookFileSelected(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleBookFileSelected(e.dataTransfer.files?.[0] || null);
                  }}
                  className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/80 p-5 text-center space-y-2.5"
                >
                  <FileText className="h-7 w-7 text-[#0891B2] mx-auto" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {selectedPdfFile
                        ? selectedPdfFile.name
                        : selectedTxtFile
                        ? selectedTxtFile.name
                        : 'Drop a PDF or TXT e-book here'}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      PDFs are automatically converted to editable TXT format
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => bookInputRef.current?.click()}
                      className="clay-btn clay-btn-surface px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {selectedPdfFile || selectedTxtFile ? 'Replace File' : 'Choose PDF or TXT'}
                    </button>
                    {extractedText.trim() && (
                      <button
                        type="button"
                        onClick={downloadDraftTxt}
                        className="clay-btn clay-btn-surface px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download TXT
                      </button>
                    )}
                  </div>
                </div>

                {extracting && extractProgress && (
                  <div className="rounded-2xl bg-cyan-50 border border-cyan-200 px-4 py-3 space-y-1.5">
                    <div className="flex justify-between text-xs font-medium text-cyan-900 tabular-nums">
                      <span>Extracting text from PDF...</span>
                      <span>
                        Page {extractProgress.current} of {extractProgress.total}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-cyan-200 overflow-hidden">
                      <div
                        className="h-full bg-[#0891B2] transition-all duration-150"
                        style={{
                          width: `${Math.round(
                            (extractProgress.current / Math.max(1, extractProgress.total)) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {selectedPdfFile && !extracting && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPdfPublishMode('convert_txt')}
                      disabled={!extractedText.trim()}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer disabled:opacity-45 ${
                        pdfPublishMode === 'convert_txt'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      Publish as TXT ({extractedWordCount.toLocaleString()} words)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPdfPublishMode('keep_pdf')}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        pdfPublishMode === 'keep_pdf'
                          ? 'bg-cyan-50 border-[#0891B2] text-cyan-900'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      Keep Original PDF ({formatBytes(selectedPdfFile.size)})
                    </button>
                  </div>
                )}

                {(selectedTxtFile || (selectedPdfFile && pdfPublishMode === 'convert_txt')) &&
                  !extracting &&
                  extractedText && (
                    <label className="block space-y-1 text-xs font-medium text-slate-700">
                      <div className="flex items-center justify-between">
                        <span>TXT Preview &amp; Edit</span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {extractedWordCount.toLocaleString()} words · ~{estimateReadingMinutes(extractedWordCount)} min
                        </span>
                      </div>
                      <textarea
                        rows={6}
                        value={extractedText}
                        onChange={(e) => setExtractedText(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0891B2]/30"
                      />
                    </label>
                  )}
              </div>
            )}

            {sourceMode === 'write' && (
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <div className="flex items-center justify-between">
                  <span>E-Book Text (saved as TXT)</span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {extractedWordCount.toLocaleString()} words
                  </span>
                </div>
                <textarea
                  rows={7}
                  value={extractedText}
                  onChange={(e) => setExtractedText(e.target.value)}
                  placeholder="Write or paste your chapters here..."
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0891B2]/30"
                />
              </label>
            )}

            {sourceMode === 'library' && (
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                Select PDF or TXT from Library
                <select
                  value={bookFileId}
                  onChange={(e) => setBookFileId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm"
                >
                  <option value="">Choose a file...</option>
                  {documentFiles.map((m) => (
                    <option key={m.fileId} value={m.fileId}>
                      {m.fileName} ({formatBytes(m.sizeBytes)})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Metadata Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Book Title *"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]/30"
              />
              <input
                placeholder="Author"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#0891B2]/30"
              />
              <select
                value={bookCategory}
                onChange={(e) => setBookCategory(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              >
                {categories
                  .filter((c) => c !== 'all')
                  .map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
              </select>
              <input
                type="number"
                min="0"
                placeholder="Price in INR (0 = Free)"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              />
              <input
                type="number"
                min="1"
                placeholder="Pages (auto-detected)"
                value={pageCount}
                onChange={(e) => setPageCount(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              />
              <input
                placeholder="Tags (comma separated)"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
              />
            </div>

            {/* Cover Upload or Library Picker */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  if (f) {
                    setCoverLocalFile(f);
                    setCoverFileId('');
                  }
                  e.target.value = '';
                }}
              />
              <div className="h-16 w-12 rounded-lg bg-slate-200 overflow-hidden shrink-0 flex items-center justify-center border border-slate-300">
                {coverPreviewUrl ? (
                  <img src={coverPreviewUrl} alt="Cover preview" className="h-full w-full object-cover" />
                ) : (
                  <ImageIcon className="h-5 w-5 text-slate-400" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">Cover Image (optional)</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold"
                  >
                    {coverLocalFile ? 'Change Cover' : 'Upload Cover'}
                  </button>
                  {coverLocalFile && (
                    <button
                      type="button"
                      onClick={() => setCoverLocalFile(null)}
                      className="text-xs text-rose-600 font-medium cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                  {!coverLocalFile && imageFiles.length > 0 && (
                    <select
                      value={coverFileId}
                      onChange={(e) => setCoverFileId(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs max-w-[180px]"
                    >
                      <option value="">Or pick from Library</option>
                      {imageFiles.map((m) => (
                        <option key={m.fileId} value={m.fileId}>
                          {m.fileName}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>

            <textarea
              rows={2}
              placeholder="Short description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
            />
            <textarea
              rows={2}
              placeholder="Sample excerpt (auto-filled from TXT)"
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
            />

            {publishing && publishStatus && (
              <div className="rounded-xl bg-cyan-50 border border-cyan-200 px-3.5 py-2.5 space-y-1">
                <div className="flex justify-between text-xs font-medium text-cyan-900">
                  <span>{publishStatus}</span>
                  {uploadPct > 0 && <span className="tabular-nums">{uploadPct}%</span>}
                </div>
                <div className="h-1.5 rounded-full bg-cyan-200 overflow-hidden">
                  <div
                    className="h-full bg-[#0891B2] transition-all duration-150"
                    style={{ width: `${Math.max(8, uploadPct)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="clay-btn clay-btn-surface px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={publishing || extracting}
                className="clay-btn clay-btn-amber px-5 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {publishing ? 'Publishing...' : 'Publish E-Book'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
