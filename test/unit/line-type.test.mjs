/** Line types, drawn as dashes of solid line.
 *
 * Which line type an entity takes, and where its dashes start and end. The record is built from
 * DXF text and read back before batching, where a dash is still a pair of vertices.
 */
import {test} from "node:test"
import assert from "node:assert"

import DxfParser from "../../src/parser/DxfParser.js"
import {DxfScene, Entity} from "../../src/DxfScene.js"

/** Collects what each entity is decomposed into. */
class RecordingScene extends DxfScene {
    entities = []

    _ProcessEntity(entity, blockCtx) {
        this.entities.push(entity)
        super._ProcessEntity(entity, blockCtx)
    }
}

/** Space-separated code/value pairs.
 * @param {string} entities ENTITIES records.
 * @param {object} drawing
 * @param {string} [drawing.header] HEADER variables.
 * @param {string} [drawing.layer] Line type of layer L.
 * @param {string} [drawing.lineTypes] More LTYPE records.
 */
async function Build(entities, {header = "", layer = "CONTINUOUS", lineTypes = ""} = {}) {
    const text = `
        0 SECTION 2 HEADER ${header} 0 ENDSEC
        0 SECTION 2 TABLES
        0 TABLE 2 LTYPE
        0 LTYPE 2 CONTINUOUS 70 0 3 Solid 72 65 73 0 40 0
        0 LTYPE 2 Dash 70 0 3 Dash 72 65 73 2 40 3 49 2 49 -1
        0 LTYPE 2 DashDot 70 0 3 DashDot 72 65 73 4 40 4 49 2 49 -1 49 0 49 -1
        ${lineTypes}
        0 ENDTAB
        0 TABLE 2 LAYER 0 LAYER 2 L 70 0 62 7 6 ${layer} 0 ENDTAB
        0 ENDSEC
        0 SECTION 2 ENTITIES ${entities} 0 ENDSEC 0 EOF`
    const tokens = text.trim().split(/\s+/)
    const scene = new RecordingScene()
    const {log, warn} = console
    console.log = console.warn = () => {}
    try {
        await scene.Build(new DxfParser().parseSync(tokens.join("\n") + "\n"), [])
    } finally {
        Object.assign(console, {log, warn})
    }
    return scene
}

const Round = value => Math.round(value * 1e6) / 1e6 + 0

/** The only entity drawn, as [startX, startY, endX, endY] of each dash. Null for a solid one. */
async function Dashes(entities, drawing) {
    const scene = await Build(entities, drawing)
    assert.strictEqual(scene.entities.length, 1)
    const [{type, vertices, lineType, shape}] = scene.entities
    assert.strictEqual(lineType, 0, "a dash is batched with the solid lines")
    if (type !== Entity.Type.LINE_SEGMENTS || (vertices.length === 2 && !shape)) {
        return null
    }
    const result = []
    for (let i = 0; i < vertices.length; i += 2) {
        const [start, end] = vertices.slice(i, i + 2)
        result.push([start.x, start.y, end.x, end.y].map(Round))
    }
    return result
}

/** For lines of very many dashes, which a failed comparison would all print. */
const IsSolid = async (entities, drawing) => await Dashes(entities, drawing) === null

const Line = (length, codes = "") => `0 LINE 8 L ${codes} 10 0 20 0 11 ${length} 21 0`

test("a line is drawn as the dashes of its line type", async () => {
    assert.deepStrictEqual(await Dashes(Line(7, "6 DASH")),
                           [[0, 0, 2, 0], [3, 0, 5, 0], [6, 0, 7, 0]])
})

test("a dot is a short dash", async () => {
    assert.deepStrictEqual(await Dashes(Line(5, "6 DASHDOT")),
                           [[0, 0, 2, 0], [3, 0, 3.5, 0], [4.5, 0, 5, 0]])
})

test("an entity without a line type, or with BYLAYER, takes its layer's", async () => {
    const dashes = [[0, 0, 2, 0], [3, 0, 4, 0]]
    assert.deepStrictEqual(await Dashes(Line(4), {layer: "DASH"}), dashes)
    assert.deepStrictEqual(await Dashes(Line(4, "6 ByLayer"), {layer: "DASH"}), dashes)
})

test("an entity's own line type wins over its layer's", async () => {
    assert.strictEqual(await Dashes(Line(4, "6 CONTINUOUS"), {layer: "DASH"}), null)
})

test("$LTSCALE and the entity's scale both stretch the pattern", async () => {
    assert.deepStrictEqual(await Dashes(Line(24, "6 DASH 48 2"), {header: "9 $LTSCALE 40 3"}),
                           [[0, 0, 12, 0], [18, 0, 24, 0]])
})

test("a line type the file does not define is a common one, or solid", async () => {
    assert.deepStrictEqual(await Dashes(Line(12, "6 HIDDEN")),
                           [[0, 0, 3, 0], [4.5, 0, 7.5, 0], [9, 0, 12, 0]])
    assert.strictEqual(await Dashes(Line(12, "6 ZIGZAG")), null)
})

test("the pattern runs on through a polyline's vertices and its closing segment", async () => {
    const square = "0 LWPOLYLINE 8 L 6 DASH 90 4 70 1 10 0 20 0 10 2.5 20 0 10 2.5 20 2.5 10 0 20 2.5"
    assert.deepStrictEqual(await Dashes(square), [
        [0, 0, 2, 0],
        [2.5, 0.5, 2.5, 2.5],
        [1.5, 2.5, 0, 2.5],
        [0, 2.5, 0, 2],
        [0, 1, 0, 0]
    ])
})

for (const [name, records] of [
    ["a circle", "0 CIRCLE 8 L 6 DASH 10 0 20 0 40 5"],
    ["an arc", "0 ARC 8 L 6 DASH 10 0 20 0 40 5 50 0 51 180"],
    ["an ellipse", "0 ELLIPSE 8 L 6 DASH 10 0 20 0 11 5 21 0 40 0.5 41 0 42 6.283185307179586"],
    ["a spline", "0 SPLINE 8 L 6 DASH 70 8 71 3 72 8 73 4 74 0 " +
        "40 0 40 0 40 0 40 0 40 1 40 1 40 1 40 1 10 0 20 0 10 3 20 6 10 6 20 -6 10 9 20 0"]
]) {
    test(`${name} is dashed`, async () => {
        const dashes = await Dashes(records)
        let drawn = 0
        for (const [x1, y1, x2, y2] of dashes) {
            drawn += Math.hypot(x2 - x1, y2 - y1)
        }
        const solid = (await Build(records.replace("6 DASH", ""))).entities[0]
        const vertices = solid.shape ? [...solid.vertices, solid.vertices[0]] : solid.vertices
        let length = 0
        for (let i = 1; i < vertices.length; i++) {
            length += Math.hypot(vertices[i].x - vertices[i - 1].x,
                                 vertices[i].y - vertices[i - 1].y)
        }
        assert.ok(Math.abs(drawn / length - 2 / 3) < 0.1, `${drawn} of ${length} drawn`)
    })
}

test("a pattern too dense to see, or without a length, is solid", async () => {
    assert.ok(await IsSolid(Line(1e9, "6 DASH")))
    assert.strictEqual(await Dashes(Line(9, "6 DASH 48 0")), null)
})

/* Coordinates this large round the end of a dash, so that what is left of it may be too short to
 * move along the line by. Such a line once never ended.
 */
for (const [name, scale, length] of [["CENTER", 25.4, 2500000], ["HIDDEN", 33.6, 3000000]]) {
    test(`a ${name} line of ${length} units ends`, async () => {
        const dashes = await Dashes(Line(length, `6 ${name} 48 ${scale}`))
        /* The dot of a center line is drawn, which adds to its period. */
        const period = (name === "CENTER" ? 17.78 + 0.5 : 4.5) * scale
        const perPeriod = name === "CENTER" ? 2 : 1
        assert.ok(Math.abs(dashes.length - length / period * perPeriod) <= 2,
                  `${dashes.length} dashes`)
        assert.ok(dashes.every(([start, , end]) => end > start))
    })
}

test("a line repeats its pattern 20000 times at most", async () => {
    assert.strictEqual((await Dashes(Line(59998, "6 DASH"))).length, 20000)
    assert.ok(await IsSolid(Line(60010, "6 DASH")))
})

test("a long pattern costs a short line no more than what it takes of it", async () => {
    const elements = Array(50000).fill("49 1 49 -1").join(" ")
    const lineTypes = `0 LTYPE 2 LONG 70 0 3 Long 72 65 73 100000 40 100000 ${elements}`
    const lines = Array.from({length: 10000}, (_, i) => Line(10, `6 LONG 48 ${1 + i % 7}`))
    const start = performance.now()
    const scene = await Build(lines.join(" "), {lineTypes})
    const seconds = (performance.now() - start) / 1000
    assert.strictEqual(scene.entities.length, 10000)
    assert.strictEqual(scene.entities[0].vertices.length, 10)
    assert.ok(seconds < 5, `${seconds.toFixed(1)} s`)
})

test("a long pattern is limited by its elements", async () => {
    const elements = Array(1000).fill("49 1 49 -1").join(" ")
    const lineTypes = `0 LTYPE 2 LONG 70 0 3 Long 72 65 73 2000 40 2000 ${elements}`
    assert.strictEqual((await Dashes(Line(8000, "6 LONG"), {lineTypes})).length, 4000)
    assert.ok(await IsSolid(Line(100000, "6 LONG"), {lineTypes}))
})

test("an infinite coordinate is malformed, whatever the line type", async () => {
    const scene = await Build(Line("1e999", "6 DASH"))
    assert.strictEqual(scene.numEntitiesSkipped, 1)
})
