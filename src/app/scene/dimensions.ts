/**
 * Real dimensions in metres. Everything in the scene is built from these, so a
 * FOUP is 300 mm wide because SEMI says so, not because it looked right.
 *
 * Sources and honesty: FOUP envelope and load-port shelf height follow the
 * published SEMI E47.1 / E15.1 figures to within a few millimetres; the frame
 * and panel dimensions are a plausible 300 mm tool, not a specific vendor's.
 */
export const CELL = {
  /** Outside width of the frame, across the load port. */
  width: 1.26,
  /** Outside depth, from load port face to the chamber side. */
  depth: 0.96,
  /** Overall height to the top rail. */
  height: 2.0,
  /** Aluminium extrusion profile: 60 × 60 mm is the common fab size. */
  profile: 0.06,
} as const

export const LOAD_PORT = {
  /** Top of the FOUP shelf above the floor (SEMI ergonomic load height). */
  shelfHeight: 0.9,
  shelfWidth: 0.7,
  shelfDepth: 0.5,
  /** The FOUP door aperture the port presents. */
  apertureWidth: 0.34,
  apertureHeight: 0.34,
  /** Our door plate is slightly larger than the aperture it covers. */
  doorWidth: 0.42,
  doorHeight: 0.4,
  doorThickness: 0.03,
  /** How far the door drops to clear the aperture. */
  doorTravel: 0.42,
  /**
   * How far the dock plate carries the carrier into the tool to seal it against
   * the port door. Real ports stroke about 100 mm.
   */
  dockTravel: 0.1,
  /** Clamp pins close this far on each side of the FOUP base flange. */
  clampTravel: 0.03,
  /** Clamp pin cross-section, square. */
  clampPinSize: 0.03,
  clampPinHeight: 0.05,
} as const

/**
 * The overhead rail the OHT runs on. It is fab infrastructure, not part of the
 * tool, so it sits outside the Cell's envelope on purpose.
 */
export const OHT = {
  /** Rail height above the floor: above the tool's own 2.0 m frame. */
  railHeight: 2.06,
  /** The rail runs along X, centred on the port's Z so a vehicle can stop over it. */
  railFromX: -2.4,
  railToX: 0.5,
  railDepth: 0.18,
  beamWidth: 0.06,
  /** Vehicle body. */
  bodyWidth: 0.44,
  bodyDepth: 0.5,
  bodyHeight: 0.16,
  /** Where the vehicle parks when idle: the far end of the rail. */
  parkX: -2.2,
  /** Top of the FOUP when the hoist is fully up. */
  carryUpY: 1.62,
  /** Bottom of the FOUP's travel sits it on the port shelf. */
  carryDownY: 0.9,
} as const

/** A 300 mm FOUP: envelope from SEMI E47.1, rounded to the millimetre. */
export const FOUP = {
  width: 0.3,
  depth: 0.32,
  height: 0.33,
  /** 25 wafers on a 10 mm pitch: SEMI E47.1, and why 25 is the number. */
  slotCount: 25,
  slotPitch: 0.01,
  /** Height of slot 1 above the FOUP's bottom face, inside the base flange. */
  firstSlotY: 0.052,
  waferDiameter: 0.296,
  /**
   * A 300 mm wafer is 0.775 mm thick. Drawn at 4 mm: at 2 m a 0.8 mm disc is a
   * shimmer, and the Lab is about seeing *which* slots the map recorded.
   */
  waferThickness: 0.004,
} as const

export const FLOOR = {
  /** Polished epoxy over a raised floor: 600 mm tiles. */
  tileSize: 0.6,
} as const

/** Every part must sit inside this envelope, or it is building outside the room. */
export const CELL_ENVELOPE = {
  minX: -0.9,
  maxX: 0.9,
  minY: 0,
  maxY: 2.3,
  minZ: -1.0,
  maxZ: 1.0,
} as const
