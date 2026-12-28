/** Layers which are off or frozen, with the `hidingLayerStates` option.
 *
 * Each drawing here holds lines at a Y of their own, and what is compared is the Y of the lines the
 * finished scene shows. Layers are named after their state: ON, OFF, FROZEN, and VIEWPORT, which is
 * frozen in new viewports only.
 */
import {test} from "node:test"
import assert from "node:assert"

import DxfParser from "../../src/parser/DxfParser.js"
import {DxfScene} from "../../src/DxfScene.js"
import {SceneReader} from "../../src/SceneReader.js"
import {TestFontFetcher} from "../scene-dump.mjs"

const Line = (layer, y, codes = "") => `0 LINE 8 ${layer} ${codes} 10 0 20 ${y} 11 1 21 ${y}`
const Insert = (layer, name, y = 0, handle = "A") =>
    `0 INSERT 5 ${handle} 8 ${layer} 2 ${name} 10 0 20 ${y}`
const Block = (name, ...entities) =>
    `0 BLOCK 8 0 2 ${name} 70 0 10 0 20 0 3 ${name} ${entities.join(" ")} 0 ENDBLK 8 0`

/** @returns {Promise<{}>} The serialized scene. */
async function Build(entities, {blocks = [], zero = "70 0 62 7", states = ["off", "frozen"]} = {}) {
    const text = `
        0 SECTION 2 TABLES 0 TABLE 2 LAYER
        0 LAYER 2 0 ${zero}
        0 LAYER 2 ON 70 0 62 1
        0 LAYER 2 OFF 70 0 62 -1
        0 LAYER 2 FROZEN 70 1 62 1
        0 LAYER 2 VIEWPORT 70 2 62 1
        0 LAYER 2 LOCKED 70 4 62 1
        0 ENDTAB 0 ENDSEC
        0 SECTION 2 BLOCKS ${blocks.join(" ")} 0 ENDSEC
        0 SECTION 2 ENTITIES ${entities.join(" ")} 0 ENDSEC 0 EOF`
    const {log, warn} = console
    console.log = console.warn = () => {}
    try {
        const scene = new DxfScene({sceneOptions: {hidingLayerStates: states}})
        await scene.Build(new DxfParser().parseSync(text.trim().split(/\s+/).join("\n") + "\n"),
                          [TestFontFetcher()])
        return scene.scene
    } finally {
        Object.assign(console, {log, warn})
    }
}

/** @returns {Promise<number[]>} The Y of each line shown, in order. */
async function Shown(...args) {
    const primitives = [...new SceneReader(await Build(...args)).ReadPrimitives()]
    return primitives.map(({vertices}) => Math.round(vertices[0][1])).sort((a, b) => a - b)
}

test("an entity is shown unless its layer is off or frozen", async () => {
    assert.deepStrictEqual(await Shown([
        Line("ON", 1), Line("OFF", 2), Line("FROZEN", 3), Line("VIEWPORT", 4), Line("LOCKED", 5),
        Line("UNKNOWN", 6), Line("0", 7)
    ]), [1, 4, 5, 6, 7])
})

test("layer names are compared without case", async () => {
    assert.deepStrictEqual(await Shown([Line("off", 1), Line("on", 2)]), [2])
})

test("layer 0 hides what is on it in the drawing itself, not in a block", async () => {
    for (const zero of ["70 0 62 -7", "70 1 62 7"]) {
        assert.deepStrictEqual(await Shown([Line("0", 1), Line("ON", 2), Insert("ON", "B")], {
            zero, blocks: [Block("B", Line("0", 3))]
        }), [2, 3])
    }
})

const MIXED = Block("B", Line("0", 1), Line("ON", 2), Line("OFF", 3), Line("FROZEN", 4))

test("a block shows its entities by their own layers", async () => {
    assert.deepStrictEqual(await Shown([Insert("ON", "B")], {blocks: [MIXED]}), [1, 2])
})

test("a block inserted on a layer switched off loses only what is on layer 0", async () => {
    assert.deepStrictEqual(await Shown([Insert("OFF", "B")], {blocks: [MIXED]}), [2])
})

test("a block inserted on a frozen layer is hidden", async () => {
    assert.deepStrictEqual(await Shown([Insert("FROZEN", "B"), Line("ON", 9)], {blocks: [MIXED]}),
                           [9])
})

test("inserts of one block are shown each by its own layer", async () => {
    assert.deepStrictEqual(await Shown([
        Insert("ON", "B"), Insert("OFF", "B", 10), Insert("FROZEN", "B", 20), Insert("0", "B", 30)
    ], {blocks: [MIXED]}), [1, 2, 12, 31, 32])
})

test("and so they are when there are too many of them to draw one by one", async () => {
    const inserts = Array.from({length: 1200}, (_, i) => Insert(i % 2 ? "OFF" : "ON", "B", i * 10))
    const scene = await Build(inserts, {blocks: [MIXED]})
    assert.ok(scene.batches.some(batch => batch.transformsSize > 0), "drawn as instances")
    const shown = [...new SceneReader(scene).ReadPrimitives()]
        .map(({vertices}) => Math.round(vertices[0][1]) % 20)
    assert.strictEqual(shown.length, 600 * 2 + 600)
    assert.deepStrictEqual([...new Set(shown)].sort((a, b) => a - b), [1, 2, 12])
})

for (const [outer, inner, expected] of [
    ["ON", "ON", [1, 2]], ["ON", "0", [1, 2]], ["ON", "OFF", [2]], ["ON", "FROZEN", []],
    ["OFF", "ON", [1, 2]], ["OFF", "0", [2]], ["OFF", "OFF", [2]], ["FROZEN", "ON", []]
]) {
    test(`a block inserted on ${inner} in a block inserted on ${outer}`, async () => {
        assert.deepStrictEqual(await Shown([Insert(outer, "A"), Line("ON", 9)], {
            blocks: [MIXED, Block("A", Insert(inner, "B"))]
        }), [...expected, 9])
    })
}

test("layer 0 is taken from the nearest insert which is not on it", async () => {
    assert.deepStrictEqual(await Shown([Insert("ON", "A")], {
        blocks: [MIXED, Block("M", Insert("0", "B")), Block("A", Insert("OFF", "M"))]
    }), [2])
    assert.deepStrictEqual(await Shown([Insert("OFF", "A")], {
        blocks: [MIXED, Block("M", Insert("0", "B")), Block("A", Insert("ON", "M"))]
    }), [1, 2])
})

test("every cell of a grid is shown by the layer of its insert, nested or not", async () => {
    const Grid = (layer, name) => `${Insert(layer, name)} 70 1 71 3 44 0 45 100`
    const cells = [0, 100, 200]
    for (const [layer, expected] of [["ON", [1, 2]], ["OFF", [2]], ["FROZEN", []]]) {
        const lines = cells.flatMap(y => expected.map(line => y + line))
        assert.deepStrictEqual(await Shown([Grid(layer, "B")], {blocks: [MIXED]}), lines, layer)
        assert.deepStrictEqual(await Shown([Insert("ON", "A")], {
            blocks: [MIXED, Block("A", Grid(layer, "B"))]
        }), lines, `nested on ${layer}`)
    }
})

test("a block which holds itself is still left at its first turn", async () => {
    assert.deepStrictEqual(await Shown([Insert("OFF", "R")], {
        blocks: [Block("R", Line("ON", 1), Insert("0", "R", 5))]
    }), [1])
})

test("an invisible entity is hidden in a nested block as well", async () => {
    assert.deepStrictEqual(await Shown([Insert("ON", "A")], {
        blocks: [Block("B", Line("ON", 1, "60 1"), Line("ON", 2)), Block("A", Insert("ON", "B"))]
    }), [2])
})

test("a dimension with a block is shown as an insert of it", async () => {
    const Dimension = layer => `0 DIMENSION 8 ${layer} 2 B 10 0 20 0 11 0 21 0 70 32`
    assert.deepStrictEqual(await Shown([Dimension("ON")], {blocks: [MIXED]}), [1, 2])
    assert.deepStrictEqual(await Shown([Dimension("OFF")], {blocks: [MIXED]}), [2])
    assert.deepStrictEqual(await Shown([Dimension("FROZEN")], {blocks: [MIXED]}), [])
})

test("an attribute is on its own layer, on 0 it takes the insert's, and freezes with it", async () => {
    const IsShown = async (insert, layer) => (await Build([
        Insert(insert, "B"), `0 ATTRIB 5 F 330 A 8 ${layer} 10 0 20 5 40 1 1 AB 2 TAG 70 0`
    ], {blocks: [Block("B", Line("OFF", 1))]})).batches.length > 0
    for (const [insert, layer, expected] of [
        ["ON", "ON", true], ["ON", "0", true], ["ON", "OFF", false], ["OFF", "ON", true],
        ["OFF", "0", false], ["FROZEN", "ON", false], ["FROZEN", "0", false]
    ]) {
        assert.strictEqual(await IsShown(insert, layer), expected, `${layer} on ${insert}`)
    }
})

test("what is hidden does not count for the bounds", async () => {
    const {bounds} = await Build([Line("ON", 1), Line("ON", 3), Line("OFF", 500),
                                  Insert("OFF", "B", 900)], {blocks: [Block("B", Line("0", 1))]})
    assert.deepStrictEqual(bounds, {minX: 0, maxX: 1, minY: 1, maxY: 3})
})

test("a drawing with everything hidden has no bounds", async () => {
    assert.strictEqual((await Build([Line("OFF", 1), Line("FROZEN", 2)])).bounds, null)
})

test("only the states asked for hide, and what is shown stays so in the viewer", async () => {
    const entities = [Line("ON", 1), Line("OFF", 2), Line("FROZEN", 3)]
    assert.deepStrictEqual(await Shown(entities, {states: ["frozen"]}), [1, 2])
    assert.deepStrictEqual(await Shown(entities, {states: ["off"]}), [1, 3])
    assert.deepStrictEqual(await Shown(entities, {states: []}), [1, 2, 3])
    const {layers} = await Build(entities, {states: []})
    assert.ok(layers.every(layer => layer.visible) && layers.some(({name}) => name === "FROZEN"))
})

test("by default the viewer hides a layer switched off", async () => {
    const scene = await Build([Line("ON", 1), Line("OFF", 2), Line("FROZEN", 3)], {states: null})
    assert.strictEqual([...new SceneReader(scene).ReadPrimitives()].length, 2)
    assert.strictEqual(scene.layers.find(({name}) => name === "OFF").visible, false)
})
