import { ContactShadows, OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense } from 'react'

const METAL = { color: '#c9ced6', metalness: 0.85, roughness: 0.35 }
const PANEL = { color: '#e8eaee', metalness: 0.2, roughness: 0.6 }
const DARK = { color: '#2a2f36', metalness: 0.4, roughness: 0.7 }

function AluminiumFrame() {
  const posts: [number, number, number][] = [
    [-0.6, 0, -0.45],
    [0.6, 0, -0.45],
    [-0.6, 0, 0.45],
    [0.6, 0, 0.45],
  ]
  return (
    <group>
      {posts.map(([x, , z]) => (
        <mesh key={`${x}${z}`} position={[x, 0.95, z]} castShadow>
          <boxGeometry args={[0.06, 1.9, 0.06]} />
          <meshStandardMaterial {...METAL} />
        </mesh>
      ))}
      <mesh position={[0, 1.9, 0]} castShadow>
        <boxGeometry args={[1.26, 0.06, 0.96]} />
        <meshStandardMaterial {...METAL} />
      </mesh>
      <mesh position={[0, 1.9, -0.45]} castShadow>
        <boxGeometry args={[1.26, 0.06, 0.06]} />
        <meshStandardMaterial {...METAL} />
      </mesh>
      <mesh position={[0, 1.9, 0.45]} castShadow>
        <boxGeometry args={[1.26, 0.06, 0.06]} />
        <meshStandardMaterial {...METAL} />
      </mesh>
    </group>
  )
}

function LoadPort() {
  return (
    <group>
      <mesh position={[0, 0.9, -0.42]} receiveShadow castShadow>
        <boxGeometry args={[1.1, 1.7, 0.06]} />
        <meshStandardMaterial {...PANEL} />
      </mesh>
      <mesh position={[0, 0.7, 0.02]} castShadow>
        <boxGeometry args={[0.62, 0.5, 0.02]} />
        <meshStandardMaterial {...DARK} />
      </mesh>
      <mesh position={[0, 0.42, 0.28]} castShadow receiveShadow>
        <boxGeometry args={[0.7, 0.06, 0.5]} />
        <meshStandardMaterial {...METAL} />
      </mesh>
      <mesh position={[0, 0.62, 0.28]} castShadow>
        <boxGeometry args={[0.42, 0.34, 0.4]} />
        <meshStandardMaterial color="#3d4753" metalness={0.1} roughness={0.5} transparent opacity={0.85} />
      </mesh>
    </group>
  )
}

function Door({ open }: { open: number }) {
  return (
    <group position={[0, 0.7, 0.04]}>
      <mesh position={[0, -0.25 + open * 0.42, 0]} castShadow>
        <boxGeometry args={[0.6, 0.48, 0.03]} />
        <meshStandardMaterial color="#b9c0c9" metalness={0.9} roughness={0.25} />
      </mesh>
    </group>
  )
}

function Floor() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
      <planeGeometry args={[8, 8]} />
      <meshStandardMaterial color="#1d2228" roughness={0.9} metalness={0.1} />
    </mesh>
  )
}

export function Scene({ doorOpen }: { doorOpen: number }) {
  return (
    <Canvas shadows camera={{ position: [2.2, 1.7, 2.4], fov: 45 }}>
      <color attach="background" args={['#12161b']} />
      <hemisphereLight intensity={0.6} groundColor="#1a1f24" />
      <directionalLight
        position={[3, 5, 2]}
        intensity={2.1}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-3}
        shadow-camera-right={3}
        shadow-camera-top={3}
        shadow-camera-bottom={-3}
      />
      <Suspense fallback={null}>
        <Floor />
        <AluminiumFrame />
        <LoadPort />
        <Door open={doorOpen} />
        <ContactShadows position={[0, 0.001, 0]} opacity={0.55} scale={6} blur={2.2} far={2} />
      </Suspense>
      <OrbitControls enablePan={false} minDistance={1.4} maxDistance={6} maxPolarAngle={Math.PI / 2.05} />
    </Canvas>
  )
}
