/** Areas of polylines which have a width, as AutoCAD fills them. */

/** How much longer than half of the width a corner may be. Beyond it the segments just end. */
const MITER_LIMIT = 4
const WIDTH_TOLERANCE = 1e-9

/** @typedef {object} WideSegment A straight segment, whose width may change along it.
 * @property {{x: number, y: number}} start
 * @property {{x: number, y: number}} end
 * @property {number} startWidth
 * @property {number} endWidth
 */

/** Cover wide segments with triangles. Where one starts at the end of the one before, with the same
 * width, the sides of both are extended to meet.
 *
 * @param {WideSegment[]} segments In their order along the polyline.
 * @returns {{vertices: Array<{x: number, y: number}>, indices: number[]}}
 */
export function FillWideSegments(segments) {
    const pieces = []
    for (const segment of segments) {
        const {start, end, startWidth, endWidth} = segment
        const length = Math.hypot(end.x - start.x, end.y - start.y)
        if (length === 0 || (startWidth === 0 && endWidth === 0)) {
            continue
        }
        const normal = {x: -(end.y - start.y) / length, y: (end.x - start.x) / length}
        pieces.push({
            ...segment, normal,
            startOffset: Scale(normal, startWidth / 2),
            endOffset: Scale(normal, endWidth / 2)
        })
    }
    pieces.forEach((piece, i) => {
        const next = pieces[(i + 1) % pieces.length]
        if (next === piece || piece.end.x !== next.start.x || piece.end.y !== next.start.y ||
            Math.abs(piece.endWidth - next.startWidth) > WIDTH_TOLERANCE) {

            return
        }
        const sum = {x: piece.normal.x + next.normal.x, y: piece.normal.y + next.normal.y}
        const length = Math.hypot(sum.x, sum.y)
        /* Cosine of half the turn. */
        const cos = length / 2
        if (cos * MITER_LIMIT < 1) {
            return
        }
        piece.endOffset = next.startOffset =
            Scale({x: sum.x / length, y: sum.y / length}, piece.endWidth / 2 / cos)
    })

    const vertices = []
    const indices = []
    for (const {start, end, startOffset, endOffset} of pieces) {
        const n = vertices.length
        vertices.push(
            {x: start.x + startOffset.x, y: start.y + startOffset.y},
            {x: start.x - startOffset.x, y: start.y - startOffset.y},
            {x: end.x - endOffset.x, y: end.y - endOffset.y},
            {x: end.x + endOffset.x, y: end.y + endOffset.y})
        indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
    }
    return {vertices, indices}
}

function Scale(v, factor) {
    return {x: v.x * factor, y: v.y * factor}
}
