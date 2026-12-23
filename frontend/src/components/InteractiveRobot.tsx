import React, { Component, Suspense, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

export interface CursorTarget {
  x: number;
  y: number;
  active: boolean;
}

const MODEL_PATH = '/models/humanoid-robot.glb';

interface RigRefs {
  headBone: THREE.Bone | null;
  neckBone: THREE.Bone | null;
  chestBone: THREE.Bone | null;
  baseHeadRot: THREE.Euler;
  baseNeckRot: THREE.Euler;
  baseChestRot: THREE.Euler;
  baseChestPosY: number;
}

class RobotErrorBoundary extends Component<
  { onError: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    if (import.meta.env.DEV) {
      console.error('InteractiveRobot failed to load:', error);
    }
    this.props.onError();
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function RobotLighting() {
  return (
    <>
      <ambientLight intensity={0.38} color="#94A3B8" />
      {/* Soft front-left key light */}
      <directionalLight position={[2.8, 3.8, 4.2]} intensity={1.75} color="#F8FAFC" />
      {/* Cyan / neon-blue left rim light */}
      <pointLight position={[-3.0, 2.2, -1.6]} intensity={9.5} distance={10} color="#22D3EE" />
      {/* Subtle purple / violet right accent rim light */}
      <pointLight position={[3.2, 1.3, -1.4]} intensity={7.5} distance={9} color="#C084FC" />
      {/* Subtle under-chin fill reflection */}
      <pointLight position={[0, -1.6, 2.2]} intensity={2.2} distance={6} color="#8AA4FF" />

      {/* Local Lightformer studio environment for glossy reflections (no external HDR fetch) */}
      <Environment resolution={64} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#E2E8F0"
          scale={[6, 2, 1]}
          position={[0, 4, 2]}
          rotation={[Math.PI / 3, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={3.5}
          color="#22D3EE"
          scale={[4, 6, 1]}
          position={[-4, 1.5, -1]}
          rotation={[0, Math.PI / 2, 0]}
        />
        <Lightformer
          form="rect"
          intensity={2.8}
          color="#A855F7"
          scale={[4, 5, 1]}
          position={[4, 1.0, -1]}
          rotation={[0, -Math.PI / 2, 0]}
        />
      </Environment>
    </>
  );
}

function findBoneCaseInsensitive(skeleton: THREE.Skeleton, targetName: string): THREE.Bone | null {
  const exact = skeleton.getBoneByName(targetName);
  if (exact) return exact;
  const needle = targetName.toLowerCase();
  return skeleton.bones.find((b) => b.name.toLowerCase().includes(needle)) || null;
}

function RobotModel({
  cursorRef,
  reducedMotion,
}: {
  cursorRef: React.MutableRefObject<CursorTarget>;
  reducedMotion: boolean;
}) {
  const gltf = useGLTF(MODEL_PATH);
  const scene = gltf.scene;

  const rigRef = useRef<RigRefs>({
    headBone: null,
    neckBone: null,
    chestBone: null,
    baseHeadRot: new THREE.Euler(),
    baseNeckRot: new THREE.Euler(),
    baseChestRot: new THREE.Euler(),
    baseChestPosY: 0,
  });

  useEffect(() => {
    let skeleton: THREE.Skeleton | null = null;

    scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh && !skeleton) {
        skeleton = (obj as THREE.SkinnedMesh).skeleton;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mat = mesh.material;
        if (mat && 'envMapIntensity' in mat) {
          (mat as THREE.MeshStandardMaterial).envMapIntensity = 1.65;
        }
      }
    });

    if (skeleton) {
      const skel = skeleton as THREE.Skeleton;
      const headBone = findBoneCaseInsensitive(skel, 'Head');
      const neckBone = findBoneCaseInsensitive(skel, 'Neck');
      const chestBone = findBoneCaseInsensitive(skel, 'Chest');

      rigRef.current = {
        headBone,
        neckBone,
        chestBone,
        baseHeadRot: headBone ? headBone.rotation.clone() : new THREE.Euler(),
        baseNeckRot: neckBone ? neckBone.rotation.clone() : new THREE.Euler(),
        baseChestRot: chestBone ? chestBone.rotation.clone() : new THREE.Euler(),
        baseChestPosY: chestBone ? chestBone.position.y : 0,
      };
    }
  }, [scene]);

  // Maximum skeletal head rotation limits in radians
  const maxYaw = THREE.MathUtils.degToRad(24);
  const maxPitch = THREE.MathUtils.degToRad(12);
  const maxRoll = THREE.MathUtils.degToRad(4.5);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { headBone, neckBone, chestBone, baseHeadRot, baseNeckRot, baseChestRot, baseChestPosY } =
      rigRef.current;

    if (!headBone) return;

    const cursor = cursorRef.current;
    const active = cursor.active && !reducedMotion;
    const normX = active ? THREE.MathUtils.clamp(cursor.x, -1, 1) : 0;
    const normY = active ? THREE.MathUtils.clamp(cursor.y, -1, 1) : 0;

    const t = state.clock.elapsedTime;
    const idleYaw = reducedMotion ? 0 : Math.sin(t * 0.85) * 0.025;
    const idlePitch = reducedMotion ? 0 : Math.cos(t * 1.05) * 0.015;
    const idleRoll = reducedMotion ? 0 : Math.sin(t * 0.65) * 0.012;

    // Cursor above (normY > 0) -> negative X pitch tilts head upward relative to base pose
    const targetHeadYaw = baseHeadRot.y + normX * maxYaw + idleYaw;
    const targetHeadPitch = baseHeadRot.x - normY * maxPitch + idlePitch;
    const targetHeadRoll = baseHeadRot.z - normX * maxRoll + idleRoll;

    headBone.rotation.y = THREE.MathUtils.damp(headBone.rotation.y, targetHeadYaw, 7.5, dt);
    headBone.rotation.x = THREE.MathUtils.damp(headBone.rotation.x, targetHeadPitch, 7.5, dt);
    headBone.rotation.z = THREE.MathUtils.damp(headBone.rotation.z, targetHeadRoll, 6.0, dt);

    if (neckBone) {
      neckBone.rotation.y = THREE.MathUtils.damp(
        neckBone.rotation.y,
        baseNeckRot.y + normX * maxYaw * 0.34,
        5.5,
        dt
      );
      neckBone.rotation.x = THREE.MathUtils.damp(
        neckBone.rotation.x,
        baseNeckRot.x - normY * maxPitch * 0.3,
        5.5,
        dt
      );
    }

    if (chestBone) {
      const targetChestY = baseChestPosY + (reducedMotion ? 0 : Math.sin(t * 1.3) * 0.008);
      const targetChestPitch = baseChestRot.x + (reducedMotion ? 0 : Math.sin(t * 1.3) * 0.006);
      chestBone.position.y = THREE.MathUtils.damp(chestBone.position.y, targetChestY, 4.5, dt);
      chestBone.rotation.x = THREE.MathUtils.damp(chestBone.rotation.x, targetChestPitch, 4.5, dt);
    }
  });

  return <primitive object={scene} position={[0, -0.16, 0]} scale={1.08} />;
}

function RobotLoader() {
  return (
    <div
      role="status"
      aria-label="Loading 3D assistant model"
      className="flex h-full w-full items-center justify-center"
    >
      <div className="flex flex-col items-center gap-3 text-xs text-mutedText">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-border border-t-accent" />
        <span className="font-mono text-[11px] uppercase tracking-wider">Loading 3D Core</span>
      </div>
    </div>
  );
}

export function InteractiveRobot({
  cursorRef,
  reducedMotion,
}: {
  cursorRef: React.MutableRefObject<CursorTarget>;
  reducedMotion: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) return null;

  return (
    <div
      data-testid="interactive-robot-container"
      role="img"
      aria-label="Interactive 3D AI humanoid robot responding to cursor movement"
      className="relative h-[500px] w-full xl:h-[560px]"
    >
      <RobotErrorBoundary onError={() => setFailed(true)}>
        <Suspense fallback={<RobotLoader />}>
          <Canvas
            dpr={[1, 1.5]}
            camera={{ position: [0, 0.18, 3.15], fov: 38 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
            onCreated={({ gl }) => {
              gl.setClearColor(0x000000, 0);
            }}
            style={{ background: 'transparent' }}
            className="h-full w-full"
          >
            <RobotLighting />
            <RobotModel cursorRef={cursorRef} reducedMotion={reducedMotion} />
          </Canvas>
        </Suspense>
      </RobotErrorBoundary>
    </div>
  );
}
