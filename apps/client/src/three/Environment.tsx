import { useEffect, useMemo, useRef } from 'react';

/** Frees GPU objects built in a useMemo when the component unmounts or rebuilds them (P14: menu ↔ match leak). */
function useDispose(...xs: ({ dispose(): void } | null | undefined)[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => xs.forEach((x) => x?.dispose()), xs);
}
import { useFrame, useThree } from '@react-three/fiber';
import { Stars } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLDS, type MapId, type WorldDef } from '@bb/shared';
import { useSettings } from '../store/settings';

export function Environment({ mapId, shadows, extent, particleScale = 1 }: { mapId: MapId; shadows: boolean; extent: number; particleScale?: number }) {
  const w = WORLDS[mapId];
  const { scene } = useThree();
  useEffect(() => {
    scene.fog = new THREE.Fog(w.fog.color, 30 + w.fog.near, 40 + w.fog.far);
    scene.background = new THREE.Color(w.sky.bottom);
    return () => {
      scene.fog = null;
    };
  }, [scene, w]);

  return (
    <>
      <Sky world={w} />
      <hemisphereLight args={[w.light.hemiSky, w.light.hemiGround, 0.55]} />
      <ambientLight intensity={w.light.ambient} />
      <directionalLight
        position={[6, 14, 8]}
        intensity={w.light.sun}
        color={w.light.sunColor}
        castShadow={shadows}
        shadow-mapSize-width={useSettings.getState().quality === 'ultra' ? 2048 : 1024}
        shadow-mapSize-height={useSettings.getState().quality === 'ultra' ? 2048 : 1024}
        shadow-camera-left={-extent}
        shadow-camera-right={extent}
        shadow-camera-top={extent}
        shadow-camera-bottom={-extent}
        shadow-bias={-0.0005}
      />
      <Sea world={w} />
      {particleScale > 0 && <Particles world={w} extent={extent} scale={particleScale} />}
    </>
  );
}

function Sky({ world }: { world: WorldDef }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(world.sky.top) }, bottom: { value: new THREE.Color(world.sky.bottom) } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);} ',
        fragmentShader:
          'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*0.5+0.5,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, smoothstep(0.2,0.95,h)),1.0);} ',
      }),
    [world],
  );
  useDispose(mat);
  return (
    <mesh material={mat} renderOrder={-10}>
      <sphereGeometry args={[90, 24, 16]} />
    </mesh>
  );
}

function Sea({ world }: { world: WorldDef }) {
  const kind = world.sea.kind;
  if (kind === 'lava') return <LavaSea world={world} />;
  if (kind === 'grid') return <GridSea world={world} />;
  if (kind === 'void') return <SpaceVoid />;
  if (kind === 'clouds') return <Clouds y={world.sea.y} />;
  if (kind === 'ice') return <IceSea world={world} />;
  return <Dunes world={world} />;
}

function LavaSea({ world }: { world: WorldDef }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        fog: false,
        uniforms: { t: { value: 0 }, c: { value: new THREE.Color(world.sea.color) } },
        vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
        fragmentShader: `uniform float t; uniform vec3 c; varying vec2 vU;
          void main(){ vec2 p = vU*28.0; float n = sin(p.x+t*0.7)*sin(p.y*1.3-t*0.5)+sin((p.x+p.y)*0.7+t);
          float glow = smoothstep(-1.5,2.0,n); vec3 col = mix(vec3(0.35,0.03,0.0), c, glow); col += vec3(1.0,0.8,0.2)*pow(glow,6.0)*0.6;
          float fade = 1.0 - smoothstep(0.25,0.5,distance(vU,vec2(0.5)));
          gl_FragColor = vec4(col*(0.4+0.6*fade),1.0);} `,
      }),
    [world],
  );
  useFrame((_, dt) => {
    mat.uniforms.t.value += dt;
  });
  useDispose(mat);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, world.sea.y, 0]} material={mat}>
        <planeGeometry args={[120, 120]} />
      </mesh>
      <pointLight position={[0, world.sea.y + 1.5, 0]} color="#ff5a1a" intensity={30} distance={14} decay={1.6} />
    </>
  );
}

function GridSea({ world }: { world: WorldDef }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        fog: false,
        transparent: true,
        uniforms: { t: { value: 0 }, c: { value: new THREE.Color(world.sea.color) } },
        vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} ',
        fragmentShader: `uniform float t; uniform vec3 c; varying vec2 vU;
          void main(){ vec2 g = vU*60.0; g.y += t*1.5; vec2 f = abs(fract(g)-0.5);
          float line = smoothstep(0.46,0.5,max(f.x,f.y)); float fade = 1.0 - smoothstep(0.1,0.5,distance(vU,vec2(0.5)));
          gl_FragColor = vec4(c*line + vec3(0.03,0.0,0.08), (line*0.9+0.4)*fade);} `,
      }),
    [world],
  );
  useFrame((_, dt) => {
    mat.uniforms.t.value += dt;
  });
  useDispose(mat);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, world.sea.y, 0]} material={mat}>
        <planeGeometry args={[120, 120]} />
      </mesh>
      <pointLight position={[0, world.sea.y + 2, 0]} color="#ff2bd6" intensity={14} distance={12} decay={1.5} />
    </>
  );
}

function SpaceVoid() {
  const planet = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (planet.current) planet.current.rotation.y += dt * 0.05;
  });
  return (
    <>
      <Stars radius={60} depth={30} count={2500} factor={3} fade speed={0.6} />
      <mesh ref={planet} position={[-22, -14, -30]}>
        <sphereGeometry args={[7, 32, 24]} />
        <meshStandardMaterial color="#5a3fd1" emissive="#2a1470" emissiveIntensity={0.6} roughness={0.8} />
      </mesh>
      <mesh position={[-22, -14, -30]} rotation={[1.2, 0.2, 0]}>
        <torusGeometry args={[10, 0.6, 2, 64]} />
        <meshBasicMaterial color="#b9a7ff" transparent opacity={0.35} fog={false} />
      </mesh>
      <mesh position={[26, 10, -40]}>
        <sphereGeometry args={[3, 24, 16]} />
        <meshBasicMaterial color="#ffb36b" fog={false} />
      </mesh>
    </>
  );
}

function Clouds({ y }: { y: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const puffs = useMemo(
    () =>
      Array.from({ length: 45 }, () => {
        const a = Math.random() * Math.PI * 2;
        const r = 9 + Math.random() * 22;
        return {
          x: Math.cos(a) * r,
          z: Math.sin(a) * r,
          y: y - 4 + (Math.random() - 0.5) * 2,
          s: 0.7 + Math.random() * 1.4,
          v: 0.15 + Math.random() * 0.25,
        };
      }),
    [y],
  );
  const tmp = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, dt) => {
    const m = ref.current;
    if (!m) return;
    puffs.forEach((p, i) => {
      p.x += p.v * dt;
      if (p.x > 30) p.x = -30;
      tmp.position.set(p.x, p.y, p.z);
      tmp.scale.set(p.s * 1.6, p.s * 0.6, p.s);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[cloudGeo(), undefined, puffs.length]} raycast={() => null}>
      <meshStandardMaterial color="#f4f8ff" emissive="#cfe3ff" emissiveIntensity={0.28} roughness={1} flatShading transparent opacity={0.62} depthWrite={false} />
    </instancedMesh>
  );
}

/**
 * P14.10: clouds are soft clusters of low-poly puffs, slightly blue and see-through — the old white cubes looked like
 * play blocks floating next to the board (audit M3). One shared geometry, still a single instanced draw call.
 */
let cloudGeoCache: THREE.BufferGeometry | null = null;
function cloudGeo() {
  if (cloudGeoCache) return cloudGeoCache;
  const parts = [
    [0, 0, 0, 0.55],
    [0.45, -0.08, 0.1, 0.4],
    [-0.45, -0.1, -0.05, 0.42],
    [0.15, 0.18, -0.12, 0.38],
    [-0.2, 0.12, 0.18, 0.32],
  ].map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 0).translate(x, y, z)); // 20 faces each: ~100 triangles per cloud
  cloudGeoCache = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return cloudGeoCache;
}

function IceSea({ world }: { world: WorldDef }) {
  const chunks = useMemo(
    () => Array.from({ length: 26 }, () => ({ x: (Math.random() - 0.5) * 40, z: (Math.random() - 0.5) * 40, s: 0.6 + Math.random() * 1.6, r: Math.random() * 3 })),
    [],
  );
  return (
    <group position={[0, world.sea.y, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial color={world.sea.color} roughness={0.15} metalness={0.3} />
      </mesh>
      {chunks.map((c, i) => (
        <mesh key={i} position={[c.x, c.s * 0.3, c.z]} rotation={[0, c.r, 0]} scale={[c.s, c.s * 0.6, c.s]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#eaf8ff" roughness={0.3} />
        </mesh>
      ))}
    </group>
  );
}

function Dunes({ world }: { world: WorldDef }) {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(120, 120, 60, 60).rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, Math.sin(x * 0.25) * 0.8 + Math.sin(z * 0.18 + x * 0.1) * 1.1);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  const pillars = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + 0.3;
        return { x: Math.cos(a) * 14, z: Math.sin(a) * 14, h: 3 + (i % 3) * 2 };
      }),
    [],
  );
  useDispose(geo);
  return (
    <group position={[0, world.sea.y, 0]}>
      <mesh geometry={geo}>
        <meshStandardMaterial color={world.sea.color} roughness={1} flatShading />
      </mesh>
      {pillars.map((p, i) => (
        <mesh key={i} position={[p.x, p.h / 2, p.z]}>
          <boxGeometry args={[1.2, p.h, 1.2]} />
          <meshStandardMaterial color="#c99a5a" roughness={1} />
        </mesh>
      ))}
    </group>
  );
}

function Particles({ world, extent, scale }: { world: WorldDef; extent: number; scale: number }) {
  const { kind, color } = world.particles;
  const count = Math.max(8, Math.round(world.particles.count * scale));
  const ref = useRef<THREE.Points>(null);
  const data = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const r = extent * 1.6;
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * r * 2;
      pos[i * 3 + 1] = Math.random() * 10 - 4;
      pos[i * 3 + 2] = (Math.random() - 0.5) * r * 2;
      const up = kind === 'embers' || kind === 'data' ? 1 : kind === 'snow' ? -1 : kind === 'leaves' ? -0.3 : 0;
      vel[i * 3] = (Math.random() - 0.5) * (kind === 'dust' ? 1.5 : 0.3) + (kind === 'dust' ? 0.8 : 0);
      vel[i * 3 + 1] = up * (0.4 + Math.random() * 0.8);
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { g, pos, vel, r };
  }, [kind, count, extent]);
  const mat = useMemo(
    () =>
      new THREE.PointsMaterial({
        color,
        size: kind === 'stars' ? 0.08 : kind === 'snow' ? 0.11 : kind === 'data' ? 0.09 : 0.1,
        transparent: true,
        opacity: kind === 'dust' ? 0.5 : 0.9,
        depthWrite: false,
        blending: kind === 'embers' || kind === 'data' || kind === 'stars' ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    [color, kind],
  );
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const { pos, vel, r } = data;
    const t = Date.now() / 1000;
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      pos[j] += (vel[j] + (kind === 'leaves' || kind === 'snow' ? Math.sin(t + i) * 0.3 : 0)) * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] > 7) pos[j + 1] = -5;
      if (pos[j + 1] < -6) pos[j + 1] = 7;
      if (pos[j] > r) pos[j] = -r;
      if (pos[j] < -r) pos[j] = r;
    }
    data.g.attributes.position.needsUpdate = true;
    if (kind === 'stars') mat.opacity = 0.6 + Math.sin(t * 2) * 0.3;
  });
  useDispose(data.g, mat);
  return <points ref={ref} geometry={data.g} material={mat} raycast={() => null} />;
}
