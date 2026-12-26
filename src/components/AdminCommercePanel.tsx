import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Plus,
  Send,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  adminAssignProjectMember,
  adminConvertInquiryToProject,
  adminCreateProduct,
  adminCreateService,
  adminDeleteProduct,
  adminDeleteService,
  adminFetchInquiries,
  adminFetchMediaObjects,
  adminFetchProducts,
  adminFetchProjects,
  adminFetchPurchases,
  adminFetchServices,
  adminSaveProjectNotes,
  adminSendProjectQuote,
  adminUpdateInquiryStatus,
  adminUpdateProduct,
  adminUpdateProjectStatus,
  adminUpdatePurchaseStatus,
  adminUpdateService,
  formatMoney,
  sendProjectMessage,
} from '../lib/marketplaceClient';
import { formatBytes } from '../shared/mediaConfig';
import { ListRowsSkeleton } from './SkeletonLoaders';
import type {
  ClientProjectItem,
  CreativeServiceItem,
  MarketplaceProductItem,
  MarketplacePurchaseItem,
  ProjectStatus,
  ServerMediaObjectItem,
  ServiceInquiryItem,
} from '../types/models';
import { SlidingTabs } from './SlidingTabs';
import { useToast } from './ToastProvider';

type SubTab = 'products' | 'services' | 'inquiries' | 'projects' | 'purchases';

const ALL_STATUSES: ProjectStatus[] = [
  'NEW',
  'REVIEWING',
  'QUOTATION_SENT',
  'APPROVED',
  'IN_PROGRESS',
  'REVIEW',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
];

const NEXT_STATUS_OPTIONS: Record<ProjectStatus, ProjectStatus[]> = {
  NEW: ['REVIEWING', 'QUOTATION_SENT', 'REJECTED', 'CANCELLED'],
  REVIEWING: ['QUOTATION_SENT', 'APPROVED', 'REJECTED', 'CANCELLED'],
  QUOTATION_SENT: ['APPROVED', 'REVIEWING', 'REJECTED', 'CANCELLED'],
  APPROVED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['REVIEW', 'CANCELLED'],
  REVIEW: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  REJECTED: ['REVIEWING'],
  CANCELLED: ['REVIEWING'],
};

interface AdminCommercePanelProps {
  initialTab?: SubTab;
}

export function AdminCommercePanel({ initialTab = 'products' }: AdminCommercePanelProps) {
  const { notify } = useToast();
  const [subTab, setSubTab] = useState<SubTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [products, setProducts] = useState<MarketplaceProductItem[]>([]);
  const [services, setServices] = useState<CreativeServiceItem[]>([]);
  const [inquiries, setInquiries] = useState<ServiceInquiryItem[]>([]);
  const [projects, setProjects] = useState<ClientProjectItem[]>([]);
  const [purchases, setPurchases] = useState<MarketplacePurchaseItem[]>([]);
  const [mediaObjects, setMediaObjects] = useState<ServerMediaObjectItem[]>([]);

  // Product form
  const [showProductForm, setShowProductForm] = useState(false);
  const [pTitle, setPTitle] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pCategory, setPCategory] = useState('cover');
  const [pKind, setPKind] = useState<MarketplaceProductItem['mediaKind']>('image');
  const [pAccess, setPAccess] = useState<MarketplaceProductItem['accessType']>('premium');
  const [pPrice, setPPrice] = useState('499');
  const [pCurrency, setPCurrency] = useState('INR');
  const [pFileId, setPFileId] = useState('');
  const [pTags, setPTags] = useState('');
  const [pPublished, setPPublished] = useState(true);

  // Service form
  const [showServiceForm, setShowServiceForm] = useState(false);
  const [sTitle, setSTitle] = useState('');
  const [sCategory, setSCategory] = useState('Motion & Video');
  const [sSummary, setSSummary] = useState('');
  const [sDesc, setSDesc] = useState('');
  const [sDeliverables, setSDeliverables] = useState('');
  const [sPrice, setSPrice] = useState('');
  const [sTurnaround, setSTurnaround] = useState('5–7 business days');

  // Inquiry filter
  const [inqStatusFilter, setInqStatusFilter] = useState('ALL');
  const [inqSearch, setInqSearch] = useState('');

  // Active project drawer
  const [activeProject, setActiveProject] = useState<ClientProjectItem | null>(null);
  const [projNotes, setProjNotes] = useState('');
  const [projMsg, setProjMsg] = useState('');
  const [projMsgInternal, setProjMsgInternal] = useState(false);
  const [quoteAmount, setQuoteAmount] = useState('');
  const [quoteScope, setQuoteScope] = useState('');
  const [assignUid, setAssignUid] = useState('');
  const [assignEmail, setAssignEmail] = useState('');
  const [assignRole, setAssignRole] = useState('designer');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [prods, svcs, inqs, projs, purs, mediaList] = await Promise.all([
        adminFetchProducts(),
        adminFetchServices(),
        adminFetchInquiries(inqStatusFilter, inqSearch),
        adminFetchProjects(),
        adminFetchPurchases(),
        adminFetchMediaObjects().catch(() => []),
      ]);
      setProducts(prods);
      setServices(svcs);
      setInquiries(inqs);
      setProjects(projs);
      setPurchases(purs);
      setMediaObjects(mediaList);
      setActiveProject((prev) => (prev ? projs.find((p) => p.id === prev.id) || null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load commerce data.');
    } finally {
      setLoading(false);
    }
  }, [inqStatusFilter, inqSearch]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault();
    try {
      const minor = pAccess === 'free' ? 0 : Math.round(Math.max(0, Number(pPrice || 0)) * 100);
      await adminCreateProduct({
        title: pTitle.trim(),
        description: pDesc.trim(),
        category: pCategory.trim(),
        mediaKind: pKind,
        accessType: pAccess,
        priceMinor: minor,
        currency: pCurrency.trim().toUpperCase() || 'INR',
        deliveryFileId: pFileId.trim() || undefined,
        tags: pTags.split(',').map((t) => t.trim()).filter(Boolean),
        isPublished: pPublished,
      });
      notify('Product created', 'success', pTitle);
      setShowProductForm(false);
      setPTitle('');
      setPDesc('');
      setPFileId('');
      setPTags('');
      await refresh();
    } catch (err) {
      notify('Could not create product', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleCreateService(e: FormEvent) {
    e.preventDefault();
    try {
      const priceVal = sPrice.trim() ? Math.round(Math.max(0, Number(sPrice)) * 100) : null;
      await adminCreateService({
        title: sTitle.trim(),
        category: sCategory.trim(),
        shortSummary: sSummary.trim(),
        description: sDesc.trim(),
        deliverables: sDeliverables.split('\n').map((d) => d.trim()).filter(Boolean),
        startingPriceMinor: priceVal,
        currency: 'INR',
        turnaroundLabel: sTurnaround.trim(),
        isActive: true,
        sortOrder: services.length,
      });
      notify('Service added', 'success', sTitle);
      setShowServiceForm(false);
      setSTitle('');
      setSSummary('');
      setSDesc('');
      setSDeliverables('');
      setSPrice('');
      await refresh();
    } catch (err) {
      notify('Could not create service', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleSaveProjectDetails(e: FormEvent) {
    e.preventDefault();
    if (!activeProject) return;
    try {
      await adminSaveProjectNotes(activeProject.id, projNotes);
      notify('Internal notes saved', 'success');
      await refresh();
    } catch (err) {
      notify('Failed to save notes', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleSendQuote(e: FormEvent) {
    e.preventDefault();
    if (!activeProject) return;
    try {
      await adminSendProjectQuote(activeProject.id, {
        amountMinor: Math.round(Math.max(0, Number(quoteAmount)) * 100),
        currency: 'INR',
        scopeSummary: quoteScope.trim(),
        advanceToQuotationSent: true,
      });
      setQuoteAmount('');
      setQuoteScope('');
      notify('Quotation sent', 'success');
      await refresh();
    } catch (err) {
      notify('Could not send quote', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    if (!activeProject) return;
    try {
      await adminAssignProjectMember(activeProject.id, {
        assigneeUid: assignUid.trim(),
        assigneeEmail: assignEmail.trim(),
        roleLabel: assignRole.trim() || 'specialist',
      });
      setAssignUid('');
      setAssignEmail('');
      notify('Team member assigned', 'success');
      await refresh();
    } catch (err) {
      notify('Could not assign member', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleSendProjMessage(e: FormEvent) {
    e.preventDefault();
    if (!activeProject || !projMsg.trim()) return;
    try {
      await sendProjectMessage(activeProject.id, projMsg.trim(), projMsgInternal);
      setProjMsg('');
      notify(projMsgInternal ? 'Internal note posted' : 'Message sent to client', 'success');
      await refresh();
    } catch (err) {
      notify('Could not post message', 'error', err instanceof Error ? err.message : undefined);
    }
  }

  return (
    <div className="space-y-5">
      <SlidingTabs<SubTab>
        layoutId="admin-commerce-tabs"
        value={subTab}
        onChange={setSubTab}
        className="overflow-x-auto max-w-full"
        options={[
          { id: 'products', label: `Products (${products.length})` },
          { id: 'services', label: `Services (${services.length})` },
          { id: 'inquiries', label: `Inquiries (${inquiries.length})` },
          { id: 'projects', label: `Projects (${projects.length})` },
          { id: 'purchases', label: `Purchases (${purchases.length})` },
        ]}
      />

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* PRODUCTS */}
      {subTab === 'products' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-600">
              Publish free or paid covers, videos, and packs. Attach any uploaded file directly below.
            </p>
            <button
              type="button"
              onClick={() => setShowProductForm((v) => !v)}
              className="clay-btn clay-btn-amber px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <Plus className="h-3.5 w-3.5" /> New Product
            </button>
          </div>

          {showProductForm && (
            <form onSubmit={handleCreateProduct} className="clay-card rounded-2xl p-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input required placeholder="Title *" value={pTitle} onChange={(e) => setPTitle(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
                <input required placeholder="Category (e.g. cover, video)" value={pCategory} onChange={(e) => setPCategory(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
                <select value={pKind} onChange={(e) => setPKind(e.target.value as MarketplaceProductItem['mediaKind'])} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                  <option value="animation">Animation</option>
                  <option value="audio">Audio</option>
                  <option value="document">Document</option>
                </select>
                <select value={pAccess} onChange={(e) => setPAccess(e.target.value as MarketplaceProductItem['accessType'])} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                  <option value="premium">Premium (Paid)</option>
                  <option value="free">Free</option>
                </select>
                {pAccess === 'premium' && (
                  <>
                    <input type="number" min="0" step="1" placeholder="Price" value={pPrice} onChange={(e) => setPPrice(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
                    <input maxLength={3} placeholder="Currency (INR)" value={pCurrency} onChange={(e) => setPCurrency(e.target.value.toUpperCase())} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
                  </>
                )}
                <select value={pFileId} onChange={(e) => setPFileId(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm">
                  <option value="">Attach uploaded file...</option>
                  {mediaObjects.map((m) => (
                    <option key={m.fileId} value={m.fileId}>
                      {m.fileName} ({formatBytes(m.sizeBytes)})
                    </option>
                  ))}
                </select>
                <input placeholder="Tags (comma separated)" value={pTags} onChange={(e) => setPTags(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              </div>
              <textarea rows={2} placeholder="Description..." value={pDesc} onChange={(e) => setPDesc(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={pPublished} onChange={(e) => setPPublished(e.target.checked)} />
                  Publish immediately
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowProductForm(false)} className="px-3 py-1.5 text-xs text-slate-600">Cancel</button>
                  <button type="submit" className="clay-btn clay-btn-cyan px-4 py-1.5 text-xs font-semibold">Create</button>
                </div>
              </div>
            </form>
          )}

          {loading ? (
            <ListRowsSkeleton count={3} />
          ) : products.length === 0 ? (
            <div className="clay-card rounded-2xl p-8 text-center text-sm text-slate-500">
              <ShoppingBag className="h-8 w-8 mx-auto mb-2 text-slate-300" />
              No marketplace products created yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {products.map((prod) => (
                <div key={prod.id} className="clay-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{prod.title}</span>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${prod.accessType === 'free' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                        {prod.accessType === 'free' ? 'FREE' : formatMoney(prod.priceMinor, prod.currency)}
                      </span>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full ${prod.isPublished ? 'bg-cyan-100 text-cyan-800' : 'bg-slate-200 text-slate-600'}`}>
                        {prod.isPublished ? 'Published' : 'Draft'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {prod.category} · {prod.mediaKind} · {prod.deliveryFileId ? 'File attached' : 'No file attached'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateProduct(prod.id, { isPublished: !prod.isPublished });
                        notify(prod.isPublished ? 'Moved to draft' : 'Published', 'success');
                        await refresh();
                      }}
                      className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold"
                    >
                      {prod.isPublished ? 'Unpublish' : 'Publish'}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete product"
                      onClick={async () => {
                        await adminDeleteProduct(prod.id);
                        notify('Product removed', 'success');
                        await refresh();
                      }}
                      className="p-2 rounded-xl text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SERVICES */}
      {subTab === 'services' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-600">
              Manage the creative service offerings shown on the Work With Us page.
            </p>
            <button
              type="button"
              onClick={() => setShowServiceForm((v) => !v)}
              className="clay-btn clay-btn-amber px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <Plus className="h-3.5 w-3.5" /> New Service
            </button>
          </div>

          {showServiceForm && (
            <form onSubmit={handleCreateService} className="clay-card rounded-2xl p-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input required placeholder="Service Title *" value={sTitle} onChange={(e) => setSTitle(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
                <input required placeholder="Category *" value={sCategory} onChange={(e) => setSCategory(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
                <input type="number" min="0" placeholder="Starting Price INR (blank = Custom Quote)" value={sPrice} onChange={(e) => setSPrice(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
                <input placeholder="Turnaround (e.g. 5–7 business days)" value={sTurnaround} onChange={(e) => setSTurnaround(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              </div>
              <input placeholder="Short summary" value={sSummary} onChange={(e) => setSSummary(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <textarea rows={2} placeholder="Full description" value={sDesc} onChange={(e) => setSDesc(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <textarea rows={3} placeholder="Deliverables (one per line)" value={sDeliverables} onChange={(e) => setSDeliverables(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowServiceForm(false)} className="px-3 py-1.5 text-xs text-slate-600">Cancel</button>
                <button type="submit" className="clay-btn clay-btn-cyan px-4 py-1.5 text-xs font-semibold">Add Service</button>
              </div>
            </form>
          )}

          {loading ? (
            <ListRowsSkeleton count={3} />
          ) : services.length === 0 ? (
            <div className="clay-card rounded-2xl p-8 text-center text-sm text-slate-500">
              <Briefcase className="h-8 w-8 mx-auto mb-2 text-slate-300" />
              No creative services configured yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {services.map((svc) => (
                <div key={svc.id} className="clay-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900">{svc.title}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-50 text-[#0891B2]">{svc.category}</span>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full ${svc.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                        {svc.isActive ? 'Active' : 'Hidden'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {svc.startingPriceMinor !== null ? formatMoney(svc.startingPriceMinor, svc.currency) : 'Custom Quote'} · {svc.turnaroundLabel || 'Flexible timeline'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateService(svc.id, { isActive: !svc.isActive });
                        await refresh();
                      }}
                      className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold"
                    >
                      {svc.isActive ? 'Hide' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete service"
                      onClick={async () => {
                        await adminDeleteService(svc.id);
                        notify('Service removed', 'success');
                        await refresh();
                      }}
                      className="p-2 rounded-xl text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* INQUIRIES */}
      {subTab === 'inquiries' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              value={inqSearch}
              onChange={(e) => setInqSearch(e.target.value)}
              placeholder="Search client, title, service..."
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm flex-1 min-w-[180px]"
            />
            <select
              value={inqStatusFilter}
              onChange={(e) => setInqStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm"
            >
              <option value="ALL">All Statuses</option>
              {ALL_STATUSES.map((st) => (
                <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </div>

          {inquiries.length === 0 ? (
            <div className="clay-card rounded-2xl p-8 text-center text-sm text-slate-500">
              No client inquiries match this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {inquiries.map((inq) => (
                <div key={inq.id} className="clay-card rounded-2xl p-4 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-sm text-slate-900">{inq.projectTitle}</h4>
                      <p className="text-xs text-slate-500">
                        {inq.clientName} ({inq.clientEmail}) · {inq.serviceTitle}
                        {inq.budgetRange ? ` · ${inq.budgetRange}` : ''}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {inq.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 whitespace-pre-wrap">{inq.description}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!inq.convertedProjectId ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await adminConvertInquiryToProject(inq.id);
                          notify('Converted to project', 'success');
                          setSubTab('projects');
                          await refresh();
                        }}
                        className="clay-btn clay-btn-cyan px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Convert to Project
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-emerald-700">Converted to Project</span>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateInquiryStatus(inq.id, 'REJECTED');
                        notify('Inquiry rejected', 'info');
                        await refresh();
                      }}
                      className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold text-rose-600"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PROJECTS */}
      {subTab === 'projects' && (
        projects.length === 0 ? (
          <div className="clay-card rounded-2xl p-8 text-center text-sm text-slate-500">
            No active client projects yet. Convert an inquiry to get started.
          </div>
        ) : (
          <div className="space-y-3">
            {projects.map((proj) => (
              <div key={proj.id} className="clay-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-slate-900">{proj.title}</span>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                      {proj.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {proj.clientName} ({proj.clientEmail}) · {proj.assignments.length} assigned · {proj.quotes.length} quotes
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveProject(proj);
                    setProjNotes(proj.internalNotes || '');
                  }}
                  className="clay-btn clay-btn-amber px-3.5 py-1.5 text-xs font-semibold"
                >
                  Manage
                </button>
              </div>
            ))}
          </div>
        )
      )}

      {/* PURCHASES */}
      {subTab === 'purchases' && (
        purchases.length === 0 ? (
          <div className="clay-card rounded-2xl p-8 text-center text-sm text-slate-500">
            No marketplace orders recorded yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {purchases.map((pur) => (
              <div key={pur.id} className="clay-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-slate-900">{pur.productTitle}</span>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${pur.isTestEntitlement ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
                      {pur.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {pur.userEmail} · {pur.provider} · {formatMoney(pur.amountMinor, pur.currency)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await adminUpdatePurchaseStatus(pur.id, 'revoked', 'Revoked by administrator');
                      notify('Entitlement revoked', 'info');
                      await refresh();
                    }}
                    className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold text-rose-600"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* Project Management Modal */}
      {activeProject && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm">
          <div className="clay-island rounded-3xl w-full max-w-2xl p-6 space-y-5 relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setActiveProject(null)}
              aria-label="Close project"
              className="absolute top-4 right-4 p-2 rounded-xl hover:bg-slate-200/60 text-slate-500"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="pr-8">
              <h3 className="font-display text-lg font-bold text-slate-900">{activeProject.title}</h3>
              <p className="text-xs text-slate-500">
                Client: {activeProject.clientName} ({activeProject.clientEmail}) · Status: {activeProject.status.replace(/_/g, ' ')}
              </p>
            </div>

            {/* Workflow Status Transitions */}
            <div className="flex flex-wrap items-center gap-2">
              {NEXT_STATUS_OPTIONS[activeProject.status].map((next) => (
                <button
                  key={next}
                  type="button"
                  onClick={async () => {
                    await adminUpdateProjectStatus(activeProject.id, next);
                    notify(`Status updated to ${next.replace(/_/g, ' ')}`, 'success');
                    await refresh();
                  }}
                  className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold"
                >
                  Move → {next.replace(/_/g, ' ')}
                </button>
              ))}
            </div>

            {/* Admin-Only Internal Notes */}
            <form onSubmit={handleSaveProjectDetails} className="space-y-2 rounded-2xl bg-amber-50/70 border border-amber-200/80 p-3.5">
              <p className="text-xs font-semibold text-amber-900">Internal Team Notes (Hidden from Client)</p>
              <textarea
                rows={2}
                value={projNotes}
                onChange={(e) => setProjNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs"
              />
              <button type="submit" className="clay-btn clay-btn-amber px-3 py-1.5 text-xs font-semibold">
                Save Notes
              </button>
            </form>

            {/* Send Quotation */}
            <form onSubmit={handleSendQuote} className="space-y-2 rounded-2xl bg-white/80 border border-slate-200 p-3.5">
              <p className="text-xs font-semibold text-slate-800">Send Quotation</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input required type="number" min="0" placeholder="Amount (INR)" value={quoteAmount} onChange={(e) => setQuoteAmount(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs" />
                <input required placeholder="Scope summary" value={quoteScope} onChange={(e) => setQuoteScope(e.target.value)} className="sm:col-span-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs" />
              </div>
              <button type="submit" className="clay-btn clay-btn-cyan px-3 py-1.5 text-xs font-semibold">
                Send Quote
              </button>
            </form>

            {/* Assign Team Member */}
            <form onSubmit={handleAssign} className="space-y-2 rounded-2xl bg-white/80 border border-slate-200 p-3.5">
              <p className="text-xs font-semibold text-slate-800">Assign Team Member</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input required placeholder="User UID" value={assignUid} onChange={(e) => setAssignUid(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs" />
                <input required type="email" placeholder="Email" value={assignEmail} onChange={(e) => setAssignEmail(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs" />
                <input placeholder="Role (e.g. editor)" value={assignRole} onChange={(e) => setAssignRole(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs" />
              </div>
              <button type="submit" className="clay-btn clay-btn-surface px-3 py-1.5 text-xs font-semibold">
                Assign
              </button>
            </form>

            {/* Project Messages */}
            <form onSubmit={handleSendProjMessage} className="space-y-2">
              <p className="text-xs font-semibold text-slate-800">Post Update or Internal Message</p>
              <div className="flex items-center gap-2">
                <input
                  value={projMsg}
                  onChange={(e) => setProjMsg(e.target.value)}
                  placeholder="Write update..."
                  className="flex-1 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs"
                />
                <button type="submit" className="clay-btn clay-btn-cyan px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1">
                  <Send className="h-3.5 w-3.5" /> Post
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] text-slate-600">
                <input type="checkbox" checked={projMsgInternal} onChange={(e) => setProjMsgInternal(e.target.checked)} />
                Internal only (hide from client)
              </label>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
