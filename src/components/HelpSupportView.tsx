import { useState, type FormEvent } from 'react';
import { HelpCircle, ShieldCheck } from 'lucide-react';
import { createReport } from '../lib/firestoreService';
import { ALLOWED_FORMATS } from '../shared/mediaConfig';
import type { UserProfile } from '../types/models';
import { useToast } from './ToastProvider';

interface HelpSupportViewProps {
  profile: UserProfile;
}

export function HelpSupportView({ profile }: HelpSupportViewProps) {
  const { notify } = useToast();
  const [reason, setReason] = useState('Technical support');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!details.trim()) return;
    setSubmitting(true);
    try {
      await createReport({
        reporterId: profile.uid,
        reporterEmail: profile.email,
        targetType: 'user',
        targetId: profile.uid,
        targetName: profile.displayName,
        reason,
        details: details.trim(),
      });
      setDetails('');
      notify('Support request sent', 'success', 'An administrator will review your message.');
    } catch {
      notify('Could not send request', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Help and Support
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Format rules, security guidance, and direct administrator support.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6">
          <div className="flex items-center gap-2 mb-3">
            <HelpCircle className="h-4 w-4 text-[#0891B2] dark:text-[#22D3EE]" />
            <h2 className="text-sm font-semibold">Allowed upload formats</h2>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-mono text-slate-600 dark:text-slate-300">
            {ALLOWED_FORMATS.map((fmt) => fmt.label).join(' · ')}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-3 leading-relaxed">
            Every uploaded file is validated against its extension, MIME type, and actual binary header signature before appearing in your library.
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6">
          <div className="flex items-center gap-2 mb-3">
            <ShieldCheck className="h-4 w-4 text-[#D96B0F] dark:text-[#F59E0B]" />
            <h2 className="text-sm font-semibold">Private sharing safeguards</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Private files are never placed in public folders. Access URLs are cryptographically signed and expire automatically after 10 minutes. Revoking a share link or private recipient immediately blocks further downloads.
          </p>
        </section>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6 space-y-4"
      >
        <h2 className="text-sm font-semibold">Contact platform administrators</h2>
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Topic
          </label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3 py-2 text-xs"
          >
            <option>Technical support</option>
            <option>Quota increase request</option>
            <option>Report suspicious activity</option>
            <option>Privacy question</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Message
          </label>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            required
            rows={4}
            maxLength={700}
            placeholder="Describe how we can help..."
            className="w-full rounded-lg border border-slate-300 dark:border-[#232D45] bg-white dark:bg-[#0B0E17] px-3.5 py-2.5 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-[#0891B2]"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors disabled:opacity-60"
        >
          {submitting ? 'Sending...' : 'Submit Request'}
        </button>
      </form>
    </div>
  );
}
