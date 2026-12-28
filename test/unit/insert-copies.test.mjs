/** Blocks in blocks multiply, so that a file of a few hundred bytes can ask for more than there is
 * memory for. The rest of the drawing is there all the same.
 */
import {test} from "node:test"
import assert from "node:assert"

import {Build} from "./annotation-drawing.mjs"

const LINE = "0 LINE 8 0 10 0 20 0 11 1 21 1"
const Block = (name, content) => ` 0 BLOCK 8 0 2 ${name} 70 0 10 0 20 0 3 ${name} ${content} 0 ENDBLK`
const Insert = (name, groups = "") => `0 INSERT 8 0 2 ${name} 10 0 20 0 ${groups}`
const Grid = (name, columns, rows) =>
    Insert(name, `70 ${columns} 71 ${rows} 44 5 45 5`)
const WITNESS = "0 LINE 8 0 10 -9 20 -9 11 -8 21 -9"

async function CheckLimited(entities, blocks) {
    const {scene, primitives, warnings} =
        await Build(`${entities} ${WITNESS} ${Insert("ONE", "50 90")}`,
                    {blocks: `${Block("ONE", LINE)} ${blocks}`})
    assert.ok(scene.numEntitiesSkipped > 0)
    assert.ok(warnings.some(w => w.includes("exceed the limit")))
    assert.ok(scene.vertices.byteLength + scene.transforms.byteLength < 5e7)
    const isWitness = ({vertices}) => vertices[0][0] === -9 && vertices[0][1] === -9
    assert.ok(primitives.some(isWitness))
    assert.ok(primitives.some(({vertices}) => vertices[1].map(Math.round).join(" ") === "-1 1"),
              "a plain insert after them is drawn")
}

test("grids in grids end", async () => {
    await CheckLimited(Grid("A", 300, 300),
                       Block("C", LINE) + Block("B", Grid("C", 300, 300)) +
                       Block("A", Grid("B", 300, 300)))
})

test("many grids of the drawing itself end", async () => {
    await CheckLimited(Array(50).fill(Grid("ONE", 300, 300)).join(" "), "")
})

test("inserts in inserts end", async () => {
    const blocks = Array.from({length: 9}, (_, i) =>
        Block(`B${i + 1}`, Array(10).fill(Insert(`B${i}`)).join(" ")))
    await CheckLimited(Insert("B9"), Block("B0", LINE) + blocks.join(" "))
})

test("each entity of a block counts", async () => {
    const DrawGrid = size => Build(Insert("A"), {
        blocks: Block("PART", Array(size).fill(LINE).join(" ")) + Block("A", Grid("PART", 300, 200))
    })
    assert.strictEqual((await DrawGrid(1)).scene.numEntitiesSkipped, 0)
    assert.strictEqual((await DrawGrid(10)).scene.numEntitiesSkipped, 1)
})

test("a drawing may insert blocks as often as it likes", async () => {
    const {scene} = await Build(Array(20000).fill(Insert("A")).join(" "),
                                {blocks: Block("ONE", LINE) + Block("A", Insert("ONE"))})
    assert.strictEqual(scene.numEntitiesSkipped, 0)
})
