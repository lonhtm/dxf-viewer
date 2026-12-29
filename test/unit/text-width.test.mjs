/** The width factor of a text: how wide its letters and the way between them are, against the ones
 * of its font. It is given by a format code, by the entity or by the text style.
 *
 * At height 7.2 a unit of the test font is 0.01. An "H" is a box of 8 on a way of 10, with 1 free
 * on either side, a space is 5 wide, and "AB" stands 1.2 closer than its letters do.
 */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines, Triangles} from "./annotation-drawing.mjs"

const HEIGHT = 7.2
const X = 50
const Y = 30
const FACTORS = [0.5, 0.7694, 1.3]
const STYLES = factor => `0 STYLE 5 F1 2 NARROW 70 0 40 0 41 ${factor} 3 txt`

/** The content comes from the option `fontGroups`, which may hold spaces. */
const MText = (groups = "71 1") =>
    `0 MTEXT 5 A1 8 0 100 AcDbMText 10 ${X} 20 ${Y} 40 ${HEIGHT} FONT_GROUPS ${groups}`

/** @returns {Promise<number[][]>} Left, right, lower and upper edge of each letter, all boxes. */
async function Boxes(entity, options) {
    const triangles = Triangles((await Build(entity, options)).primitives)
    return Array.from({length: triangles.length / 2}, (_, i) => {
        const points = triangles.slice(2 * i, 2 * i + 2).flat()
        return [0, 1].flatMap(axis => {
            const values = points.map(p => p[axis])
            return [Math.min(...values), Math.max(...values)]
        })
    })
}

const BoxesOf = (content, groups, options) =>
    Boxes(MText(groups), {...options, fontGroups: ["1", content]})

function AssertBoxes(actual, expected, message) {
    assert.strictEqual(actual.length, expected.length, `${message}: number of letters`)
    for (const [i, box] of actual.entries()) {
        for (const [j, value] of box.entries()) {
            assert.ok(Math.abs(value - expected[i][j]) < 0.003,
                      `${message}: letter ${i + 1} at ${box}, expected ${expected[i]}`)
        }
    }
}

/** What is as wide as the factor says when it is scaled about its attachment point. */
const Scaled = (boxes, factor, x = X) =>
    boxes.map(([left, right, ...ys]) => [...[left, right].map(v => x + (v - x) * factor), ...ys])

const Round = value => Math.round(value * 100) / 100 + 0

/** @returns {number[][]} Of each "H" where its way starts from the attachment point, and its width
 *  factor.
 */
const Letters = boxes => boxes.map(([left, right]) =>
    [left - X - (right - left) / 8, (right - left) / 8].map(Round))

test("a text is scaled about each of its attachment points, and only along its line", async () => {
    for (let attachment = 1; attachment <= 9; attachment++) {
        for (const content of ["HIH", "H I\\PHHH", "I\\~H\\S1^2;"]) {
            const plain = await BoxesOf(content, `71 ${attachment}`)
            for (const factor of FACTORS) {
                AssertBoxes(await BoxesOf(`\\W${factor};${content}`, `71 ${attachment}`),
                            Scaled(plain, factor), `${content}, ${factor}, ${attachment}`)
            }
        }
    }
})

test("a turned text is scaled along its own direction", async () => {
    for (const groups of ["50 90", "11 0 21 1"]) {
        const plain = await BoxesOf("HI H", `71 5 ${groups}`)
        const Turned = boxes =>
            boxes.map(([left, right, bottom, top]) => [bottom, top, left, right])
        AssertBoxes(Turned(await BoxesOf("\\W0.5;HI H", `71 5 ${groups}`)),
                    Scaled(Turned(plain), 0.5, Y), groups)
    }
})

test("a factor holds for what comes after its code, to the next one or the end of the scope",
     async () => {
         for (const [content, letters] of [
             ["H\\W0.5;HH", [[0, 1], [10, 0.5], [15, 0.5]]],
             ["\\W0.5;H\\W1;HH", [[0, 0.5], [5, 1], [15, 1]]],
             ["{\\W0.5;H}HH", [[0, 0.5], [5, 1], [15, 1]]],
             ["\\W0.5;H{\\W2;H{\\W1;H}H}H", [[0, 0.5], [5, 2], [25, 1], [35, 2], [55, 0.5]]],
             ["{H\\W0.5;}H", [[0, 1], [10, 1]]],
             ["\\W0.5;H\\PH", [[0, 0.5], [0, 0.5]]],
             ["H\\W0.5; H", [[0, 1], [12.5, 0.5]]],
             ["H \\W0.5;H", [[0, 1], [15, 0.5]]],
             ["H\\W0.5;\\~H", [[0, 1], [12.5, 0.5]]],
             ["H\\W0.5;^IH", [[0, 1], [28.8, 0.5]]]
         ]) {
             assert.deepStrictEqual(Letters(await BoxesOf(content)), letters, content)
         }
     })

test("a factor with an x multiplies the one before it, any other takes its place", async () => {
    for (const [codes, factor] of [
        ["\\W0.8;\\W0.5x;", 0.4], ["\\W0.8;\\W0.5X;", 0.4], ["\\W0.5x;", 0.5],
        ["\\W0.8;\\W0.5;", 0.5], ["\\W-0.5;", 0.5], ["\\W5e-1;", 0.5], ["\\W.5;", 0.5]
    ]) {
        assert.deepStrictEqual(Letters(await BoxesOf(`${codes}H`)), [[0, factor]], codes)
    }
})

test("a factor which is none changes nothing", async () => {
    for (const code of ["\\W0;", "\\W;", "\\W0x;", "\\W1;", "\\W1x;", "\\W.;"]) {
        assert.deepStrictEqual(Letters(await BoxesOf(`\\W0.5;${code}H`)),
                               [[0, code === "\\W1;" ? 1 : 0.5]], code)
        assert.deepStrictEqual(await BoxesOf(`${code}HI H`), await BoxesOf("HI H"), code)
    }
    for (const factor of ["0", "1"]) {
        assert.deepStrictEqual(await BoxesOf("HI H", "7 NARROW", {textStyles: STYLES(factor)}),
                               await BoxesOf("HI H"), `style with ${factor}`)
    }
})

test("the pairs of letters which stand closer do so by the factor", async () => {
    const Rights = async content => {
        const {primitives} = await Build(MText(), {fontGroups: ["1", content]})
        return Math.max(...Triangles(primitives).flat().map(p => p[0])) - X
    }
    const plain = await Rights("ABH")
    assert.ok(Math.abs(plain - 27.8) < 0.003, `${plain}`)
    assert.ok(Math.abs(await Rights("\\W0.5;ABH") - 13.9) < 0.003)
})

test("a line is wrapped by the width its letters really have", async () => {
    const Bases = async (content, width) =>
        (await BoxesOf(content, `41 ${width}`)).map(box => Math.round((Y - box[2]) * 10) / 10)
    assert.deepStrictEqual(await Bases("H H H", 30), [7.2, 7.2, 19.2])
    assert.deepStrictEqual(await Bases("\\W0.5;H H H", 30), [7.2, 7.2, 7.2])
    assert.deepStrictEqual(await Bases("\\W0.5;H H H", 15), [7.2, 7.2, 19.2])
    assert.deepStrictEqual(await Bases("\\W1.3;H H H", 30), [7.2, 19.2, 31.2])
})

test("the parts of a stack and the line between them have the width of its place", async () => {
    for (const divider of ["/", "#"]) {
        const Draw = async code => Lines((await Build(MText(), {
            fontGroups: ["1", `${code}H\\S1${divider}20;`]
        })).primitives)
        const [[from, to]] = await Draw("")
        assert.deepStrictEqual(
            (await Draw("\\W0.5;"))[0].map(p => p.map(Round)),
            [from, to].map(([x, y]) => [Round(X + (x - X) / 2), Round(y)]), divider)
    }
})

test("an MTEXT has the factor of its style, and a format code takes its place", async () => {
    const options = {textStyles: STYLES(0.5)}
    for (const [content, factor] of [["H", 0.5], ["\\W0.8;H", 0.8], ["\\W0.8x;H", 0.4],
                                     ["{\\W0.8;}H", 0.5]]) {
        assert.deepStrictEqual(Letters(await BoxesOf(content, "7 narrow", options)),
                               [[0, factor]], content)
        assert.deepStrictEqual(
            Letters(await BoxesOf(content, "",
                                  {textStyles: STYLES(0.5).replace("NARROW", "STANDARD")})),
            [[0, factor]], `${content}, without a style of its own`)
    }
})

test("a TEXT and an attribute have a factor of their own, whatever their style says", async () => {
    const options = {textStyles: STYLES(0.5)}
    for (const Record of [
        groups => `0 TEXT 5 A1 8 0 10 ${X} 20 ${Y} 11 ${X} 21 ${Y} 40 ${HEIGHT} 1 HI1 ${groups}`,
        groups => `0 ATTRIB 5 A1 8 0 10 ${X} 20 ${Y} 11 ${X} 21 ${Y} 40 ${HEIGHT} 1 HI1 2 T 70 0 ` +
            groups.replace("73", "74")
    ]) {
        for (const alignment of ["72 0", "72 1", "72 2", "72 4", "72 0 73 1", "72 1 73 2",
                                 "72 2 73 3"]) {
            const plain = await Boxes(Record(alignment), options)
            for (const factor of FACTORS) {
                AssertBoxes(await Boxes(Record(`${alignment} 41 ${factor}`), options),
                            Scaled(plain, factor), `${factor}, ${alignment}`)
            }
            assert.deepStrictEqual(await Boxes(Record(`${alignment} 7 NARROW`), options), plain)
        }
    }
})

/** Its number, 10 high, is centered on (50, 40) by an own place. */
const DIMENSION = "0 DIMENSION 5 C1 8 0 100 AcDbDimension 3 STYLE 70 160 10 100 20 40 13 0 23 0 " +
    `14 100 24 0 11 ${X} 21 40`
const DIM_STYLE = `41 1 147 0.5 140 ${HEIGHT}`

test("the number of a dimension without its block has the factor too", async () => {
    const Draw = async (text, style = "") => {
        const {primitives} = await Build(`${DIMENSION} 1 ${text}`, {
            style: `${DIM_STYLE} ${style}`, textStyles: STYLES(0.5)
        })
        /* The arrows come first. */
        const xs = Triangles(primitives).slice(2).flat().map(p => p[0])
        return [Math.min(...xs), Math.max(...xs)]
    }
    const [left, right] = await Draw("HIH")
    const Expect = factor => [left, right].map(x => X + (x - X) * factor)
    for (const [text, style, factor] of [["HIH", "340 F1", 0.5], ["\\W0.8;HIH", "", 0.8],
                                         ["\\W0.8;HIH", "340 F1", 0.8],
                                         ["{\\A1;\\W0.8x;HIH}", "340 F1", 0.4]]) {
        const actual = await Draw(text, style)
        for (const [i, x] of Expect(factor).entries()) {
            assert.ok(Math.abs(actual[i] - x) < 0.003, `${text}: ${actual}, expected ${x}`)
        }
    }
})

test("the number in the block of a dimension has the factor on both sides of its point", async () => {
    const Block = content => `0 BLOCK 8 0 2 *D1 70 1 10 0 20 0 3 *D1
        ${MText("71 5").replace("FONT_GROUPS", `1 ${content}`)} 0 ENDBLK 8 0`
    const Draw = content => Boxes(`${DIMENSION} 2 *D1`, {blocks: Block(content)})
    AssertBoxes(await Draw("\\W0.7694;54.00"), Scaled(await Draw("54.00"), 0.7694), "54.00")
})

test("a tolerance frame is as wide as its values are", async () => {
    const Draw = async style => {
        const {primitives} = await Build("0 TOLERANCE 8 0 3 STYLE 10 0 20 0 1 HH%%vH", {
            style: `140 ${HEIGHT} ${style}`, textStyles: STYLES(0.5)
        })
        return {letters: Triangles(primitives).flat().map(p => p[0]),
                cells: Lines(primitives).map(line => Math.max(...line.map(p => p[0])))}
    }
    const plain = await Draw("")
    const narrow = await Draw("340 F1")
    const Near = (a, b, message) => assert.ok(Math.abs(a - b) < 0.003, `${message}: ${a}, ${b}`)
    Near(plain.cells[0] - narrow.cells[0], 10, "first cell")
    Near(plain.cells[1] - narrow.cells[1], 15, "both cells")
    const left = Math.min(...plain.letters)
    Near(Math.min(...narrow.letters), left, "left edge")
    Near(narrow.cells[1] - Math.max(...narrow.letters),
         plain.cells[1] - Math.max(...plain.letters) - 1, "behind the last letter")
})

test("the text of a multileader has the factor of its style", async () => {
    const Draw = style => Boxes(
        `0 MULTILEADER 5 AA 8 0 300 CONTEXT_DATA{ 40 1 41 ${HEIGHT} 140 1 145 1 290 1 304 HH ` +
        `11 0 21 0 31 1 ${style} 12 ${X} 22 ${Y} 32 0 13 1 23 0 33 0 45 1 171 2 296 0 301 }`,
        {textStyles: STYLES(0.5)})
    AssertBoxes(await Draw("340 F1"), Scaled(await Draw(""), 0.5), "centered")
})

test("a text is fitted between its two points whichever way it runs", async () => {
    const Ends = async (align, angle) => {
        const [dx, dy] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)]
        const {primitives} = await Build(`0 TEXT 8 0 10 ${X} 20 ${Y} 11 ${X + 40 * dx} ` +
            `21 ${Y + 40 * dy} 40 ${HEIGHT} 72 ${align} 41 0.5 1 HIH`)
        const points = Triangles(primitives).flat().map(([x, y]) => [x - X, y - Y])
        const along = points.map(([x, y]) => x * dx + y * dy)
        const across = points.map(([x, y]) => y * dx - x * dy)
        return [along, across].flatMap(v => [Math.min(...v), Math.max(...v)])
    }
    for (const align of [3, 5]) {
        const level = await Ends(align, 0)
        assert.ok(Math.abs(level[1] - level[0] - 40) < 0.003, `alignment ${align}: ${level}`)
        for (const angle of [30, 90, 180, 200, 270]) {
            const ends = await Ends(align, angle)
            assert.ok(ends.every((end, i) => Math.abs(end - level[i]) < 0.003),
                      `alignment ${align} at ${angle}: ${ends}, expected ${level}`)
        }
    }
})
