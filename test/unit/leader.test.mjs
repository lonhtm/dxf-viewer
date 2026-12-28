/** LEADER entities.
 *
 * The lengths follow from the style every drawing here has unless said otherwise: arrows of 1,
 * texts of 1, and a gap of 0.5.
 */
import {test} from "node:test"
import assert from "node:assert"

import {Build, CheckLinearTime, Lines, Triangles} from "./annotation-drawing.mjs"

/** Up to the right, then level. Its text is on the right of it. */
const Leader = (groups = "71 1 73 3", points = [[0, 0], [30, 40], [50, 40]]) =>
    `0 LEADER 8 0 3 STYLE ${groups} 76 ${points.length} ` +
    points.map(([x, y]) => `10 ${x} 20 ${y} 30 0`).join(" ")

test("a leader is a line with a filled arrowhead at its first point", async () => {
    const {primitives} = await Build(Leader())
    /* The arrow is 1 long along (0.6, 0.8) and a third of it wide. The line starts at its base. */
    assert.deepStrictEqual(Lines(primitives), [[[0.6, 0.8], [30, 40], [50, 40]]])
    assert.deepStrictEqual(Triangles(primitives), [[[0, 0], [0.733, 0.7], [0.467, 0.9]]])
})

test("a leader without an arrowhead starts at its first point", async () => {
    const {primitives} = await Build(Leader("71 0 73 3"))
    assert.deepStrictEqual(Lines(primitives), [[[0, 0], [30, 40], [50, 40]]])
    assert.deepStrictEqual(Triangles(primitives), [])
})

test("an arrowhead is there unless the file says otherwise", async () => {
    assert.strictEqual(Triangles((await Build(Leader("73 3"))).primitives).length, 1)
})

test("an arrowhead longer than half of the first segment is left out", async () => {
    for (const [length, expected] of [[2.1, 1], [1.9, 0]]) {
        const {primitives} = await Build(Leader("71 1 73 3", [[0, 0], [length, 0], [9, 5]]))
        assert.strictEqual(Triangles(primitives).length, expected, `first segment of ${length}`)
        assert.deepStrictEqual(Lines(primitives)[0][0], [expected, 0])
    }
})

test("DIMSCALE scales the arrowhead, from the style or from the leader itself", async () => {
    const options = {style: "40 2 41 1.5 147 0.5 140 1"}
    const level = [[0, 0], [40, 0]]
    assert.deepStrictEqual(Lines((await Build(Leader("71 1 73 3", level), options)).primitives),
                           [[[3, 0], [40, 0]]])
    const override = "1001 ACAD 1000 DSTYLE 1002 { 1070 40 1040 4 1002 }"
    const {primitives} = await Build(`${Leader("71 1 73 3", level)} ${override}`, options)
    assert.deepStrictEqual(Lines(primitives), [[[6, 0], [40, 0]]])
})

test("what a style leaves out has AutoCAD's value for it, not the one of the header", async () => {
    const {primitives} = await Build(Leader("71 1 73 3", [[0, 0], [40, 0]]),
                                     {style: "", header: "9 $DIMASZ 40 5 9 $MEASUREMENT 70 1"})
    assert.deepStrictEqual(Lines(primitives), [[[0.18, 0], [40, 0]]])
})

test("the style is found whatever the case of its name, and needs not be there", async () => {
    const level = [[0, 0], [40, 0]]
    const options = {style: "41 3", header: "9 $DIMASZ 40 5"}
    for (const [name, start] of [["style", 3], ["Style", 3], ["OTHER", 0.18]]) {
        const leader = Leader("71 1 73 3", level).replace("3 STYLE", `3 ${name}`)
        assert.deepStrictEqual(Lines((await Build(leader, options)).primitives),
                               [[[start, 0], [40, 0]]], name)
    }
})

test("an annotative leader is as large as its text", async () => {
    const {primitives} = await Build(Leader("71 1 73 0 74 0 40 3 41 8", [[0, 0], [40, 0]]),
                                     {style: "40 0 41 1 140 1 147 0.5"})
    assert.deepStrictEqual(Lines(primitives), [[[3, 0], [40, 0]]])
})

test("the line goes on under a text above it", async () => {
    const above = {style: "41 1 147 0.5 140 1 77 1"}
    const End = async (groups, options) =>
        Lines((await Build(Leader(groups), options)).primitives)[0].at(-1)
    assert.deepStrictEqual(await End("71 1 73 0 74 0 41 8", above), [58.5, 40])
    assert.deepStrictEqual(await End("71 1 73 0 74 1 41 8", above), [41.5, 40], "to the left")
    assert.deepStrictEqual(await End("71 1 73 0 74 0 41 8"), [50, 40], "a text beside the line")
    assert.deepStrictEqual(await End("71 1 73 1 74 0 41 8", above), [50, 40], "a tolerance")
    assert.deepStrictEqual(await End("71 1 73 0 74 0 41 8 211 0 221 1 231 0", above), [50, 48.5],
                           "a turned text")
})

test("a splined leader passes through its points and ends towards its text", async () => {
    const {primitives} = await Build(Leader("71 0 72 1 73 0 74 0 41 8"))
    const [line] = Lines(primitives)
    assert.strictEqual(line.length, 65)
    assert.deepStrictEqual([line[0], line[64]], [[0, 0], [50, 40]])
    assert.ok(line.some(([x, y]) => Math.hypot(x - 30, y - 40) < 1), "passes through the middle")
    const [a, b] = line.slice(-2)
    assert.ok(Math.abs(b[1] - a[1]) < 0.05 * (b[0] - a[0]), "ends level")
    /* ezdxf: fit_points_to_cad_cv() of the points, with tangents (3, 4) and (1, 0) */
    for (const [i, x, y] of [[16, 13.2143, 23.5714], [32, 30, 40], [48, 39.7143, 40.5714]]) {
        assert.ok(Math.hypot(line[i][0] - x, line[i][1] - y) < 0.002, `point ${i}: ${line[i]}`)
    }
})

test("lines and arrowhead have the color of DIMCLRD, or the one of the leader", async () => {
    const Colors = async (entity, style) =>
        [...new Set((await Build(entity, {style})).primitives.map(({color}) => color))]
    assert.deepStrictEqual(await Colors(Leader(), "41 1 176 1"), [0xff0000])
    assert.deepStrictEqual(await Colors(Leader("71 1 62 3"), "41 1"), [0x00ff00])
    assert.deepStrictEqual(await Colors(Leader("71 1 62 3 77 5"), "41 1"), [0x0000ff])
    assert.deepStrictEqual(await Colors(Leader().replace("8 0", "8 RED"), "41 1 176 256"),
                           [0xff0000])
})

/* Tip of the arrowhead at (0, 0), and the line away from it to the right. */
const BUILT_IN = {
    "": {start: 1, triangles: 1, lines: 0}, _CLOSEDFILLED: {start: 1, triangles: 1, lines: 0},
    _CLOSEDBLANK: {start: 1, triangles: 0, lines: 1}, _CLOSED: {start: 1, triangles: 0, lines: 2},
    _OPEN: {start: 1, triangles: 0, lines: 2}, _OPEN30: {start: 1, triangles: 0, lines: 2},
    _OPEN90: {start: 1, triangles: 0, lines: 2}, _DOT: {start: 1, triangles: 30, lines: 1},
    _DOTSMALL: {start: 0, triangles: 30, lines: 0}, _DOTBLANK: {start: 1, triangles: 0, lines: 2},
    _SMALL: {start: 0, triangles: 0, lines: 1}, _ORIGIN: {start: 1, triangles: 0, lines: 2},
    _ORIGIN2: {start: 1, triangles: 0, lines: 3}, _BOXFILLED: {start: 1, triangles: 2, lines: 1},
    _BOXBLANK: {start: 1, triangles: 0, lines: 2}, _DATUMFILLED: {start: 1, triangles: 1, lines: 0},
    _DATUMBLANK: {start: 1, triangles: 0, lines: 1}, _OBLIQUE: {start: 0, triangles: 0, lines: 1},
    _ARCHTICK: {start: 0, triangles: 2, lines: 0}, _INTEGRAL: {start: 0, triangles: 0, lines: 2},
    _None: {start: 0, triangles: 0, lines: 0}
}

for (const [name, {start, triangles, lines}] of Object.entries(BUILT_IN)) {
    test(`arrowhead ${name || "by default"}`, async () => {
        const block = name ?
            `0 BLOCK 5 A1 330 B1 8 0 2 ${name} 70 0 10 0 20 0 3 ${name} 0 ENDBLK` : ""
        const {primitives} = await Build(Leader("71 1 73 3", [[0, 0], [40, 0]]),
                                         {style: `41 1 ${name ? "341 B1" : ""}`, blocks: block})
        assert.strictEqual(Triangles(primitives).length, triangles)
        const drawn = Lines(primitives)
        assert.ok(drawn.some(line => line[0][0] === start && line.at(-1)[0] === 40), "leader line")
        assert.strictEqual(drawn.length, lines + 1)
        for (const [x, y] of [...Triangles(primitives), ...drawn].flat()) {
            assert.ok(x === 40 || (Math.abs(y) <= 0.75 && x >= -0.75 && x <= 1), `(${x}, ${y})`)
        }
    })
}

/* Points right, with its tip at the base point, as the blocks of arrowheads do. */
const OWN_ARROW = "0 BLOCK 5 A1 330 B1 8 0 2 MINE 70 0 10 0 20 0 3 MINE " +
    "0 LINE 8 0 62 0 10 0 20 0 11 -1 21 0.25 0 ENDBLK"

test("an arrowhead may be a block of the drawing, turned and scaled to the leader", async () => {
    const {primitives} = await Build(Leader("71 1 73 3 62 3", [[5, 5], [5, 45]]),
                                     {style: "41 2 341 B1", blocks: OWN_ARROW})
    assert.deepStrictEqual(Lines(primitives).sort(), [[[5, 5], [5.5, 7]], [[5, 7], [5, 45]]].sort())
    assert.deepStrictEqual([...new Set(primitives.map(({color}) => color))], [0x00ff00])
})

test("the leader's own arrowhead block wins over the one of its style", async () => {
    const override = "1001 ACAD 1000 DSTYLE 1002 { 1070 341 1005 B1 1002 }"
    const {primitives} = await Build(
        `${Leader("71 1 73 3", [[0, 0], [40, 0]])} ${override}`, {blocks: OWN_ARROW})
    assert.strictEqual(Triangles(primitives).length, 0)
    assert.strictEqual(Lines(primitives).length, 2)
})

test("a leader in a block goes with the block", async () => {
    const blocks = `${OWN_ARROW} 0 BLOCK 8 0 2 PART 70 0 10 0 20 0 3 PART ` +
        `${Leader("71 1 73 3", [[0, 0], [40, 0]])} 0 ENDBLK`
    const {primitives} = await Build("0 INSERT 8 0 2 PART 10 100 20 0 41 2 42 2",
                                     {style: "41 1 341 B1", blocks})
    assert.deepStrictEqual(Lines(primitives).sort(),
                           [[[100, 0], [102, -0.5]], [[102, 0], [180, 0]]].sort())
})

test("a leader on a layer switched off is hidden with its arrowhead", async () => {
    const {scene} = await Build(Leader().replace("8 0", "8 OFF"),
                                {style: "41 1 341 B1", blocks: OWN_ARROW,
                                 sceneOptions: {hidingLayerStates: ["off"]}})
    assert.strictEqual(scene.bounds, null)
})

test("a leader without two distinct points is left out quietly", async () => {
    for (const points of [[], [[1, 1]], [[1, 1], [1, 1]]]) {
        const {scene, warnings} = await Build(Leader("71 1 73 3", points))
        assert.strictEqual(scene.bounds, null)
        assert.deepStrictEqual(warnings, [])
    }
})

test("a malformed leader is skipped, and the rest of the drawing is there", async () => {
    const line = "0 LINE 8 0 10 0 20 0 11 9 21 0"
    for (const groups of ["72 1", "72 0"]) {
        const {scene, primitives} = await Build(
            `${Leader(`71 1 73 3 ${groups}`, [["nan", 0], [30, 40], [50, 40]])} ${line}`,
            {style: "41 1 341 B1", blocks: OWN_ARROW})
        assert.strictEqual(scene.numEntitiesSkipped, 1, groups)
        assert.deepStrictEqual(Lines(primitives), [[[0, 0], [9, 0]]], groups)
    }
})

test("a leader which can not be read is reported by the layer it is on", async () => {
    for (const [layer, expected] of [["0", 1], ["RED", 1], ["OFF", 0]]) {
        const {scene} = await Build(`0 LEADER 8 ${layer} 71 1 10 0 20 0 10 5`,
                                    {sceneOptions: {hidingLayerStates: ["off"]}})
        assert.strictEqual(scene.numEntitiesSkipped, expected, layer)
    }
})

test("a splined leader with very many points takes no time to speak of", async () => {
    await CheckLinearTime(async size => {
        const points = Array.from({length: size}, (_, i) => [i, i % 2])
        await Build(Leader("71 0 72 1 73 3", points))
    }, 500)
})
