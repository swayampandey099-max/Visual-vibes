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
  Share2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { BrandLogo, OFFICIAL_LOGO_PATH } from './BrandLogo';

const FLIP_WORDS = [
  { text: 'Organize', colorClass: 'text-[#0891B2]' },
  { text: 'Preview', colorClass: 'text-[#D96B0F]' },
  { text: 'Share', colorClass: 'text-emerald-600' },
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
    a: 'You can upload images (JPG, JPEG, PNG, WEBP, GIF, AVIF, BMP — up to 500 MB), videos (MP4, WEBM, MOV, M4V, MKV — up to 5 GB), audio (MP3, WAV, AAC, M4A, OGG, FLAC — up to 100 MB), and PDF documents (up to 100 MB).',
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
  onGetStarted: () => void;
  onSignIn: () => void;
}

export function LandingPage({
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
    <div className="relative min-h-screen text-slate-900 overflow-x-clip">
      {/* Fixed Full-Viewport Artwork Background + Measured White Readability Scrim */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-20 vv-landing-doodle-bg pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 bg-gradient-to-b from-white/50 via-white/35 to-white/65 pointer-events-none"
      />

      {/* Floating Corner Controls (No full-width top bar) */}
      <a
        href="#top"
        aria-label="VISUAL VIBES home"
        className={`fixed top-4 left-4 sm:top-6 sm:left-6 z-40 rounded-full bg-white/90 backdrop-blur-xl border border-slate-200/90 pl-2 pr-4 py-1.5 shadow-lg transition-all duration-300 ${
          showFloatingBrand
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <BrandLogo size="sm" wordmarkClassName="text-slate-900" />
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
        <section className="relative max-w-5xl mx-auto px-6 lg:px-8 min-h-[88vh] flex flex-col items-center justify-center text-center pt-20 pb-20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 inset-y-10 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.94)_0%,rgba(255,255,255,0.78)_55%,transparent_100%)] -z-10"
          />

          <motion.div
            style={{ y: heroBrandY, scale: heroBrandScale, opacity: heroBrandOpacity }}
            className="flex flex-col items-center mb-8 will-change-transform"
          >
            <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-full overflow-hidden bg-[#0F121E] shadow-2xl shadow-slate-900/20 mb-5">
              <img
                src={OFFICIAL_LOGO_PATH}
                alt="VISUAL VIBES logo"
                referrerPolicy="no-referrer"
                decoding="async"
                fetchPriority="high"
                className="h-full w-full object-cover scale-[2.35]"
              />
            </div>
            <span className="font-display font-bold tracking-tight text-slate-900 text-3xl sm:text-4xl lg:text-5xl">
              VISUAL VIBES
            </span>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="flex flex-col items-center"
          >
            <p className="text-sm font-semibold text-[#0891B2] mb-4">
              Secure multimedia workspace
            </p>
            <h1
              className="font-display font-bold tracking-tight text-slate-900 leading-[1.12] max-w-3xl mb-5"
              style={{ fontSize: 'clamp(2.1rem, 4.2vw, 3.6rem)' }}
            >
              <span className="relative inline-grid align-baseline text-center [perspective:700px] mr-[0.22em]">
                {/* Invisible width anchor keeps surrounding headline perfectly steady */}
                <span aria-hidden="true" className="col-start-1 row-start-1 invisible italic font-normal pr-[0.1em] select-none">
                  Organize
                </span>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={FLIP_WORDS[flipIndex].text}
                    initial={{ rotateX: -75, opacity: 0, y: '0.22em' }}
                    animate={{ rotateX: 0, opacity: 1, y: 0 }}
                    exit={{ rotateX: 75, opacity: 0, y: '-0.22em' }}
                    transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                    className={`col-start-1 row-start-1 italic font-normal pr-[0.1em] origin-center will-change-transform ${FLIP_WORDS[flipIndex].colorClass}`}
                  >
                    {FLIP_WORDS[flipIndex].text}
                  </motion.span>
                </AnimatePresence>
              </span>
              your media with total control.
            </h1>
            <p className="text-base lg:text-lg text-slate-700 leading-relaxed max-w-2xl mb-9 font-medium">
              Structured folders, smooth in-browser playback for images, video, audio, and PDFs, direct messaging, and permission-verified sharing in one private place.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center gap-2 px-7 py-3.5 text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-full shadow-lg shadow-[#D96B0F]/25 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Get Started</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="px-7 py-3.5 text-sm font-semibold text-slate-900 bg-white/90 hover:bg-white backdrop-blur-md border border-slate-300/90 rounded-full shadow-sm transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            </div>
            <p className="mt-7 text-xs font-semibold text-slate-600">
              Images · Video · Audio · PDF Documents
            </p>
          </motion.div>
        </section>

        {/* 3. Product Introduction */}
        <section className="border-t border-slate-200/80 py-16 lg:py-20 bg-white/82 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
                Built for teams and creators who take media delivery seriously.
              </h2>
            </div>
            <div className="lg:col-span-7 text-base text-slate-700 leading-relaxed space-y-4">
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
        <section id="how-it-works" className="border-t border-slate-200/80 py-20 lg:py-24 bg-white/75 backdrop-blur-sm">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-14">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-3">
                How Visual Vibes works
              </h2>
              <p className="text-base text-slate-600">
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
                  className="pt-6 border-t border-slate-300/80"
                >
                  <div className="flex items-center justify-between mb-5">
                    <span className="text-sm font-semibold text-[#0891B2] tabular-nums">
                      {step.num}
                    </span>
                    <step.icon className="h-5 w-5 text-slate-500" />
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 mb-2">
                    {step.title}
                  </h3>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Core Features — Frosted Glass Highlight Bento */}
        <section id="features" className="border-t border-slate-200/80 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-14 rounded-2xl bg-white/88 backdrop-blur-md px-6 py-5 border border-slate-200/90 shadow-sm w-fit">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-2">
                Everything you need to share media beautifully
              </h2>
              <p className="text-base text-slate-600">
                Smooth workflows across desktop and mobile, built around speed and privacy.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="md:col-span-2 rounded-2xl p-7 bg-white/88 backdrop-blur-lg border border-slate-200/90 shadow-lg shadow-slate-900/5">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  Smooth large-file uploads
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed max-w-xl">
                  Upload photos up to 500 MB and videos up to 5 GB with live progress, pause and resume controls, and automatic recovery if your network disconnects.
                </p>
              </div>
              <div className="rounded-2xl p-7 bg-white/88 backdrop-blur-lg border border-slate-200/90 shadow-lg shadow-slate-900/5">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  Distraction-free viewer
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Smooth zoom for photography, crisp video and audio playback, and clean PDF review on any screen.
                </p>
              </div>
              <div className="rounded-2xl p-7 bg-white/88 backdrop-blur-lg border border-slate-200/90 shadow-lg shadow-slate-900/5">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  Flexible sharing &amp; DMs
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Password-protected links, expiry dates, private shares, and real-time direct messages with creators.
                </p>
              </div>
              <div className="md:col-span-2 rounded-2xl p-7 bg-white/88 backdrop-blur-lg border border-slate-200/90 shadow-lg shadow-slate-900/5">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  Built for mobile &amp; desktop
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed max-w-xl">
                  Switch seamlessly between your phone and desktop with instant messaging, fast search, organized folders, and your personal Visual Feed.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Multimedia-Sharing Showcase */}
        <section id="showcase" className="border-t border-slate-200/80 py-20 lg:py-24 bg-white/80 backdrop-blur-sm">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
              <div>
                <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-2">
                  Designed for every visual and audio format
                </h2>
                <p className="text-base text-slate-600">
                  Consistent browsing and crisp previews across photography, cinema, audio stems, and briefs.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {SHOWCASE_ITEMS.map((item) => (
                <article key={item.title} className="group">
                  <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-[#111624] mb-3 shadow-sm">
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
                      <div className="h-full w-full flex items-center justify-center bg-[#171E30] text-slate-300 text-xs">
                        {item.title}
                      </div>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">{item.meta}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Security & Privacy Section */}
        <section id="security" className="border-t border-slate-200/80 py-20 lg:py-24 bg-white/82 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12">
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#0891B2] mb-4">
                <ShieldCheck className="h-4 w-4" />
                <span>Privacy first</span>
              </div>
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-4">
                Protected at every step.
              </h2>
              <p className="text-sm lg:text-base text-slate-700 leading-relaxed">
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
                  className="rounded-2xl p-5 bg-white/90 border border-slate-200/90 shadow-sm"
                >
                  <div className="flex items-center gap-2 mb-1.5">
                    <Lock className="h-3.5 w-3.5 text-[#D96B0F]" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      {sec.title}
                    </h3>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {sec.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Supported Formats Section */}
        <section className="border-t border-slate-200/80 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-12 rounded-2xl bg-white/88 backdrop-blur-md px-6 py-5 border border-slate-200/90 shadow-sm w-fit">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-2">
                Supported formats &amp; limits
              </h2>
              <p className="text-base text-slate-600">
                Built for high-resolution photography, long-form video, studio audio, and review documents.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { icon: FileImage, title: 'Images', formats: 'JPG, PNG, WEBP, GIF, AVIF, BMP · Up to 500 MB' },
                { icon: FileVideo, title: 'Videos', formats: 'MP4, WEBM, MOV, M4V, MKV · Up to 5 GB' },
                { icon: FileAudio, title: 'Audio', formats: 'MP3, WAV, AAC, M4A, OGG, FLAC · Up to 100 MB' },
                { icon: FileText, title: 'Documents', formats: 'PDF · Up to 100 MB' },
              ].map((cat) => (
                <div
                  key={cat.title}
                  className="rounded-2xl p-6 bg-white/88 backdrop-blur-lg border border-slate-200/90 shadow-lg shadow-slate-900/5"
                >
                  <cat.icon className="h-5 w-5 text-[#0891B2] mb-4" />
                  <h3 className="text-base font-semibold text-slate-900">
                    {cat.title}
                  </h3>
                  <p className="text-xs text-slate-700 mt-1.5">
                    {cat.formats}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 9. FAQ Section */}
        <section id="faq" className="border-t border-slate-200/80 py-20 lg:py-24 bg-white/85 backdrop-blur-md">
          <div className="max-w-3xl mx-auto px-6 lg:px-8">
            <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-10 text-center">
              Frequently asked questions
            </h2>
            <div className="divide-y divide-slate-200 border-y border-slate-200">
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
                      <span className="text-sm sm:text-base font-medium text-slate-900">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-slate-500 shrink-0 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="pb-5 text-sm text-slate-700 leading-relaxed">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-14 rounded-2xl p-8 text-center bg-white/95 border border-slate-200 shadow-lg shadow-slate-900/5">
              <h3 className="text-xl font-semibold text-slate-900 mb-3">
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
      <footer className="border-t border-slate-200/80 py-10 bg-white/88 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-6">
            <BrandLogo size="sm" wordmarkClassName="text-slate-900" />
            <span className="text-xs text-slate-500">
              © {new Date().getFullYear()} VISUAL VIBES
            </span>
          </div>
          <div className="flex items-center gap-6 text-xs text-slate-600">
            <a href="#features" className="hover:text-slate-900 transition-colors">
              Features
            </a>
            <a href="#security" className="hover:text-slate-900 transition-colors">
              Security
            </a>
            <a href="#faq" className="hover:text-slate-900 transition-colors">
              FAQ
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
