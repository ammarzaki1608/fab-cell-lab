import { ContactShadows, Environment, Html, Lightformer, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { ACESFilmicToneMapping, CanvasTexture, DoubleSide, Group, SRGBColorSpace } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { FoupContent } from '../station'
import { findPreset, type CameraPreset } from './scene/cameras'
import { createRig, poseOf } from './scene/cameraRig'
import { LOAD_PORT } from './scene/dimensions'
import { MATERIALS, type MaterialDef } from './scene/materials'
import { buildCellStatic, buildOht, floorGrid, splitMoving, type Part, type SceneLabel } from './scene/parts'
import { buildTransfer } from './scene/transfer'
import { buildGauge } from './scene/gauge'
import { createFollower } from './scene/smoothing'

/** Prints text into a texture, so a decal costs 2 triangles instead of a font. */
function useDecalTexture(text: string | undefined) {
  return useMemo(() => {
    if (!text) return null
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const context = canvas.getContext('2d')
    if (context) {
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = '#e8ecf1'
      context.font = '600 56px ui-sans-serif, system-ui, sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(text, canvas.width / 2, canvas.height / 2)
    }
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 4
    return texture
  }, [text])
}

function PartMesh({ part }: { part: Part }) {
  // Widened to MaterialDef: `satisfies` keeps each entry's literal type, which
  // would make the optional fields (transparent, emissive) invisible here.
  const def: MaterialDef = MATERIALS[part.material]
  const decal = useDecalTexture(part.text)

  return (
    <mesh
      name={part.id}
      position={[part.position[0], part.position[1], part.position[2]]}
      rotation={part.rotation ? [part.rotation[0], part.rotation[1], part.rotation[2]] : [0, 0, 0]}
      castShadow={part.shadow === 'cast' || part.shadow === 'both'}
      receiveShadow={part.shadow === 'receive' || part.shadow === 'both'}
    >
      {part.shape.kind === 'box' && <boxGeometry args={[part.shape.size[0], part.shape.size[1], part.shape.size[2]]} />}
      {part.shape.kind === 'cylinder' && (
        <cylinderGeometry args={[part.shape.radius, part.shape.radius, part.shape.height, part.shape.segments ?? 16]} />
      )}
      {part.shape.kind === 'plane' && <planeGeometry args={[part.shape.width, part.shape.height]} />}
      {decal ? (
        <meshBasicMaterial map={decal} transparent toneMapped={false} side={DoubleSide} depthWrite={false} />
      ) : (
        <meshStandardMaterial
          color={def.color}
          metalness={def.metalness}
          roughness={def.roughness}
          transparent={def.transparent ?? false}
          opacity={def.opacity ?? 1}
          {...(part.shape.kind === 'plane' ? { side: DoubleSide } : {})}
          emissive={def.emissive ?? '#000000'}
          emissiveIntensity={def.emissiveIntensity ?? 0}
        />
      )}
    </mesh>
  )
}

/**
 * The Cell. Everything static is built once; the door is a child group that the
 * render loop translates, so a moving Mechanism creates no React work at all.
 */
function CellBody({
  doorOpen,
  dockPosition,
  clampPosition,
  oht,
  transfer,
  gauge,
}: {
  doorOpen: number
  dockPosition: number
  clampPosition: number
  oht: { parts: readonly Part[] }
  transfer: { parts: readonly Part[] }
  gauge: { parts: readonly Part[] }
}) {
  // The door is built at rest and translated by the render loop below; the slow
  // mechanisms are placed from their Tags, so their parts are rebuilt instead.
  const { fixed, moving } = useMemo(
    () => splitMoving(buildCellStatic({ dockPosition, clampPosition }).parts),
    [dockPosition, clampPosition],
  )
  const grid = useMemo(() => floorGrid(), [])
  const door = useRef<Group>(null)
  const follower = useRef(createFollower(0, 40))
  const target = useRef(0)

  target.current = doorOpen

  useFrame((_, delta) => {
    const group = door.current
    if (!group) return
    follower.current.set(target.current)
    const openness = follower.current.read(delta * 1000)
    // The Station owns DoorPosition; this only decides where to draw the plate.
    group.position.y = -openness * LOAD_PORT.doorTravel
  })

  return (
    <group>
      {grid.map((part) => (
        <PartMesh key={part.id} part={part} />
      ))}
      {fixed.map((part) => (
        <PartMesh key={part.id} part={part} />
      ))}
      <group ref={door}>
        {moving.map((part) => (
          <PartMesh key={part.id} part={part} />
        ))}
      </group>
      {oht.parts.map((part) => (
        <PartMesh key={part.id} part={part} />
      ))}
      {transfer.parts.map((part) => (
        <PartMesh key={part.id} part={part} />
      ))}
      {gauge.parts.map((part) => (
        <PartMesh key={part.id} part={part} />
      ))}
    </group>
  )
}

function TagLabels({ labels, visible }: { labels: readonly SceneLabel[]; visible: boolean }) {
  if (!visible) return null
  return (
    <>
      {labels.map((label) => (
        <Html
          key={label.id}
          position={[label.anchor[0], label.anchor[1], label.anchor[2]]}
          center
          distanceFactor={2.4}
          zIndexRange={[20, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <span className="tag-label">{label.text}</span>
        </Html>
      ))}
    </>
  )
}

/**
 * Eases the camera to a preset, then hands control to the user.
 *
 * The rig only touches the camera while it is flying. The moment the user drags
 * or wheels, `onStart` releases it for good — otherwise every orbit is undone a
 * frame later and the scene cannot be turned.
 */
function CameraRig({ preset, takeBack }: { preset: CameraPreset; takeBack: number }) {
  const { camera } = useThree()
  const controls = useRef<OrbitControlsImpl>(null)
  const rig = useRef(createRig())

  useEffect(() => {
    // `takeBack` changes every time a preset button is pressed, so pressing the
    // button you are already on flies home again instead of doing nothing.
    rig.current.goTo(poseOf(preset))
  }, [preset, takeBack])

  useFrame((_, delta) => {
    const orbit = controls.current
    if (!orbit) return
    const step = rig.current.step(delta * 1000, {
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: [orbit.target.x, orbit.target.y, orbit.target.z],
    })
    if (!step) return
    camera.position.set(step.position[0], step.position[1], step.position[2])
    orbit.target.set(step.target[0], step.target[1], step.target[2])
    orbit.update()
  })

  return (
    <OrbitControls
      ref={controls}
      onStart={() => rig.current.release()}
      enablePan
      enableZoom
      zoomSpeed={0.85}
      enableDamping
      dampingFactor={0.08}
      minDistance={0.4}
      maxDistance={7}
      maxPolarAngle={Math.PI / 2.02}
    />
  )
}

/**
 * Contact shadows under the tool, lit by lightformers rather than a downloaded
 * HDR: the scene must work offline, and an asset fetched at runtime is a
 * dependency nobody can see in the repository.
 */
function Studio() {
  return (
    <>
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={3.4} position={[2, 3, 2]} scale={[4, 4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.8} position={[-3, 2, -1]} scale={[4, 3, 1]} color="#9fb6cc" target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.4} position={[0, 4, -3]} scale={[6, 1, 1]} target={[0, 0, 0]} />
        {/* A low front fill, so the stainless catches a highlight instead of a flat grey. */}
        <Lightformer form="rect" intensity={0.9} position={[1.4, 0.4, 3]} scale={[3, 1.2, 1]} color="#dfe9f5" target={[0, 0.8, 0]} />
      </Environment>
      <ambientLight intensity={0.26} />
      <directionalLight
        position={[2.6, 4.2, 2.2]}
        intensity={2.6}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-2.5}
        shadow-camera-right={2.5}
        shadow-camera-top={2.5}
        shadow-camera-bottom={-2.5}
        shadow-bias={-0.0004}
      />
      <ContactShadows position={[0, 0.002, 0]} opacity={0.5} scale={5} blur={2.4} far={1.6} resolution={512} />
    </>
  )
}

/** Where the OHT is, straight from the Tag table — not an animation. */
export interface OhtState {
  readonly vehiclePosition: number
  readonly hoistPosition: number
  readonly carrierOnPort: boolean
  readonly carrierOnVehicle: boolean
  /** 0 = plate out, 1 = carrier docked against the port door. */
  readonly dockPosition?: number
  /** 0 = clamp pins clear, 1 = closed on the carrier base flange. */
  readonly clampPosition?: number
  /** What is inside the carrier. Drawn, never readable by a Program. */
  readonly foup?: FoupContent | null
  /** The map the Program wrote, index 0 = slot 1. */
  readonly slotMap?: readonly boolean[]
  /** True once the Program says the sweep finished. */
  readonly mapDone?: boolean
  /** How many of the carrier's wafers are out of it: on the blade, chuck or chamber. */
  readonly wafersAway?: number
}

/** The transfer module's telemetry, straight from the Tag table. */
export interface TransferTelemetry {
  readonly theta: number
  readonly radius: number
  readonly holding: boolean
  readonly alignerWafer: boolean
  readonly alignerAngle: number
  readonly chamberWafer: boolean
  readonly slitOpen: number
}

export interface SceneProps {
  doorOpen: number
  oht?: OhtState
  transfer?: TransferTelemetry
  /** PressureMbar: what the Program's scaling produced, which is what the dial shows. */
  pressureMbar?: number
  presetId: CameraPreset['id']
  /** Bumped whenever the user asks for a view, so repeats re-frame. */
  takeBack?: number
  showLabels: boolean
}

const STILL_TRANSFER: TransferTelemetry = {
  theta: 0,
  radius: 0.22,
  holding: false,
  alignerWafer: false,
  alignerAngle: 0,
  chamberWafer: false,
  slitOpen: 0,
}

export function Scene({ doorOpen, oht, transfer, pressureMbar = 0, presetId, takeBack = 0, showLabels }: SceneProps) {
  const preset = useMemo(() => findPreset(presetId), [presetId])
  const still: OhtState = oht ?? { vehiclePosition: 0, hoistPosition: 0, carrierOnPort: false, carrierOnVehicle: false }
  const {
    vehiclePosition,
    hoistPosition,
    carrierOnPort,
    carrierOnVehicle,
    dockPosition = 0,
    clampPosition = 0,
    foup = null,
    slotMap,
    mapDone = false,
    wafersAway = 0,
  } = still
  const base = useMemo(() => buildCellStatic().labels, [])
  // Only the vehicle moves, so only its parts are rebuilt when telemetry changes.
  const moving = useMemo(
    () =>
      buildOht({
        vehiclePosition,
        hoistPosition,
        carrierOnPort,
        carrierOnVehicle,
        dockPosition,
        clampPosition,
        foup,
        mapDone,
        wafersAway,
        ...(slotMap === undefined ? {} : { slotMap }),
      }),
    [vehiclePosition, hoistPosition, carrierOnPort, carrierOnVehicle, dockPosition, clampPosition, foup, slotMap, mapDone, wafersAway],
  )
  const arm = transfer ?? STILL_TRANSFER
  const movingArm = useMemo(
    () =>
      buildTransfer({
        robotTheta: arm.theta,
        robotRadius: arm.radius,
        holding: arm.holding,
        alignerWafer: arm.alignerWafer,
        alignerAngle: arm.alignerAngle,
        chamberWafer: arm.chamberWafer,
        slitOpen: arm.slitOpen,
      }),
    [arm.theta, arm.radius, arm.holding, arm.alignerWafer, arm.alignerAngle, arm.chamberWafer, arm.slitOpen],
  )
  const gauge = useMemo(() => buildGauge({ pressureMbar }), [pressureMbar])
  const labels = useMemo(() => [...base, ...moving.labels, ...gauge.labels], [base, moving, gauge])

  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{
        position: [preset.position[0], preset.position[1], preset.position[2]],
        fov: 42,
        near: 0.05,
        far: 40,
      }}
      gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.1 }}
    >
      <color attach="background" args={['#10141a']} />
      <fog attach="fog" args={['#10141a', 6, 14]} />
      <Studio />
      <CellBody
        doorOpen={doorOpen}
        dockPosition={dockPosition}
        clampPosition={clampPosition}
        oht={moving}
        transfer={movingArm}
        gauge={gauge}
      />
      <TagLabels labels={labels} visible={showLabels} />
      <CameraRig preset={preset} takeBack={takeBack} />
    </Canvas>
  )
}
