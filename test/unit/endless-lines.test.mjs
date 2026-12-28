/** RAY and XLINE entities, which are cut to what else is in the drawing. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines} from "./annotation-drawing.mjs"

/** The drawing goes from (0, 0) to (40, 20). */
const FRAME = "0 LINE 8 0 10 0 20 0 11 40 21 20"
const Endless = (type, [x, y], [dx, dy]) =>
    `0 ${type} 8 RED 10 ${x} 20 ${y} 30 0 11 ${dx} 21 ${dy} 31 0`

const Draw = async (...args) => {
    /* First in the file, where nothing is known of the drawing yet. */
    const {scene, primitives} = await Build(`${Endless(...args)} ${FRAME}`)
    assert.deepStrictEqual(scene.bounds, {minX: 0, maxX: 40, minY: 0, maxY: 20}, "bounds")
    return Lines(primitives.filter(({color}) => color === 0xff0000))
}

test("an endless line goes through the whole drawing", async () => {
    assert.deepStrictEqual(await Draw("XLINE", [10, 5], [1, 0]), [[[0, 5], [40, 5]]])
    assert.deepStrictEqual(await Draw("XLINE", [10, 5], [0, -1]), [[[10, 20], [10, 0]]])
    assert.deepStrictEqual(await Draw("XLINE", [500, 510], [1, 1]), [[[0, 10], [10, 20]]])
})

test("a ray starts where it starts", async () => {
    assert.deepStrictEqual(await Draw("RAY", [10, 5], [1, 0]), [[[10, 5], [40, 5]]])
    assert.deepStrictEqual(await Draw("RAY", [-10, 5], [1, 0]), [[[0, 5], [40, 5]]])
    assert.deepStrictEqual(await Draw("RAY", [-10, 5], [-1, 0]), [])
})

test("one along the edge of the drawing is whole, however a program rounds", async () => {
    /* 6.123e-17 is what the cosine of a right angle comes to. */
    for (const cosine of ["6.123e-17", "-6.123e-17", "0"]) {
        assert.deepStrictEqual(await Draw("XLINE", [0, 5], [cosine, 1]), [[[0, 0], [0, 20]]])
        assert.deepStrictEqual(await Draw("XLINE", [40, 5], [cosine, 1]), [[[40, 0], [40, 20]]])
        assert.deepStrictEqual(await Draw("XLINE", [10, 20], [1, cosine]), [[[0, 20], [40, 20]]])
        assert.deepStrictEqual(await Draw("RAY", ["-1e-9", 5], [cosine, 1]), [[[0, 5], [0, 20]]])
        assert.deepStrictEqual(await Draw("XLINE", [-1, 5], [cosine, 1]), [])
    }
})

test("one which passes the drawing by is not drawn", async () => {
    assert.deepStrictEqual(await Draw("XLINE", [0, 30], [1, 0]), [])
    assert.deepStrictEqual(await Draw("XLINE", [0, 30], [1, 1]), [])
    assert.deepStrictEqual(await Draw("XLINE", [10, 5], [0, 0]), [])
})

test("a drawing of nothing else has no bounds", async () => {
    const {scene, warnings} = await Build(Endless("XLINE", [0, 0], [1, 0]))
    assert.strictEqual(scene.bounds, null)
    assert.deepStrictEqual(warnings, [])
})
