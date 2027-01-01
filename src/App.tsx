import { useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuctionRoom } from './components/AuctionRoom.tsx';
import { Footer } from './components/Footer.tsx';
import { HeroSection } from './components/HeroSection.tsx';
import { Navbar, type ScreenId } from './components/Navbar.tsx';
import { RegistrationSection } from './components/RegistrationSection.tsx';
import { RegistrationSuccess } from './components/RegistrationSuccess.tsx';
import { ScheduleSection } from './components/ScheduleSection.tsx';
import { StatusTrackerSection } from './components/StatusTrackerSection.tsx';
import { TournamentSection } from './components/TournamentSection.tsx';
import { fetchPublicConfig } from './lib/api.ts';
import type { PublicAppConfig, PublicRegistrationReceipt } from './types/spl.ts';

const DEFAULT_CONFIG: PublicAppConfig = {
  upiId: 'mandeepbaishyalive@okaxis',
  upiName: 'Mandeep Baishya',
  feeAmountInr: 50,
  turnstileSiteKey: null,
  supabaseEnabled: false,
};

function pathToScreen(pathname: string): ScreenId {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/auction')) return 'auction';
  if (pathname.startsWith('/register')) return 'register';
  if (pathname.startsWith('/tournament')) return 'tournament';
  if (pathname.startsWith('/schedule')) return 'schedule';
  if (pathname.startsWith('/status')) return 'status';
  return 'home';
}

function screenToPath(screen: ScreenId): string {
  return screen === 'home' ? '/' : `/${screen}`;
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>(() =>
    pathToScreen(window.location.pathname)
  );
  const [config, setConfig] = useState<PublicAppConfig>(DEFAULT_CONFIG);
  const [receipt, setReceipt] = useState<PublicRegistrationReceipt | null>(null);
  const [statusPrefillId, setStatusPrefillId] = useState<string>('');

  // Admin session held strictly in React memory so it works across /admin and /auction
  const [adminToken, setAdminToken] = useState<string>('');
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [adminInitialTab, setAdminInitialTab] = useState<'registrations' | 'logs' | 'backups' | undefined>(
    undefined
  );

  useEffect(() => {
    fetchPublicConfig()
      .then((data) => setConfig(data))
      .catch(() => {
        // Keep defaults if config endpoint unavailable
      });

    const handlePopState = () => {
      setActiveScreen(pathToScreen(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (screen: ScreenId) => {
    setActiveScreen(screen);
    const targetPath = screenToPath(screen);
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRegistrationSuccess = (newReceipt: PublicRegistrationReceipt) => {
    setReceipt(newReceipt);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCheckStatusFromReceipt = (regId: string) => {
    setStatusPrefillId(regId);
    navigate('status');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#060913] text-[#F8FAFC]">
      <Navbar activeScreen={activeScreen} onNavigate={navigate} />

      <main className="flex-1">
        {activeScreen === 'home' && <HeroSection onNavigate={navigate} />}

        {activeScreen === 'tournament' && <TournamentSection />}

        {activeScreen === 'schedule' && <ScheduleSection />}

        {activeScreen === 'auction' && (
          <AuctionRoom
            adminToken={adminToken}
            adminEmail={adminEmail}
            onOpenAdmin={() => {
              setAdminInitialTab(undefined);
              navigate('admin');
            }}
            onOpenBackups={() => {
              setAdminInitialTab('backups');
              navigate('admin');
            }}
          />
        )}

        {activeScreen === 'register' &&
          (receipt ? (
            <RegistrationSuccess
              receipt={receipt}
              onCheckStatus={handleCheckStatusFromReceipt}
              onRegisterAnother={() => {
                setReceipt(null);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : (
            <RegistrationSection config={config} onSuccess={handleRegistrationSuccess} />
          ))}

        {activeScreen === 'status' && (
          <StatusTrackerSection prefillRegistrationId={statusPrefillId} />
        )}

        {activeScreen === 'admin' && (
          <AdminDashboard
            adminToken={adminToken}
            adminEmail={adminEmail}
            initialTab={adminInitialTab}
            onAuthSuccess={(token, email) => {
              setAdminToken(token);
              setAdminEmail(email);
            }}
            onSignOut={() => {
              setAdminToken('');
              setAdminEmail('');
              setAdminInitialTab(undefined);
            }}
          />
        )}
      </main>

      <Footer onNavigate={navigate} />
    </div>
  );
}
