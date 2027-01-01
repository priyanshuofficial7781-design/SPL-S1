import { useState } from 'react';
import { Menu, X } from 'lucide-react';

export type ScreenId =
  | 'home'
  | 'tournament'
  | 'schedule'
  | 'register'
  | 'status'
  | 'auction'
  | 'admin';

interface NavbarProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
}

const NAV_ITEMS: Array<{ id: ScreenId; label: string }> = [
  { id: 'tournament', label: 'Tournament' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'auction', label: 'Auction Room' },
  { id: 'status', label: 'Status' },
  { id: 'admin', label: 'Admin' },
];

export function Navbar({ activeScreen, onNavigate }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLink = (screen: ScreenId) => {
    setMobileOpen(false);
    onNavigate(screen);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#060913]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => handleLink('home')}
          className="font-display cursor-pointer whitespace-nowrap shrink-0 text-left text-xl font-extrabold tracking-tight text-white transition-colors hover:text-[#FACC15] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D4AF37]"
        >
          Shrihati Premier League
        </button>

        {/* Zone 2: 5 concise single-line text nav links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden items-center gap-7 text-sm font-medium text-slate-300 md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLink(item.id)}
                className={`cursor-pointer whitespace-nowrap shrink-0 border-b py-1 transition-colors ${
                  active
                    ? 'border-[#D4AF37] text-[#FACC15]'
                    : 'border-transparent hover:border-[#D4AF37] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleLink('register')}
            className={`hidden cursor-pointer whitespace-nowrap shrink-0 rounded-lg px-4 py-2 text-xs font-bold transition-colors sm:inline-flex ${
              activeScreen === 'register'
                ? 'bg-[#FACC15] text-[#060913]'
                : 'bg-[#D4AF37] text-[#060913] hover:bg-[#FACC15]'
            }`}
          >
            Register Now
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 text-slate-200 transition-colors hover:border-[#D4AF37]/60 hover:text-white md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-white/10 bg-[#090F1E] px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => handleLink('home')}
              className={`rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                activeScreen === 'home' ? 'bg-white/10 text-[#FACC15]' : 'text-slate-200 hover:bg-white/5'
              }`}
            >
              Home
            </button>
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLink(item.id)}
                className={`rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                  activeScreen === item.id
                    ? 'bg-white/10 text-[#FACC15]'
                    : 'text-slate-200 hover:bg-white/5'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleLink('register')}
              className="mt-2 rounded-lg bg-[#D4AF37] px-4 py-2.5 text-center text-sm font-bold text-[#060913]"
            >
              Register Now (₹50)
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
