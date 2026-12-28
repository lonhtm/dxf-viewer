/** Layout of MLINE entities: several lines side by side, which share their corners and may be
 * closed by caps at the ends.
 *
 * The entity holds where each line goes, with justification and scale applied. Its style, an
 * MLINESTYLE, adds color and line type of each line, the caps, and the lines across the corners.
 * The fill between the lines, and the caps between inner lines, are not laid out.
 */

const StyleFlag = Object.freeze({
    CORNERS: 2,
    START_SQUARE: 16,
    START_ROUND: 64,
    END_SQUARE: 256,
    END_ROUND: 1024
})
const CAP_SEGMENTS = 16

/** @param {object} entity Raw DXF MLINE entity.
 * @param {?object} style Raw DXF MLINESTYLE. Without it there are the lines alone.
 * @returns {Array<{points: Array<{x: number, y: number}>, element: number}>} Lines, each with the
 *  index of the element of the style which it looks like.
 * @throws {Error} When the entity is not consistent.
 */
export function LayOutMultiLine(entity, style) {
    const {vertices} = entity
    if (vertices.length < 2) {
        return []
    }
    const count = vertices[0].elements.length
    if (vertices.some(({elements, miter, direction}) =>
        elements.length !== count || !miter || !direction)) {

        throw new Error("Vertices of a multiline differ in the number of lines")
    }
    /* Points of each element at each vertex. */
    const corners = vertices.map(({position, miter, elements}) =>
        elements.map(([distance = 0]) => Move(position, miter, distance)))
    const lines = []

    const segmentCount = entity.isClosed ? vertices.length : vertices.length - 1
    for (let i = 0; i < segmentCount; i++) {
        const next = corners[(i + 1) % vertices.length]
        vertices[i].elements.forEach((parameters, element) => {
            const start = corners[i][element]
            /* Where the line starts, and then where it is cut and goes on by turns. */
            const [, ...stops] = parameters
            if (stops.length === 0) {
                stops.push(0)
            }
            for (let j = 0; j < stops.length; j += 2) {
                lines.push({
                    element,
                    points: [Move(start, vertices[i].direction, stops[j]),
                             j + 1 < stops.length ?
                                 Move(start, vertices[i].direction, stops[j + 1]) : next[element]]
                })
            }
        })
    }

    if (!style || style.elements.length !== count || count < 2) {
        return lines
    }
    const order = [...style.elements.keys()]
        .sort((a, b) => style.elements[a].offset - style.elements[b].offset)
    const bottom = order[0]
    const top = order.at(-1)
    const Has = flag => (style.flags & flag) !== 0

    /* What joins the outer lines is half in the looks of either. */
    function AddCross(points) {
        const a = points[top], b = points[bottom]
        const middle = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}
        lines.push({points: [a, middle], element: top}, {points: [middle, b], element: bottom})
    }
    function AddRound(points, isStart) {
        const a = points[top], b = points[bottom]
        const center = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}
        const radius = Math.hypot(a.x - center.x, a.y - center.y)
        const angle = Math.atan2(a.y - center.y, a.x - center.x)
        const arc = Array.from({length: CAP_SEGMENTS + 1}, (_, i) => {
            const t = angle + (isStart ? 1 : -1) * Math.PI * i / CAP_SEGMENTS
            return {x: center.x + radius * Math.cos(t), y: center.y + radius * Math.sin(t)}
        })
        lines.push({points: arc.slice(0, CAP_SEGMENTS / 2 + 1), element: top},
                   {points: arc.slice(CAP_SEGMENTS / 2), element: bottom})
    }

    if (Has(StyleFlag.CORNERS)) {
        const inner = entity.isClosed ? corners : corners.slice(1, -1)
        inner.forEach(AddCross)
    }
    if (!entity.isClosed) {
        if (!entity.hasNoStartCap) {
            if (Has(StyleFlag.START_SQUARE)) {
                AddCross(corners[0])
            }
            if (Has(StyleFlag.START_ROUND)) {
                AddRound(corners[0], true)
            }
        }
        if (!entity.hasNoEndCap) {
            if (Has(StyleFlag.END_SQUARE)) {
                AddCross(corners.at(-1))
            }
            if (Has(StyleFlag.END_ROUND)) {
                AddRound(corners.at(-1), false)
            }
        }
    }
    return lines
}

function Move(point, direction, distance) {
    return {x: point.x + direction.x * distance, y: point.y + direction.y * distance}
}
