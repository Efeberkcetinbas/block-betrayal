import { useRT } from './royale/text';
import { useEffect, useState } from 'react';
import { sanitizeName } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { Btn } from './common';
import { useUi } from '../store/ui';
import { HowToModal, JoinModal, PracticeModal, SettingsModal, Tutorial } from './Modals';

type ModalKind = null | 'join' | 'practice' | 'settings' | 'howto';

const Word = ({ text, cls }: { text: string; cls: string }) => (
  <span className={`word ${cls}`}>
    {[...text].map((ch, i) => (
      <span key={i} style={{ animationDelay: `${i * 0.09}s` }}>
        {ch}
      </span>
    ))}
  </span>
);

export function MainMenu({ inviteCode }: { inviteCode: string | null }) {
  const t = useT();
  const rt = useRT();
  const name = useSettings((s) => s.name);
  const lang = useSettings((s) => s.lang);
  const tutorialSeen = useSettings((s) => s.tutorialSeen);
  const set = useSettings((s) => s.set);
  const busy = useGame((s) => s.busy);
  const [modal, setModal] = useState<ModalKind>(inviteCode ? 'join' : null);
  const [nameError, setNameError] = useState(false);
  const [showTut, setShowTut] = useState(false);

  useEffect(() => {
    if (!tutorialSeen) setShowTut(true);
  }, [tutorialSeen]);

  const requireName = (fn: () => void) => () => {
    if (!sanitizeName(name)) {
      setNameError(true);
      useGame.getState().toast(t.enterName, 'error');
      document.getElementById('nick')?.focus();
      return;
    }
    setNameError(false);
    fn();
  };

  return (
    <div className="menu">
      <div className="logo">
        <Word text="BLOCK" cls="w1" />
        <Word text="BETRAYAL" cls="w2" />
        <div className="tagline">{t.tagline}</div>
      </div>
      <div className="menu-card panel">
        <div className="field">
          <label htmlFor="nick">{t.nickname}</label>
          <input
            id="nick"
            data-testid="nickname"
            className="input"
            style={nameError ? { borderColor: 'var(--red)' } : undefined}
            value={name}
            maxLength={16}
            placeholder={t.nicknamePh}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <Btn variant="orange" size="big" disabled={busy} onClick={requireName(() => useGame.getState().quickPlay())} data-testid="btn-quickplay">
          ⚡ {t.quickPlay}
        </Btn>
        <div className="row">
          <Btn disabled={busy} onClick={requireName(() => useGame.getState().createRoom({ isPrivate: true }))} data-testid="btn-create">
            {t.createRoom}
          </Btn>
          <Btn variant="blue" disabled={busy} onClick={requireName(() => setModal('join'))} data-testid="btn-join">
            {t.joinRoom}
          </Btn>
        </div>
        <Btn variant="green" onClick={requireName(() => setModal('practice'))} data-testid="btn-practice">
          🤖 {t.practice}
        </Btn>
        <div className="row">
          <Btn variant="blue" onClick={() => useUi.getState().go('studio')} data-testid="btn-studio">
            🧍 STUDIO
          </Btn>
          <Btn variant="orange" onClick={() => useUi.getState().go('shop')} data-testid="btn-shop">
            🛒 SHOP
          </Btn>
          <Btn variant="green" onClick={() => useUi.getState().go('locker')} data-testid="btn-locker">
            🎒 LOCKER
          </Btn>
        </div>
        <div className="row">
          <Btn variant="ghost" size="small" onClick={() => useUi.getState().go('missions')} data-testid="btn-missions">
            🎯 {rt.missions}
          </Btn>
          <Btn variant="ghost" size="small" onClick={() => useUi.getState().go('achievements')} data-testid="btn-achievements">
            🏆 {rt.achievements}
          </Btn>
        </div>
        <div className="row">
          <Btn variant="ghost" size="small" onClick={() => setModal('howto')}>
            ❓ {t.howToPlay}
          </Btn>
          <Btn variant="ghost" size="small" onClick={() => setModal('settings')} data-testid="btn-settings">
            ⚙️ {t.settings}
          </Btn>
        </div>
      </div>
      <div className="menu-footer">
        <div className="lang-toggle" aria-label={t.language}>
          <button className={lang === 'tr' ? 'on' : ''} onClick={() => set({ lang: 'tr' })}>
            TR
          </button>
          <button className={lang === 'en' ? 'on' : ''} onClick={() => set({ lang: 'en' })}>
            EN
          </button>
        </div>
        <span className="version">v0.1.0 · 2–10 players</span>
      </div>

      {modal === 'join' && <JoinModal initialCode={inviteCode ?? undefined} onClose={() => setModal(null)} />}
      {modal === 'practice' && <PracticeModal onClose={() => setModal(null)} />}
      {modal === 'settings' && <SettingsModal onClose={() => setModal(null)} />}
      {modal === 'howto' && <HowToModal onClose={() => setModal(null)} />}
      {showTut && modal === null && (
        <Tutorial
          onDone={() => {
            setShowTut(false);
            set({ tutorialSeen: true });
          }}
        />
      )}
    </div>
  );
}
