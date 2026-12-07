import { useEffect, useRef } from "react";
import { useT } from "../i18n";
import { useGame } from "../store/game";
import { useSettings } from "../store/settings";
import { audio } from "../audio/AudioManager";
import { isDuellist, pressFeedback, pushOnce } from "../game/showdownInput";
import { useTick } from "./common";
import { serverNow } from "../store/game";

/**
 * Final Showdown HUD: intro + 3-2-1-FIGHT, duel clock, both names, valid press counts, advantage meter,
 * SPACE / PUSH prompt (duellists only), result banner. Spectators see everything but cannot press.
 * All numbers come from the public server state; the client never decides anything.
 */
export function ShowdownHUD() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const phaseStartLocal = useGame((s) => s.phaseStartLocal);
  useTick(80);
  const sd = room.showdown;
  const duellist = isDuellist();
  const lastSec = useRef(-1);
  const lastOffset = useRef(0);
  const panicked = useRef(false);
  const touch =
    typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  // SPACE = one press per physical key press (auto-repeat ignored, holding does nothing).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      e.preventDefault();
      if (e.repeat) return;
      pushOnce();
    };
    const up = (e: KeyboardEvent) => e.code === "Space" && e.preventDefault();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      audio.showdownIntensity = 0;
    };
  }, []);

  const now = serverNow();
  const duelLeft = sd?.duelEndsAt ? Math.max(0, sd.duelEndsAt - now) : null;
  const secs = duelLeft === null ? null : Math.ceil(duelLeft / 1000);
  const introLeft =
    room.phase === "FINAL_COUNTDOWN" && room.phaseEndsAt
      ? Math.max(0, room.phaseEndsAt - now)
      : 0;
  const count =
    room.phase === "FINAL_COUNTDOWN" ? Math.ceil(introLeft / 1000) : 0;

  // Audio cues: 3-2-1 beeps, rising intensity in the last 10 s, last-3-seconds ticks, shoves and edge panic.
  useEffect(() => {
    const s =
      room.phase === "FINAL_COUNTDOWN"
        ? count <= 3
          ? count
          : -1
        : room.phase === "FINAL_DUEL"
          ? (secs ?? -1)
          : -1;
    if (s !== lastSec.current) {
      if (room.phase === "FINAL_COUNTDOWN" && s > 0) audio.play("countdown");
      if (room.phase === "FINAL_DUEL" && s > 0 && s <= 3) audio.play("final3");
      lastSec.current = s;
    }
    audio.showdownIntensity =
      room.phase === "FINAL_DUEL" && duelLeft !== null
        ? Math.max(0, Math.min(1, (10_000 - duelLeft) / 10_000))
        : 0;
  });
  useEffect(() => {
    if (!sd || room.phase !== "FINAL_DUEL") return;
    if (Math.abs(sd.offset - lastOffset.current) > 1e-6) audio.play("shove");
    if (Math.abs(sd.offset) > 0.7 && !panicked.current) {
      panicked.current = true;
      audio.play("edgePanic");
    }
    if (Math.abs(sd.offset) < 0.5) panicked.current = false;
    lastOffset.current = sd.offset;
  }, [sd?.offset, room.phase]);

  if (!sd) return null;
  const pa = room.players.find((p) => p.id === sd.a);
  const pb = room.players.find((p) => p.id === sd.b);
  const sinceStart = Date.now() - phaseStartLocal;
  const pressedRecently = performance.now() - pressFeedback.at < 110;
  const fightFlash = room.phase === "FINAL_DUEL" && sinceStart < 900;
  const reduced = useSettings.getState().reducedMotion;
  const res = sd.result;
  const winner = res?.winnerId
    ? room.players.find((p) => p.id === res.winnerId)
    : null;
  // Advantage meter: 50 % = even; the marker moves toward the player being pushed.
  const marker = 50 + sd.offset * 50;

  return (
    <div
      className="showdown-hud"
      data-testid="showdown"
      data-phase={room.phase}
    >
      {room.phase === "FINAL_COUNTDOWN" && (
        <div className="sd-intro">
          <h1 className={reduced ? "" : "slam"}>{t.finalShowdown}</h1>
          <p>
            <b style={{ color: pa?.color }}>{pa?.name}</b>{" "}
            <span className="vs">VS</span>{" "}
            <b style={{ color: pb?.color }}>{pb?.name}</b>
          </p>
          <p className="sub">{t.finalSub}</p>
          {count > 0 && count <= 3 && (
            <div key={count} className="sd-count" data-testid="showdown-count">
              {count}
            </div>
          )}
        </div>
      )}
      {fightFlash && (
        <div className="sd-fight" data-testid="showdown-fight">
          {t.fight}
        </div>
      )}
      {(room.phase === "FINAL_DUEL" || room.phase === "FINAL_RESULT") && (
        <div className="sd-panel panel">
          <div className="sd-title">⚔ {t.finalShowdown}</div>
          {room.phase === "FINAL_DUEL" && (
            <div
              className={`sd-timer${secs !== null && secs <= 3 ? " last3" : secs !== null && secs <= 10 ? " last10" : ""}`}
              data-testid="showdown-timer"
              key={secs !== null && secs <= 3 ? secs : "n"}
            >
              {secs ?? "—"}
            </div>
          )}
          <div className="sd-row">
            <div className={`sd-side${playerId === sd.a ? " me" : ""}`}>
              <span className="nm" style={{ color: pa?.color }}>
                {pa?.name ?? "—"}
              </span>
              <span className="cnt" data-testid="presses-a">
                {sd.presses[0]}
              </span>
              <span className="lbl">{t.pushes}</span>
            </div>
            <div
              className="sd-meter"
              data-testid="advantage"
              data-offset={sd.offset.toFixed(3)}
            >
              <i className="half l" style={{ background: pa?.color }} />
              <i className="half r" style={{ background: pb?.color }} />
              <b className="mark" style={{ left: `${marker}%` }} />
            </div>
            <div className={`sd-side r${playerId === sd.b ? " me" : ""}`}>
              <span className="nm" style={{ color: pb?.color }}>
                {pb?.name ?? "—"}
              </span>
              <span className="cnt" data-testid="presses-b">
                {sd.presses[1]}
              </span>
              <span className="lbl">{t.pushes}</span>
            </div>
          </div>
          {room.phase === "FINAL_DUEL" &&
            (duellist ? (
              !touch && (
                <div className={`sd-prompt${pressedRecently ? " hit" : ""}`}>
                  <kbd>SPACE</kbd> {t.pushPrompt}
                </div>
              )
            ) : (
              <div className="sd-prompt spec">👁 {t.spectatingDuel}</div>
            ))}
        </div>
      )}
      {room.phase === "FINAL_DUEL" && duellist && touch && (
        <button
          className={`push-btn${pressedRecently ? " hit" : ""}`}
          data-testid="push-btn"
          onPointerDown={(e) => {
            e.preventDefault();
            pushOnce(); // one touch = one press; holding does nothing
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {t.pushBtn}
        </button>
      )}
      {room.phase === "FINAL_RESULT" && res && (
        <div
          className="sd-result"
          data-testid="showdown-result"
          data-winner={res.winnerId ?? ""}
          data-reason={res.reason}
        >
          <h1>{winner ? `${winner.name} ${t.duelWins}` : t.duelDraw}</h1>
          <p>{t.duelReason[res.reason]}</p>
        </div>
      )}
    </div>
  );
}
