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
    q: 'How does the Visual Vibes gallery work?',
    a: 'All media in the gallery is curated and published by the administrator with no file size limits. Anyone who registers or signs in can browse everything posted just like a gallery.',
  },
  {
    q: 'Which media formats appear in the gallery?',
    a: 'Visual Vibes supports high-resolution photography (JPG, JPEG, PNG, WEBP, GIF, AVIF, BMP), full-length videos (MP4, WEBM, MOV, M4V, MKV), studio audio (MP3, WAV, AAC, M4A, OGG, FLAC), and PDF documents.',
  },
  {
    q: 'Do I stay signed in when I come back?',
    a: 'Yes. Once you register or sign in, your session remains active across reloads until you explicitly choose to sign out.',
  },
  {
    q: 'What can members do inside the gallery?',
    a: 'Members can view high-resolution media in Theater mode, bookmark favourites to their profile, like and comment on posts, and send direct messages.',
  },
  {
    q: 'Is media protected inside the gallery?',
    a: 'Yes. Gallery posts stream cleanly for in-browser viewing with view-only protection and security verification on every file.',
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
      {/* Fixed Full-Viewport Artwork Background + Measured Clean Scrim for True Separation */}
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-20 vv-landing-doodle-bg pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 bg-gradient-to-b from-white/75 via-white/55 to-white/80 backdrop-blur-[2px] pointer-events-none transition-opacity duration-500"
      />

      {/* Floating Clay Island Brand & Floating Clay CTA (Separate from background) */}
      <a
        href="#top"
        aria-label="VISUAL VIBES home"
        className={`fixed top-4 left-4 sm:top-6 sm:left-6 z-40 clay-island pl-2.5 pr-4 py-1.5 shadow-xl transition-all duration-300 ${
          showFloatingBrand
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <BrandLogo size="sm" wordmarkClassName="text-slate-900 font-bold" />
      </a>

      <button
        type="button"
        onClick={onGetStarted}
        className="fixed top-4 right-4 sm:top-6 sm:right-6 z-40 clay-btn clay-btn-amber px-5 py-2.5 text-sm gap-2 whitespace-nowrap shadow-xl"
      >
        <span>Get Started</span>
        <ArrowRight className="h-4 w-4" />
      </button>

      <main id="top">
        {/* 1. Main Hero Screen — Centered Brand Showcase Floating Elegantly with Smooth Fade */}
        <section className="relative max-w-5xl mx-auto px-6 lg:px-8 min-h-[88vh] flex flex-col items-center justify-center text-center pt-20 pb-20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 inset-y-10 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.95)_0%,rgba(255,255,255,0.80)_55%,transparent_100%)] -z-10 blur-xl"
          />

          <motion.div
            style={{ y: heroBrandY, scale: heroBrandScale, opacity: heroBrandOpacity }}
            className="flex flex-col items-center mb-8 will-change-transform"
          >
            <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-full overflow-hidden bg-[#0F121E] shadow-[inset_0_2px_4px_rgba(255,255,255,0.25),0_18px_40px_-10px_rgba(15,23,42,0.25)] border-2 border-white/70 mb-5 transition-transform duration-300 hover:scale-105">
              <img
                src={OFFICIAL_LOGO_PATH}
                alt="VISUAL VIBES logo"
                referrerPolicy="no-referrer"
                decoding="async"
                fetchPriority="high"
                className="h-full w-full object-cover scale-[2.35]"
              />
            </div>
            <span className="font-display font-bold tracking-tight text-slate-900 text-3xl sm:text-4xl lg:text-5xl drop-shadow-xs">
              VISUAL VIBES
            </span>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col items-center"
          >
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full clay-island text-xs font-semibold text-[#0891B2] mb-5 shadow-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0891B2]" />
              <span>Secure multimedia workspace</span>
            </div>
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
                    initial={{ rotateX: -70, opacity: 0, y: '0.18em' }}
                    animate={{ rotateX: 0, opacity: 1, y: 0 }}
                    exit={{ rotateX: 70, opacity: 0, y: '-0.18em' }}
                    transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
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
                className="clay-btn clay-btn-amber px-7 py-3.5 text-sm gap-2"
              >
                <span>Get Started</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="clay-btn clay-btn-surface px-7 py-3.5 text-sm"
              >
                Sign In
              </button>
            </div>
            <p className="mt-7 text-xs font-semibold text-slate-600">
              Images · Video · Audio · PDF Documents
            </p>
          </motion.div>
        </section>

        {/* 3. Product Introduction — Floating Glass Island */}
        <section className="py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="clay-card p-8 sm:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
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
          </div>
        </section>

        {/* 4. How Visual Vibes Works — Elevated Floating Clay Cards */}
        <section id="how-it-works" className="py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-14 clay-card px-8 py-6 w-fit">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-2">
                How Visual Vibes works
              </h2>
              <p className="text-base text-slate-600">
                Sign in once, explore the curated gallery, and bookmark your favourites.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {[
                {
                  num: '01.',
                  icon: Upload,
                  title: 'Admin-curated publishing',
                  desc: 'The gallery administrator publishes full-resolution photos, videos, audio tracks, and PDFs of any size with zero compression bottlenecks.',
                },
                {
                  num: '02.',
                  icon: FolderKanban,
                  title: 'Browse like a gallery',
                  desc: 'Filter by media type, search captions or tags, open distraction-free Theater mode, and keep your favourites bookmarked on your profile.',
                },
                {
                  num: '03.',
                  icon: Share2,
                  title: 'Protected viewing & chat',
                  desc: 'Enjoy smooth view-only playback with persistent sign-in sessions, comments, and real-time direct messaging.',
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="clay-card p-8 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-5">
                      <span className="text-sm font-bold text-[#0891B2] tabular-nums">
                        {step.num}
                      </span>
                      <div className="p-2.5 rounded-full bg-slate-100 shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]">
                        <step.icon className="h-5 w-5 text-slate-700" />
                      </div>
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 mb-2">
                      {step.title}
                    </h3>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {step.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Core Features — Frosted Glass Highlight Bento */}
        <section id="features" className="py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-14 clay-card px-8 py-6 w-fit">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-2">
                Everything you need to share media beautifully
              </h2>
              <p className="text-base text-slate-600">
                Smooth workflows across desktop and mobile, built around speed and privacy.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="md:col-span-2 clay-card p-8">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  Unlimited-size gallery streaming
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed max-w-xl">
                  Admin releases stream cleanly across photos, long-form videos, studio audio, and PDF decks with no artificial file size limits.
                </p>
              </div>
              <div className="clay-card p-8">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  Distraction-free viewer
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Smooth zoom for photography, crisp video and audio playback, and clean PDF review on any screen.
                </p>
              </div>
              <div className="clay-card p-8">
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  Flexible sharing &amp; DMs
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  Password-protected links, expiry dates, private shares, and real-time direct messages with creators.
                </p>
              </div>
              <div className="md:col-span-2 clay-card p-8">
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

        {/* 6. Multimedia-Sharing Showcase — Floating Island Gallery */}
        <section id="showcase" className="py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12 clay-card px-8 py-6 w-fit">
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
                <article key={item.title} className="group clay-card p-4 transition-transform duration-300 hover:scale-[1.02]">
                  <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-[#111624] mb-3 shadow-inner">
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
                  <h3 className="text-sm font-semibold text-slate-900 px-1">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 px-1">{item.meta}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Security & Privacy Section — Elevated Floating Clay Cards */}
        <section id="security" className="py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 clay-card p-8">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0891B2]/10 text-xs font-semibold text-[#0891B2] mb-4">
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
                  className="clay-card p-6"
                >
                  <div className="flex items-center gap-2.5 mb-2">
                    <div className="p-1.5 rounded-lg bg-amber-500/10 text-[#D96B0F]">
                      <Lock className="h-4 w-4" />
                    </div>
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
        <section className="py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl mb-12 clay-card px-8 py-6 w-fit">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-2">
                Supported formats &amp; limits
              </h2>
              <p className="text-base text-slate-600">
                Built for high-resolution photography, long-form video, studio audio, and review documents.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { icon: FileImage, title: 'Images', formats: 'JPG, PNG, WEBP, GIF, AVIF, BMP · Unlimited size' },
                { icon: FileVideo, title: 'Videos', formats: 'MP4, WEBM, MOV, M4V, MKV · Unlimited size' },
                { icon: FileAudio, title: 'Audio', formats: 'MP3, WAV, AAC, M4A, OGG, FLAC · Unlimited size' },
                { icon: FileText, title: 'Documents', formats: 'PDF · Unlimited size' },
              ].map((cat) => (
                <div
                  key={cat.title}
                  className="clay-card p-7"
                >
                  <div className="p-2.5 rounded-full bg-cyan-50 w-fit mb-4 shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]">
                    <cat.icon className="h-5 w-5 text-[#0891B2]" />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {cat.title}
                  </h3>
                  <p className="text-xs text-slate-700 mt-2 leading-relaxed">
                    {cat.formats}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 9. FAQ Section */}
        <section id="faq" className="py-20 lg:py-24">
          <div className="max-w-3xl mx-auto px-6 lg:px-8">
            <div className="clay-card p-8 sm:p-12 mb-12">
              <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 mb-8 text-center">
                Frequently asked questions
              </h2>
              <div className="divide-y divide-slate-200/80">
                {FAQS.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  return (
                    <div key={item.q}>
                      <button
                        type="button"
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                        aria-expanded={isOpen}
                        className="w-full py-5 flex items-center justify-between gap-4 text-left transition-colors hover:text-[#0891B2]"
                      >
                        <span className="text-sm sm:text-base font-medium text-slate-900">
                          {item.q}
                        </span>
                        <ChevronDown
                          className={`h-4 w-4 text-slate-500 shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <p className="pb-5 text-sm text-slate-700 leading-relaxed clean-fade-in">
                          {item.a}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="clay-card p-8 sm:p-10 text-center">
              <h3 className="text-xl font-bold text-slate-900 mb-3">
                Ready to organize your multimedia library?
              </h3>
              <p className="text-sm text-slate-600 mb-6 max-w-md mx-auto">
                Join our curated gallery platform and experience uncompromised high-resolution viewing.
              </p>
              <button
                type="button"
                onClick={onGetStarted}
                className="clay-btn clay-btn-amber px-7 py-3.5 text-sm gap-2"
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
