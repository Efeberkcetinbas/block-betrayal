import { useEffect, useState } from 'react';
import { ACHIEVEMENTS, sanitizeName } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { Btn } from './common';
import { useUi, type Screen } from '../store/ui';
import { useRT } from './royale/text';
import { usePT } from './royale/progressText';
import { PlayerCard } from './royale/PlayerCard';
import { CoinBadge } from './royale/common';
import { useProfile } from '../store/profile';
import { questDef } from '../data/rewards';
import { data } from '../data';
import { HowToModal, JoinModal, PracticeModal, SettingsModal, Tutorial } from './Modals';
import { useMT } from './modes/modeText';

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

function dismissHint(id: string) {
  void data.tx.transact((d) => {
    d.prefs[`hint:${id}`] = true;
  });
}

function NavTile({ id, icon, label, sub, color, badge }: { id: Screen; icon: string; label: string; sub: string; color: string; badge?: number }) {
  return (
    <button className={`nav-tile ${color}`} onClick={() => useUi.getState().go(id)} data-testid={`btn-${id}`}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-text">
        <b>{label}</b>
        <small>{sub}</small>
      </span>
      {!!badge && <span className="nav-badge">{badge}</span>}
    </button>
  );
}

export function MainMenu({ inviteCode }: { inviteCode: string | null }) {
  const t = useT();
  const mt = useMT();
  const rt = useRT();
  const name = useSettings((s) => s.name);
  const lang = useSettings((s) => s.lang);
  const tutorialSeen = useSettings((s) => s.tutorialSeen);
  const set = useSettings((s) => s.set);
  const busy = useGame((s) => s.busy);
  const [modal, setModal] = useState<ModalKind>(inviteCode ? 'join' : null);
  const [nameError, setNameError] = useState(false);
  const [showTut, setShowTut] = useState(false);
  const pt = usePT();
  const save = useProfile((p) => p.save);
  const claimable = [...(save.quests.daily.period === new Date().toISOString().slice(0, 10) ? save.quests.daily.list : []), ...save.quests.weekly.list].filter((q) => !q.claimed && q.progress >= (questDef(q.id)?.goal ?? Infinity)).length;
  const achTotal = ACHIEVEMENTS.length;
  const achGot = ACHIEVEMENTS.filter((a) => (save.achievements[a.id]?.tier ?? 0) > 0).length;
  // Onboarding hints (one at a time, dismissed for good; stored in the demo save).
  const hint = !tutorialSeen
    ? null
    : claimable && !save.prefs['hint:missions']
      ? { id: 'missions', text: pt.home.hintMissions }
      : !save.prefs['hint:shop'] && Object.keys(save.inventory.owned).length === 0
        ? { id: 'shop', text: pt.home.hintShop }
        : !save.prefs['hint:studio'] && save.stats.matches >= 1
          ? { id: 'studio', text: pt.home.hintStudio }
          : null;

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
    <div className="home" data-testid="home">
      <header className="home-top">
        <PlayerCard onClick={() => useUi.getState().go('profile')} />
        <div className="home-top-right">
          <CoinBadge />
          <button className="icon-btn" onClick={() => setModal('settings')} data-testid="btn-settings" aria-label={t.settings} title={t.settings}>
            ⚙️
          </button>
        </div>
      </header>
      <div className="home-left">
        <div className="logo home-logo">
          <Word text="BLOCK" cls="w1" />
          <Word text="BETRAYAL" cls="w2" />
          <div className="tagline">{t.tagline}</div>
        </div>
        <div className="menu-card panel play-card">
          <h2 className="play-h">{pt.home.play}</h2>
          <button className="play-modes" onClick={() => useUi.getState().go('modes')} data-testid="btn-play">
            <span className="pm-main">▶ {mt.play}</span>
            <span className="pm-sub">{mt.playSub} · Classic · Chaos · Brawl Royale · Team · Speed · Power-Up · Madness · Tournament · Infection</span>
          </button>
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
        </div>
      </div>
      <nav className="home-nav" aria-label="menu">
        <NavTile id="studio" icon="🧍" label={rt.studio} sub={pt.home.studioSub} color="blue" />
        <NavTile id="shop" icon="🛒" label={rt.shop} sub={pt.home.shopSub} color="orange" />
        <NavTile id="locker" icon="🎒" label={rt.locker} sub={pt.home.lockerSub} color="green" />
        <NavTile id="missions" icon="🎯" label={rt.missions} sub={pt.home.missionsSub(claimable)} color="violet" badge={claimable} />
        <NavTile id="achievements" icon="🏆" label={rt.achievements} sub={pt.home.achievementsSub(achGot, achTotal)} color="gold" />
        <NavTile id="profile" icon="👤" label={rt.profile} sub={pt.home.profileSub} color="teal" />
      </nav>
      {hint && (
        <div className="home-hint" data-testid="home-hint">
          <span>💡 {hint.text}</span>
          <button className="btn small blue" onClick={() => dismissHint(hint.id)}>
            {pt.home.gotIt}
          </button>
        </div>
      )}
      <footer className="home-foot">
        <button className="link-btn" onClick={() => setModal('howto')}>
          ❓ {t.howToPlay}
        </button>
        <div className="lang-toggle" aria-label={t.language}>
          <button className={lang === 'tr' ? 'on' : ''} onClick={() => set({ lang: 'tr' })}>
            TR
          </button>
          <button className={lang === 'en' ? 'on' : ''} onClick={() => set({ lang: 'en' })}>
            EN
          </button>
        </div>
        <span className="version">v0.2.0 · 2–10 · {pt.home.demo}</span>
      </footer>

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
