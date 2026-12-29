/** What belongs to the printed sheet alone, the paper space, and the option which leaves it out. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines, Triangles} from "./annotation-drawing.mjs"

const Line = (y, groups = "") => `0 LINE 8 0 ${groups} 10 0 20 ${y} 11 10 21 ${y}`
const Block = (name, content) => `0 BLOCK 8 0 2 ${name} 70 0 10 0 20 0 3 ${name} ${content} 0 ENDBLK 8 0`
const Draw = (entities, {suppressPaperSpace = true, ...options} = {}) => Build(entities, {
    sceneOptions: {suppressPaperSpace, hidingLayerStates: ["off", "frozen"]}, ...options
})
const Heights = ({primitives}) => Lines(primitives).map(line => line[0][1]).sort((a, b) => a - b)

test("the option leaves out what is in the paper space, and nothing else", async () => {
    const entities = [
        Line(1), Line(2, "67 0"), Line(3, "67 1"), "0 INSERT 5 E1 67 1 8 0 2 MARK 10 0 20 4",
        "0 ATTRIB 8 0 67 1 330 E1 10 0 20 9 40 1 1 A 2 TAG 70 0", "0 TEXT 67 1 8 0 10 0 20 9 40 1 1 A",
        "0 INSERT 8 0 2 MARK 10 0 20 5"
    ].join(" ")
    const blocks = Block("MARK", Line(0))
    const model = await Draw(entities, {blocks})
    assert.deepStrictEqual(Heights(model), [1, 2, 5])
    assert.strictEqual(Triangles(model.primitives).length, 0)
    assert.strictEqual(model.scene.bounds.maxY, 5)

    const all = await Draw(entities, {blocks, suppressPaperSpace: false})
    assert.deepStrictEqual(Heights(all), [1, 2, 3, 4, 5])
    assert.ok(Triangles(all.primitives).length > 0)
})

test("a drawing with nothing in its model space has no bounds", async () => {
    assert.strictEqual((await Draw(Line(3, "67 1"))).scene.bounds, null)
})

test("a block is in the space it is inserted in, whatever its content says", async () => {
    const blocks = Block("INNER", Line(0, "67 1")) + " " +
        Block("MARK", `${Line(1, "67 1")} 0 INSERT 8 0 67 1 2 INNER 10 0 20 2`)
    assert.deepStrictEqual(Heights(await Draw("0 INSERT 8 0 2 MARK 10 0 20 5", {blocks})), [6, 7])
    assert.deepStrictEqual(Heights(await Draw("0 INSERT 67 1 8 0 2 MARK 10 0 20 5", {blocks})), [])
})

test("a damaged entity of the paper space is not counted", async () => {
    const damaged = "0 POLYLINE 8 0 67 1 0 LINE 8 0 67 1 10 0 0 LINE 8 0 67 1"
    assert.ok((await Draw(damaged, {suppressPaperSpace: false})).scene.numEntitiesSkipped > 0)
    assert.strictEqual((await Draw(damaged)).scene.numEntitiesSkipped, 0)
})
