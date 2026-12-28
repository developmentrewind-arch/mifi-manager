import { Activity, Home, MessageSquareText, Settings, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ToastProvider } from '@/components/toast';
import { AuthProvider, useAuth } from '@/context/auth';
import { getSmsUnreadCount, onSmsUnreadChange } from '@/lib/sms';
import { useColors } from '@/theme';
import { DeviceDetailView } from '@/views/DeviceDetailView';
import { DevicesView } from '@/views/DevicesView';
import { HistoryView } from '@/views/HistoryView';
import { HomeView } from '@/views/HomeView';
import { LoginView } from '@/views/LoginView';
import { ModemStudioView } from '@/views/ModemStudioView';
import { SecurityView } from '@/views/SecurityView';
import {
  ApnView,
  ConnectionView,
  LanView,
  MobileView,
  WifiShareView,
  WifiView,
} from '@/views/SettingsNetworkViews';
import {
  AboutView,
  AlertsView,
  BackupView,
  DeviceInfoView,
  PasswordView,
} from '@/views/SettingsSystemViews';
import { SettingsView } from '@/views/SettingsView';
import { SignalFinderView } from '@/views/SignalFinderView';
import { SimInboxView } from '@/views/SimInboxView';

type TabRoute = '/' | '/devices' | '/sms' | '/studio' | '/settings';

function isTabRoute(route: string): route is TabRoute {
  return (
    route === '/' ||
    route === '/devices' ||
    route === '/sms' ||
    route === '/studio' ||
    route === '/settings'
  );
}

function AppShell() {
  const c = useColors();
  const { status, host } = useAuth();
  const [history, setHistory] = useState<string[]>(['/']);
  const [deviceParams, setDeviceParams] = useState<{ mac: string; online: boolean } | null>(null);
  const [unreadSms, setUnreadSms] = useState<number>(() => getSmsUnreadCount());

  const route = history[history.length - 1] ?? '/';

  useEffect(() => onSmsUnreadChange(setUnreadSms), []);

  useEffect(() => {
    document.body.style.backgroundColor = c.bg;
    document.body.style.color = c.text;
  }, [c.bg, c.text]);

  function navigate(next: string) {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    if (isTabRoute(next)) {
      setHistory([next]);
    } else {
      setHistory((prev) => [...prev, next]);
    }
  }

  function goBack() {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : ['/']));
  }

  if (status === 'loading') {
    return <div className="min-h-screen" style={{ backgroundColor: c.bg }} />;
  }

  if (status === 'signedOut') {
    return <LoginView />;
  }

  const activeTab: TabRoute = isTabRoute(route)
    ? route
    : route.startsWith('/device/')
      ? '/devices'
      : route === '/studio'
        ? '/studio'
        : route.startsWith('/settings') || route === '/security'
          ? '/settings'
          : '/';

  return (
    <div className="min-h-screen" style={{ backgroundColor: c.bg, color: c.text }}>
      {/* Top Bar */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur-md"
        style={{ backgroundColor: `${c.card}E6`, borderColor: c.border }}
      >
        <div className="mx-auto flex h-13 max-w-2xl items-center justify-between px-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex cursor-pointer items-center gap-2.5"
          >
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{ backgroundColor: c.accent }}
            >
              <div className="flex h-3.5 items-end gap-[2px]">
                {[0.4, 0.65, 0.85, 1].map((h) => (
                  <div
                    key={h}
                    style={{
                      width: 2.5,
                      height: 14 * h,
                      borderRadius: 1,
                      backgroundColor: c.onAccent,
                    }}
                  />
                ))}
              </div>
            </div>
            <span className="text-sm font-bold tracking-tight" style={{ color: c.text }}>
              MiFi Manager
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/studio')}
            className="flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-opacity hover:opacity-85"
            style={{ backgroundColor: c.accentSoft, color: c.accent }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: c.success }}
            />
            <span>{host}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main>
        {route === '/' && <HomeView onNavigate={navigate} />}
        {route === '/devices' && (
          <DevicesView
            onSelectDevice={(mac, online) => {
              setDeviceParams({ mac, online });
              navigate(`/device/${mac}`);
            }}
          />
        )}
        {route === '/sms' && <SimInboxView onNavigate={navigate} />}
        {route === '/studio' && <ModemStudioView onNavigate={navigate} />}
        {route === '/settings' && <SettingsView onNavigate={navigate} />}

        {route.startsWith('/device/') && deviceParams && (
          <DeviceDetailView
            mac={deviceParams.mac}
            online={deviceParams.online}
            onBack={goBack}
          />
        )}
        {route === '/history' && <HistoryView onBack={goBack} />}
        {route === '/signal' && <SignalFinderView onBack={goBack} />}
        {route === '/security' && <SecurityView onBack={goBack} onNavigate={navigate} />}

        {route === '/settings/wifi' && <WifiView onBack={goBack} onNavigate={navigate} />}
        {route === '/settings/wifi-share' && <WifiShareView onBack={goBack} />}
        {route === '/settings/mobile' && <MobileView onBack={goBack} />}
        {route === '/settings/apn' && <ApnView onBack={goBack} onNavigate={navigate} />}
        {route === '/settings/connection' && <ConnectionView onBack={goBack} />}
        {route === '/settings/lan' && <LanView onBack={goBack} />}
        {route === '/settings/device-info' && <DeviceInfoView onBack={goBack} />}
        {route === '/settings/password' && <PasswordView onBack={goBack} />}
        {route === '/settings/alerts' && <AlertsView onBack={goBack} />}
        {route === '/settings/backup' && <BackupView onBack={goBack} />}
        {route === '/settings/about' && <AboutView onBack={goBack} />}
      </main>

      {/* Bottom Tab Bar */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 border-t backdrop-blur-md"
        style={{ backgroundColor: `${c.card}F2`, borderColor: c.border }}
      >
        <div className="mx-auto grid h-16 max-w-2xl grid-cols-5">
          {(
            [
              { route: '/', label: 'Home', icon: Home },
              { route: '/devices', label: 'Devices', icon: Smartphone },
              { route: '/sms', label: 'SIM', icon: MessageSquareText },
              { route: '/studio', label: 'M6 Studio', icon: Activity },
              { route: '/settings', label: 'Settings', icon: Settings },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.route;
            const showBadge = tab.route === '/sms' && unreadSms > 0;
            return (
              <button
                key={tab.route}
                type="button"
                onClick={() => navigate(tab.route)}
                className="relative flex cursor-pointer flex-col items-center justify-center gap-1 transition-colors"
                style={{ color: active ? c.accent : c.faint }}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} />
                  {showBadge ? (
                    <span
                      className="absolute -right-2 -top-1.5 flex min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-4 text-white"
                      style={{ backgroundColor: c.danger }}
                    >
                      {unreadSms > 9 ? '9+' : unreadSms}
                    </span>
                  ) : null}
                </div>
                <span className="text-[11px] font-semibold">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;
