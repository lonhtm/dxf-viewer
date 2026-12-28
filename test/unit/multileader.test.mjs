/** MULTILEADER entities. The nesting of the groups is the one AutoCAD writes. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines, Triangles} from "./annotation-drawing.mjs"

const BY_LAYER = -1073741824
const BY_BLOCK = -1056964608
const RGB = value => (0xc2000000 | value) | 0
const INDEX = value => (0xc3000000 | value) | 0

const Points = (points, code = 10) =>
    points.map(([x, y]) => `${code} ${x} ${code + 10} ${y} ${code + 20} 0`).join(" ")

const Line = (points, groups = "") => `304 LEADER_LINE{ ${Points(points)} ${groups} 305 }`

/** Ends in (30, 20), with a landing of 5 to the right. */
const Leader = ({lines = [Line([[0, 0]])], last = [30, 20], direction = [1, 0], length = 5,
                 groups = "271 0"} = {}) =>
    `302 LEADER{ 290 1 291 1 ${Points([last])} ${Points([direction], 11)} 90 0 40 ${length} ` +
    `${lines.join(" ")} ${groups} 303 }`

const Text = (content = "A", {color = BY_BLOCK, alignment = 1, x = 36, direction = [1, 0]} = {}) =>
    `290 1 304 ${content} 11 0 21 0 31 1 12 ${x} 22 21 32 0 ` +
    `13 ${direction[0]} 23 ${direction[1]} 33 0 43 0 45 1 90 ${color} 171 ${alignment} 296 0`

const MultiLeader = ({context = `290 0 296 0 ${Leader()}`, scale = 1, color = BY_BLOCK,
                      groups = "170 1 291 1", type = "MULTILEADER", layer = "0"} = {}) =>
    `0 ${type} 5 AA 330 1F 8 ${layer} 100 AcDbMLeader 270 2 300 CONTEXT_DATA{ 40 ${scale} ` +
    `10 1 20 2 30 0 41 2 140 1 145 1 174 1 175 1 176 0 177 0 ${context} 301 } 340 AB 90 0 ` +
    `91 ${color} 171 -2 41 9 42 9 172 2 ${groups}`

const LinesOf = async options => Lines((await Build(MultiLeader(options))).primitives)

test("a leader line starts behind its arrowhead and ends in a landing", async () => {
    const {primitives} = await Build(MultiLeader({
        context: Leader({lines: [Line([[0, 0], [30, 40]])], last: [50, 40]})
    }))
    assert.deepStrictEqual(Lines(primitives), [[[0.6, 0.8], [30, 40], [50, 40], [55, 40]]])
    assert.deepStrictEqual(Triangles(primitives), [[[0, 0], [0.733, 0.7], [0.467, 0.9]]])
})

test("the older name of the entity is known as well", async () => {
    assert.strictEqual((await LinesOf({type: "MLEADER"})).length, 1)
})

test("without a landing the lines go to where it would end", async () => {
    const lines = await LinesOf({groups: "170 1 291 0"})
    assert.deepStrictEqual(lines.map(line => line.at(-1)), [[35, 20]])
    assert.strictEqual(lines[0].length, 2)
})

test("a leader may have several lines, and a multileader several leaders", async () => {
    const context = Leader({lines: [Line([[0, 0]]), Line([[0, 40]])]}) + " " +
        Leader({lines: [Line([[90, 0]])], last: [60, 20], direction: [-1, 0]})
    const {primitives} = await Build(MultiLeader({context}))
    assert.strictEqual(Triangles(primitives).length, 3)
    const ends = Lines(primitives).map(line => line.at(-1).join())
    assert.ok(ends.includes("35,20") && ends.includes("55,20"), ends.join(" | "))
})

test("a splined leader has no landing and ends towards its text", async () => {
    const context = `${Text()} ${Leader()}`
    const lines = (await LinesOf({context, groups: "170 2 291 1"})).filter(l => l.length > 2)
    assert.strictEqual(lines.length, 1)
    assert.deepStrictEqual(lines[0].at(-1), [35, 20])
    const [a, b] = lines[0].slice(-2)
    assert.ok(Math.abs(b[1] - a[1]) < 0.05 * (b[0] - a[0]), "ends level")
})

test("a line is broken where another one crosses it", async () => {
    const line = Line([[0, 0], [100, 0]], "90 0 11 20 21 0 31 0 12 30 22 0 32 0 " +
                                          "11 40 21 0 31 0 12 50 22 0 32 0")
    const context = Leader({
        lines: [line], last: [100, 50], groups: "12 101 22 50 32 0 13 103 23 50 33 0 271 0"
    })
    assert.deepStrictEqual((await LinesOf({context})).sort((a, b) => a[0][0] - b[0][0]), [
        [[1, 0], [20, 0]], [[30, 0], [40, 0]], [[50, 0], [100, 0], [100, 50], [101, 50]],
        [[103, 50], [105, 50]]])
})

test("a multileader may be a text alone, as some programs write their notes", async () => {
    const {primitives} = await Build(MultiLeader({
        context: `${Text("AB")} ${Leader()}`, groups: "170 0 291 1"
    }))
    assert.deepStrictEqual(Lines(primitives), [])
    const points = Triangles(primitives).flat()
    assert.ok(points.length > 0)
    /* From its top left corner, with the baseline one text height below it. */
    const [xs, ys] = [0, 1].map(i => points.map(p => p[i]))
    assert.ok(Math.min(...xs) >= 36)
    assert.strictEqual(Math.min(...ys), 19)
})

test("a text is placed by the side it is aligned to", async () => {
    const Box = async options => {
        const xs = Triangles((await Build(MultiLeader({
            context: Text("AAA", options), groups: "170 0"
        }))).primitives).flat().map(([x]) => x)
        return [Math.min(...xs), Math.max(...xs)]
    }
    assert.ok((await Box({alignment: 1}))[0] >= 36)
    assert.ok((await Box({alignment: 3}))[1] <= 36.01)
    const [left, right] = await Box({alignment: 2})
    assert.ok(left < 35 && right > 37)
})

test("a line goes on under a text attached by its underline, from either side", async () => {
    const Under = async (leader, text, groups) => (await LinesOf({
        context: `${text} ${leader}`, groups: `170 1 291 1 ${groups}`
    })).flat().map(([x]) => x)
    const right = {last: [60, 20], direction: [-1, 0], lines: [Line([[90, 0]])]}
    assert.ok(Math.max(...await Under(Leader(), Text("AAA"), "173 6 95 1")) > 38)
    assert.strictEqual(Math.max(...await Under(Leader(), Text("AAA"), "173 1 95 6")), 35)
    assert.ok(Math.min(...await Under(Leader(right), Text("AAA"), "173 1 95 6")) < 38)
    assert.strictEqual(Math.min(...await Under(Leader(right), Text("AAA"), "173 6 95 1")), 55)
})

test("a leader from above may have a line along the text", async () => {
    const context = `${Text("AAA")} ${Leader({last: [38, 24], groups: "271 1"})}`
    const lines = await LinesOf({context, groups: "170 1 291 1 272 9 273 10"})
    assert.ok(lines.some(([a, b]) => a[1] === 24 && b[1] === 24 && a[0] < 38 && b[0] > 38))
    assert.strictEqual((await LinesOf({context, groups: "170 1 291 1 272 10 273 9"})).length, 1)
})

test("a framed text has a rectangle around it", async () => {
    const context = Text("AAA")
    const frames = await LinesOf({context, groups: "170 0 292 1"})
    assert.strictEqual(frames.length, 1)
    assert.strictEqual(frames[0].length, 5)
    const xs = frames[0].map(([x]) => x)
    assert.ok(Math.min(...xs) < 36 && Math.min(...xs) > 34.9)
})

test("colors are given by index, value, layer or the entity itself", async () => {
    const Color = async (color, line = "") => (await Build(MultiLeader({
        color, layer: "RED", context: Leader({lines: [Line([[0, 0]], line)]})
    }).replace("8 RED", "8 RED 62 5"))).primitives.map(p => p.color)
    assert.deepStrictEqual([...new Set(await Color(INDEX(3)))], [0x00ff00])
    assert.deepStrictEqual([...new Set(await Color(RGB(0x123456)))], [0x123456])
    assert.deepStrictEqual([...new Set(await Color(BY_LAYER))], [0xff0000])
    assert.deepStrictEqual([...new Set(await Color(BY_BLOCK))], [0x0000ff])
    /* A line may have its own, the landing does not. */
    assert.deepStrictEqual(new Set(await Color(BY_BLOCK, `92 ${INDEX(3)}`)),
                           new Set([0x00ff00, 0x0000ff]))
    assert.deepStrictEqual([...new Set(await Color(INDEX(3), `92 ${BY_BLOCK}`))], [0x00ff00])
})

const NONE = "0 BLOCK 5 A1 330 B1 8 0 2 _NONE 70 0 10 0 20 0 3 _NONE 0 ENDBLK"
const OWN = "0 BLOCK 5 A2 330 B2 8 0 2 MINE 70 0 10 0 20 0 3 MINE " +
    "0 LINE 8 0 62 0 10 0 20 0 11 -1 21 0.25 0 ENDBLK"

test("the arrowhead is one for all lines, or named for a single one", async () => {
    const context = Leader({lines: [Line([[0, 0]], "91 0"), Line([[0, 40]], "91 1")]})
    const Count = async groups => {
        const {primitives} = await Build(MultiLeader({context, groups}),
                                         {blocks: `${NONE} ${OWN}`})
        return [Triangles(primitives).length, Lines(primitives).length]
    }
    assert.deepStrictEqual((await Count("170 1 291 1"))[0], 2)
    assert.deepStrictEqual((await Count("170 1 291 1 342 B1"))[0], 0)
    assert.deepStrictEqual((await Count("170 1 291 1 342 B1 94 1 345 0"))[0], 1)
    const [triangles, lines] = await Count("170 1 291 1 342 B2")
    assert.deepStrictEqual([triangles, lines], [0, 4], "a block of the drawing for each")
})

const BALLOON = "0 BLOCK 5 A3 330 B3 8 0 2 BALLOON 70 2 10 0 20 0 3 BALLOON " +
    "0 LINE 5 A4 8 0 62 0 10 0 20 0 11 1 21 0 " +
    "0 ATTDEF 5 A5 8 0 62 0 10 2 20 0 40 1 1 NO 2 TAG 3 PROMPT 70 0 0 ENDBLK"
const Block = (groups, color = BY_BLOCK) =>
    `290 0 296 1 341 B3 14 0 24 0 34 1 15 10 25 20 35 0 ${groups} 93 ${color}`

test("a block is inserted with the numbers of the multileader", async () => {
    const {primitives} = await Build(MultiLeader({
        context: Block("16 2 26 2 36 2 46 1.5707963267948966", INDEX(3)),
        groups: "170 1 291 1 330 A5 177 1 44 0 302 AB"
    }), {blocks: BALLOON})
    assert.deepStrictEqual(Lines(primitives), [[[10, 20], [10, 22]]])
    const letters = Triangles(primitives).flat()
    assert.ok(letters.length > 0, "the value")
    /* From two units along the block's X, which points up here, times two. */
    const [xs, ys] = [0, 1].map(i => letters.map(p => p[i]))
    assert.ok(Math.min(...ys) >= 24 && Math.min(...ys) < 24.5, `from ${Math.min(...ys)}`)
    assert.ok(Math.max(...xs) <= 10 && Math.min(...xs) >= 7, `from ${Math.min(...xs)}`)
    assert.deepStrictEqual([...new Set(primitives.map(({color}) => color))], [0x00ff00])
})

/** @returns {string} Matrix of a block with these images of its axes. */
const Matrix = ([xx, xy], [yx, yy]) =>
    [xx, yx, 0, 10, xy, yy, 0, 20, 0, 0, 1, 0, 0, 0, 0, 1].map(v => `47 ${v}`).join(" ")

/* Lines along both axes, so that a mirror shows. */
const CORNER = "0 BLOCK 5 A3 330 B3 8 0 2 CORNER 70 0 10 0 20 0 3 CORNER " +
    "0 LINE 8 0 62 0 10 0 20 0 11 1 21 0 0 LINE 8 0 62 0 10 0 20 0 11 0 21 2 0 ENDBLK"
const TURNED = 1.5707963267948966

for (const [name, groups, expected] of [
    ["scale and rotation win over an identity matrix, which some programs write",
     `16 3 26 3 36 3 46 ${TURNED} ${Matrix([1, 0], [0, 1])}`, [[10, 23], [4, 20]]],
    ["a matrix which says the same changes nothing",
     `16 3 26 3 36 3 46 ${TURNED} ${Matrix([0, 3], [-3, 0])}`, [[10, 23], [4, 20]]],
    ["the matrix alone tells that the block is mirrored",
     `16 3 26 3 36 3 46 ${TURNED} ${Matrix([0, 3], [3, 0])}`, [[10, 23], [16, 20]]],
    ["a scale which mirrors is not mirrored again",
     `16 3 26 -3 36 3 46 ${TURNED} ${Matrix([0, 3], [3, 0])}`, [[10, 23], [16, 20]]],
    ["the matrix is used where scale and rotation are missing",
     Matrix([0, 3], [3, 0]), [[10, 23], [16, 20]]],
    ["the scale alone is enough", `16 3 26 3 36 3 ${Matrix([0, 1], [-1, 0])}`,
     [[13, 20], [10, 26]]],
    ["the rotation alone is enough", `46 ${TURNED} ${Matrix([3, 0], [0, 3])}`, [[10, 21], [8, 20]]]
]) {
    test(`a balloon: ${name}`, async () => {
        const {primitives} = await Build(MultiLeader({context: Block(groups)}), {blocks: CORNER})
        const ends = Lines(primitives).flat().filter(([x, y]) => x !== 10 || y !== 20)
        assert.deepStrictEqual(ends, expected)
    })
}

test("a balloon seen from behind is not mirrored twice", async () => {
    const context = Block(`16 1 26 1 36 1 46 0 ${Matrix([-1, 0], [0, 1])}`)
        .replace("14 0 24 0 34 1", "14 0 24 0 34 -1")
    const {primitives} = await Build(MultiLeader({context}), {blocks: CORNER})
    assert.deepStrictEqual(Lines(primitives).flat().filter(([x, y]) => x !== 10 || y !== 20),
                           [[9, 20], [10, 22]])
})

test("what belongs to a block may be in one", async () => {
    const blocks = `${OWN} ${BALLOON} 0 BLOCK 8 0 2 PART 70 0 10 0 20 0 3 PART ` +
        MultiLeader({context: `${Block("16 1 26 1 36 1 46 0")} ${Leader()}`,
                     groups: "170 1 291 1 342 B2 330 A5 177 1 44 0 302 AB"}) + " 0 ENDBLK"
    const {primitives, warnings} = await Build("0 INSERT 8 0 2 PART 10 100 20 0", {blocks})
    assert.deepStrictEqual(warnings, [])
    assert.strictEqual(Lines(primitives).length, 3, "leader, arrowhead and balloon")
    assert.ok([...Lines(primitives), ...Triangles(primitives)].flat().every(([x]) => x >= 100))
    assert.ok(Triangles(primitives).length > 0, "the value")
})

test("a multileader on a layer switched off is hidden with all it has", async () => {
    const {scene} = await Build(MultiLeader({
        layer: "OFF", context: `${Text()} ${Leader()}`, groups: "170 1 291 1 342 B2"
    }), {blocks: OWN, sceneOptions: {hidingLayerStates: ["off"]}})
    assert.strictEqual(scene.bounds, null)
})

test("the value in a balloon is hidden by its layer, as the rest of the block is", async () => {
    const options = {hidingLayerStates: ["off", "frozen"]}
    for (const [layer, leaderLayer, isShown] of [
        ["0", "0", true], ["RED", "0", true], ["OFF", "0", false], ["0", "RED", true]
    ]) {
        const blocks = BALLOON.replace("0 ATTDEF 5 A5 8 0", `0 ATTDEF 5 A5 8 ${layer}`)
        const leader = MultiLeader({
            layer: leaderLayer, context: Block("16 1 26 1 36 1 46 0"),
            groups: "170 1 291 1 330 A5 177 1 44 0 302 AB"
        })
        const {primitives} = await Build(leader, {blocks, sceneOptions: options})
        assert.strictEqual(Triangles(primitives).length > 0, isShown, `${layer} ${leaderLayer}`)
        assert.strictEqual(Lines(primitives).length, 1, "the rest of the block")
    }
})

test("the value in a balloon has the layer of the multileader for layer 0", async () => {
    const blocks = BALLOON.replace("0 ATTDEF 5 A5 8 0 62 0", "0 ATTDEF 5 A5 8 0")
    for (const [layer, expected] of [["RED", 0xff0000], ["0", 0xffffff]]) {
        const {primitives} = await Build(MultiLeader({
            layer, context: Block("16 1 26 1 36 1 46 0"),
            groups: "170 1 291 1 330 A5 177 1 44 0 302 AB"
        }), {blocks})
        const colors = primitives.filter(({vertices}) => vertices.length === 3)
            .map(({color}) => color)
        assert.deepStrictEqual([...new Set(colors)], [expected], layer)
    }
})

test("the value in a balloon goes with a block inserted on a layer switched off", async () => {
    const part = `${BALLOON} 0 BLOCK 8 0 2 PART 70 0 10 0 20 0 3 PART ` +
        MultiLeader({context: Block("16 1 26 1 36 1 46 0"),
                     groups: "170 1 291 1 330 A5 177 1 44 0 302 AB"}) + " 0 ENDBLK"
    const {scene} = await Build("0 INSERT 8 OFF 2 PART 10 0 20 0", {
        blocks: part, sceneOptions: {hidingLayerStates: ["off"]}
    })
    assert.strictEqual(scene.bounds, null)
})

test("one whose block is not in the drawing keeps its leader, but is counted", async () => {
    const {scene, primitives, warnings} = await Build(MultiLeader({
        context: `${Block("16 1 26 1 36 1 46 0")} ${Leader()}`
    }))
    assert.strictEqual(scene.numEntitiesSkipped, 1)
    assert.strictEqual(Lines(primitives).length, 1)
    assert.ok(warnings.some(w => w.includes("AA") && w.includes("B3")), warnings.join())
})

test("one without its geometry is counted as skipped", async () => {
    const {scene} = await Build("0 MULTILEADER 8 0 340 AB 170 1")
    assert.strictEqual(scene.numEntitiesSkipped, 1)
})
