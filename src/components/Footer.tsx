import type { ScreenId } from './Navbar.tsx';

interface FooterProps {
  onNavigate: (screen: ScreenId) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  return (
    <footer className="border-t border-white/10 bg-[#060913] py-8">
      <div className="mx-auto flex max-w-7xl flex-col justify-between gap-5 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
        <div>
          <p className="font-display text-lg font-bold text-white">
            Shrihati Premier League (SPL) Season 1
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Play. Compete. Conquer. · Auction: 10 January 2027 · Matches: 13–15 January 2027 · Shrihati
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-400">
          <button type="button" onClick={() => onNavigate('tournament')} className="cursor-pointer hover:text-white">
            Tournament
          </button>
          <button type="button" onClick={() => onNavigate('schedule')} className="cursor-pointer hover:text-white">
            Schedule
          </button>
          <button type="button" onClick={() => onNavigate('auction')} className="cursor-pointer hover:text-white">
            Auction Room
          </button>
          <button type="button" onClick={() => onNavigate('register')} className="cursor-pointer hover:text-white">
            Register
          </button>
          <button type="button" onClick={() => onNavigate('status')} className="cursor-pointer hover:text-white">
            Status
          </button>
          <button type="button" onClick={() => onNavigate('admin')} className="cursor-pointer text-[#FACC15] hover:underline">
            Admin
          </button>
        </div>
      </div>
    </footer>
  );
}
