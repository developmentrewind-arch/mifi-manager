import { MessageSquareText, Router, Wifi } from 'lucide-react';
import { useState } from 'react';

import { Button, Card, Field, Notice, ToggleRow } from '@/components/ui';
import { useAuth } from '@/context/auth';
import { normalizeHost, RouterError } from '@/lib/client';
import { isDeviceSmsAvailable } from '@/lib/device-sms';
import { useColors } from '@/theme';
import { HuaweiPanelView } from '@/views/HuaweiPanelView';
import { SimInboxView } from '@/views/SimInboxView';

export function LoginView() {
  const c = useColors();
  const auth = useAuth();

  const [host, setHost] = useState(auth.host);
  const [username, setUsername] = useState(auth.username || 'admin');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(auth.remember);
  const [showAddress, setShowAddress] = useState(false);
  const [showDeviceSms, setShowDeviceSms] = useState(false);
  const [showHuawei, setShowHuawei] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = username.trim().length > 0 && password.length > 0;
  const nativeSmsReady = isDeviceSmsAvailable();

  if (showDeviceSms) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: c.bg, color: c.text }}>
        <SimInboxView
          standaloneDeviceOnly
          onBack={() => setShowDeviceSms(false)}
          onNavigate={() => setShowDeviceSms(false)}
        />
      </div>
    );
  }

  if (showHuawei) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: c.bg, color: c.text }}>
        <HuaweiPanelView onBack={() => setShowHuawei(false)} />
      </div>
    );
  }

  async function submit() {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(
        { host: normalizeHost(host), username: username.trim(), password },
        remember
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.');
      if (err instanceof RouterError && err.kind === 'network') setShowAddress(true);
      setBusy(false);
    }
  }

  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center px-5 py-8"
      style={{ backgroundColor: c.bg }}
    >
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            className="flex h-[72px] w-[72px] items-center justify-center rounded-[22px] shadow-sm"
            style={{ backgroundColor: c.accent }}
          >
            <div className="flex h-[30px] items-end gap-1">
              {[0.4, 0.6, 0.8, 1].map((h) => (
                <div
                  key={h}
                  style={{
                    width: 6,
                    height: 30 * h,
                    borderRadius: 2,
                    backgroundColor: c.onAccent,
                  }}
                />
              ))}
            </div>
          </div>
          <div>
            <h1 className="text-[26px] font-bold tracking-tight" style={{ color: c.text }}>
              MiFi Manager
            </h1>
            <p className="text-[15px]" style={{ color: c.sub }}>
              M6 Auto-APN &amp; Modem Diagnostic Studio
            </p>
          </div>
        </div>

        {auth.notice && !error ? <Notice tone="warn">{auth.notice}</Notice> : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}

        <Card className="flex flex-col gap-4">
          <Field
            label="Username"
            value={username}
            onChangeText={setUsername}
            disabled={busy}
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secret
            disabled={busy}
            onSubmit={submit}
          />
          <ToggleRow
            title="Remember me"
            detail="Stay signed in in this browser until the router rejects the password."
            value={remember}
            onValueChange={setRemember}
            disabled={busy}
          />
          {showAddress ? (
            <Field
              label="Router address"
              value={host}
              onChangeText={setHost}
              placeholder="192.168.100.1"
              disabled={busy}
            />
          ) : null}
          <Button
            title="Sign in"
            onPress={submit}
            loading={busy}
            disabled={!canSubmit}
          />
        </Card>

        <div className="flex flex-col gap-2.5">
          <Button
            title="Huawei E5586 / HiLink (192.168.8.1)"
            variant="secondary"
            icon={<Router className="h-4.5 w-4.5" />}
            onPress={() => setShowHuawei(true)}
          />
          {nativeSmsReady ? (
            <Button
              title="Baca SIM & SMS HP (Android)"
              variant="secondary"
              icon={<MessageSquareText className="h-4.5 w-4.5" />}
              onPress={() => setShowDeviceSms(true)}
            />
          ) : null}
        </div>

        <div className="flex flex-col items-center gap-2.5 text-center">
          {!showAddress ? (
            <button
              type="button"
              onClick={() => setShowAddress(true)}
              className="cursor-pointer text-sm font-semibold hover:underline"
              style={{ color: c.accent }}
            >
              Router address: {normalizeHost(host)}
            </button>
          ) : null}
          <div className="flex items-center gap-1.5 text-[13px]" style={{ color: c.faint }}>
            <Wifi className="h-3.5 w-3.5" />
            <span>Connect to the hotspot&apos;s Wi-Fi before signing in</span>
          </div>
        </div>
      </div>
    </div>
  );
}
