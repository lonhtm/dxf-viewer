/** ACAD_TABLE entities, which are drawn by the block the writing program laid the table out in. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines} from "./annotation-drawing.mjs"

const BLOCK = "0 BLOCK 5 A1 330 B1 8 0 2 *T1 70 1 10 0 20 0 3 *T1 " +
    "0 LINE 8 0 62 0 10 0 20 0 11 20 21 0 0 LINE 8 0 62 0 10 0 20 0 11 0 21 -5 0 ENDBLK"

/* The cells repeat the codes of the reference. */
const Table = (direction = [1, 0], block = "*T1") =>
    `0 ACAD_TABLE 5 C1 330 1F 100 AcDbEntity 8 RED 100 AcDbBlockReference 2 ${block} 10 100 20 50 ` +
    `30 0 100 AcDbTable 342 6B 343 9D 11 ${direction[0]} 21 ${direction[1]} 31 0 90 22 91 3 ` +
    "171 1 10 7 20 7 30 0 2 OTHER 301 CELL_VALUE 1 TEXT 304 ACVALUE_END"

test("a table is drawn by its block, where the table is", async () => {
    const {primitives} = await Build(Table(), {blocks: BLOCK})
    assert.deepStrictEqual(Lines(primitives).sort(),
                           [[[100, 50], [100, 45]], [[100, 50], [120, 50]]])
    assert.deepStrictEqual([...new Set(primitives.map(({color}) => color))], [0xff0000])
})

test("a table may be turned", async () => {
    const {primitives} = await Build(Table([0, 1]), {blocks: BLOCK})
    assert.deepStrictEqual(Lines(primitives).sort(),
                           [[[100, 50], [100, 70]], [[100, 50], [105, 50]]])
})

test("a table without its block is counted as skipped", async () => {
    const {scene} = await Build(Table([1, 0], "*T2"), {blocks: BLOCK})
    assert.strictEqual(scene.numEntitiesSkipped, 1)
    assert.strictEqual(scene.bounds, null)
})
