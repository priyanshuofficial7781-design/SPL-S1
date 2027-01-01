import { useState } from 'react';
import { Calendar, Clock, MapPin } from 'lucide-react';

type ScheduleTab = 'auction' | 'tournament';

interface ScheduleEvent {
  time: string;
  date: string;
  title: string;
  detail: string;
  stage: string;
}

const AUCTION_EVENTS: ScheduleEvent[] = [
  {
    time: '09:30 AM',
    date: '10 Jan 2027',
    title: 'Player Check-In & Roster Lock',
    detail: 'Final roll call for all payment-verified and approved players at Shrihati Hall.',
    stage: 'Verification Desk',
  },
  {
    time: '11:00 AM',
    date: '10 Jan 2027',
    title: 'Franchise Purse & Rules Briefing',
    detail: 'All 8 team owners confirm auction paddles, purse limits, and squad role minimums.',
    stage: 'Main Auction Stage',
  },
  {
    time: '12:00 PM',
    date: '10 Jan 2027',
    title: 'Marquee & All-Rounder Bidding Rounds',
    detail: 'Opening bidding rounds for verified All-Rounders and marquee Shrihati players.',
    stage: 'Pool A & B',
  },
  {
    time: '02:30 PM',
    date: '10 Jan 2027',
    title: 'Batsmen, Bowlers & Wicket-Keepers',
    detail: 'Role-by-role auction rounds until all 8 franchises complete their official squads.',
    stage: 'Pool C, D & E',
  },
  {
    time: '05:00 PM',
    date: '10 Jan 2027',
    title: 'Official Squad & Fixture Release',
    detail: 'Team captains receive match kits, Group A/B placement, and tournament match timings.',
    stage: 'Closing Ceremony',
  },
];

const TOURNAMENT_EVENTS: ScheduleEvent[] = [
  {
    time: '08:00 AM – 05:30 PM',
    date: '13 Jan 2027',
    title: 'Day 1: Opening Ceremony & Group Stage',
    detail: 'Opening march past followed by 4 Group A and Group B league fixtures at Shrihati Ground.',
    stage: 'Matches 1–4',
  },
  {
    time: '08:00 AM – 05:30 PM',
    date: '14 Jan 2027',
    title: 'Day 2: Decisive League Fixtures',
    detail: 'Remaining 8 group matches deciding net run rate and the top 4 knockout qualifiers.',
    stage: 'Matches 5–12',
  },
  {
    time: '09:00 AM – 01:00 PM',
    date: '15 Jan 2027',
    title: 'Day 3 Morning: Semi-Final 1 & Semi-Final 2',
    detail: 'Group A #1 faces Group B #2; Group B #1 faces Group A #2 for Grand Final spots.',
    stage: 'Knockout Semi-Finals',
  },
  {
    time: '02:30 PM – 05:30 PM',
    date: '15 Jan 2027',
    title: 'SPL Season 1 Grand Final & Awards',
    detail: 'Championship Final under floodlights followed by Trophy, Man of the Series & Best Bowler awards.',
    stage: 'Grand Final · Shrihati',
  },
];

export function ScheduleSection() {
  const [tab, setTab] = useState<ScheduleTab>('auction');
  const events = tab === 'auction' ? AUCTION_EVENTS : TOURNAMENT_EVENTS;

  return (
    <section id="schedule" className="min-h-[calc(100vh-140px)] bg-[#060913] py-12 lg:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-[#FACC15]">Official Timeline</p>
            <h2
              className="font-display mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl"
              style={{ textWrap: 'balance' }}
            >
              Auction & Tournament Schedule
            </h2>
            <p className="mt-2 text-base text-slate-300">
              All events take place in Shrihati. Verified players must attend or confirm
              availability for the 10 January auction.
            </p>
          </div>

          {/* Interactive Segmented Tab Control */}
          <div
            role="tablist"
            aria-label="Schedule phases"
            className="inline-flex rounded-lg border border-white/10 bg-[#060913] p-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'auction'}
              onClick={() => setTab('auction')}
              className={`cursor-pointer whitespace-nowrap shrink-0 rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                tab === 'auction'
                  ? 'bg-[#D4AF37] text-[#060913]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Auction · 10 Jan 2027
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tournament'}
              onClick={() => setTab('tournament')}
              className={`cursor-pointer whitespace-nowrap shrink-0 rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                tab === 'tournament'
                  ? 'bg-[#D4AF37] text-[#060913]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Matches · 13–15 Jan 2027
            </button>
          </div>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-12 lg:items-stretch">
          {/* Custom Architectural SVG/CSS Visual Card for Auction & Matchday */}
          <div className="lg:col-span-4 flex flex-col justify-between rounded-xl border border-white/10 bg-[#060913] p-6">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono-tabular text-[#FACC15]">SEASON 1</span>
                <span>SHRIHATI</span>
              </div>

              {/* Bespoke SVG Gavel & Pitch Graphic */}
              <div className="my-6 flex items-center justify-center rounded-lg border border-white/10 bg-gradient-to-br from-[#0E172A] via-[#060913] to-[#1A1407] p-8">
                <svg
                  viewBox="0 0 180 120"
                  className="h-32 w-full max-w-[200px]"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="splGold" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#FDE68A" />
                      <stop offset="50%" stopColor="#D4AF37" />
                      <stop offset="100%" stopColor="#92701A" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="90"
                    cy="60"
                    r="46"
                    fill="none"
                    stroke="url(#splGold)"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                    opacity="0.6"
                  />
                  <line x1="65" y1="36" x2="65" y2="88" stroke="url(#splGold)" strokeWidth="4" strokeLinecap="round" />
                  <line x1="90" y1="34" x2="90" y2="88" stroke="url(#splGold)" strokeWidth="4" strokeLinecap="round" />
                  <line x1="115" y1="36" x2="115" y2="88" stroke="url(#splGold)" strokeWidth="4" strokeLinecap="round" />
                  <line x1="62" y1="35" x2="88" y2="33" stroke="#F8FAFC" strokeWidth="3" strokeLinecap="round" />
                  <line x1="92" y1="33" x2="118" y2="35" stroke="#F8FAFC" strokeWidth="3" strokeLinecap="round" />
                  <circle cx="132" cy="76" r="10" fill="url(#splGold)" />
                  <path d="M125 71 Q132 76 139 81" stroke="#060913" strokeWidth="1.5" fill="none" />
                </svg>
              </div>

              <h3 className="font-display text-2xl font-bold text-white">
                {tab === 'auction' ? 'Official Player Auction' : 'Three-Day Championship'}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {tab === 'auction'
                  ? 'Every approved applicant enters the official draft table. Team owners bid transparently across specialized player sets.'
                  : 'Eight squads battle across two league groups before Saturday knockout Semi-Finals and the floodlit Grand Final.'}
              </p>
            </div>

            <div className="mt-6 space-y-2.5 border-t border-white/10 pt-5 text-xs text-slate-300">
              <div className="flex items-center gap-2.5">
                <Calendar className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span className="font-mono-tabular">
                  {tab === 'auction' ? 'Sunday, 10 January 2027' : '13 – 15 January 2027'}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>Shrihati Main Cricket Ground & Hall</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Clock className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                <span>Reporting 30 minutes prior to first whistle</span>
              </div>
            </div>
          </div>

          {/* Schedule Rows */}
          <div className="lg:col-span-8 divide-y divide-white/10 rounded-xl border border-white/10 bg-[#060913]">
            {events.map((ev) => (
              <div
                key={`${ev.date}-${ev.title}`}
                className="flex flex-col gap-3 px-6 py-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="sm:w-44 shrink-0">
                  <p className="font-mono-tabular text-sm font-semibold text-[#FACC15]">{ev.time}</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {ev.date} · {ev.stage}
                  </p>
                </div>
                <div className="flex-1">
                  <h4 className="text-base font-semibold text-white">{ev.title}</h4>
                  <p className="mt-1 text-sm text-slate-300">{ev.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
