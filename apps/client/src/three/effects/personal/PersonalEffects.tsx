import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { useSettings, type Quality } from '../../../store/settings';
import { useGame } from '../../../store/game';
import { PersonalEffectManager } from './PersonalEffectManager';
import { personalFx } from './runtime';

/** Mounts the Kill Effect engine (personal effect manager) in a scene (game or studio). */
export function PersonalEffects({ quality, shadows }: { quality: Quality; shadows: boolean }) {
  const { gl, scene, camera } = useThree();
  const manager = useMemo(() => new PersonalEffectManager(quality, shadows), [quality, shadows]);
  manager.reducedMotion = useSettings((s) => s.reducedMotion);
  manager.reducedFlash = useSettings((s) => s.reducedFlashing);
  useEffect(() => {
    personalFx.manager = manager;
    manager.warmup(gl, scene, camera);
    return () => {
      if (personalFx.manager === manager) personalFx.manager = null;
      manager.dispose();
    };
  }, [manager, gl, scene, camera]);
  const matchKey = useGame((s) => s.room?.matchId ?? -1);
  useEffect(() => manager.reset(), [manager, matchKey]);
  // P15: fast modes (Speed) and respawns (Infection) — a new round's observation starts with a clear board, so a
  // kill effect of the previous round never covers the play area or a respawned player.
  const roundStart = useGame((s) => {
    const r = s.room;
    return r && r.phase === 'ROLE_ASSIGNMENT' && (r.matchMode === 'speed' || r.matchMode === 'infection') ? `${r.matchId}:${r.round}` : '';
  });
  useEffect(() => {
    if (roundStart) manager.reset();
  }, [manager, roundStart]);
  // Preload the chunks of the kill effects in this match (the server sends them as an unordered set from the
  // match start — public looks don't carry the kill effect) plus kill events already announced.
  const fxKey = useGame((s) => [...(s.room?.killFx ?? []), ...(s.room?.destruction?.kills ?? []).map((k) => k.fx), ...(s.room?.brawls ?? []).flatMap((b) => (b.kills ?? []).map((k) => k.fx))].sort().join('|'));
  useEffect(() => {
    if (fxKey) void personalFx.ensure(fxKey.split('|'));
  }, [fxKey]);
  useFrame((_, dt) => {
    const cam = camera as THREE.OrthographicCamera;
    manager.update(performance.now(), Math.min(dt, 0.05), cam.zoom * gl.getPixelRatio());
  });
  return <primitive object={manager.root} />;
}
