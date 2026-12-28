/** TRACE entities: a wide line of old, filled as a SOLID is. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Triangles} from "./annotation-drawing.mjs"

const Quad = (type, groups = "") => `0 ${type} 8 0 10 0 20 0 30 5 11 0 21 2 31 5 12 10 22 0 32 5 ` +
    `13 10 23 2 33 5 ${groups}`

test("a trace is filled between its corners", async () => {
    const triangles = Triangles((await Build(Quad("TRACE"))).primitives)
    assert.strictEqual(triangles.length, 2)
    const Area = ([[ax, ay], [bx, by], [cx, cy]]) =>
        Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
    assert.strictEqual(triangles.reduce((sum, t) => sum + Area(t), 0), 20)
})

test("a trace is the same as a solid, tilted ones included", async () => {
    for (const groups of ["", "210 0 220 0 230 -1", "210 0 220 0.6 230 0.8"]) {
        assert.deepStrictEqual(Triangles((await Build(Quad("TRACE", groups))).primitives),
                               Triangles((await Build(Quad("SOLID", groups))).primitives), groups)
    }
})
