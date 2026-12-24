import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useScroll, useTransform } from 'framer-motion';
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
import { BrandLogo, OFFICIAL_LOGO_PATH } from './BrandLogo';

const FLIP_WORDS = [
  { text: 'Organize', colorClass: 'text-[#0891B2] dark:text-[#22D3EE]' },
  { text: 'Preview', colorClass: 'text-[#D96B0F] dark:text-[#F59E0B]' },
  { text: 'Share', colorClass: 'text-emerald-600 dark:text-emerald-400' },
] as const;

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
    a: 'You can upload images (JPG, JPEG, PNG, WEBP, GIF — up to 500 MB), videos (MP4, WEBM, MOV — up to 5 GB), audio (MP3, WAV, AAC, OGG — up to 100 MB), and PDF documents (up to 100 MB).',
  },
  {
    q: 'Are my uploaded files private by default?',
    a: 'Yes. Everything you upload stays private until you choose to share it via a link, direct message, or community post.',
  },
  {
    q: 'Can I protect shared links with passwords and expiration dates?',
    a: 'Yes. Shared links support optional passwords, expiration dates, view-only protection, and instant revocation whenever you want to turn off access.',
  },
  {
    q: 'How are large media uploads handled?',
    a: 'Large photos and videos upload smoothly with live progress, pause and resume controls, and automatic retries if your connection drops.',
  },
  {
    q: 'What happens when I delete a file?',
    a: 'Deleting a file moves it to Trash where you can restore it anytime. Permanently deleting it removes the file, disables its shared links, and frees up your storage space.',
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
  const [showFloatingBrand, setShowFloatingBrand] = useState(false);
  const [flipIndex, setFlipIndex] = useState(0);

  const { scrollY } = useScroll();
  const heroBrandY = useTransform(scrollY, [0, 320], [0, -140]);
  const heroBrandScale = useTransform(scrollY, [0, 320], [1, 0.72]);
  const heroBrandOpacity = useTransform(scrollY, [0, 220, 320], [1, 0.65, 0]);

  useEffect(() => {
    const onScroll = () => {
      setShowFloatingBrand(window.scrollY > 180);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setFlipIndex((prev) => (prev + 1) % FLIP_WORDS.length);
    }, 2200);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="min-h-screen text-slate-900 dark:text-[#EDF0F5] transition-colors">
      {/* Floating Corner Controls (No full-width top bar) */}
      <a
        href="#top"
        aria-label="VISUAL VIBES home"
        className={`fixed top-4 left-4 sm:top-6 sm:left-6 z-40 vv-glass-strong rounded-full pl-2 pr-4 py-1.5 shadow-lg transition-all duration-300 ${
          showFloatingBrand
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <BrandLogo size="sm" />
      </a>

      <button
        type="button"
        onClick={onGetStarted}
        className="fixed top-4 right-4 sm:top-6 sm:right-6 z-40 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-full shadow-lg shadow-[#D96B0F]/25 transition-all whitespace-nowrap"
      >
        <span>Get Started</span>
        <ArrowRight className="h-4 w-4" />
      </button>

      <main id="top">
        {/* 1. Main Hero Screen — Centered Brand Showcase that Moves Up on Scroll */}
        <section className="max-w-5xl mx-auto px-6 lg:px-8 min-h-[86vh] flex flex-col items-center justify-center text-center pt-20 pb-20">
          <motion.div
            style={{ y: heroBrandY, scale: heroBrandScale, opacity: heroBrandOpacity }}
            className="flex flex-col items-center mb-8 will-change-transform"
          >
            <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-3xl overflow-hidden bg-[#0F121E] border border-slate-300/60 dark:border-white/15 shadow-2xl shadow-slate-900/15 dark:shadow-black/50 mb-5">
              <img
                src={OFFICIAL_LOGO_PATH}
                alt="VISUAL VIBES logo"
                referrerPolicy="no-referrer"
                decoding="async"
                fetchPriority="high"
                className="h-full w-full object-cover scale-[2.35]"
              />
            </div>
            <span className="font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 text-3xl sm:text-4xl lg:text-5xl">
              VISUAL VIBES
            </span>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="flex flex-col items-center"
          >
            <p className="text-sm font-medium text-[#0891B2] dark:text-[#22D3EE] mb-4">
              Secure multimedia workspace
            </p>
            <h1
              className="font-display font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.12] max-w-3xl mb-5"
              style={{ fontSize: 'clamp(2.1rem, 4.2vw, 3.6rem)' }}
            >
              <span
                className="relative inline-grid align-baseline text-center [perspective:700px] mr-[0.22em]"
              >
                {/* Invisible width anchor keeps surrounding headline perfectly steady */}
                <span aria-hidden="true" className="col-start-1 row-start-1 invisible italic pr-[0.1em] select-none">
                  Organize
                </span>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={FLIP_WORDS[flipIndex].text}
                    initial={{ rotateX: -75, opacity: 0, y: '0.22em' }}
                    animate={{ rotateX: 0, opacity: 1, y: 0 }}
                    exit={{ rotateX: 75, opacity: 0, y: '-0.22em' }}
                    transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                    className={`col-start-1 row-start-1 italic font-bold pr-[0.1em] origin-center will-change-transform ${FLIP_WORDS[flipIndex].colorClass}`}
                  >
                    {FLIP_WORDS[flipIndex].text}
                  </motion.span>
                </AnimatePresence>
              </span>
              your media with total control.
            </h1>
            <p className="text-base lg:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl mb-9">
              Structured folders, smooth in-browser playback for images, video, audio, and PDFs, direct messaging, and permission-verified sharing in one private place.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-full shadow-md shadow-[#D96B0F]/20 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Get Started</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="vv-glass px-7 py-3.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-white/75 dark:hover:bg-white/10 rounded-full transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            </div>
            <p className="mt-7 text-xs font-medium text-slate-500 dark:text-slate-400">
              Images · Video · Audio · PDF Documents
            </p>
          </motion.div>
        </section>

        {/* 3. Product Introduction */}
        <section className="border-t border-slate-200/60 dark:border-white/10 py-16 lg:py-20 bg-white/45 dark:bg-[#111624]/45 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                Built for teams and creators who take media delivery seriously.
              </h2>
            </div>
            <div className="lg:col-span-7 text-base text-slate-600 dark:text-slate-300 leading-relaxed space-y-4">
              <p>
                Generic cloud folders scatter high-resolution assets behind clunky previews, while open link hosts sacrifice privacy. VISUAL VIBES combines effortless organization with crisp viewing for photography, video, audio, and PDF decks.
              </p>
              <p>
                Share work confidently with password-protected links, connect with creators in real-time direct messages, and keep downloads locked whenever you need view-only delivery.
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
                  title: 'Upload seamlessly',
                  desc: 'Drop multiple photos, videos, audio tracks, or PDFs at once. Large files upload smoothly in parts with pause, resume, and automatic checks for safety.',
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
                    <span className="text-sm font-semibold text-[#0891B2] dark:text-[#22D3EE] tabular-nums">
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

        {/* 5. Core Features — Frosted Glass Highlight Bento */}
        <section id="features" className="border-t border-slate-200/60 dark:border-white/10 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-14">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-3">
                Everything you need to share media beautifully
              </h2>
              <p className="text-base text-slate-600 dark:text-slate-400">
                Smooth workflows across desktop and mobile, built around speed and privacy.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="md:col-span-2 vv-glass-hero rounded-2xl p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Smooth large-file uploads
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Upload photos up to 500 MB and videos up to 5 GB with live progress, pause and resume controls, and automatic recovery if your network disconnects.
                </p>
              </div>
              <div className="vv-glass rounded-2xl p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Distraction-free viewer
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Smooth zoom for photography, crisp video and audio playback, and clean PDF review on any screen.
                </p>
              </div>
              <div className="vv-glass rounded-2xl p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Flexible sharing &amp; DMs
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Password-protected links, expiry dates, private shares, and real-time direct messages with creators.
                </p>
              </div>
              <div className="md:col-span-2 vv-glass rounded-2xl p-7">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  Built for mobile &amp; desktop
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Switch seamlessly between your phone and desktop with instant messaging, fast search, organized folders, and your personal Visual Feed.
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
        <section id="security" className="border-t border-slate-200/60 dark:border-white/10 py-20 lg:py-24 bg-white/45 dark:bg-[#111624]/45 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12">
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-[#0891B2] dark:text-[#22D3EE] mb-4">
                <ShieldCheck className="h-4 w-4" />
                <span>Privacy first</span>
              </div>
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-4">
                Protected at every step.
              </h2>
              <p className="text-sm lg:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                You decide who sees your work, whether downloads are allowed, and when shared links expire.
              </p>
            </div>
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
              {[
                {
                  title: 'Private by default',
                  desc: 'Nothing is public until you choose to share it with a link, message, or feed post.',
                },
                {
                  title: 'View-only protection',
                  desc: 'Keep downloads turned off on shared media and showcase posts with clean watermarked playback.',
                },
                {
                  title: 'Password-protected links',
                  desc: 'Add optional passwords and expiry dates, or revoke access with a single tap.',
                },
                {
                  title: 'Private creator messaging',
                  desc: 'Connect and chat inside Visual Vibes without ever exposing your personal email address.',
                },
              ].map((sec) => (
                <div
                  key={sec.title}
                  className="vv-glass rounded-2xl p-5"
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <Lock className="h-3.5 w-3.5 text-[#D96B0F] dark:text-[#F59E0B]" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {sec.title}
                    </h3>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {sec.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Supported Formats Section */}
        <section className="border-t border-slate-200/60 dark:border-white/10 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mb-3">
                Supported formats &amp; limits
              </h2>
              <p className="text-base text-slate-600 dark:text-slate-400">
                Built for high-resolution photography, long-form video, studio audio, and review documents.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { icon: FileImage, title: 'Images', formats: 'JPG, PNG, WEBP, GIF · Up to 500 MB' },
                { icon: FileVideo, title: 'Videos', formats: 'MP4, WEBM, MOV · Up to 5 GB' },
                { icon: FileAudio, title: 'Audio', formats: 'MP3, WAV, AAC, OGG · Up to 100 MB' },
                { icon: FileText, title: 'Documents', formats: 'PDF · Up to 100 MB' },
              ].map((cat) => (
                <div
                  key={cat.title}
                  className="vv-glass rounded-2xl p-6"
                >
                  <cat.icon className="h-5 w-5 text-[#0891B2] dark:text-[#22D3EE] mb-4" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {cat.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">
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

            <div className="mt-14 vv-glass-hero rounded-2xl p-8 text-center">
              <h3 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Ready to organize your multimedia library?
              </h3>
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-xl shadow-sm transition-colors whitespace-nowrap"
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
