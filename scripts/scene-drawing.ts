/**
 * Draws the Cell as a dimensioned engineering drawing, straight from the same
 * geometry data the renderer uses. This exists because a drawing can be checked
 * without a GPU: if the proportions are wrong here, they are wrong in the scene.
 *
 *   npm run draw:cell   →  docs/cell-drawing.svg
 */
import { CELL, CELL_ENVELOPE, FOUP, LOAD_PORT } from '../src/app/scene/dimensions'
import { MATERIALS, type MaterialDef } from '../src/app/scene/materials'
import { buildCell, type Part } from '../src/app/scene/parts'

const SCALE = 420 // pixels per metre
const MARGIN = { left: 90, right: 90, top: 60, bottom: 70 }
const VIEW = { width: CELL_ENVELOPE.maxX * 2 * SCALE, height: CELL_ENVELOPE.maxY * SCALE }

type Axis = 'front' | 'side'

/** Each view is drawn in its own frame: x across the frame, y up from the floor. */
function toScreen(part: Part, axis: Axis): { x: number; y: number; w: number; h: number } {
  const [px, py, pz] = part.position
  const across = axis === 'front' ? px : pz
  const halfAcross =
    part.shape.kind === 'box' ? part.shape.size[0] / 2 : part.shape.kind === 'cylinder' ? part.shape.radius : part.shape.width / 2
  const fullHeight =
    part.shape.kind === 'box' ? part.shape.size[1] : part.shape.kind === 'cylinder' ? part.shape.height : part.shape.height
  const halfHeight = fullHeight / 2

  return {
    x: VIEW.width / 2 + (across - halfAcross) * SCALE,
    y: MARGIN.top + (CELL_ENVELOPE.maxY - py - halfHeight) * SCALE,
    w: Math.max(halfAcross * 2 * SCALE, 1),
    h: Math.max(halfHeight * 2 * SCALE, 1),
  }
}

const shade = (part: Part): string => {
  const def: MaterialDef = MATERIALS[part.material]
  return def.color
}

function dimension(x1: number, y1: number, x2: number, y2: number, label: string, offset = -6): string {
  const midX = (x1 + x2) / 2 + offset
  const midY = (y1 + y2) / 2
  // Ticks drawn as lines: cairosvg's marker support cannot rasterise them.
  const tick = (x: number, y: number) => `<line x1="${x - 4}" y1="${y}" x2="${x + 4}" y2="${y}" />`
  return `
    <g class="dim">
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />
      ${tick(x1, y1)}${tick(x2, y2)}
      <text x="${midX}" y="${midY}" text-anchor="middle" transform="rotate(-90 ${midX} ${midY})">${label}</text>
    </g>`
}

/** Draw the nearest part last, or the projection shows spokes through panels. */
function byDepth(axis: Axis) {
  return (a: Part, b: Part): number =>
    axis === 'front' ? a.position[2] - b.position[2] : b.position[0] - a.position[0]
}

function view(axis: Axis, title: string, parts: readonly Part[], dx: number): string {
  const body = parts
    .filter((part) => !part.ground && part.id !== 'floor')
    .slice()
    .sort(byDepth(axis))
    .map((part) => {
      const rect = toScreen(part, axis)
      const opacity = part.material === 'polycarbonate' ? 0.35 : 1
      return `<rect x="${rect.x.toFixed(1)}" y="${rect.y.toFixed(1)}" width="${rect.w.toFixed(1)}" height="${rect.h.toFixed(1)}" fill="${shade(part)}" fill-opacity="${opacity}" stroke="#1b2026" stroke-width="0.6" />`
    })
    .join('')

  const shelfY = MARGIN.top + (CELL_ENVELOPE.maxY - LOAD_PORT.shelfHeight) * SCALE
  const topY = MARGIN.top + (CELL_ENVELOPE.maxY - CELL.height) * SCALE
  const floorY = MARGIN.top + CELL_ENVELOPE.maxY * SCALE
  return `
  <g class="view" transform="translate(${dx}, 0)">
    <text x="0" y="${MARGIN.top - 26}" class="title">${title}</text>
    ${body}
    <line x1="-20" y1="${floorY}" x2="${VIEW.width + 20}" y2="${floorY}" stroke="#8b949e" stroke-width="1.2" />
    <line x1="-20" y1="${topY}" x2="-30" y2="${topY}" stroke="#8b949e" stroke-width="0.8" />
    <line x1="-20" y1="${shelfY}" x2="-30" y2="${shelfY}" stroke="#8b949e" stroke-width="0.8" />
    ${dimension(-14, floorY, -14, topY, `1.90 m tool`, -8)}
    ${dimension(-42, floorY, -42, shelfY, `0.90 m shelf`, -8)}
  </g>`
}

function foupOutline(): string {
  // A 300 mm FOUP ghosted onto the shelf, to check the port is FOUP-sized.
  const shelfY = MARGIN.top + (CELL_ENVELOPE.maxY - LOAD_PORT.shelfHeight) * SCALE
  const width = FOUP.width * SCALE
  const height = FOUP.height * SCALE
  const x = VIEW.width / 2 - width / 2
  return `
  <g class="ghost">
    <rect x="${x.toFixed(1)}" y="${(shelfY - height).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" />
    <text x="${(x + width + 8).toFixed(1)}" y="${(shelfY - height / 2).toFixed(1)}">300 mm FOUP</text>
  </g>`
}

function doorTravel(): string {
  const apertureTop = MARGIN.top + (CELL_ENVELOPE.maxY - (LOAD_PORT.shelfHeight + LOAD_PORT.apertureHeight)) * SCALE
  const drop = LOAD_PORT.doorTravel * SCALE
  const x = VIEW.width / 2 + LOAD_PORT.doorWidth * SCALE * 0.75
  return `
  <g class="travel">
    <line x1="${x}" y1="${apertureTop}" x2="${x}" y2="${apertureTop + drop}" />
    <text x="${x + 8}" y="${apertureTop + drop / 2}">door travel 0.42 m</text>
  </g>`
}

const scene = buildCell({ doorOpen: 0 })
const openScene = buildCell({ doorOpen: 1 })

const CANVAS = { width: 2 * VIEW.width + 100 + MARGIN.left + MARGIN.right }
const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS.width}" height="${VIEW.height + MARGIN.top + MARGIN.bottom + 40}" viewBox="${-MARGIN.left} ${-MARGIN.top} ${CANVAS.width} ${VIEW.height + MARGIN.top + MARGIN.bottom + 40}">
  <defs>
    <style>
      text { font-family: ui-sans-serif, system-ui, sans-serif; fill: #6e7781; font-size: 11px; }
      .title { font-size: 13px; font-weight: 600; fill: #24292f; letter-spacing: 0.04em; text-transform: uppercase; }
      .dim line { stroke: #8b949e; stroke-width: 0.8; }
      .ghost rect { fill: none; stroke: #0969da; stroke-dasharray: 4 3; stroke-width: 1; }
      .ghost text { fill: #0969da; }
      .travel line { stroke: #bf8700; stroke-width: 1.2; stroke-dasharray: 5 3; }
      .travel text { fill: #bf8700; }
      .note { font-size: 10.5px; }
    </style>
  </defs>
  <rect x="${-MARGIN.left}" y="${-MARGIN.top}" width="100%" height="100%" fill="#ffffff" />
  ${view('front', 'Front elevation — operator side', scene.parts, 0)}
  ${view('side', 'Side elevation — EFEM side', scene.parts, VIEW.width + 60)}
  ${foupOutline()}
  ${doorTravel()}
  <g transform="translate(0, ${VIEW.height + 46})">
    <text class="note">All dimensions in metres. Frame: ${CELL.profile * 1000} mm aluminium extrusion, ${CELL.width} × ${CELL.depth} m footprint. Drawn from src/app/scene/parts.ts — the same data the renderer draws.</text>
    <text class="note" y="14">Door: shut (solid) / open, dropped ${LOAD_PORT.doorTravel} m (blue ghost uses a ${FOUP.width * 1000} mm FOUP for scale). ${openScene.parts.length} parts.</text>
  </g>
</svg>
`

console.log(svg)
