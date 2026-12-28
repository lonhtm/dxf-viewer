/** LWPOLYLINE and POLYLINE entities with a width. */
import {test} from "node:test"
import assert from "node:assert"

import {FillWideSegments} from "../../src/WidePolyline.js"
import {Build, Lines, Triangles} from "./annotation-drawing.mjs"

const Area = ([[ax, ay], [bx, by], [cx, cy]]) =>
    Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
const TotalArea = primitives => Triangles(primitives).reduce((sum, t) => sum + Area(t), 0)
const Box = primitives => {
    const points = Triangles(primitives).flat()
    const [xs, ys] = [0, 1].map(i => points.map(p => p[i]))
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** @param {Array<[number, number, ?string]>} points Each with further groups. */
const Light = (points, {flags = 0, groups = ""} = {}) =>
    `0 LWPOLYLINE 8 0 ${groups} 90 ${points.length} 70 ${flags} ` +
    points.map(([x, y, more = ""]) => `10 ${x} 20 ${y} ${more}`).join(" ")
const Heavy = (points, groups = "") =>
    `0 POLYLINE 8 0 66 1 10 0 20 0 30 0 70 0 ${groups} ` +
    points.map(([x, y, more = ""]) => `0 VERTEX 8 0 10 ${x} 20 ${y} 30 0 ${more}`).join(" ") +
    " 0 SEQEND 8 0"

const Draw = async (entity, options) => (await Build(entity, options)).primitives

test("a wide segment is filled to both sides of its line", async () => {
    for (const entity of [
        Light([[0, 0], [10, 0]], {groups: "43 2"}),
        Light([[0, 0, "40 2 41 2"], [10, 0]]),
        Heavy([[0, 0], [10, 0]], "40 2 41 2"),
        Heavy([[0, 0, "40 2 41 2"], [10, 0]])
    ]) {
        const primitives = await Draw(entity)
        assert.deepStrictEqual(Box(primitives), [0, -1, 10, 1], entity)
        assert.strictEqual(TotalArea(primitives), 20)
        assert.deepStrictEqual(Lines(primitives), [[[0, 0], [10, 0]]])
    }
})

test("a polyline without a width is a line", async () => {
    for (const entity of [Light([[0, 0], [10, 0]], {groups: "43 0"}),
                          Light([[0, 0, "40 0 41 0"], [10, 0]]),
                          Heavy([[0, 0, "40 0 41 0"], [10, 0]], "40 2 41 2")]) {
        assert.strictEqual(Triangles(await Draw(entity)).length, 0, entity)
    }
})

test("a segment may be an arrowhead, and one of several", async () => {
    const primitives = await Draw(Light([[0, 0, "40 0 41 0"], [10, 0, "40 4 41 0"], [16, 0]]))
    assert.deepStrictEqual(Box(primitives), [10, -2, 16, 2])
    assert.strictEqual(TotalArea(primitives), 12)
})

test("segments of one width meet in a corner", async () => {
    const primitives = await Draw(Light([[0, 0], [10, 0], [10, 10]], {groups: "43 2"}))
    assert.deepStrictEqual(Box(primitives), [0, -1, 11, 10])
    /* Two of 10 by 2, whose ends are cut and extended by the same. */
    assert.strictEqual(TotalArea(primitives), 40)
    const Has = corner => Triangles(primitives).flat().some(p => String(p) === String(corner))
    assert.ok(Has([11, -1]) && Has([9, 1]), "outer and inner corner")
    const closed = await Draw(Light([[0, 0], [10, 0], [10, 10], [0, 10]],
                                    {flags: 1, groups: "43 2"}))
    assert.deepStrictEqual(Box(closed), [-1, -1, 11, 11])
    assert.strictEqual(TotalArea(closed), 144 - 64)
})

test("segments which fold back, or differ in width, just end", () => {
    const S = (x1, y1, x2, y2, w1 = 2, w2 = w1) =>
        ({start: {x: x1, y: y1}, end: {x: x2, y: y2}, startWidth: w1, endWidth: w2})
    for (const second of [S(10, 0, 0, 1), S(10, 0, 10, 9, 4)]) {
        const segments = [S(0, 0, 10, 0), second]
        const {vertices} = FillWideSegments(segments)
        assert.ok(vertices.slice(0, 4).every(({x}) => x === 0 || x === 10))
    }
})

test("an arc keeps its width, so a dot may be drawn as two of them", async () => {
    /* How the block _DOT does it: a ring as wide as its radius. */
    const primitives = await Draw(Light([[-1, 0, "42 1"], [1, 0, "42 1"]],
                                        {flags: 1, groups: "43 2"}))
    assert.ok(Math.abs(TotalArea(primitives) - 4 * Math.PI) < 0.2, `area ${TotalArea(primitives)}`)
    assert.ok(Box(primitives).every(v => Math.abs(Math.abs(v) - 2) < 0.02))
})

test("the width has the dashes of the line type", async () => {
    const options = {header: "9 $LTSCALE 40 1"}
    const primitives = await Draw(Light([[0, 0], [100, 0]], {groups: "6 DASHED 43 2"}), options)
    const dashes = Lines(await Draw(Light([[0, 0], [100, 0]], {groups: "6 DASHED"}), options))
    assert.ok(dashes.length > 2)
    assert.strictEqual(Triangles(primitives).length, 2 * dashes.length)
    assert.ok(TotalArea(primitives) < 190)
})

test("what a width covers counts for the bounds", async () => {
    const {scene} = await Build(Light([[0, 0], [10, 0]], {groups: "43 2"}))
    assert.deepStrictEqual(scene.bounds, {minX: 0, maxX: 10, minY: -1, maxY: 1})
})
