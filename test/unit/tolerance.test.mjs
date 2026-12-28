/** TOLERANCE entities: feature control frames.
 *
 * The letters of the symbols are those of AutoCAD's font gdt.shx, as the Open Design Alliance lists
 * them for OdDbFcf::setText(), and netDxf in its Tolerance class.
 */
import {test} from "node:test"
import assert from "node:assert"

import {LayOutTolerance, ParseTolerance} from "../../src/Tolerance.js"
import {Build, Lines, Triangles} from "./annotation-drawing.mjs"

const Gdt = letter => `{\\Fgdt;${letter}}`

/** Every letter is as wide as it is high. */
const LayOut = content => LayOutTolerance(content, text => text.length)

/** @returns {number[][]} Left, top, right and bottom of each cell. */
function Cells({frame}) {
    return frame.map(points => {
        const [xs, ys] = [0, 1].map(i => points.map(p => Math.round(p[i] * 1000) / 1000))
        return [Math.min(...xs), Math.max(...ys), Math.max(...xs), Math.min(...ys)]
    })
}

test("the content is split into rows, cells, symbols and texts", () => {
    assert.deepStrictEqual(
        ParseTolerance(`${Gdt("j")}%%v${Gdt("n")}0.1${Gdt("m")}%%v%%vA%%vB${Gdt("l")}%%v` +
                       `^J10${Gdt("p")}`),
        [
            [[{symbol: "j"}], [{symbol: "n"}, {text: "0.1"}, {symbol: "m"}], [{text: "A"}],
             [{text: "B"}, {symbol: "l"}]],
            [[{text: "10"}, {symbol: "p"}]]
        ])
})

test("the font may be named and switched in every way a file does it", () => {
    for (const content of ["{\\Fgdt;j}0.1", "{\\fgdt|b0|i0|c0|p0;j}0.1", "{\\FGDT.SHX;j}0.1",
                           "\\Fgdt;j\\Ftxt;0.1", "{\\H1x;{\\Fgdt_iv25;j}}{\\Ftxt;0.1}",
                           "\\Fgdt;j0.1"]) {
        assert.deepStrictEqual(ParseTolerance(content), [[[{symbol: "j"}, {text: "0.1"}]]], content)
    }
})

test("a letter outside of the font of the symbols is a letter", () => {
    assert.deepStrictEqual(ParseTolerance("j%%v{\\Fgdt;A}"), [[[{text: "j"}], [{text: "A"}]]])
    assert.deepStrictEqual(ParseTolerance("{\\Fgdt;j}max"), [[[{symbol: "j"}, {text: "max"}]]])
})

test("the style may name the font of the symbols", () => {
    assert.deepStrictEqual(ParseTolerance("j%%vn%%p0.1%%vA", "gdt.shx"),
                           [[[{symbol: "j"}], [{symbol: "n"}, {text: "\xb10.1"}], [{text: "A"}]]])
    assert.throws(() => ParseTolerance("q%%v0.1", "gdt.shx"), /Unknown tolerance symbol/)
})

test("special characters are decoded", () => {
    assert.deepStrictEqual(ParseTolerance("%%p0.1%%v\\U+00D8\\{1\\}\\~2"),
                           [[[{text: "\xb10.1"}], [{text: "\xd8{1} 2"}]]])
})

test("what is not known fails the whole frame", () => {
    assert.throws(() => ParseTolerance(Gdt("v")), /Unknown tolerance symbol/)
    assert.throws(() => ParseTolerance("{\\Fswgdt;j}"), /Unknown font/)
    assert.throws(() => ParseTolerance("\\S1^2;"), /Unknown format code/)
    assert.throws(() => ParseTolerance("\\Fgdt"), /Unfinished format code/)
})

test("cells follow each other from the insertion point, two text heights high", () => {
    const layout = LayOut("0.1%%v%%vA%%vB")
    assert.deepStrictEqual(Cells(layout), [[0, 1, 4, -1], [4, 1, 6, -1], [6, 1, 8, -1]])
    assert.deepStrictEqual(layout.texts, [{text: "0.1", x: 0.5, y: 0}, {text: "A", x: 4.5, y: 0},
                                          {text: "B", x: 6.5, y: 0}])
})

test("two rows of one characteristic share its symbol", () => {
    const layout = LayOut(`${Gdt("u")}%%v0.2%%vA^J${Gdt("u")}%%v0.1%%v%%v`)
    assert.deepStrictEqual(Cells(layout), [[0, 1, 2.5, -3], [2.5, 1, 6.5, -1], [6.5, 1, 8.5, -1],
                                           [2.5, -1, 6.5, -3]])
    assert.deepStrictEqual(layout.lines, [[[0.5, -1], [2, -1]]], "one symbol, between the rows")
})

test("two rows of different characteristics do not", () => {
    const layout = LayOut(`${Gdt("u")}%%v0.2^J${Gdt("e")}%%v0.1`)
    assert.strictEqual(Cells(layout).length, 4)
    assert.strictEqual(layout.lines.length, 2)
    /* Nor do two datum letters alone, or rows which start with the same text. */
    assert.strictEqual(Cells(LayOut("A%%vB^JA%%vC")).length, 4)
    assert.strictEqual(Cells(LayOut(`${Gdt("u")}^J${Gdt("u")}`)).length, 2)
})

test("a projected height and a datum have rows of their own, and empty rows take no place", () => {
    const layout = LayOut(`${Gdt("u")}%%v1^J%%v%%v%%v%%v^J14${Gdt("p")}^J-A-`)
    assert.deepStrictEqual(Cells(layout), [[0, 1, 2.5, -1], [2.5, 1, 4.5, -1], [0, -1, 4.7, -3],
                                           [0, -3, 4, -5]])
})

/* Circles, other lines and arrowheads of each. */
const SYMBOLS = {
    a: ["angularity", 0, 1, 0], b: ["perpendicularity", 0, 2, 0], c: ["flatness", 0, 1, 0],
    d: ["profile of a surface", 0, 1, 0], e: ["circularity", 1, 0, 0],
    f: ["parallelism", 0, 2, 0], g: ["cylindricity", 1, 2, 0], h: ["circular runout", 0, 1, 1],
    i: ["symmetry", 0, 3, 0], j: ["position", 1, 2, 0], k: ["profile of a line", 0, 1, 0],
    l: ["least material", 1, 1, 0], m: ["maximum material", 1, 1, 0], n: ["diameter", 1, 1, 0],
    p: ["projected zone", 1, 1, 0], r: ["concentricity", 2, 0, 0],
    s: ["regardless of size", 1, 1, 0], t: ["total runout", 0, 3, 2], u: ["straightness", 0, 1, 0]
}

const IsClosed = points =>
    Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 1e-9

for (const [letter, [name, circles, lines, arrows]] of Object.entries(SYMBOLS)) {
    test(`symbol of ${name}`, () => {
        const layout = LayOut(Gdt(letter))
        const isCircle = points => points.length === 49 && IsClosed(points)
        assert.strictEqual(layout.lines.filter(isCircle).length, circles, "circles")
        assert.strictEqual(layout.lines.filter(points => !isCircle(points)).length, lines, "lines")
        assert.strictEqual(layout.areas.length, arrows, "arrowheads")
        const [[left, top, right, bottom]] = Cells(layout)
        for (const [x, y] of [...layout.lines, ...layout.areas].flat()) {
            assert.ok(x > left + 0.3 && x < right - 0.3 && y < top - 0.2 && y > bottom + 0.2,
                      `(${x}, ${y}) in its cell`)
        }
    })
}

test("the profile of a surface is closed, the one of a line is open", () => {
    assert.ok(IsClosed(LayOut(Gdt("d")).lines[0]))
    assert.ok(!IsClosed(LayOut(Gdt("k")).lines[0]))
})

test("the lines of cylindricity touch its circle", () => {
    const [circle, ...lines] = LayOut(Gdt("g")).lines
    const center = [(circle[0][0] + circle[24][0]) / 2, circle[0][1]]
    const radius = circle[0][0] - center[0]
    for (const [[ax, ay], [bx, by]] of lines) {
        const distance = Math.abs((bx - ax) * (center[1] - ay) - (by - ay) * (center[0] - ax)) /
            Math.hypot(bx - ax, by - ay)
        assert.ok(Math.abs(distance - radius) < 1e-9)
    }
})

const Entity = (content, groups = "") =>
    `0 TOLERANCE 8 0 3 STYLE 10 100 20 50 30 0 1 ${content} ${groups}`

test("a frame has the text height of its style, times DIMSCALE", async () => {
    const {primitives} = await Build(Entity("{\\Fgdt;u}"), {style: "140 2.5 40 2"})
    assert.deepStrictEqual(Lines(primitives).sort((a, b) => a.length - b.length),
                           [[[102.5, 50], [110, 50]],
                            [[100, 55], [112.5, 55], [112.5, 45], [100, 45], [100, 55]]])
})

test("a frame may be turned, and seen from behind", async () => {
    const Line = async groups =>
        Lines((await Build(Entity("{\\Fgdt;a}", groups))).primitives)
            .find(points => points.length === 3)
    const plain = await Line("11 1 21 0 31 0")
    assert.deepStrictEqual(plain, [[101.8, 50.43], [100.5, 49.57], [102, 49.57]])
    assert.deepStrictEqual(await Line("11 0 21 1 31 0"),
                           [[99.57, 51.8], [100.43, 50.5], [100.43, 52]])
    assert.deepStrictEqual(await Line("11 -1 21 0 31 0 210 0 220 0 230 -1"),
                           [[98.2, 50.43], [99.5, 49.57], [98, 49.57]])
})

test("the frame has the color of DIMCLRD, what stands in it the one of DIMCLRT", async () => {
    const {primitives} = await Build(Entity("{\\Fgdt;u}A"), {style: "140 1 176 1 178 3"})
    const colors = primitives.map(({type, color}) => [type, color])
    const Count = wanted => colors.filter(([, color]) => color === wanted).length
    assert.strictEqual(Count(0xff0000), 1, "one cell")
    assert.strictEqual(Count(0xff0000) + Count(0x00ff00), colors.length)
    assert.ok(Triangles(primitives).length > 0, "the letter")
})

test("a frame with an unknown symbol is not drawn, and is counted as skipped", async () => {
    const {scene, warnings} = await Build(Entity("{\\Fgdt;j}%%v{\\Fgdt;x}0.1"))
    assert.strictEqual(scene.bounds, null)
    assert.strictEqual(scene.numEntitiesSkipped, 1)
    assert.match(warnings.join("\n"), /Unknown tolerance symbol: x/)
})
