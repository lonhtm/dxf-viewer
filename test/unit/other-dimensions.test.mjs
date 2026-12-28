/** Dimensions which are entities of their own, and those which need their block to be shown. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines} from "./annotation-drawing.mjs"

const BLOCK = "0 BLOCK 5 A1 330 B1 8 0 2 *D1 70 1 10 0 20 0 3 *D1 0 LINE 8 0 10 1 20 2 11 3 21 4 0 ENDBLK"
/* The subclass of an arc length has a group 70 of its own, which reads as "linear". */
const POINTS = "10 0 20 5 11 5 21 5 13 0 23 0 14 10 24 0 15 5 25 0 70 0"
const Dimension = (type, dimensionType, block = "*D1") =>
    `0 ${type} 5 C1 8 0 100 AcDbDimension 2 ${block} 3 STYLE 70 ${dimensionType} ` +
    (type === "DIMENSION" ? POINTS.replace("70 0", "") : POINTS)

for (const [type, dimensionType] of [["ARC_DIMENSION", 37], ["LARGE_RADIAL_DIMENSION", 169],
                                     ["DIMENSION", 36]]) {
    test(`${type} of type ${dimensionType} is shown by its block`, async () => {
        const {primitives} = await Build(Dimension(type, dimensionType), {blocks: BLOCK})
        assert.deepStrictEqual(Lines(primitives), [[[1, 2], [3, 4]]])
    })

    test(`${type} of type ${dimensionType} without its block is counted as skipped`, async () => {
        const {scene} = await Build(Dimension(type, dimensionType, "*D2"), {blocks: BLOCK})
        assert.strictEqual(scene.numEntitiesSkipped, 1)
        assert.strictEqual(scene.bounds, null)
    })
}

test("a linear dimension without its block is laid out as before", async () => {
    const {scene, primitives} = await Build(Dimension("DIMENSION", 32, "*D2"), {blocks: BLOCK})
    assert.strictEqual(scene.numEntitiesSkipped, 0)
    assert.ok(Lines(primitives).length >= 3)
})
