import { Float, MeshDistortMaterial, Sparkles, Stars } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

/** A colour pushed past 1.0 so bloom picks it up as a light source. */
const glow = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);

const BLUE = '#6fb4ff';
const VIOLET = '#8b7bff';
const TEAL = '#2ec4b6';
const PINK = '#ff5fa8';
const NODE_COLORS = [BLUE, VIOLET, TEAL, PINK];

const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Phones get fewer particles and a lower render resolution: same look, far less GPU. */
const phone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse), (max-width: 767px)').matches;

/** The glowing core: a liquid sphere inside a wireframe shell, ringed by two neon orbits. */
function Core() {
  const shell = useRef<THREE.Mesh>(null);
  const ringA = useRef<THREE.Mesh>(null);
  const ringB = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (shell.current) {
      shell.current.rotation.y += dt * 0.25;
      shell.current.rotation.x += dt * 0.1;
    }
    if (ringA.current) ringA.current.rotation.z += dt * 0.35;
    if (ringB.current) ringB.current.rotation.z -= dt * 0.22;
  });
  return (
    <Float speed={1.4} rotationIntensity={0.5} floatIntensity={0.9}>
      <mesh>
        <icosahedronGeometry args={[1.2, 6]} />
        <MeshDistortMaterial
          color="#0a1838"
          emissive="#2457c9"
          emissiveIntensity={0.45}
          roughness={0.12}
          metalness={0.7}
          distort={0.38}
          speed={1.8}
        />
      </mesh>
      <mesh ref={shell}>
        <icosahedronGeometry args={[1.75, 1]} />
        <meshBasicMaterial wireframe color={glow(BLUE, 2)} toneMapped={false} transparent opacity={0.5} />
      </mesh>
      <group rotation={[1.15, 0.2, 0]}>
        <mesh ref={ringA}>
          <torusGeometry args={[2.35, 0.022, 16, 200]} />
          <meshBasicMaterial color={glow(PINK, 2.4)} toneMapped={false} />
        </mesh>
      </group>
      <group rotation={[1.9, -0.6, 0.4]}>
        <mesh ref={ringB}>
          <torusGeometry args={[2.75, 0.016, 16, 200]} />
          <meshBasicMaterial color={glow(TEAL, 2.4)} toneMapped={false} />
        </mesh>
      </group>
    </Float>
  );
}

/** Friends as glowing nodes on a sphere, linked to their nearest neighbours,
 *  with message "packets" travelling along the links. */
function Network() {
  const group = useRef<THREE.Group>(null);
  const packets = useRef<(THREE.Mesh | null)[]>([]);

  const { nodes, edges, lineGeo } = useMemo(() => {
    const N = 38;
    const nodes: { p: THREE.Vector3; c: string; s: number }[] = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = golden * i;
      const R = 3.5 + Math.sin(i * 12.9898) * 0.6;
      nodes.push({
        p: new THREE.Vector3(Math.cos(th) * r * R, y * R, Math.sin(th) * r * R),
        c: NODE_COLORS[i % NODE_COLORS.length],
        s: 0.04 + ((i * 7) % 5) * 0.01,
      });
    }
    const edges: [number, number][] = [];
    const seen = new Set<string>();
    nodes.forEach((a, i) => {
      nodes
        .map((b, j) => ({ j, d: a.p.distanceTo(b.p) }))
        .filter((x) => x.j !== i)
        .sort((x, y) => x.d - y.d)
        .slice(0, 2)
        .forEach(({ j }) => {
          const k = i < j ? `${i}-${j}` : `${j}-${i}`;
          if (!seen.has(k)) {
            seen.add(k);
            edges.push([i, j]);
          }
        });
    });
    const pos = new Float32Array(edges.length * 6);
    const col = new Float32Array(edges.length * 6);
    edges.forEach(([a, b], e) => {
      nodes[a].p.toArray(pos, e * 6);
      nodes[b].p.toArray(pos, e * 6 + 3);
      glow(nodes[a].c, 1.2).toArray(col, e * 6);
      glow(nodes[b].c, 1.2).toArray(col, e * 6 + 3);
    });
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return { nodes, edges, lineGeo };
  }, []);

  const lanes = useMemo(
    () => Array.from({ length: 14 }, (_, i) => ({ edge: (i * 5) % edges.length, t: i / 14, speed: 0.25 + (i % 4) * 0.08 })),
    [edges.length],
  );

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    g.rotation.y += dt * 0.07;
    // Lean toward the pointer for a parallax feel.
    g.rotation.x = THREE.MathUtils.lerp(g.rotation.x, state.pointer.y * 0.25, 0.04);
    g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, -state.pointer.x * 0.15, 0.04);

    lanes.forEach((lane, i) => {
      lane.t += dt * lane.speed;
      if (lane.t >= 1) {
        lane.t = 0;
        lane.edge = (lane.edge + 7) % edges.length;
      }
      const m = packets.current[i];
      if (!m) return;
      const [a, b] = edges[lane.edge];
      m.position.lerpVectors(nodes[a].p, nodes[b].p, lane.t);
      m.scale.setScalar(0.6 + Math.sin(lane.t * Math.PI) * 0.8);
    });
  });

  return (
    <group ref={group}>
      <lineSegments geometry={lineGeo}>
        <lineBasicMaterial vertexColors transparent opacity={0.45} toneMapped={false} />
      </lineSegments>
      {nodes.map((n, i) => (
        <mesh key={i} position={n.p}>
          <sphereGeometry args={[n.s, 16, 16]} />
          <meshBasicMaterial color={glow(n.c, 2.6)} toneMapped={false} />
        </mesh>
      ))}
      {lanes.map((_, i) => (
        <mesh key={i} ref={(m) => void (packets.current[i] = m)}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshBasicMaterial color={glow('#ffffff', 3.2)} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Places the rig to one side on wide screens (opposite the text), centred on phones. */
function Rig({ side }: { side: 'left' | 'right' }) {
  const { viewport, size } = useThree();
  const wide = size.width >= 1024;
  const x = wide ? viewport.width * (side === 'left' ? -0.2 : 0.22) : 0;
  const y = wide ? viewport.height * 0.1 : viewport.height * 0.2;
  // Fit the rig into the left column (about 55% of the width) as well as the height.
  const scale = wide ? Math.min(1, viewport.height / 10.5, (viewport.width * 0.55) / 7.5) : Math.min(0.85, viewport.width / 9);
  return (
    <group position={[x, y, 0]} scale={scale}>
      <Core />
      <Network />
    </group>
  );
}

export default function NeonScene({ side = 'left' }: { side?: 'left' | 'right' }) {
  return (
    <Canvas
      className="!absolute inset-0"
      camera={{ position: [0, 0, 10], fov: 45 }}
      dpr={phone ? [1, 1.25] : [1, 1.75]}
      gl={{ antialias: false, alpha: true, powerPreference: 'high-performance' }}
      frameloop={reduced ? 'demand' : 'always'}
      eventSource={document.getElementById('root') ?? undefined}
      eventPrefix="client"
    >
      <ambientLight intensity={0.35} />
      <pointLight position={[4, 3, 5]} intensity={60} color={BLUE} />
      <pointLight position={[-5, -2, 3]} intensity={45} color={VIOLET} />
      <pointLight position={[0, -4, -3]} intensity={30} color={PINK} />
      <Stars radius={60} depth={40} count={phone ? 900 : 2200} factor={3} saturation={0} fade speed={0.6} />
      <Sparkles count={phone ? 30 : 70} scale={[14, 9, 6]} size={2.2} speed={0.35} color={BLUE} opacity={0.65} />
      <Rig side={side} />
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={0.55} luminanceThreshold={0.3} luminanceSmoothing={0.2} radius={0.7} />
        <Vignette eskil={false} offset={0.2} darkness={0.75} />
      </EffectComposer>
    </Canvas>
  );
}
