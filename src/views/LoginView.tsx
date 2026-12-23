import { Cpu, Radio, Wifi } from 'lucide-react';
import { useState } from 'react';

import { Button, Card, Field, Notice, ToggleRow } from '@/components/ui';
import { useAuth } from '@/context/auth';
import { type ConnectionMode, normalizeHost, RouterError } from '@/lib/client';
import { useColors } from '@/theme';

export function LoginView() {
  const c = useColors();
  const auth = useAuth();

  const [mode, setMode] = useState<ConnectionMode>(auth.mode);
  const [host, setHost] = useState(auth.host);
  const [username, setUsername] = useState(auth.username || 'admin');
  const [password, setPassword] = useState('admin');
  const [remember, setRemember] = useState(auth.remember);
  const [showAddress, setShowAddress] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = username.trim().length > 0 && password.length > 0;

  async function submit() {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(
        { host: normalizeHost(host), username: username.trim(), password, mode },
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

        {/* Mode selector */}
        <div
          className="grid grid-cols-2 gap-1.5 rounded-[16px] border p-1.5"
          style={{ backgroundColor: c.card, borderColor: c.border }}
        >
          <button
            type="button"
            onClick={() => {
              setMode('simulator');
              setError(null);
            }}
            className="flex cursor-pointer items-center justify-center gap-2 rounded-[12px] px-3 py-2 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: mode === 'simulator' ? c.accent : 'transparent',
              color: mode === 'simulator' ? c.onAccent : c.sub,
            }}
          >
            <Cpu className="h-3.5 w-3.5" />
            M6 Demo Simulator
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('direct');
              setShowAddress(true);
              setError(null);
            }}
            className="flex cursor-pointer items-center justify-center gap-2 rounded-[12px] px-3 py-2 text-xs font-semibold transition-colors"
            style={{
              backgroundColor: mode === 'direct' ? c.accent : 'transparent',
              color: mode === 'direct' ? c.onAccent : c.sub,
            }}
          >
            <Radio className="h-3.5 w-3.5" />
            Live Router HTTP
          </button>
        </div>

        {mode === 'simulator' ? (
          <Notice>
            Interactive Virtual M6 Hotspot ready (<span className="font-mono">admin / admin</span>).
            All router APIs, Auto-APN detection, RF diagnostics, charts, and backups run live.
          </Notice>
        ) : null}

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
          {showAddress || mode === 'direct' ? (
            <Field
              label="Router address"
              value={host}
              onChangeText={setHost}
              placeholder="192.168.100.1"
              disabled={busy}
            />
          ) : null}
          <Button
            title={mode === 'simulator' ? 'Launch M6 Studio & Dashboard' : 'Sign in to router'}
            onPress={submit}
            loading={busy}
            disabled={!canSubmit}
          />
        </Card>

        <div className="flex flex-col items-center gap-2.5 text-center">
          {!showAddress && mode !== 'direct' ? (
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
            <span>
              {mode === 'direct'
                ? 'Connect to the hotspot Wi-Fi before signing in over HTTP'
                : 'Switch to Live Router HTTP anytime when connected to your pocket MiFi'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
