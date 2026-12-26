import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  Film,
  Image as ImageIcon,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { uploadFileChunked } from '../lib/apiClient';
import {
  adminCreateShowcaseItem,
  adminDeleteShowcaseItem,
  adminFetchMediaObjects,
  fetchAssignedProjects,
  fetchCreativeServices,
  fetchMyWorkRequests,
  fetchShowcaseItems,
  formatMoney,
  sendProjectMessage,
  submitServiceInquiry,
} from '../lib/marketplaceClient';
import { formatBytes } from '../shared/mediaConfig';
import { ListRowsSkeleton, MediaGridSkeleton } from './SkeletonLoaders';
import type {
  ClientProjectItem,
  ClientWorkShowcaseItem,
  CreativeServiceItem,
  ProjectStatus,
  ServerMediaObjectItem,
  ServiceInquiryItem,
  UserProfile,
} from '../types/models';
import { SlidingTabs } from './SlidingTabs';
import { useToast } from './ToastProvider';

interface WorkWithUsViewProps {
  profile: UserProfile;
  isAdmin: boolean;
  onOpenAdminWork?: () => void;
}

type WorkTab = 'showcase' | 'services' | 'my-requests' | 'assigned';

const STATUS_BADGE: Record<ProjectStatus, string> = {
  NEW: 'bg-sky-100 text-sky-800',
  REVIEWING: 'bg-indigo-100 text-indigo-800',
  QUOTATION_SENT: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-cyan-100 text-cyan-800',
  IN_PROGRESS: 'bg-blue-100 text-blue-800',
  REVIEW: 'bg-purple-100 text-purple-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-800',
  CANCELLED: 'bg-slate-200 text-slate-700',
};

export function WorkWithUsView({ profile, isAdmin, onOpenAdminWork }: WorkWithUsViewProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<WorkTab>('showcase');
  const [showcase, setShowcase] = useState<ClientWorkShowcaseItem[]>([]);
  const [services, setServices] = useState<CreativeServiceItem[]>([]);
  const [inquiries, setInquiries] = useState<ServiceInquiryItem[]>([]);
  const [projects, setProjects] = useState<ClientProjectItem[]>([]);
  const [assignedProjects, setAssignedProjects] = useState<ClientProjectItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Admin add showcase item
  const [showAddWork, setShowAddWork] = useState(false);
  const [mediaObjects, setMediaObjects] = useState<ServerMediaObjectItem[]>([]);
  const [swTitle, setSwTitle] = useState('');
  const [swClient, setSwClient] = useState('');
  const [swCategory, setSwCategory] = useState('Video');
  const [swKind, setSwKind] = useState<'image' | 'video' | 'audio' | 'document'>('video');
  const [swFileId, setSwFileId] = useState('');
  const [swSummary, setSwSummary] = useState('');
  const [swLocalFile, setSwLocalFile] = useState<File | null>(null);
  const [swUploadPct, setSwUploadPct] = useState(0);
  const [savingWork, setSavingWork] = useState(false);
  const workFileInputRef = useRef<HTMLInputElement | null>(null);

  // Inquiry form
  const [requestModalService, setRequestModalService] = useState<CreativeServiceItem | 'custom' | null>(null);
  const [clientName, setClientName] = useState(profile.displayName || '');
  const [clientEmail, setClientEmail] = useState(profile.email || '');
  const [clientPhone, setClientPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [description, setDescription] = useState('');
  const [budgetRange, setBudgetRange] = useState('');
  const [expectedDeadline, setExpectedDeadline] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [activeProject, setActiveProject] = useState<ClientProjectItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'showcase') {
        setShowcase(await fetchShowcaseItems());
      } else if (tab === 'services') {
        setServices(await fetchCreativeServices());
      } else if (tab === 'my-requests') {
        const data = await fetchMyWorkRequests();
        setInquiries(data.inquiries);
        setProjects(data.projects);
      } else {
        setAssignedProjects(await fetchAssignedProjects());
      }
    } catch {
      // silent clean empty fallback
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (showAddWork && isAdmin) {
      void adminFetchMediaObjects()
        .then(setMediaObjects)
        .catch(() => setMediaObjects([]));
    }
  }, [showAddWork, isAdmin]);

  async function handleAddShowcase(e: FormEvent) {
    e.preventDefault();
    setSavingWork(true);
    setSwUploadPct(0);
    const controller = new AbortController();
    try {
      let resolvedFileId = swFileId || undefined;
      let resolvedKind = swKind;
      if (swLocalFile) {
        const uploaded = await uploadFileChunked({
          file: swLocalFile,
          signal: controller.signal,
          onProgress: (bytes) => {
            setSwUploadPct(Math.round((bytes / Math.max(1, swLocalFile.size)) * 100));
          },
        });
        resolvedFileId = uploaded.fileId;
        resolvedKind = uploaded.mediaType === 'pdf' ? 'document' : uploaded.mediaType;
      }
      await adminCreateShowcaseItem({
        title: swTitle.trim(),
        clientLabel: swClient.trim(),
        category: swCategory.trim(),
        summary: swSummary.trim(),
        mediaKind: resolvedKind,
        fileId: resolvedFileId,
        tags: [],
        isPublished: true,
      });
      notify('Added to Client Work', 'success', swTitle.trim());
      setShowAddWork(false);
      setSwTitle('');
      setSwClient('');
      setSwFileId('');
      setSwLocalFile(null);
      setSwSummary('');
      setSwUploadPct(0);
      await loadData();
    } catch (err) {
      notify('Could not add project', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingWork(false);
      setSwUploadPct(0);
    }
  }

  async function handleSubmitInquiry(e: FormEvent) {
    e.preventDefault();
    if (!clientName.trim() || !clientEmail.trim() || !projectTitle.trim() || description.trim().length < 10) {
      notify('Please fill in the project title and description.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitServiceInquiry({
        serviceId: requestModalService && requestModalService !== 'custom' ? requestModalService.id : undefined,
        clientName: clientName.trim(),
        clientEmail: clientEmail.trim(),
        clientPhone: clientPhone.trim() || undefined,
        companyName: companyName.trim() || undefined,
        projectTitle: projectTitle.trim(),
        description: description.trim(),
        budgetRange: budgetRange.trim() || undefined,
        expectedDeadline: expectedDeadline.trim() || undefined,
      });
      notify('Request sent', 'success', res.message);
      setRequestModalService(null);
      setProjectTitle('');
      setDescription('');
      setBudgetRange('');
      setExpectedDeadline('');
      setTab('my-requests');
    } catch (err) {
      notify('Could not send request', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!activeProject || !replyText.trim()) return;
    setSendingReply(true);
    try {
      await sendProjectMessage(activeProject.id, replyText.trim(), false);
      setReplyText('');
      const data = tab === 'assigned' ? await fetchAssignedProjects() : (await fetchMyWorkRequests()).projects;
      if (tab === 'assigned') setAssignedProjects(data);
      else setProjects(data);
      setActiveProject(data.find((p) => p.id === activeProject.id) || null);
      notify('Message sent', 'success');
    } catch (err) {
      notify('Could not send message', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingReply(false);
    }
  }

  return (
    <div className="space-y-6 clean-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Client Work
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Selected projects, custom creative services, and live project tracking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setRequestModalService('custom')}
            className="clay-btn clay-btn-amber px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2"
          >
            <Briefcase className="h-4 w-4" />
            Hire Us
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setShowAddWork(true)}
                className="clay-btn clay-btn-cyan px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2"
              >
                <Plus className="h-4 w-4" />
                Post Work
              </button>
              {onOpenAdminWork && (
                <button
                  type="button"
                  onClick={onOpenAdminWork}
                  className="clay-btn clay-btn-surface px-4 py-2.5 text-sm font-semibold text-slate-800"
                >
                  Manage
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <SlidingTabs<WorkTab>
        value={tab}
        onChange={setTab}
        layoutId="work-tabs"
        className="overflow-x-auto max-w-full"
        options={[
          { id: 'showcase', label: 'Portfolio' },
          { id: 'services', label: 'Services' },
          { id: 'my-requests', label: 'My Requests' },
          ...(isAdmin || assignedProjects.length > 0 ? [{ id: 'assigned' as const, label: 'Assigned' }] : []),
        ]}
      />

      {/* PORTFOLIO SHOWCASE */}
      {tab === 'showcase' && (
        loading ? (
          <MediaGridSkeleton
            count={3}
            columnsClass="grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
            aspectClass="aspect-video"
          />
        ) : showcase.length === 0 ? (
          <div className="clay-card rounded-3xl p-14 text-center">
            <Briefcase className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <h2 className="font-display text-lg font-semibold text-slate-800">No showcase projects yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              {isAdmin ? 'Post your latest client photo or video project above.' : 'Featured client projects will appear here soon.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {showcase.map((item) => (
              <article key={item.id} className="clay-card rounded-3xl overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="aspect-video bg-slate-900 relative overflow-hidden flex items-center justify-center">
                    {item.streamUrl && item.mediaKind === 'image' ? (
                      <img src={item.streamUrl} alt={item.title} className="h-full w-full object-cover" />
                    ) : item.streamUrl && item.mediaKind === 'video' ? (
                      <video src={item.streamUrl} controls playsInline preload="metadata" className="h-full w-full object-cover" />
                    ) : item.mediaKind === 'video' ? (
                      <Film className="h-10 w-10 text-slate-500" />
                    ) : (
                      <ImageIcon className="h-10 w-10 text-slate-500" />
                    )}
                    <span className="absolute top-3 left-3 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/90 text-slate-800 shadow-sm">
                      {item.category}
                    </span>
                  </div>
                  <div className="p-5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-base text-slate-900">{item.title}</h3>
                        {item.clientLabel && (
                          <p className="text-xs font-medium text-[#0891B2]">{item.clientLabel}</p>
                        )}
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          aria-label="Delete showcase item"
                          onClick={async () => {
                            await adminDeleteShowcaseItem(item.id);
                            notify('Removed', 'info');
                            await loadData();
                          }}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {item.summary && (
                      <p className="text-sm text-slate-600 line-clamp-3">{item.summary}</p>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {/* SERVICES */}
      {tab === 'services' && (
        loading ? (
          <MediaGridSkeleton
            count={3}
            columnsClass="grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
            aspectClass="aspect-[16/7]"
          />
        ) : services.length === 0 ? (
          <div className="clay-card rounded-3xl p-12 text-center">
            <Briefcase className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <h2 className="font-display text-lg font-semibold text-slate-800">Custom projects open</h2>
            <p className="mt-1 text-sm text-slate-500">Use “Hire Us” above to share your brief and get a quote.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {services.map((svc) => (
              <article key={svc.id} className="clay-card rounded-3xl p-6 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-cyan-50 text-[#0891B2]">
                      {svc.category}
                    </span>
                    {svc.turnaroundLabel && (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                        <Clock className="h-3.5 w-3.5" /> {svc.turnaroundLabel}
                      </span>
                    )}
                  </div>
                  <h3 className="font-display text-lg font-bold text-slate-900">{svc.title}</h3>
                  <p className="text-sm text-slate-600">{svc.shortSummary || svc.description}</p>
                  {svc.deliverables.length > 0 && (
                    <ul className="space-y-1.5 pt-1">
                      {svc.deliverables.slice(0, 5).map((d) => (
                        <li key={d} className="flex items-start gap-2 text-xs text-slate-600">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#0891B2] shrink-0 mt-0.5" />
                          <span>{d}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="pt-3 border-t border-slate-200/70 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-slate-500">Starting at</p>
                    <p className="font-display font-bold text-slate-900 tabular-nums">
                      {svc.startingPriceMinor !== null
                        ? formatMoney(svc.startingPriceMinor, svc.currency)
                        : 'Custom Quote'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRequestModalService(svc)}
                    className="clay-btn clay-btn-cyan px-4 py-2 text-xs font-semibold"
                  >
                    Inquire
                  </button>
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {/* MY REQUESTS */}
      {tab === 'my-requests' && (
        loading ? (
          <ListRowsSkeleton count={2} />
        ) : inquiries.length === 0 && projects.length === 0 ? (
          <div className="clay-card rounded-3xl p-12 text-center">
            <FileText className="h-10 w-10 text-slate-300 mx-auto mb-3" />
            <h2 className="font-display text-lg font-semibold text-slate-800">No requests yet</h2>
            <p className="mt-1 text-sm text-slate-500">Your project briefs, quotes, and updates will appear here.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {projects.map((proj) => (
              <div key={proj.id} className="clay-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-900">{proj.title}</h3>
                    <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${STATUS_BADGE[proj.status]}`}>
                      {proj.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {proj.serviceTitle} · {new Date(proj.updatedAt).toLocaleDateString()}
                    {proj.quotes.length > 0
                      ? ` · Quote: ${formatMoney(proj.quotes[proj.quotes.length - 1].amountMinor, proj.quotes[proj.quotes.length - 1].currency)}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveProject(proj)}
                  className="clay-btn clay-btn-surface px-4 py-2 text-xs font-semibold text-slate-800"
                >
                  Open ({proj.messages.length})
                </button>
              </div>
            ))}
            {inquiries.map((inq) => (
              <div key={inq.id} className="clay-card rounded-2xl p-5 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-slate-900">{inq.projectTitle}</h3>
                  <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${STATUS_BADGE[inq.status]}`}>
                    {inq.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{inq.serviceTitle} · {new Date(inq.createdAt).toLocaleDateString()}</p>
                <p className="text-sm text-slate-600 line-clamp-2">{inq.description}</p>
              </div>
            ))}
          </div>
        )
      )}

      {/* ASSIGNED */}
      {tab === 'assigned' && (
        assignedProjects.length === 0 ? (
          <div className="clay-card rounded-3xl p-12 text-center text-sm text-slate-500">
            No assigned projects right now.
          </div>
        ) : (
          <div className="space-y-3">
            {assignedProjects.map((proj) => (
              <div key={proj.id} className="clay-card rounded-2xl p-5 flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-semibold text-slate-900">{proj.title}</h3>
                  <p className="text-xs text-slate-500">{proj.clientName} · {proj.status.replace(/_/g, ' ')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveProject(proj)}
                  className="clay-btn clay-btn-cyan px-4 py-2 text-xs font-semibold"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        )
      )}

      {/* Admin Post Work Showcase Modal */}
      {showAddWork && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm">
          <form onSubmit={handleAddShowcase} className="clay-island rounded-3xl w-full max-w-lg p-6 space-y-3.5 relative max-h-[90vh] overflow-y-auto">
            <button type="button" onClick={() => setShowAddWork(false)} aria-label="Close" className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500">
              <X className="h-4 w-4" />
            </button>
            <h2 className="font-display text-xl font-bold text-slate-900">Post Client Work</h2>
            <input required placeholder="Project Title *" value={swTitle} onChange={(e) => setSwTitle(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            <div className="grid grid-cols-2 gap-3">
              <input placeholder="Client Name (optional)" value={swClient} onChange={(e) => setSwClient(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input placeholder="Category (e.g. Video, Cover)" value={swCategory} onChange={(e) => setSwCategory(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            </div>
            <div className="space-y-2.5">
              <input
                ref={workFileInputRef}
                type="file"
                accept="image/*,video/*,audio/*,.pdf,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  if (f) {
                    setSwLocalFile(f);
                    setSwFileId('');
                    if (f.type.startsWith('image/')) setSwKind('image');
                    else if (f.type.startsWith('video/')) setSwKind('video');
                    else if (f.type.startsWith('audio/')) setSwKind('audio');
                    else setSwKind('document');
                  }
                  e.target.value = '';
                }}
              />
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/80 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-700 truncate">
                    {swLocalFile ? `${swLocalFile.name} (${formatBytes(swLocalFile.size)})` : 'Upload project image, video, audio, or document'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => workFileInputRef.current?.click()}
                    className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {swLocalFile ? 'Replace' : 'Upload File'}
                  </button>
                  {swLocalFile && (
                    <button
                      type="button"
                      onClick={() => setSwLocalFile(null)}
                      className="text-xs text-rose-600 font-medium cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              {!swLocalFile && (
                <div className="grid grid-cols-2 gap-3">
                  <select value={swKind} onChange={(e) => setSwKind(e.target.value as 'image' | 'video' | 'audio' | 'document')} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                    <option value="video">Video</option>
                    <option value="image">Image</option>
                    <option value="audio">Audio</option>
                    <option value="document">Document</option>
                  </select>
                  <select value={swFileId} onChange={(e) => setSwFileId(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                    <option value="">Or pick from Library...</option>
                    {mediaObjects.map((m) => (
                      <option key={m.fileId} value={m.fileId}>
                        {m.fileName} ({formatBytes(m.sizeBytes)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {savingWork && swLocalFile && (
                <div className="rounded-xl bg-cyan-50 border border-cyan-200 px-3 py-2 space-y-1">
                  <div className="flex justify-between text-xs font-medium text-cyan-900">
                    <span>Uploading file...</span>
                    <span className="tabular-nums">{swUploadPct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-cyan-200 overflow-hidden">
                    <div className="h-full bg-[#0891B2] transition-all duration-150" style={{ width: `${Math.max(8, swUploadPct)}%` }} />
                  </div>
                </div>
              )}
            </div>
            <textarea rows={3} placeholder="Brief summary of the work delivered" value={swSummary} onChange={(e) => setSwSummary(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddWork(false)} className="clay-btn clay-btn-surface px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={savingWork} className="clay-btn clay-btn-amber px-5 py-2 text-sm font-semibold disabled:opacity-50">
                {savingWork ? 'Posting...' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Request / Inquiry Modal */}
      {requestModalService && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
          <form onSubmit={handleSubmitInquiry} className="clay-island rounded-3xl w-full max-w-xl p-6 space-y-4 relative max-h-[90vh] overflow-y-auto">
            <button type="button" onClick={() => setRequestModalService(null)} aria-label="Close" className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500">
              <X className="h-4 w-4" />
            </button>
            <h2 className="font-display text-xl font-bold text-slate-900">
              {requestModalService === 'custom' ? 'Start a Project' : requestModalService.title}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required placeholder="Full Name *" value={clientName} onChange={(e) => setClientName(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input required type="email" placeholder="Email *" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input placeholder="Phone (optional)" value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input placeholder="Brand / Company (optional)" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            </div>
            <input required minLength={3} placeholder="Project Title *" value={projectTitle} onChange={(e) => setProjectTitle(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            <textarea required minLength={10} rows={4} placeholder="Tell us about your project, goals, and timeline *" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input placeholder="Budget Range (optional)" value={budgetRange} onChange={(e) => setBudgetRange(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <input type="date" value={expectedDeadline} onChange={(e) => setExpectedDeadline(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRequestModalService(null)} className="clay-btn clay-btn-surface px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={submitting} className="clay-btn clay-btn-amber px-5 py-2 text-sm font-semibold disabled:opacity-50">
                {submitting ? 'Sending...' : 'Send Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Project Thread Modal */}
      {activeProject && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
          <div className="clay-island rounded-3xl w-full max-w-2xl p-6 space-y-4 relative max-h-[90vh] flex flex-col">
            <button type="button" onClick={() => setActiveProject(null)} aria-label="Close" className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500">
              <X className="h-4 w-4" />
            </button>
            <div className="pr-8">
              <h2 className="font-display text-lg font-bold text-slate-900">{activeProject.title}</h2>
              <p className="text-xs text-slate-500">{activeProject.status.replace(/_/g, ' ')}</p>
            </div>
            <div className="overflow-y-auto space-y-3 flex-1 pr-1">
              {activeProject.quotes.length > 0 && (
                <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-3.5 space-y-1">
                  <p className="text-xs font-semibold text-amber-900">Quotes</p>
                  {activeProject.quotes.map((q) => (
                    <div key={q.id} className="text-xs text-amber-900 flex justify-between gap-2">
                      <span>{q.scopeSummary}</span>
                      <span className="font-bold tabular-nums">{formatMoney(q.amountMinor, q.currency)}</span>
                    </div>
                  ))}
                </div>
              )}
              {activeProject.messages.map((m) => (
                <div key={m.id} className="rounded-2xl bg-white/85 border border-slate-200/70 p-3 space-y-0.5">
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">{m.senderLabel}</span>
                    <span>{new Date(m.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-sm text-slate-800 whitespace-pre-wrap">{m.body}</p>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendReply} className="flex items-center gap-2 pt-2 border-t border-slate-200/70">
              <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write a message..." className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm" />
              <button type="submit" disabled={sendingReply || !replyText.trim()} className="clay-btn clay-btn-cyan px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                <Send className="h-4 w-4" /> Send
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
