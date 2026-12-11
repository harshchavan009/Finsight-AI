"use client";

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { MarketTerrainPoint } from "@/lib/api";
import { useTheme } from "../ThemeProvider";

function sampleElevation(points: MarketTerrainPoint[], u: number, v: number): number {
  if (!points || points.length === 0) {
    return 0.12 * Math.sin(u * Math.PI * 3) * Math.sin(v * Math.PI);
  }
  const scaled = u * Math.max(0, points.length - 1);
  const idx0 = Math.floor(scaled);
  const idx1 = Math.min(points.length - 1, idx0 + 1);
  const t = scaled - idx0;
  // Cosine smooth interpolation between live market/SEC benchmarks
  const mu = (1 - Math.cos(t * Math.PI)) * 0.5;
  const e0 = Math.max(-1.5, Math.min(1.5, points[idx0].elevation));
  const e1 = Math.max(-1.5, Math.min(1.5, points[idx1].elevation));
  const base = e0 * (1 - mu) + e1 * mu;
  const ridgeProfile = Math.sin(v * Math.PI);
  const secondaryWave = 0.16 * Math.sin(u * Math.PI * 4 + v * Math.PI * 2);
  return (base * 1.45 + secondaryWave) * ridgeProfile;
}

function TerrainSurfaceMesh({
  points,
  isDark,
  isActive,
}: {
  points: MarketTerrainPoint[];
  isDark: boolean;
  isActive: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);

  const { solidGeo, wireGeo } = useMemo(() => {
    const segX = 52;
    const segZ = 22;
    const width = 14.5;
    const depth = 5.6;

    const plane = new THREE.PlaneGeometry(width, depth, segX, segZ);
    plane.rotateX(-Math.PI / 2);

    const pos = plane.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const u = (x + width / 2) / width;
      const v = (z + depth / 2) / depth;
      const y = sampleElevation(points, u, v);
      pos.setY(i, y);
    }
    plane.computeVertexNormals();

    const wire = new THREE.WireframeGeometry(plane);
    return { solidGeo: plane, wireGeo: wire };
  }, [points]);

  useEffect(() => {
    return () => {
      solidGeo.dispose();
      wireGeo.dispose();
    };
  }, [solidGeo, wireGeo]);

  useFrame((state) => {
    if (!isActive || !groupRef.current) return;
    const t = state.clock.getElapsedTime();
    groupRef.current.rotation.y = Math.sin(t * 0.18) * 0.08;
    groupRef.current.position.y = -0.35 + Math.sin(t * 0.32) * 0.04;
  });

  return (
    <group ref={groupRef} position={[0, -0.35, 0]} rotation={[0.18, -0.06, 0]}>
      <mesh geometry={solidGeo}>
        <meshStandardMaterial
          color={isDark ? "#0f172a" : "#e7e2d8"}
          roughness={0.85}
          metalness={0.12}
          transparent
          opacity={isDark ? 0.92 : 0.85}
        />
      </mesh>
      <lineSegments geometry={wireGeo}>
        <lineBasicMaterial
          color={isDark ? "#3b82f6" : "#1d4ed8"}
          transparent
          opacity={isDark ? 0.45 : 0.35}
        />
      </lineSegments>
    </group>
  );
}

export function MarketTerrainCanvas({
  points,
  isActive,
}: {
  points: MarketTerrainPoint[];
  isActive: boolean;
}) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  return (
    <div
      data-testid="market-terrain-canvas"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
    >
      <Canvas
        dpr={[1, 1.5]}
        frameloop={isActive ? "always" : "never"}
        camera={{ position: [0, 3.3, 7.6], fov: 38 }}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      >
        <ambientLight intensity={isDark ? 0.7 : 1.0} />
        <directionalLight position={[4, 7, 5]} intensity={isDark ? 1.4 : 1.2} color="#60a5fa" />
        <directionalLight position={[-5, 4, -3]} intensity={0.7} color="#34d399" />
        <TerrainSurfaceMesh points={points} isDark={isDark} isActive={isActive} />
      </Canvas>
    </div>
  );
}
