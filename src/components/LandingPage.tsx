import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  FolderKanban,
  Lock,
  Moon,
  Share2,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

const HERO_IMG = '/src/assets/images/hero_media_workspace_1798106984228.jpg';
const SHOWCASE_ITEMS = [
  {
    src: '/src/assets/images/showcase_photography_1798106983301.jpg',
    title: 'Coastal Cliffs Series',
    meta: 'Image · JPEG · Full-resolution zoom',
    alt: 'Dramatic coastal basalt sea cliffs at golden hour',
  },
  {
    src: '/src/assets/images/showcase_cinema_1798106986240.jpg',
    title: 'Studio Production Dailies',
    meta: 'Video · MP4 · Range-request seeking',
    alt: 'Cinema camera on tripod inside architectural studio',
  },
  {
    src: '/src/assets/images/showcase_audio_1798106984560.jpg',
    title: 'Mastering Session Stems',
    meta: 'Audio · WAV & MP3 · Direct playback',
    alt: 'Studio condenser microphone and analog mixing desk',
  },
  {
    src: '/src/assets/images/showcase_architecture_1798106986292.jpg',
    title: 'Atrium Design Brief',
    meta: 'Document · PDF · Embedded review',
    alt: 'Minimalist concrete and glass museum atrium',
  },
];

const FAQS = [
  {
    q: 'Which file formats can I upload to Visual Vibes?',
    a: 'Visual Vibes enforces an explicit allowlist covering images (JPG, JPEG, PNG, WEBP, GIF), videos (MP4, WEBM, MOV), audio (MP3, WAV, AAC, OGG), and documents (PDF). Files are verified by both MIME type and binary file signature before becoming available.',
  },
  {
    q: 'Are my uploaded files publicly accessible by default?',
    a: 'No. Every file is stored privately with a randomized storage identifier. Media previews and downloads require either an authenticated owner/recipient check or a valid, unrevoked share link token, served through short-lived signed access URLs.',
  },
  {
    q: 'Can I protect shared links with passwords and expiration dates?',
    a: 'Yes. Public share links support optional passwords hashed on the server, custom expiration timestamps, download permission toggles, and instant revocation. Private shares restrict access exclusively to specified verified accounts.',
  },
  {
    q: 'How are large media uploads handled?',
    a: 'Uploads are sent in resumable chunks directly to the verification pipeline with real-time progress tracking, automatic chunk retry on transient failures, cancellation controls, SHA-256 duplicate detection, and server-side security scanning.',
  },
  {
    q: 'What happens when I delete a file?',
    a: 'Deleting a file moves it to Trash where it can be restored anytime. Permanently deleting it removes both the binary object from private storage and its metadata record, revokes any associated share links, and releases your storage quota.',
  },
];

interface LandingPageProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGetStarted: () => void;
  onSignIn: () => void;
}

export function LandingPage({
  theme,
  onToggleTheme,
  onGetStarted,
  onSignIn,
}: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0B0E17] text-[#14171F] dark:text-[#EDF0F5] transition-colors">
      {/* 1. Navigation Bar — Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#E4E7EC]/90 dark:border-[#232D45]/80 bg-[#F6F7F9]/90 dark:bg-[#0B0E17]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="shrink-0">
            <BrandLogo size="sm" />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#how-it-works"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#features"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#showcase"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Showcase
            </a>
            <a
              href="#security"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
            <a
              href="#faq"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onGetStarted}
              className="px-4 py-2 text-sm font-medium text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Get Started
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* 2. Hero Section */}
        <section className="max-w-7xl mx-auto px-6 lg:px-8 pt-14 pb-20 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="lg:col-span-6 flex flex-col justify-center"
            >
              <p className="text-sm font-medium text-[#0891B2] dark:text-[#22D3EE] mb-4">
                Secure multimedia workspace
              </p>
              <h1
                className="font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.08] mb-5"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)' }}
              >
                Organize, preview, and share your media with total control.
              </h1>
              <p className="text-base lg:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
                VISUAL VIBES brings structured folder organization, fast in-browser playback for images, video, audio, and PDFs, and permission-verified sharing into one private ecosystem.
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Get Started</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-6 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-[#232D45] hover:bg-slate-100 dark:hover:bg-[#171E30] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              </div>
              <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
                Images · Video · Audio · PDF Documents
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.08 }}
              className="lg:col-span-6"
            >
              <div className="relative h-full min-h-[300px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 dark:border-[#232D45] bg-[#111624]">
                {!failedImages[HERO_IMG] ? (
                  <img
                    src={HERO_IMG}
                    alt="Creative studio desk displaying color-graded landscape media on a calibrated monitor"
                    referrerPolicy="no-referrer"
                    decoding="async"
                    fetchPriority="high"
                    onError={() => setFailedImages((p) => ({ ...p, [HERO_IMG]: true }))}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-[#0F172A] to-[#0E7490]/40 p-8 text-slate-300 text-sm">
                    VISUAL VIBES Media Studio
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0E17]/75 via-transparent to-transparent pointer-events-none" />
                <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-4 text-white">
                  <div>
                    <p className="text-sm font-semibold">Private-by-default library</p>
                    <p className="text-xs text-slate-200 mt-0.5">
                      Signed access links · Signature-checked uploads · Granular permissions
                    </p>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* 3. Product Introduction */}
        <section className="border-t border-slate-200 dark:border-[#232D45] py-16 lg:py-20 bg-white dark:bg-[#111624]">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                Built for teams and creators who take media delivery seriously.
              </h2>
            </div>
            <div className="lg:col-span-7 text-base text-slate-600 dark:text-slate-300 leading-relaxed space-y-4">
              <p>
                Generic cloud folders scatter high-resolution assets behind clunky previews, while open link hosts sacrifice privacy. VISUAL VIBES combines disciplined file organization with dedicated viewers for photography, cinema files, mastered audio, and PDF review decks.
              </p>
              <p>
                Every upload is validated on arrival, assigned an unpredictable private storage key, and delivered strictly through short-lived signed access tokens after server-side permission checks.
              </p>
            </div>
          </div>
        </section>

        {/* 4. How Visual Vibes Works */}
        <section id="how-it-works" className="border-t border-slate-200 dark:border-[#232D45] py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-14">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-3">
                How Visual Vibes works
              </h2>
              <p className="text-base text-slate-600 dark:text-slate-400">
                Three clear steps from raw upload to verified delivery.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
              {[
                {
                  num: '01.',
                  icon: Upload,
                  title: 'Upload and verify',
                  desc: 'Drop multiple files into the chunked upload manager. Extensions, MIME types, file signatures, and content hashes are inspected before any file becomes ready.',
                },
                {
                  num: '02.',
                  icon: FolderKanban,
                  title: 'Organize cleanly',
                  desc: 'Group assets into folders and collections, tag deliverables, filter by media type or date, star favourites, and restore items anytime from Trash.',
                },
                {
                  num: '03.',
                  icon: Share2,
                  title: 'Share with rules',
                  desc: 'Send private access to specific verified accounts or create public share links with optional passwords, expiration dates, download limits, and instant revocation.',
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="pt-6 border-t border-slate-200 dark:border-[#232D45]"
                >
                  <div className="flex items-center justify-between mb-5">
                    <span className="font-mono text-sm font-medium text-[#0891B2] dark:text-[#22D3EE] tabular-nums">
                      {step.num}
                    </span>
                    <step.icon className="h-5 w-5 text-slate-500 dark:text-slate-400" />
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                    {step.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Core Features — Asymmetric Bento Grid */}
        <section id="features" className="border-t border-slate-200 dark:border-[#232D45] py-20 lg:py-24 bg-white dark:bg-[#111624]">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-14">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-3">
                Core platform capabilities
              </h2>
              <p className="text-base text-slate-600 dark:text-slate-400">
                Practical workflows designed around real multimedia storage, organization, and governance.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="md:col-span-2 rounded-2xl border border-slate-200 dark:border-[#232D45] bg-[#F8FAFC] dark:bg-[#0B0E17] p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Chunked resumable upload manager
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                  Drag-and-drop multi-file uploads with live byte progress, per-file cancellation, automatic retry, SHA-256 duplicate warnings, and persistent upload job history.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-[#232D45] bg-[#F8FAFC] dark:bg-[#0B0E17] p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Dedicated media viewer
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Zoomable full-screen image inspection, seekable video and audio playback, and embedded PDF viewing.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-[#232D45] bg-[#F8FAFC] dark:bg-[#0B0E17] p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Public &amp; private sharing
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Unpredictable tokens, password protection, link expiry, download permissions, and user-specific grants.
                </p>
              </div>
              <div className="md:col-span-2 rounded-2xl border border-slate-200 dark:border-[#232D45] bg-[#F8FAFC] dark:bg-[#0B0E17] p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Administrative oversight &amp; audit trail
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                  Role-isolated admin console to review platform storage consumption, manage user accounts and quotas, inspect immutable audit logs, resolve content reports, and monitor blocked uploads.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Multimedia-Sharing Showcase */}
        <section id="showcase" className="border-t border-slate-200 dark:border-[#232D45] py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
              <div>
                <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-2">
                  Designed for every visual and audio format
                </h2>
                <p className="text-base text-slate-600 dark:text-slate-400">
                  Consistent browsing and crisp previews across photography, cinema, audio stems, and briefs.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {SHOWCASE_ITEMS.map((item) => (
                <article key={item.title} className="group">
                  <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-[#232D45] bg-[#111624] mb-3">
                    {!failedImages[item.src] ? (
                      <img
                        src={item.src}
                        alt={item.alt}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        onError={() => setFailedImages((p) => ({ ...p, [item.src]: true }))}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center bg-[#171E30] text-slate-400 text-xs">
                        {item.title}
                      </div>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{item.meta}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Security & Privacy Section */}
        <section id="security" className="border-t border-slate-200 dark:border-[#232D45] py-20 lg:py-24 bg-white dark:bg-[#111624]">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12">
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-[#0891B2] dark:text-[#22D3EE] mb-4">
                <ShieldCheck className="h-4 w-4" />
                <span>Security architecture</span>
              </div>
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-4">
                Server-verified access at every step.
              </h2>
              <p className="text-sm lg:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                Authorization never relies on hiding URLs or trusting browser state. Every upload, stream, download, share update, and administrative action is validated server-side.
              </p>
            </div>
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6">
              {[
                {
                  title: 'File signature inspection',
                  desc: 'Binary magic-byte checks reject renamed executables, scripts, and disguised HTML/SVG payloads before storage.',
                },
                {
                  title: 'Private object storage',
                  desc: 'Files reside outside the public web root under randomized keys and stream solely via short-lived HMAC-signed URLs.',
                },
                {
                  title: 'Password-protected links',
                  desc: 'Share passwords are salted and hashed with scrypt and verified in constant time alongside rate limiting.',
                },
                {
                  title: 'PII & role isolation',
                  desc: 'Database rules strictly isolate user emails, quotas, and admin controls behind verified identity checks.',
                },
              ].map((sec) => (
                <div
                  key={sec.title}
                  className="border-t border-slate-200 dark:border-[#232D45] pt-4"
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <Lock className="h-3.5 w-3.5 text-[#D96B0F] dark:text-[#F59E0B]" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {sec.title}
                    </h3>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {sec.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Storage & Format Allowlist Section */}
        <section className="border-t border-slate-200 dark:border-[#232D45] py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-3">
                Explicit format allowlist
              </h2>
              <p className="text-base text-slate-600 dark:text-slate-400">
                Only approved multimedia and document formats are accepted, keeping libraries clean and predictable.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { icon: FileImage, title: 'Images', formats: 'JPG · JPEG · PNG · WEBP · GIF' },
                { icon: FileVideo, title: 'Videos', formats: 'MP4 · WEBM · MOV' },
                { icon: FileAudio, title: 'Audio', formats: 'MP3 · WAV · AAC · OGG' },
                { icon: FileText, title: 'Documents', formats: 'PDF' },
              ].map((cat) => (
                <div
                  key={cat.title}
                  className="rounded-xl border border-slate-200 dark:border-[#232D45] bg-white dark:bg-[#111624] p-6"
                >
                  <cat.icon className="h-5 w-5 text-[#0891B2] dark:text-[#22D3EE] mb-4" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {cat.title}
                  </h3>
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                    {cat.formats}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 9. FAQ Section */}
        <section id="faq" className="border-t border-slate-200 dark:border-[#232D45] py-20 lg:py-24 bg-white dark:bg-[#111624]">
          <div className="max-w-3xl mx-auto px-6 lg:px-8">
            <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-10 text-center">
              Frequently asked questions
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-[#232D45] border-y border-slate-200 dark:border-[#232D45]">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full py-5 flex items-center justify-between gap-4 text-left"
                    >
                      <span className="text-sm sm:text-base font-medium text-slate-900 dark:text-slate-100">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-slate-500 shrink-0 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="pb-5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-14 text-center">
              <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Ready to organize your multimedia library?
              </h3>
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors whitespace-nowrap"
              >
                <span>Open VISUAL VIBES</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* 10. Footer */}
      <footer className="border-t border-slate-200 dark:border-[#232D45] py-10">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-6">
            <BrandLogo size="sm" />
            <span className="text-xs text-slate-500 dark:text-slate-400">
              © {new Date().getFullYear()} VISUAL VIBES
            </span>
          </div>
          <div className="flex items-center gap-6 text-xs text-slate-600 dark:text-slate-400">
            <a href="#features" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Features
            </a>
            <a href="#security" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Security
            </a>
            <a href="#faq" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              FAQ
            </a>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
