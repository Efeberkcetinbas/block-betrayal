import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { useSettings, type Quality } from '../../../store/settings';
import { useGame } from '../../../store/game';
import { PersonalEffectManager } from './PersonalEffectManager';
import { personalFx } from './runtime';

/** Mounts the personal elimination effect engine in a scene (game or studio). */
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
  // Preload the effect chunks of everybody's equipped effect (looks are fixed for the whole match).
  const fxKey = useGame((s) => (s.room?.players ?? []).map((p) => p.look?.find((id) => id.startsWith('elimFx.')) ?? '').join('|'));
  useEffect(() => {
    if (fxKey) void personalFx.ensure(fxKey.split('|'));
  }, [fxKey]);
  useFrame((_, dt) => {
    const cam = camera as THREE.OrthographicCamera;
    manager.update(performance.now(), Math.min(dt, 0.05), cam.zoom * gl.getPixelRatio());
  });
  return <primitive object={manager.root} />;
}
