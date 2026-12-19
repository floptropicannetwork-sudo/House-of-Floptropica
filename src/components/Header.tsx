import { Lock, LogOut, Moon, Sun } from 'lucide-react';

export type AppView = 'home' | 'judges';

interface HeaderProps {
  view: AppView;
  onNavigate: (next: AppView) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  isOrganizerUnlocked: boolean;
  onOpenOrganizer: () => void;
  onLockOrganizer: () => void;
}

export function Header({
  view,
  onNavigate,
  isDark,
  onToggleTheme,
  isOrganizerUnlocked,
  onOpenOrganizer,
  onLockOrganizer,
}: HeaderProps) {
  return (
    <header className="hof-header-bg text-white relative">
      <div className="max-w-[1040px] mx-auto px-4 pt-4 pb-5">
        <div className="flex items-center justify-end gap-2 mb-2">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 rounded-sm border border-white/25 text-white/90 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {isOrganizerUnlocked ? (
            <button
              type="button"
              onClick={onLockOrganizer}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-semibold rounded-sm border border-white/30 text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out organizer</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenOrganizer}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-semibold rounded-sm border border-white/30 text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Organizer</span>
            </button>
          )}
        </div>

        <div className="text-center pb-1">
          <h1 className="m-0 font-bold tracking-[0.04em] leading-tight text-[clamp(28px,6vw,50px)] [text-wrap:balance]">
            HOF–ALL STAR
          </h1>
          <p className="mt-1 mb-4 font-extrabold tracking-[0.08em] text-[clamp(11px,2.2vw,16px)] text-white/95">
            HOUSE OF FLOPTROPICA | 1ST EDITION
          </p>

          <nav aria-label="Main navigation" className="flex gap-2 justify-center flex-wrap">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-current={view === 'home' ? 'page' : undefined}
              className={`min-h-[40px] px-4 py-2 text-sm font-bold rounded-sm border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2 ${
                view === 'home'
                  ? 'bg-[var(--hof-gold)] text-[var(--hof-gold-ink)] border-[var(--hof-gold)]'
                  : 'bg-transparent text-white border-white/40 hover:bg-white/10'
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => onNavigate('judges')}
              aria-current={view === 'judges' ? 'page' : undefined}
              className={`min-h-[40px] px-4 py-2 text-sm font-bold rounded-sm border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--hof-gold)] focus-visible:outline-offset-2 ${
                view === 'judges'
                  ? 'bg-[var(--hof-gold)] text-[var(--hof-gold-ink)] border-[var(--hof-gold)]'
                  : 'bg-transparent text-white border-white/40 hover:bg-white/10'
              }`}
            >
              Judges’ tabulation
            </button>
          </nav>
        </div>
      </div>
    </header>
  );
}
