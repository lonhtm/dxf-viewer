/** Where the lines of an MTEXT stand for each of its attachment points (group 71). Its box is as
 * high as its lines are: every line but the last takes the line spacing, the last one its own
 * height. ezdxf places the same texts at the same height.
 *
 * At height 6 the spacing is 10 with the factor 1, so a box of one, two and three lines is 6, 16
 * and 26 high. The glyphs of the test font are boxes, whose lower edge is the base line.
 */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Triangles} from "./annotation-drawing.mjs"

const HEIGHT = 6
const X = 50
const Y = 100

const MText = (content, groups) => Entity(`1 ${content}`, groups)

/** The content comes from the option `fontGroups`, which may hold spaces. */
const SpacedMText = groups => Entity("FONT_GROUPS", groups)

const Entity = (content, groups) =>
    `0 MTEXT 5 A1 8 0 100 AcDbMText 10 ${X} 20 ${Y} 40 ${HEIGHT} ${content} ${groups}`

/** @returns {object[][]} Two triangles of each glyph, in the order of the text. */
async function Glyphs(entity, options) {
    const triangles = Triangles((await Build(entity, options)).primitives)
    const glyphs = []
    for (let i = 0; i < triangles.length; i += 2) {
        glyphs.push(triangles.slice(i, i + 2).flat())
    }
    return glyphs
}

/** @returns {number[]} Base line of each glyph of an MTEXT which is not turned. */
async function BaseLines(entity, options) {
    return (await Glyphs(entity, options)).map(points => Math.min(...points.map(p => p[1])))
}

/** @returns {Promise<number[]>} The same for a content which may hold spaces. */
const BaseLinesOf = (content, groups) =>
    BaseLines(SpacedMText(groups), {fontGroups: ["1", content]})

function AssertNear(actual, expected, message) {
    assert.strictEqual(actual.length, expected.length, `${message}: number of values`)
    for (const [i, value] of actual.entries()) {
        assert.ok(Math.abs(value - expected[i]) < 0.002,
                  `${message}: ${actual}, expected ${expected}`)
    }
}

/** Base line of every line by line spacing factor and vertical attachment, for one, two and three
 * lines.
 */
const BASE_LINES = {
    1: {
        top: [[94], [94, 84], [94, 84, 74]],
        middle: [[97], [102, 92], [107, 97, 87]],
        bottom: [[100], [110, 100], [120, 110, 100]]
    },
    1.5: {
        top: [[94], [94, 79], [94, 79, 64]],
        middle: [[97], [104.5, 89.5], [112, 97, 82]],
        bottom: [[100], [115, 100], [130, 115, 100]]
    }
}

for (const [spacing, places] of Object.entries(BASE_LINES)) {
    for (const [row, [vertical, byCount]] of Object.entries(places).entries()) {
        for (const [column, horizontal] of ["left", "center", "right"].entries()) {
            test(`lines attached at ${vertical} ${horizontal}, line spacing ${spacing}`, async () => {
                for (const expected of byCount) {
                    const content = expected.map(() => "H").join("\\P")
                    const glyphs = await Glyphs(
                        MText(content, `71 ${row * 3 + column + 1} 44 ${spacing}`))
                    AssertNear(glyphs.map(points => Math.min(...points.map(p => p[1]))), expected,
                               `${expected.length} lines`)
                    const xs = glyphs.flat().map(p => p[0])
                    const side = [Math.min(...xs) >= X,
                                  Math.min(...xs) < X && Math.max(...xs) > X,
                                  Math.max(...xs) <= X]
                    assert.ok(side[column], `${horizontal} of the point`)
                }
            })
        }
    }
}

test("a line which is wrapped counts like one of its own", async () => {
    /* A word at a time fits into the width. Spaces are fed as a font group, being separators. */
    const wrapped = await BaseLines(
        "0 MTEXT 5 A1 8 0 100 AcDbMText 10 50 20 100 40 6 71 5 41 5 FONT_GROUPS",
        {fontGroups: ["1", "H H H"]})
    AssertNear(wrapped, [107, 97, 87], "words")
})

test("an empty line between two others counts", async () => {
    AssertNear(await BaseLines(MText("H\\P\\PH", "71 5")), [107, 87], "middle")
    AssertNear(await BaseLines(MText("H\\P\\PH", "71 8")), [120, 100], "bottom")
})

/* Line breaks at the end, with or without spaces around them. */
const ENDINGS = ["\\P", "\\P\\P", "\\P ", " \\P", "\\P \\P", "\\P\\P  ", "\\P\\~", "\\P^I"]

for (const [row, vertical] of ["top", "middle", "bottom"].entries()) {
    test(`a line break at the end adds no line, attached at ${vertical}`, async () => {
        for (const ending of ENDINGS) {
            for (const text of ["H", "H\\PH", "H\\P\\PH", "\\PH"]) {
                for (const column of [1, 2, 3]) {
                    for (const spacing of [1, 1.084, 1.5]) {
                        const groups = `71 ${row * 3 + column} 44 ${spacing}`
                        AssertNear(await BaseLinesOf(text + ending, groups),
                                   await BaseLinesOf(text, groups),
                                   `"${text}${ending}", ${groups}`)
                    }
                }
            }
        }
    })
}

test("a line break at the end of a scope adds no line", async () => {
    AssertNear(await BaseLinesOf("{\\fArial|b0|i0;H\\P}", "71 5"), [97], "middle")
    AssertNear(await BaseLinesOf("{\\fArial|b0|i0;H\\P}", "71 8"), [100], "bottom")
})

test("a stack stands on the point when only line breaks follow it", async () => {
    for (const ending of ENDINGS) {
        AssertNear(await BaseLinesOf(`H\\PH{\\H0.7x;\\S1^2;}${ending}`, "71 8"),
                   [112.04, 102.04, 105.88, 100], `"${ending}"`)
    }
})

test("a text of line breaks and spaces alone draws nothing", async () => {
    for (const content of ["\\P", "\\P\\P", " ", "\\P ", " \\P ", "\\~", ""]) {
        for (const attachment of [1, 5, 8]) {
            /* The second text says that the drawing is built to its end. */
            const entities = `${SpacedMText(`71 ${attachment}`)} ${MText("H", "71 8")}`
            AssertNear(await BaseLines(entities, {fontGroups: ["1", content]}), [100],
                       `"${content}", ${attachment}`)
        }
    }
})

test("a dimension's number stands on its point when a line break ends it", async () => {
    const blocks = "0 BLOCK 5 B0 8 0 2 *D1 70 1 10 0 20 0 3 *D1 " +
        `${MText("12\\P", "71 5 44 1.084")} 0 ENDBLK 5 B1 8 0`
    AssertNear(await BaseLines("0 DIMENSION 5 D1 8 0 100 AcDbDimension 2 *D1 70 160 " +
                               "10 40 20 90 13 0 23 0 14 40 24 0 1 <>", {blocks}),
               [97, 97], "in its block")
})

test("a stack in the last line stands on the point, not below it", async () => {
    /* Each piece is 4.2 high. The pair reaches 2.04 below the base line. */
    const TOLERANCE = "H{\\H0.7x;\\S1^2;}"
    AssertNear(await BaseLines(MText(TOLERANCE, "71 8")), [102.04, 105.88, 100], "one line")
    AssertNear(await BaseLines(MText(`H\\P${TOLERANCE}`, "71 8")), [112.04, 102.04, 105.88, 100],
               "in the last of two")
    AssertNear(await BaseLines(MText(`${TOLERANCE}\\PH`, "71 8")), [110, 113.84, 107.96, 100],
               "in the first of two")
    for (const attachment of [7, 9]) {
        AssertNear(await BaseLines(MText(TOLERANCE, `71 ${attachment}`)), [102.04, 105.88, 100],
                   `one line, attached at ${attachment}`)
    }
    AssertNear(await BaseLines(MText(TOLERANCE, "71 5")), [97, 100.84, 94.96], "middle")
    AssertNear(await BaseLines(MText(TOLERANCE, "71 2")), [94, 97.84, 91.96], "top")
})

test("a stack in a wrapped line lifts the text only when that line is the last", async () => {
    /* The stack and the word after it don't fit into one line. */
    AssertNear(await BaseLinesOf("{\\H0.7x;\\S1^2;} H", "71 8 41 5"), [113.84, 107.96, 100],
               "in the first of two")
    AssertNear(await BaseLinesOf("H {\\H0.7x;\\S1^2;}", "71 8 41 5"), [112.04, 105.88, 100],
               "in the last of two")
})

test("a superscript in the last line does not lift the text", async () => {
    for (const lower of ["", " "]) {
        AssertNear(await BaseLinesOf(`H{\\H0.7x;\\S2^${lower};}`, "71 8"), [100, 103.84],
                   `"${lower}"`)
    }
    AssertNear(await BaseLinesOf("H{\\H0.7x;\\S^2;}", "71 8"), [102.04, 100], "a subscript")
})

test("the style of the line spacing makes no difference to lines of one height", async () => {
    AssertNear(await BaseLines(MText("H\\PH", "71 5 73 2 44 1.5")), [104.5, 89.5], "exact")
    AssertNear(await BaseLines(MText("H\\PH", "71 5 73 1 44 1.5")), [104.5, 89.5], "at least")
})

test("a turned text is attached at the same place of its box", async () => {
    /* Turned by a quarter, up is to the left: the base line is where a glyph is farthest right. */
    for (const turn of ["50 90", "11 0 21 1 31 0"]) {
        const Right = async attachment => (await Glyphs(MText("H\\PH", `71 ${attachment} ${turn}`)))
            .map(points => Math.max(...points.map(p => p[0])))
        AssertNear(await Right(5), [48, 58], `middle, ${turn}`)
        AssertNear(await Right(8), [40, 50], `bottom, ${turn}`)
    }
})

test("a block scales and mirrors the box with the text", async () => {
    const blocks = "0 BLOCK 5 B0 8 0 2 PLATE 70 0 10 0 20 0 3 PLATE " +
        `${MText("H", "71 5")} 0 ENDBLK 5 B1 8 0`
    const options = {blocks}
    /* The middle of the text is at the height 100 of the block, its base line 3 lower. */
    AssertNear(await BaseLines("0 INSERT 5 C1 8 0 2 PLATE 10 0 20 0 41 2 42 2", options),
               [194], "scaled")
    const mirrored = await Glyphs("0 INSERT 5 C1 8 0 2 PLATE 10 0 20 0 42 -1", options)
    AssertNear([Math.max(...mirrored[0].map(p => p[1]))], [-97], "mirrored")
})

test("the text of a multileader hangs from its point as before", async () => {
    const leader = "0 MULTILEADER 5 M1 8 0 100 AcDbMLeader 300 CONTEXT_DATA{ 40 1 41 6 " +
        "304 H\\PH 12 50 22 100 32 0 13 1 23 0 33 0 45 1 171 1 301 } 170 0"
    AssertNear(await BaseLines(leader), [94, 84], "base lines")
})
