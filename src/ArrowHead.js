/** Arrowheads of leaders: the shapes AutoCAD's built-in arrowhead blocks have.
 *
 * Every shape is defined for a size of 1, with the point it marks at zero and the leader line going
 * away from it along +X. Proportions follow the blocks AutoCAD writes into its files, by way of
 * ezdxf (`ezdxf/render/arrows.py`).
 */

/** Half of the width of a closed or open arrow of length 1: it is three times as long as wide. */
const ARROW_HALF_WIDTH = 1 / 6
/** Half of the height of a datum triangle of length 1, which is equilateral. */
const DATUM_HALF_WIDTH = Math.tan(Math.PI / 6)
const INTEGRAL_RADIUS = Math.SQRT2 / 4
const ARCH_TICK_WIDTH = 0.15
const CIRCLE_SEGMENTS = 32

/** @typedef {object} ArrowHeadShape
 * @property {number} length How much of the leader line the arrowhead takes the place of.
 * @property {Array<{points: Array<{x: number, y: number}>, closed: boolean}>} lines
 * @property {Array<Array<{x: number, y: number}>>} areas Filled convex polygons.
 */

function Shape({length = 1, lines = [], areas = []}) {
    return {
        length,
        lines: lines.map(points => ({
            points: points.map(([x, y]) => ({x, y})),
            closed: Boolean(points.closed)
        })),
        areas: areas.map(points => points.map(([x, y]) => ({x, y})))
    }
}

function Closed(points) {
    return Object.assign(points, {closed: true})
}

/** Points of an arc, of a whole circle without the last one, which repeats the first. */
function Arc(cx, radius, startAngle = 0, endAngle = 2 * Math.PI) {
    const isCircle = endAngle - startAngle === 2 * Math.PI
    const points = []
    for (let i = 0; i < CIRCLE_SEGMENTS + (isCircle ? 0 : 1); i++) {
        const a = startAngle + (endAngle - startAngle) * i / CIRCLE_SEGMENTS
        points.push([cx + radius * Math.cos(a), radius * Math.sin(a)])
    }
    return isCircle ? Closed(points) : points
}

const triangle = [[0, 0], [1, -ARROW_HALF_WIDTH], [1, ARROW_HALF_WIDTH]]
const box = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]
const datum = [[0, DATUM_HALF_WIDTH], [0, -DATUM_HALF_WIDTH], [1, 0]]
/* From the edge of a circle or a box to where the leader line starts. */
const stem = [[0.5, 0], [1, 0]]
const axis = [[0, 0], [1, 0]]

function OpenArrow(halfWidth) {
    return Shape({lines: [[[1, -halfWidth], [0, 0], [1, halfWidth]], axis]})
}

const closedFilled = Shape({areas: [triangle]})

/* Indexed by block name in upper case without the leading underscore. */
const shapes = new Map([
    ["", closedFilled],
    ["CLOSEDFILLED", closedFilled],
    ["CLOSEDBLANK", Shape({lines: [Closed([...triangle])]})],
    ["CLOSED", Shape({lines: [Closed([...triangle]), [...axis].reverse()]})],
    ["OPEN", OpenArrow(ARROW_HALF_WIDTH)],
    ["OPEN30", OpenArrow(Math.tan(Math.PI / 12))],
    ["OPEN90", Shape({lines: [[[0.5, -0.5], [0, 0], [0.5, 0.5]], axis]})],
    ["DOT", Shape({areas: [Arc(0, 0.5)], lines: [stem]})],
    ["DOTSMALL", Shape({length: 0, areas: [Arc(0, 0.125)]})],
    ["DOTBLANK", Shape({lines: [Arc(0, 0.5), stem]})],
    ["SMALL", Shape({length: 0, lines: [Arc(0, 0.25)]})],
    ["ORIGIN", Shape({lines: [Arc(0, 0.5), axis]})],
    ["ORIGIN2", Shape({lines: [Arc(0, 0.5), Arc(0, 0.25), stem]})],
    ["BOXFILLED", Shape({areas: [box], lines: [stem]})],
    ["BOXBLANK", Shape({lines: [Closed([...box]), stem]})],
    ["DATUMFILLED", Shape({areas: [datum]})],
    ["DATUMBLANK", Shape({lines: [Closed([...datum])]})],
    ["OBLIQUE", Shape({length: 0, lines: [[[-0.5, -0.5], [0.5, 0.5]]]})],
    ["ARCHTICK", Shape({length: 0, areas: [ArchTick()]})],
    ["INTEGRAL", Shape({
        length: 0,
        lines: [Arc(-INTEGRAL_RADIUS, INTEGRAL_RADIUS, -Math.PI / 2, 0),
                Arc(INTEGRAL_RADIUS, INTEGRAL_RADIUS, Math.PI / 2, Math.PI)]
    })],
    ["NONE", Shape({length: 0})]
])

/** @returns {number[][]} The oblique stroke with a width. */
function ArchTick() {
    const d = ARCH_TICK_WIDTH / 2 / Math.SQRT2
    return [[-0.5 + d, -0.5 - d], [0.5 + d, 0.5 - d], [0.5 - d, 0.5 + d], [-0.5 - d, -0.5 + d]]
}

/** @param {?string} blockName Name of the arrowhead block, as in DIMLDRBLK. Nothing means the
 *  default one, which is closed and filled.
 * @returns {?ArrowHeadShape} Null when the name is not one of the built-in arrowheads.
 */
export function GetArrowHeadShape(blockName) {
    return shapes.get((blockName ?? "").toUpperCase().replace(/^_/, "")) ?? null
}
