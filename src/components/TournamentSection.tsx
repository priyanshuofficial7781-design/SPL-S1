import { useCallback, useEffect, useState } from 'react';
import { Trophy, ShieldCheck } from 'lucide-react';
import { fetchAuctionState } from '../lib/api.ts';
import { useLiveSync } from '../lib/liveSync.ts';

interface DisplayTeam {
  code: string;
  name: string;
  identity: string;
  accentColor?: string;
}

const DEFAULT_FRANCHISES: DisplayTeam[] = [
  { code: 'SR', name: 'Shrihati Royals', identity: 'Navy & Gold', accentColor: '#D4AF37' },
  { code: 'SS', name: 'Shrihati Strikers', identity: 'Obsidian & Amber', accentColor: '#F59E0B' },
  { code: 'ST', name: 'Shrihati Titans', identity: 'Slate & Ivory', accentColor: '#94A3B8' },
  { code: 'SC', name: 'Shrihati Challengers', identity: 'Midnight & Gold', accentColor: '#EAB308' },
  { code: 'SW', name: 'Shrihati Warriors', identity: 'Charcoal & Brass', accentColor: '#F97316' },
  { code: 'SK', name: 'Shrihati Knights', identity: 'Indigo & Pearl', accentColor: '#818CF8' },
  { code: 'SL', name: 'Shrihati Lions', identity: 'Deep Blue & Ochre', accentColor: '#38BDF8' },
  { code: 'SP', name: 'Shrihati Panthers', identity: 'Emerald & Black', accentColor: '#34D399' },
];

export function TournamentSection() {
  const [trophyError, setTrophyError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [teams, setTeams] = useState<DisplayTeam[]>(DEFAULT_FRANCHISES);

  const loadTeams = useCallback(() => {
    fetchAuctionState()
      .then((state) => {
        if (state.teams.length > 0) {
          setTeams(
            state.teams.map((t) => ({
              code: t.shortCode,
              name: t.name,
              identity: t.identity,
              accentColor: t.accentColor,
            }))
          );
        }
      })
      .catch(() => {
        // Keep defaults if offline
      });
  }, []);

  useEffect(() => {
    loadTeams();
  }, [loadTeams]);

  useLiveSync(['auction'], loadTeams);

  return (
    <section id="tournament" className="min-h-[calc(100vh-140px)] bg-[#060913] py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#FACC15]">Tournament Structure</p>
          <h2
            className="font-display mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            Built for Competitive Local Cricket in Shrihati
          </h2>
          <p className="mt-3 text-base leading-relaxed text-slate-300">
            Every registered player verified by the organizing committee enters the official SPL
            Season 1 Auction Pool. Eight franchise owners bid live on 10 January 2027 to build
            balanced squads for the three-day knockout and league championship.
          </p>
        </div>

        {/* Asymmetric Grid: Trophy Showcase + Tournament Pillars */}
        <div className="mt-12 grid gap-8 lg:grid-cols-12 lg:items-stretch">
          <div className="lg:col-span-5 flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#090F1E]">
            <div className="relative aspect-square w-full overflow-hidden bg-[#060913]">
              {!trophyError ? (
                <img
                  src="/src/assets/images/trophy_spl_gold_1798815638719.jpg"
                  alt="Shrihati Premier League Season 1 Championship Trophy"
                  referrerPolicy="no-referrer"
                  onError={() => setTrophyError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0E172A] to-[#060913] p-8 text-center">
                  <Trophy className="h-14 w-14 text-[#D4AF37]" />
                  <p className="mt-4 font-display text-2xl font-bold text-white">
                    SPL Season 1 Championship Cup
                  </p>
                </div>
              )}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#090F1E] to-transparent"
              />
            </div>
            <div className="flex-1 p-6">
              <p className="text-xs font-medium text-[#FACC15]">Official Prize & Format</p>
              <h3 className="font-display mt-1 text-2xl font-bold text-white">
                {teams.length} Franchise Squads · 3 Match Days
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Two groups compete across 13–14 January, followed by Semi-Finals and
                the Grand Final on 15 January 2027 at Shrihati Cricket Ground.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between gap-6">
            <div className="grid gap-6 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-[#090F1E] p-6">
                <p className="font-mono-tabular text-xs font-medium text-[#FACC15]">01</p>
                <h3 className="mt-2 text-lg font-semibold text-white">
                  Transparent ₹50 Registration
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Pay ₹50 via the official UPI QR code, upload your portrait and payment screenshot,
                  and receive an instant unique SPL Registration ID.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-[#090F1E] p-6">
                <p className="font-mono-tabular text-xs font-medium text-[#FACC15]">02</p>
                <h3 className="mt-2 text-lg font-semibold text-white">
                  Live Player Auction Pool
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Approved players are categorized into Batsman, Bowler, All-Rounder, and
                  Wicket-Keeper sets for the 10 January 2027 auction.
                </p>
              </div>
            </div>

            <div className="grid overflow-hidden rounded-xl border border-white/10 bg-[#090F1E] sm:grid-cols-12">
              <div className="relative min-h-[210px] sm:col-span-5">
                {!actionError ? (
                  <img
                    src="/src/assets/images/match_night_action_1798815638167.jpg"
                    alt="Cricket ball hitting stumps under stadium floodlights"
                    referrerPolicy="no-referrer"
                    onError={() => setActionError(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[#0E172A] p-6">
                    <ShieldCheck className="h-10 w-10 text-[#D4AF37]" />
                  </div>
                )}
              </div>
              <div className="flex flex-col justify-center p-6 sm:col-span-7">
                <p className="text-xs font-medium text-[#FACC15]">Verification & Fair Play</p>
                <h3 className="mt-1 text-lg font-semibold text-white">
                  Admin-Verified Player Roster
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Every payment screenshot and player photograph is stored privately and reviewed by
                  tournament officials before auction eligibility is granted.
                </p>
                <p className="mt-4 text-xs text-slate-400">
                  Player photos & contact details are protected · Public status lookup masks
                  personal info
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Franchise Teams Directory */}
        <div className="mt-12 border-t border-white/10 pt-10">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h3 className="font-display text-2xl font-bold text-white">
                The {teams.length} Franchise Lineup
              </h3>
              <p className="text-sm text-slate-400">
                Each team drafts its full squad during the 10 January 2027 auction.
              </p>
            </div>
            <p className="font-mono-tabular text-xs text-slate-400">
              {teams.length} Teams · Live Synced
            </p>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {teams.map((team, idx) => (
              <div
                key={`${team.code}-${team.name}-${idx}`}
                className="rounded-lg border border-white/10 bg-[#090F1E] px-4 py-4 transition-colors hover:border-[#D4AF37]/40"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[#FACC15]">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: team.accentColor || '#D4AF37' }}
                    />
                    {team.code}
                  </span>
                  <span className="truncate">{team.identity}</span>
                </div>
                <p className="mt-2 truncate font-semibold text-white">{team.name}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
