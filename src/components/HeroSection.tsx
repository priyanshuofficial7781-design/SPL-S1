import { useState } from 'react';
import { ArrowRight, Calendar, Gavel, Search, Trophy, UserPlus } from 'lucide-react';
import type { ScreenId } from './Navbar.tsx';

interface HeroSectionProps {
  onNavigate: (screen: ScreenId) => void;
}

export function HeroSection({ onNavigate }: HeroSectionProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <section className="min-h-[calc(100vh-140px)] bg-[#060913]">
      {/* Hero Visual Canvas */}
      <div className="relative min-h-[500px] overflow-hidden border-b border-white/10 lg:min-h-[560px]">
        {!imgError ? (
          <img
            src="/src/assets/images/hero_spl_stadium_1798815637652.jpg"
            alt="Shrihati Premier League Stadium under golden floodlights"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0B142B] via-[#060913] to-[#1A160B]" />
        )}

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#060913] via-[#060913]/75 to-[#060913]/35"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#060913]/95 via-[#060913]/65 to-transparent"
        />

        <div className="relative mx-auto flex min-h-[500px] max-w-7xl flex-col justify-end px-4 pb-12 pt-16 sm:px-6 lg:min-h-[560px] lg:px-8 lg:pb-16">
          <div className="max-w-2xl animate-spl-enter">
            <p className="text-sm font-medium tracking-wide text-[#FACC15]">
              Shrihati · 8 Teams · Season 1
            </p>
            <h1
              className="font-display mt-3 font-extrabold leading-[1.02] tracking-tight text-white"
              style={{ fontSize: 'clamp(2.5rem, 5vw, 4.25rem)', textWrap: 'balance' }}
            >
              Shrihati Premier League Season 1
            </h1>
            <p className="mt-4 text-lg font-semibold text-[#FDE68A] sm:text-xl">
              Play. Compete. Conquer.
            </p>
            <p className="mt-3 max-w-xl text-base leading-relaxed text-slate-300">
              Live player auction on 10 January 2027, followed by three days of 8-team floodlit
              championship cricket from 13 to 15 January 2027 in Shrihati.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#D4AF37] px-6 py-3.5 text-sm font-bold text-[#060913] transition-colors hover:bg-[#FACC15] whitespace-nowrap shrink-0"
              >
                Register Now for ₹50
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('auction')}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/20 bg-[#090F1E]/85 px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:border-[#D4AF37] hover:text-[#FACC15] whitespace-nowrap shrink-0"
              >
                <Gavel className="h-4 w-4" />
                Enter Auction Room
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Key Dates Strip */}
      <div className="border-b border-white/10 bg-[#090F1E]">
        <div className="mx-auto grid max-w-7xl grid-cols-2 divide-y divide-white/10 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-5 sm:px-6 lg:px-8">
            <p className="text-xs font-medium text-slate-400">Player Auction</p>
            <p className="font-mono-tabular mt-1 text-lg font-semibold text-white">10 Jan 2027</p>
          </div>
          <div className="px-4 py-5 sm:px-6 lg:px-8">
            <p className="text-xs font-medium text-slate-400">Tournament Dates</p>
            <p className="font-mono-tabular mt-1 text-lg font-semibold text-white">
              13–15 Jan 2027
            </p>
          </div>
          <div className="px-4 py-5 sm:px-6 lg:px-8">
            <p className="text-xs font-medium text-slate-400">Participating Teams</p>
            <p className="font-mono-tabular mt-1 text-lg font-semibold text-white">8 Franchises</p>
          </div>
          <div className="px-4 py-5 sm:px-6 lg:px-8">
            <p className="text-xs font-medium text-slate-400">Entry Fee & Venue</p>
            <p className="font-mono-tabular mt-1 text-lg font-semibold text-[#FACC15]">
              ₹50 · Shrihati
            </p>
          </div>
        </div>
      </div>

      {/* Dedicated Screen Directory */}
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {(
            [
              {
                screen: 'register' as const,
                icon: UserPlus,
                title: 'Register Player',
                desc: 'Quick 3-step form & ₹50 QR payment',
              },
              {
                screen: 'auction' as const,
                icon: Gavel,
                title: 'Auction Room',
                desc: 'Live bidding & 8 franchise purses',
              },
              {
                screen: 'tournament' as const,
                icon: Trophy,
                title: 'Tournament Info',
                desc: 'Trophy, format & 8 team lineup',
              },
              {
                screen: 'schedule' as const,
                icon: Calendar,
                title: 'Schedule',
                desc: 'Auction day & matchday timeline',
              },
              {
                screen: 'status' as const,
                icon: Search,
                title: 'Check Status',
                desc: 'Track approval using Reg ID',
              },
            ]
          ).map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.screen}
                type="button"
                onClick={() => onNavigate(card.screen)}
                className="group cursor-pointer rounded-xl border border-white/10 bg-[#090F1E] p-5 text-left transition-colors hover:border-[#D4AF37]/60 hover:bg-[#0D1528]"
              >
                <Icon className="h-5 w-5 text-[#D4AF37]" />
                <p className="mt-3 font-semibold text-white group-hover:text-[#FACC15]">
                  {card.title}
                </p>
                <p className="mt-1 text-xs text-slate-400">{card.desc}</p>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
