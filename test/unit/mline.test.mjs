/** MLINE entities, and the MLINESTYLE objects they take their looks from. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines} from "./annotation-drawing.mjs"

/** An angle: 10 to the right, then 10 up, with a second line 2 above and left of the first. */
const VERTICES = [
    {at: [0, 0], direction: [1, 0], miter: [0, 1], width: 2},
    {at: [10, 0], direction: [0, 1], miter: [-0.7071067811865476, 0.7071067811865476],
     width: 2.8284271247461903},
    {at: [10, 10], direction: [0, 1], miter: [-1, 0], width: 2}
]

const MultiLine = ({flags = 1, vertices = VERTICES, cuts = "41 0", groups = ""} = {}) =>
    `0 MLINE 5 C1 8 0 100 AcDbMline 2 WALL 340 F1 40 1 70 0 71 ${flags} 72 ${vertices.length} 73 2 ` +
    `10 0 20 0 30 0 210 0 220 0 230 1 ${groups} ` + vertices.map(
        ({at, direction, miter, width}, i) =>
            `11 ${at[0]} 21 ${at[1]} 31 0 12 ${direction[0]} 22 ${direction[1]} 32 0 ` +
            `13 ${miter[0]} 23 ${miter[1]} 33 0 74 2 41 0 ${i === 0 ? cuts : "41 0"} 75 0 ` +
            `74 2 41 ${width} 41 0 75 0`).join(" ")

const Style = (flags, elements = "49 -1 62 256 6 BYLAYER 49 1 62 1 6 BYLAYER") =>
    "0 SECTION 2 OBJECTS 0 DICTIONARY 5 D 62 3 0 MLINESTYLE 5 F1 100 AcDbMlineStyle 2 WALL " +
    `70 ${flags} 3 X 62 256 51 90 52 90 71 2 ${elements} 0 LAYOUT 5 F2 70 1023 0 ENDSEC`

const Draw = async (options, objects) => (await Build(MultiLine(options), {objects})).primitives
const Sorted = lines => lines.map(line => line.join(" ")).sort()

test("each line goes through its own corners", async () => {
    assert.deepStrictEqual(Sorted(Lines(await Draw())), Sorted([
        [[0, 0], [10, 0]], [[10, 0], [10, 10]], [[0, 2], [8, 2]], [[8, 2], [8, 10]]]))
})

test("a closed one returns to its start", async () => {
    assert.strictEqual((await Draw({flags: 3})).length, 6)
})

test("a line may be cut", async () => {
    const lines = Lines(await Draw({cuts: "41 1 41 4 41 6"}))
    assert.deepStrictEqual(Sorted(lines), Sorted([
        [[1, 0], [4, 0]], [[6, 0], [10, 0]], [[10, 0], [10, 10]], [[0, 2], [8, 2]],
        [[8, 2], [8, 10]]]))
})

test("each line has the color of its element, which may leave it to the entity", async () => {
    const primitives = await Draw({groups: "62 5"}, Style(0, "49 -1 62 0 49 1 62 1"))
    const colors = primitives.map(({vertices, color}) => [Math.round(vertices[0][1]), color])
    assert.deepStrictEqual(colors.filter(([y]) => y === 0).map(([, color]) => color)[0], 0x0000ff)
    assert.deepStrictEqual(colors.filter(([y]) => y === 2).map(([, color]) => color)[0], 0xff0000)
})

test("caps and corners are those of the style", async () => {
    const Count = async (flags, options) => (await Draw(options, Style(flags))).length - 4
    assert.strictEqual(await Count(0), 0)
    assert.strictEqual(await Count(16), 2, "square, half in each color")
    assert.strictEqual(await Count(256), 2)
    assert.strictEqual(await Count(16 + 256, {flags: 1 + 4}), 2, "the start has none")
    assert.strictEqual(await Count(16 + 256, {flags: 1 + 8}), 2, "the end has none")
    assert.strictEqual(await Count(2), 2, "across the one corner")
})

test("round caps bulge away from the line", async () => {
    const xs = (await Draw({}, Style(64))).flatMap(({vertices}) => vertices.map(([x]) => x))
    assert.ok(Math.abs(Math.min(...xs) + 1) < 1e-6, `start at ${Math.min(...xs)}`)
    const ys = (await Draw({}, Style(1024))).flatMap(({vertices}) => vertices.map(([, y]) => y))
    assert.ok(Math.abs(Math.max(...ys) - 11) < 1e-6, `end at ${Math.max(...ys)}`)
})

test("one whose vertices do not fit together is counted as skipped", async () => {
    const {scene} = await Build(MultiLine().replace(/ 74 2 41 2 41 0 75 0$/, ""))
    assert.strictEqual(scene.numEntitiesSkipped, 1)
})
