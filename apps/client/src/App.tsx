import { Suspense, lazy, useEffect, useMemo } from 'react';
import { LAB_ENABLED, wantsLab } from './lab/flag';
import { useT } from './i18n';
import { useGame } from './store/game';
import { useSettings } from './store/settings';
import { sessionStore } from './net/socketTransport';
import { audio } from './audio/AudioManager';
import { GameScene } from './three/GameScene';
import { MainMenu } from './ui/MainMenu';
import { ModeSelect } from './ui/modes/ModeSelect';
import { Celebrations } from './ui/royale/Celebrations';
import { useUi } from './store/ui';
import { Lobby } from './ui/Lobby';
import { GameHUD } from './ui/GameHUD';
import { Btn, useTick } from './ui/common';

// Dev-only Polish Lab: compiled out of production builds (LAB_ENABLED is a build-time constant).
// Party Royale screens are loaded on demand (not part of the start bundle).
const AvatarStudio = lazy(() => import('./ui/royale/AvatarStudio').then((m) => ({ default: m.AvatarStudio })));
const ItemShop = lazy(() => import('./ui/royale/ItemShop').then((m) => ({ default: m.ItemShop })));
const Locker = lazy(() => import('./ui/royale/Locker').then((m) => ({ default: m.Locker })));
const Missions = lazy(() => import('./ui/royale/Missions').then((m) => ({ default: m.Missions })));
const Achievements = lazy(() => import('./ui/royale/Missions').then((m) => ({ default: m.Achievements })));
const Profile = lazy(() => import('./ui/royale/Profile').then((m) => ({ default: m.Profile })));
const PolishLab = LAB_ENABLED ? lazy(() => import('./lab/PolishLab').then((m) => ({ default: m.PolishLab }))) : null;

function Toasts() {
  const toasts = useGame((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} data-testid="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

function ConnectingOverlay() {
  const t = useT();
  const busy = useGame((s) => s.busy);
  const status = useGame((s) => s.status);
  const statusSince = useGame((s) => s.statusSince);
  const connectError = useGame((s) => s.connectError);
  const mode = useGame((s) => s.mode);
  const room = useGame((s) => s.room);
  useTick(500);
  const waiting = mode === 'online' && !room && (busy || status === 'connecting') && !connectError;
  if (connectError) {
    return (
      <div className="connecting" data-testid="connect-error">
        <div className="panel">
          <h2 style={{ margin: 0 }}>⚠️</h2>
          <p>{connectError === 'not_configured' ? t.serverNotConfigured : t.connectionFailed}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            {connectError === 'failed' && (
              <Btn
                variant="blue"
                onClick={() => {
                  useGame.getState().cancelConnect();
                  void useGame.getState().ensureOnline();
                }}
              >
                {t.retry}
              </Btn>
            )}
            <Btn variant="ghost" onClick={() => useGame.getState().cancelConnect()}>
              {t.back}
            </Btn>
          </div>
        </div>
      </div>
    );
  }
  if (!waiting) return null;
  const slow = Date.now() - statusSince > 4000;
  return (
    <div className="connecting" data-testid="connecting">
      <div className="panel">
        <div className="spinner">
          <i />
          <i />
          <i />
          <i />
        </div>
        <b>{t.connecting}</b>
        {slow && <p style={{ color: 'var(--muted)', margin: 0 }}>{t.wakingUp}</p>}
        <Btn variant="ghost" size="small" onClick={() => useGame.getState().cancelConnect()}>
          {t.back}
        </Btn>
      </div>
    </div>
  );
}

function ReconnectBanner() {
  const t = useT();
  const status = useGame((s) => s.status);
  const room = useGame((s) => s.room);
  const mode = useGame((s) => s.mode);
  if (mode !== 'online' || !room || status === 'connected') return null;
  return <div className="reconnect-banner">⚡ {t.reconnecting}</div>;
}

export function App() {
  if (PolishLab && wantsLab())
    return (
      <Suspense fallback={null}>
        <PolishLab />
      </Suspense>
    );
  return <Game />;
}

function Game() {
  const room = useGame((s) => s.room);
  const lang = useSettings((s) => s.lang);
  const inviteCode = useMemo(() => {
    const c = new URLSearchParams(location.search).get('room');
    return c && /^[A-Za-z0-9]{6}$/.test(c) ? c.toUpperCase() : null;
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Refreshing the page keeps you in your room (per-tab reconnect token).
  useEffect(() => {
    if (sessionStore.get()) void useGame.getState().ensureOnline();
  }, []);

  const inRoom = !!room;
  useEffect(() => {
    if (!inRoom) audio.setMusicState('menu');
  }, [inRoom]);

  const screen = useUi((s) => s.screen);
  // Home and the item / profile screens show my avatar on the pedestal; missions / achievements the menu world.
  const sceneMode = !room ? (screen === 'missions' || screen === 'achievements' || screen === 'modes' ? 'menu' : 'studio') : room.phase === 'LOBBY' ? 'lobby' : 'game';

  return (
    <>
      <GameScene mode={sceneMode} />
      <div className="vignette" />
      <div className="ui">
        {!room && screen === 'home' && <MainMenu inviteCode={sessionStore.get() ? null : inviteCode} />}
        {!room && screen === 'modes' && <ModeSelect />}
        <Suspense fallback={null}>
          {!room && screen === 'studio' && <AvatarStudio />}
          {!room && screen === 'shop' && <ItemShop />}
          {!room && screen === 'locker' && <Locker />}
          {!room && screen === 'missions' && <Missions />}
          {!room && screen === 'achievements' && <Achievements />}
          {!room && screen === 'profile' && <Profile />}
        </Suspense>
        {room && room.phase === 'LOBBY' && <Lobby />}
      </div>
      {room && room.phase !== 'LOBBY' && <GameHUD />}
      <ConnectingOverlay />
      <ReconnectBanner />
      <Toasts />
      <Celebrations />
    </>
  );
}
