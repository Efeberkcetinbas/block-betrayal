import { useEffect, useState } from 'react';
import { C2S, MAP_IDS, WORLDS, type MapChoice, type RoomSummary } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { graphics, useSettings } from '../store/settings';
import { Btn, Modal, Seg } from './common';

export function JoinModal({ initialCode, onClose }: { initialCode?: string; onClose: () => void }) {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  const [code, setCode] = useState(initialCode ?? '');
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const joinRoom = useGame((s) => s.joinRoom);
  const busy = useGame((s) => s.busy);

  const refresh = async () => {
    const ok = await useGame.getState().ensureOnline();
    if (!ok) return setRooms([]);
    const r = await useGame.getState().request<RoomSummary[]>(C2S.listRooms, {}, true);
    setRooms(r.ok ? r.data : []);
  };
  useEffect(() => {
    if (!initialCode) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const join = async (c: string) => {
    if (await joinRoom(c)) onClose();
  };

  return (
    <Modal title={t.joinRoom} onClose={onClose} testId="join-modal">
      <div className="field">
        <label>{t.roomCode}</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input code"
            data-testid="join-code"
            value={code}
            maxLength={6}
            autoFocus
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && join(code)}
            placeholder="ABC123"
          />
          <Btn variant="orange" disabled={code.length !== 6 || busy} onClick={() => join(code)} data-testid="join-submit">
            {t.join}
          </Btn>
        </div>
      </div>
      <h3 style={{ marginTop: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, letterSpacing: '0.14em', color: 'var(--muted)' }}>{t.openRooms.toUpperCase()}</span>
        <Btn variant="ghost" size="small" onClick={refresh}>
          ↻ {t.refresh}
        </Btn>
      </h3>
      <div className="room-list">
        {rooms === null && <div className="empty">…</div>}
        {rooms?.length === 0 && <div className="empty">{t.noRooms}</div>}
        {rooms?.map((r) => (
          <div className="room-item" key={r.code}>
            <span className="code">{r.code}</span>
            <span className="meta">
              {r.hostName} · {r.playerCount}/{r.maxPlayers} · {r.mapId === 'random' ? t.randomMap : WORLDS[r.mapId].name[lang]} · {r.inGame ? t.inGame : t.inLobby}
            </span>
            <Btn variant="blue" size="small" disabled={busy || r.playerCount >= r.maxPlayers} onClick={() => join(r.code)}>
              {t.join}
            </Btn>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function PracticeModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  const [bots, setBots] = useState(4);
  const [map, setMap] = useState<MapChoice>('random');
  const startPractice = useGame((s) => s.startPractice);
  return (
    <Modal
      title={t.practiceTitle}
      onClose={onClose}
      testId="practice-modal"
      actions={
        <>
          <Btn variant="ghost" onClick={onClose}>
            {t.back}
          </Btn>
          <Btn
            variant="orange"
            data-testid="practice-start"
            onClick={() => {
              startPractice(bots, { map, gridSize: 'auto' });
              onClose();
            }}
          >
            {t.start}
          </Btn>
        </>
      }
    >
      <p>{t.practiceHint}</p>
      <div className="setting-row">
        <span>
          {t.botCount}: <b>{bots}</b>
        </span>
        <div className="ctl">
          <input className="slider" type="range" min={1} max={9} value={bots} onChange={(e) => setBots(Number(e.target.value))} data-testid="practice-bots" />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.map}</span>
        <div className="ctl">
          <select className="select" value={map} onChange={(e) => setMap(e.target.value as MapChoice)}>
            <option value="random">🎲 {t.randomMap}</option>
            {MAP_IDS.map((id) => (
              <option key={id} value={id}>
                {WORLDS[id].name[lang]}
              </option>
            ))}
          </select>
        </div>
      </div>
    </Modal>
  );
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useSettings();
  const slider = (key: 'master' | 'music' | 'sfx' | 'ambient' | 'ui' | 'character' | 'announcer', label: string) => (
    <div className="setting-row">
      <span>{label}</span>
      <div className="ctl">
        <input className="slider" type="range" min={0} max={1} step={0.05} value={s[key]} onChange={(e) => s.set({ [key]: Number(e.target.value) })} />
      </div>
    </div>
  );
  return (
    <Modal title={t.settings} onClose={onClose} actions={<Btn onClick={onClose}>{t.close}</Btn>}>
      <div className="setting-row">
        <span>{t.language}</span>
        <div className="ctl">
          <Seg value={s.lang} options={[{ value: 'tr', label: 'Türkçe' }, { value: 'en', label: 'English' }]} onChange={(lang) => s.set({ lang })} />
        </div>
      </div>
      <div className="setting-section">{t.audioSection}</div>
      {slider('master', `${t.volume} — ${t.master}`)}
      {slider('music', t.music)}
      {slider('sfx', t.sfx)}
      {slider('ambient', t.ambient)}
      {slider('ui', t.uiVol)}
      {slider('character', t.characterVol)}
      {slider('announcer', t.announcerVol)}
      <div className="setting-section">{t.graphicsSection}</div>
      <div className="setting-row">
        <span>{t.quality}</span>
        <div className="ctl">
          <Seg
            value={s.quality}
            options={(['low', 'medium', 'high', 'ultra'] as const).map((v) => ({ value: v, label: t.qualities[v] }))}
            onChange={(quality) => s.set({ quality, shadows: null })}
            testId="set-quality"
          />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.autoResolution}</span>
        <div className="ctl">
          <Seg value={s.autoResolution} options={[{ value: true, label: t.on }, { value: false, label: t.off }]} onChange={(autoResolution) => s.set({ autoResolution })} testId="set-auto-res" />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.shadows}</span>
        <div className="ctl">
          <Seg value={graphics(s).shadows} options={[{ value: true, label: t.on }, { value: false, label: t.off }]} onChange={(shadows) => s.set({ shadows })} />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.particles}</span>
        <div className="ctl">
          <Seg value={s.particles} options={[{ value: true, label: t.on }, { value: false, label: t.off }]} onChange={(particles) => s.set({ particles })} />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.cameraFx}</span>
        <div className="ctl">
          <Seg value={s.cameraFx} options={[{ value: true, label: t.on }, { value: false, label: t.off }]} onChange={(cameraFx) => s.set({ cameraFx })} testId="set-camera-fx" />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.trails}</span>
        <div className="ctl">
          <Seg value={s.trails} options={[{ value: true, label: t.on }, { value: false, label: t.off }]} onChange={(trails) => s.set({ trails })} testId="set-trails" />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.joySensitivity}</span>
        <div className="ctl">
          <input
            className="slider"
            type="range"
            min={0.6}
            max={1.6}
            step={0.1}
            value={s.joySensitivity}
            data-testid="set-joy-sensitivity"
            onChange={(e) => s.set({ joySensitivity: Number(e.target.value) })}
          />
          <span className="val">{s.joySensitivity.toFixed(1)}×</span>
        </div>
      </div>
      <div className="setting-section">{t.accessibilitySection}</div>
      <div className="setting-row">
        <span>{t.reducedMotion}</span>
        <div className="ctl">
          <Seg value={s.reducedMotion} options={[{ value: false, label: t.off }, { value: true, label: t.on }]} onChange={(reducedMotion) => s.set({ reducedMotion })} testId="set-reduced-motion" />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.reducedFlashing}</span>
        <div className="ctl">
          <Seg value={s.reducedFlashing} options={[{ value: false, label: t.off }, { value: true, label: t.on }]} onChange={(reducedFlashing) => s.set({ reducedFlashing })} testId="set-reduced-flashing" />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.hints}</span>
        <div className="ctl">
          <Seg value={s.hints} options={[{ value: false, label: t.off }, { value: true, label: t.on }]} onChange={(hints) => s.set({ hints })} testId="set-hints" />
        </div>
      </div>
      <div className="setting-row">
        <span>{t.showFps}</span>
        <div className="ctl">
          <Seg value={s.showFps} options={[{ value: false, label: t.off }, { value: true, label: t.on }]} onChange={(showFps) => s.set({ showFps })} testId="set-show-fps" />
        </div>
      </div>
      <div className="setting-row">
        <span />
        <div className="ctl">
          <Btn variant="ghost" size="small" onClick={() => s.set({ tutorialSeen: false })}>
            {t.showTutorial}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}

const ICONS = ['🕵️', '🗺️', '💥', '🏆'];

export function HowToModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  return (
    <Modal title={t.howToPlay} onClose={onClose} actions={<Btn onClick={onClose}>{t.close}</Btn>}>
      <div className="howto-list">
        {t.tut.map((s, i) => (
          <div className="tut-step" key={i}>
            <div className="tut-icon">{ICONS[i]}</div>
            <div>
              <b>{s.t}</b>
              <p>{s.b}</p>
            </div>
          </div>
        ))}
      </div>
      <h3 style={{ marginTop: 18 }}>{t.controls}</h3>
      <div className="kbd-note">{t.controlsPc}</div>
      <div className="kbd-note">{t.controlsMobile}</div>
    </Modal>
  );
}

export function Tutorial({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [i, setI] = useState(0);
  const step = t.tut[i];
  const last = i === t.tut.length - 1;
  return (
    <Modal
      title={`${t.howToPlay} · ${i + 1}/${t.tut.length}`}
      onClose={onDone}
      testId="tutorial"
      actions={
        <>
          <Btn variant="ghost" onClick={onDone} data-testid="tutorial-skip">
            {t.skip}
          </Btn>
          <Btn variant="orange" onClick={() => (last ? onDone() : setI(i + 1))}>
            {last ? t.gotIt : t.next}
          </Btn>
        </>
      }
    >
      <div className="tut-step">
        <div className="tut-icon">{ICONS[i]}</div>
        <div>
          <b style={{ fontSize: 18 }}>{step.t}</b>
          <p>{step.b}</p>
        </div>
      </div>
      <div className="tut-dots">
        {t.tut.map((_, j) => (
          <i key={j} className={j === i ? 'on' : ''} />
        ))}
      </div>
    </Modal>
  );
}
