import { useState } from 'react';
import { signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { ArrowLeft, Info, Lock, ShieldCheck } from 'lucide-react';
import { auth, ensureLocalAuthPersistence, googleProvider } from '../lib/firebase';
import { BrandLogo } from './BrandLogo';

interface AuthViewProps {
  initialMode?: 'signin' | 'register';
  onBack: () => void;
  onSuccess: () => void;
}

export function AuthView({ initialMode = 'signin', onBack, onSuccess }: AuthViewProps) {
  const [mode, setMode] = useState<'signin' | 'register' | 'forgot'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleGoogleAuth() {
    setError('');
    setLoading(true);
    try {
      await ensureLocalAuthPersistence();
      await signInWithPopup(auth, googleProvider);
      onSuccess();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setError('Sign-in was blocked by your browser. Please allow popups and try again.');
        }
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Sign-in window was closed before completing authentication.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setError(
          `This domain (${host}) is not authorized for sign-in yet. Add it under Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'Google Sign-In is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.'
        );
      } else if (code === 'auth/network-request-failed') {
        setError('Network error while contacting Google Sign-In. Please check your connection and try again.');
      } else {
        setError(`Unable to sign in right now (${code || 'unknown error'}). Please try again.`);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B0E17] flex flex-col">
      <header className="px-6 lg:px-8 h-16 flex items-center justify-between border-b border-slate-200 dark:border-[#232D45]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to home</span>
        </button>
        <BrandLogo size="sm" />
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111624] border border-slate-200 dark:border-[#232D45] p-8 shadow-sm">
          <div className="flex justify-center mb-6">
            <BrandLogo size="lg" showWordmark={false} />
          </div>

          <h1 className="text-2xl font-bold text-center text-slate-900 dark:text-slate-50 tracking-tight">
            {mode === 'signin' && 'Sign in to VISUAL VIBES'}
            {mode === 'register' && 'Create your account'}
            {mode === 'forgot' && 'Password recovery'}
          </h1>
          <p className="text-sm text-center text-slate-600 dark:text-slate-400 mt-2 mb-6">
            Access your private multimedia library and verified shared spaces.
          </p>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#171E30] mb-6">
            {(['signin', 'register', 'forgot'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setMode(tab);
                  setError('');
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === tab
                    ? 'bg-white dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab === 'signin' ? 'Sign In' : tab === 'register' ? 'Register' : 'Recovery'}
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleAuth}
            disabled={loading}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg text-sm font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] transition-colors disabled:opacity-60"
          >
            <svg className="h-4 w-4 bg-white rounded-full p-0.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            <span>
              {loading
                ? 'Connecting...'
                : mode === 'register'
                ? 'Continue with Google to Register'
                : 'Continue with Google'}
            </span>
          </button>

          {mode !== 'signin' && (
            <div className="mt-5 rounded-xl border border-slate-200 dark:border-[#232D45] bg-slate-50 dark:bg-[#0B0E17] p-4 flex gap-3">
              <Info className="h-4 w-4 text-[#0891B2] dark:text-[#22D3EE] shrink-0 mt-0.5" />
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {mode === 'register'
                  ? 'Verified Google Sign-In is enabled immediately and provisions your account with email verification automatically. To offer standalone email/password sign-up, enable the Email/Password provider in Firebase Console Authentication settings.'
                  : 'Accounts created with Google Sign-In recover passwords directly through Google Account Security. Once Email/Password authentication is enabled in Firebase Console, password reset emails can be triggered here.'}
              </p>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-[#232D45] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0891B2] dark:text-[#22D3EE]" />
              Verified email sessions
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[#D96B0F] dark:text-[#F59E0B]" />
              Zero plaintext passwords
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
