import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { MapId } from '@bb/shared';
import { useGame } from '../../store/game';
import { useSettings, type Quality } from '../../store/settings';
import { COLLAPSE_BREAK_AT } from '../Board';
import { DestructionEffectManager, type EffectSpec } from './DestructionEffectManager';

/** Exposed for the Polish Lab and automated checks. */
export const effectRuntime: { manager: DestructionEffectManager | null } = { manager: null };

/**
 * Bridges the authoritative room state to the effect manager. The effect id + seed arrive with the
 * reveal; targets arrive at DANGER. The clock is anchored to the server phase timing so every
 * client hits the same break moment; a late joiner starts mid-effect, never replays it.
 */
export function DestructionEffects({ quality, shadows, mapId }: { quality: Quality; shadows: boolean; mapId: MapId }) {
  const { gl, scene, camera, size } = useThree();
  const manager = useMemo(() => new DestructionEffectManager(quality, shadows), [quality, shadows]);
  const reducedFlash = useSettings((s) => s.reducedFlashing);
  manager.reducedFlash = reducedFlash;

  useEffect(() => {
    effectRuntime.manager = manager;
    manager.warmup(gl, scene, camera, mapId);
    return () => {
      if (effectRuntime.manager === manager) effectRuntime.manager = null;
      manager.dispose();
    };
  }, [manager, gl, scene, camera, mapId]);

  const secretKey = useRef('');
  useFrame((_, dt) => {
    const st = useGame.getState();
    const room = st.room;
    // Secret phase: clear every trail so nobody ever sees an opponent's trail (only your own appears).
    if (room?.phase === 'MOVEMENT') {
      const k = `${room.matchId}:${room.round}`;
      if (secretKey.current !== k) {
        secretKey.current = k;
        manager.trails.clear();
      }
    }
    if (room && room.effect && room.destruction && (room.phase === 'DANGER' || room.phase === 'COLLAPSE' || room.phase === 'ROUND_RESULT')) {
      // t = 0 at COLLAPSE start + break; during DANGER that is the end of DANGER + break.
      const breakMs = COLLAPSE_BREAK_AT * 1000;
      let impactAt: number;
      if (room.phase === 'DANGER') impactAt = st.phaseStartLocal + room.phaseDuration + breakMs;
      else if (room.phase === 'COLLAPSE') impactAt = st.phaseStartLocal + breakMs;
      else impactAt = st.phaseStartLocal - 2000; // joined during the result: show only the tail
      const spec: EffectSpec = {
        key: `${room.matchId}:${room.round}`,
        effect: room.effect,
        targets: room.destruction.targets,
        shrink: room.destruction.shrink,
        size: room.gridSize,
        mapId: room.mapId,
        impactAt,
        victims: room.destruction.eliminated.length,
      };
      manager.begin(spec);
    } else if (room && (room.phase === 'ROLE_ASSIGNMENT' || room.phase === 'LOBBY' || room.phase === 'COUNTDOWN')) {
      manager.end();
    }
    const cam = camera as THREE.OrthographicCamera;
    manager.update(Date.now(), Math.min(dt, 0.05), cam.zoom * gl.getPixelRatio(), size.width, size.height);
  });

  return <primitive object={manager.root} />;
}
