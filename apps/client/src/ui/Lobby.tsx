import { EmoteButton } from './royale/EmoteButton';
import { bannerStyle } from './royale/PlayerCard';
import { usePT } from './royale/progressText';
import { useState } from 'react';
import {
  C2S,
  GRID_SIZES,
  MAP_IDS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  MOVE_SECONDS_OPTIONS,
  SPEED_PRESETS,
  WORLDS,
  itemById,
  type PublicPlayer,
  type RoomSettings,
} from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { audio } from '../audio/AudioManager';
import { useSettings } from '../store/settings';
import { Btn, Seg } from './common';
import { SettingsModal } from './Modals';
import { ModePanel, TeamPanel, modeUses, startProblem } from './modes/LobbyMode';
import { useMT } from './modes/modeText';
import { MODES, type ModeSettingKey } from '@bb/shared';

export function PlayerRow({ p, me, children, profile = false }: { p: PublicPlayer; me: boolean; children?: React.ReactNode; profile?: boolean }) {
  const t = useT();
  // Lobby: the player's (validated, public) title and banner from their look — cosmetic only.
  const titleId = profile ? p.look?.find((x) => x.startsWith('title.')) : undefined;
  const bannerId = profile ? p.look?.find((x) => x.startsWith('banner.')) : undefined;
  const title = titleId ? itemById(titleId)?.name : undefined;
  return (
    <div className={`prow${me ? ' me' : ''}${p.inMatch && !p.alive && p.eliminatedRound ? ' out' : ''}${p.team ? ` team-${p.team}` : ''}`} data-testid="player-row">
      {bannerId && <span className="prow-banner" style={bannerStyle(bannerId)} />}
      <span className="chip" style={{ background: p.color }} />
      <span className="nm">
        {p.name.replace(/^BOT /, '')}
        {me && <span style={{ color: 'var(--muted)', fontWeight: 600 }}> ({t.you})</span>}
        {title && <small className="prow-title">{title}</small>}
      </span>
      {p.infected && <span className="badge infected" title="Infected">🧟</span>}
      {p.isBot && <span className="badge bot">{t.bot}</span>}
      {p.isHost && <span className="badge host">👑</span>}
      {!p.connected && <span className="badge dc">⚡</span>}
      {children}
    </div>
  );
}

export function Lobby() {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const request = useGame((s) => s.request);
  const mode = useGame((s) => s.mode);
  const [copied, setCopied] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const me = room.players.find((p) => p.id === playerId);
  const isHost = room.hostId === playerId;
  const s = room.settings;
  const update = (patch: Partial<RoomSettings>) => request(C2S.updateSettings, { settings: patch });
  const inviteUrl = `${location.origin}${location.pathname}?room=${room.code}`;

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(key);
    audio.play('copy');
    useGame.getState().toast(t.copied, 'success');
    setTimeout(() => setCopied(null), 1500);
  };

  const pt = usePT();
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const share = async () => {
    try {
      await navigator.share({ title: 'Block Betrayal', text: `${t.roomCode}: ${room.code}`, url: inviteUrl });
      useGame.getState().toast(pt.lobby.shared, 'success');
    } catch {
      /* cancelled by the user */
    }
  };

  const mt = useMT();
  const problem = startProblem(room, mt);
  const canStart = room.players.length >= MIN_PLAYERS && !problem;
  const disabled = !isHost;
  const def = MODES[s.mode ?? 'classic'] ?? MODES.classic;
  // Settings the mode doesn't use are shown disabled, with the reason.
  const off = (k: ModeSettingKey) => !modeUses(room, k);
  const why = (k: ModeSettingKey) => (off(k) ? <div className="row-hint">{mt.notInMode}</div> : null);

  return (
    <div className="lobby" data-testid="lobby">
      <div className="lobby-top panel">
        <div className="room-code-big">
          <div>
            <div className="lbl">{mode === 'practice' ? t.offline : `${t.roomCode} · ${s.isPrivate ? t.privateRoom : t.publicRoom}`}</div>
            <div className="val" data-testid="room-code">
              {room.code}
            </div>
          </div>
        </div>
        <EmoteButton />
        {mode === 'online' && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn variant="blue" size="small" className={copied === 'link' ? 'copied-flash' : ''} onClick={() => copy(inviteUrl, 'link')} data-testid="copy-link">
              {copied === 'link' ? `✓ ${t.copied}` : `🔗 ${t.copyInvite}`}
            </Btn>
            {canShare && (
              <Btn variant="green" size="small" onClick={() => void share()} data-testid="share-invite">
                📤 {pt.lobby.share}
              </Btn>
            )}
            <Btn variant="ghost" size="small" className={copied === 'code' ? 'copied-flash' : ''} onClick={() => copy(room.code, 'code')} data-testid="copy-code">
              {copied === 'code' ? `✓ ${t.copied}` : t.copyCode}
            </Btn>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn variant="ghost" size="small" className="icon" onClick={() => setShowSettings(true)} aria-label={t.settings}>
            ⚙️
          </Btn>
        </div>
      </div>

      <div className="lobby-players panel">
        <h3>
          <span>
            {t.players} {room.players.length}/{s.maxPlayers}
            <span className="ready-count" data-testid="ready-count">
              {' · '}✓ {room.players.filter((p) => p.isBot || p.lobbyReady).length}/{room.players.length} {t.readyCount}
            </span>
          </span>
          {isHost && (
            <Btn variant="green" size="small" disabled={room.players.length >= s.maxPlayers} onClick={() => request(C2S.addBot, {})} data-testid="add-bot">
              + {t.addBot}
            </Btn>
          )}
        </h3>
        {def.teams ? (
          <TeamPanel isHost={isHost} />
        ) : (
        <div className="plist">
          {room.players.map((p) => (
            <PlayerRow key={p.id} p={p} me={p.id === playerId} profile>
              {p.isBot ? (
                isHost && (
                  <button className="badge wait" style={{ border: 0, cursor: 'pointer' }} onClick={() => request(C2S.removeBot, { playerId: p.id })}>
                    ✕
                  </button>
                )
              ) : (
                <span className={`badge ${p.lobbyReady ? 'ready' : 'wait'}`}>{p.lobbyReady ? `✓ ${t.readyCount}` : '…'}</span>
              )}
            </PlayerRow>
          ))}
        </div>
        )}
      </div>

      <div className="lobby-settings panel" data-testid="room-settings">
        <ModePanel disabled={disabled} />
        <h3>{t.roomSettings}</h3>
        <div className="setting-row">
          <span>{t.map}{why('map')}</span>
          <div className="ctl">
            <select className="select" disabled={disabled || off('map')} value={s.map} onChange={(e) => update({ map: e.target.value as RoomSettings['map'] })} data-testid="set-map">
              <option value="random">🎲 {t.randomMap}</option>
              {MAP_IDS.map((id) => (
                <option key={id} value={id}>
                  {WORLDS[id].name[lang]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="setting-row">
          <span>{t.mapSize}{why('gridSize')}</span>
          <div className="ctl">
            <Seg
              disabled={disabled || off('gridSize')}
              value={s.gridSize}
              options={[{ value: 'auto' as const, label: t.auto }, ...GRID_SIZES.map((g) => ({ value: g, label: `${g}×${g}` }))]}
              onChange={(gridSize) => update({ gridSize })}
            />
          </div>
        </div>
        <div className="setting-row">
          <span>{t.roundTime}{why('moveSeconds')}</span>
          <div className="ctl">
            <select className="select" disabled={disabled || off('moveSeconds')} data-testid="set-move-seconds" value={s.moveSeconds} onChange={(e) => update({ moveSeconds: Number(e.target.value) })}>
              {MOVE_SECONDS_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v === 0 ? t.dynamic : `${v} ${t.seconds}`}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="setting-row">
          <span>{t.moveSpeed}{why('moveSpeed')}</span>
          <div className="ctl">
            <Seg
              disabled={disabled || off('moveSpeed')}
              value={s.moveSpeed}
              options={SPEED_PRESETS.map((v) => ({ value: v, label: t.speeds[v] }))}
              onChange={(moveSpeed) => update({ moveSpeed })}
              testId="set-speed"
            />
          </div>
        </div>
        <div className="setting-row">
          <span>{t.sprint}{why('sprint')}</span>
          <div className="ctl">
            <Seg disabled={disabled || off('sprint')} value={s.sprint} options={[{ value: true, label: t.on }, { value: false, label: t.off }]} onChange={(sprint) => update({ sprint })} testId="set-sprint" />
          </div>
        </div>
        <div className="setting-row">
          <span>
            {t.maxPlayers}
            {def.teams && <div className="row-hint">{mt.fixedByMode}</div>}
          </span>
          <div className="ctl">
            <select className="select" disabled={disabled || def.teams} value={s.maxPlayers} onChange={(e) => update({ maxPlayers: Number(e.target.value) })}>
              {Array.from({ length: Math.min(MAX_PLAYERS, def.maxPlayers) - MIN_PLAYERS + 1 }, (_, i) => i + MIN_PLAYERS).map((v) => (
                <option key={v} value={v} disabled={v < room.players.length}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>
        {mode === 'online' && (
          <div className="setting-row">
            <span>{t.privacy}</span>
            <div className="ctl">
              <Seg disabled={disabled} value={s.isPrivate} options={[{ value: true, label: t.privateRoom }, { value: false, label: t.publicRoom }]} onChange={(isPrivate) => update({ isPrivate })} />
            </div>
          </div>
        )}
        <div className="setting-row">
          <span title={t.suddenDeathHint}>
            {t.suddenDeath}
            <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>{t.suddenDeathHint}</div>
            {why('suddenDeath')}
          </span>
          <div className="ctl">
            <Seg disabled={disabled || off('suddenDeath')} value={s.suddenDeath} options={[{ value: false, label: t.off }, { value: true, label: t.on }]} onChange={(suddenDeath) => update({ suddenDeath })} />
          </div>
        </div>
        <div className="setting-row">
          <span>{t.attackMode}{why('attackMode')}</span>
          <div className="ctl">
            <Seg
              disabled={disabled || off('attackMode')}
              value={s.attackMode}
              options={[
                { value: 'classic' as const, label: t.modeClassic },
                { value: 'mixed' as const, label: t.modeMixed },
              ]}
              onChange={(attackMode) => update({ attackMode })}
              testId="set-attack-mode"
            />
          </div>
        </div>
        <div className="setting-row">
          <span>{t.targetLock}{why('targetLock')}</span>
          <div className="ctl">
            <Seg disabled={disabled || off('targetLock')} value={s.targetLock} options={[{ value: false, label: t.off }, { value: true, label: t.on }]} onChange={(targetLock) => update({ targetLock })} testId="set-target-lock" />
          </div>
        </div>
        <div className="setting-row" title={t.edgeFallingHint}>
          <span>{t.edgeFalling}{why('edgeFalling')}</span>
          <div className="ctl">
            <Seg disabled={disabled || off('edgeFalling')} value={s.edgeFalling !== false} options={[{ value: false, label: t.off }, { value: true, label: t.on }]} onChange={(edgeFalling) => update({ edgeFalling })} testId="set-edge-falling" />
          </div>
        </div>
        {room.players.some((p) => p.isBot) && (
          <div className="setting-row">
            <span>{t.botDifficulty}</span>
            <div className="ctl">
              <Seg
                disabled={disabled}
                value={s.botDifficulty}
                options={(['easy', 'normal', 'hard'] as const).map((v) => ({ value: v, label: t.difficulty[v] }))}
                onChange={(botDifficulty) => update({ botDifficulty })}
                testId="set-bot-difficulty"
              />
            </div>
          </div>
        )}
      </div>

      <div className="lobby-bottom">
        <Btn variant="ghost" onClick={() => useGame.getState().leave()} data-testid="leave">
          {t.leave}
        </Btn>
        {me && (
          <Btn variant={me.lobbyReady ? 'ghost' : 'green'} onClick={() => request(C2S.setReady, { ready: !me.lobbyReady })} data-testid="lobby-ready">
            {me.lobbyReady ? t.cancelReady : `✓ ${t.imReady}`}
          </Btn>
        )}
        {isHost ? (
          <Btn variant="orange" size="big" disabled={!canStart} onClick={() => request(C2S.startMatch, {})} data-testid="start-match">
            ▶ {t.startMatch}
          </Btn>
        ) : (
          <span className="hint">{t.waitingHost}</span>
        )}
        <span className="hint" style={{ width: '100%' }} data-testid="start-hint">
          {problem ?? (canStart ? t.allReadyAuto : t.needPlayers)}
        </span>
      </div>
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}
