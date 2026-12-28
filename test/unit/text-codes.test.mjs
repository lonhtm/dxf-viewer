/** Every format code of an MTEXT, through both doors: a text of its own, and the text of a
 * dimension without its block, which is one line.
 *
 * Whatever a code does, no two texts may run together which it sets apart, since "25" and "1.0" in
 * two lines are not "251.0", and nothing may vanish. What is not understood is shown as it stands.
 */
import {test} from "node:test"
import assert from "node:assert"

import {MTextFormatParser} from "../../src/MTextFormatParser.js"
import {Build, Triangles} from "./annotation-drawing.mjs"

const {EntityType} = MTextFormatParser

function Parse(text) {
    const parser = new MTextFormatParser()
    parser.Parse(text)
    return parser
}

/** @returns {string} The text with a "|" where a line, a column or a stack sets it apart. */
function Flatten(items) {
    return items.map(item => {
        switch (item.type) {
        case EntityType.TEXT:
            return item.content
        case EntityType.SCOPE:
            return Flatten(item.content)
        case EntityType.NON_BREAKING_SPACE:
            return " "
        case EntityType.PARAGRAPH:
        case EntityType.TAB:
            return "|"
        case EntityType.STACK:
            return `|${item.numerator}|${item.denominator}|`
        default:
            return ""
        }
    }).join("")
}

/* What stands between 25 and 69, how a text shows it, and how a dimension does. */
const TABLE = [
    /* Set apart */
    ["\\P", "25|69", "25 69"],
    ["\\X", "25|69", "25 69"],
    ["\\N", "25|69", "25 69"],
    ["\\~", "25 69", "25 69"],
    ["^I", "25|69", "25 69"],
    ["\t", "25|69", "25 69"],
    ["^J", "25|69", "25 69"],
    ["^M^J", "25|69", "25 69"],
    ["\\S+1^-2;", "25|+1|-2|69", "25 +1 -2 69"],
    ["\\S1/2;", "25|1|2|69", "25 1/2 69"],
    ["\\S1#2;", "25|1|2|69", "25 1/2 69"],
    [" \\P ", "25 | 69", "25 69"],
    /* Change the looks of what follows, which stays beside it */
    ...["\\L", "\\l", "\\O", "\\o", "\\K", "\\k", "\\A1;", "\\C1;", "\\C256;", "\\c255;",
        "\\H2.5;", "\\H.7x;", "\\H0.7X;", "\\W0.8;", "\\W-1.5e-1;", "\\Q15;", "\\Q-15;", "\\T1.2;",
        "\\fArial|b0|i0|c0|p34;", "\\Ftxt.shx;", "\\pi0,l0,qc,t4;", "\\pxqc;"
    ].map(code => [code, "2569", "2569"]),
    /* A character */
    ["\\\\", "25\\69", "25\\69"],
    ["\\{", "25{69", "25{69"],
    ["\\}", "25}69", "25}69"],
    ["^ ", "25^69", "25^69"],
    /* Not terminated, or not terminated by the ";" of another code or of the text itself */
    ...["\\A1 ", "\\C1 ", "\\c255 ", "\\H2.5x ", "\\W1 ", "\\Q1 ", "\\T1 ", "\\fArial ",
        "\\Ftxt ", "\\pqc ", "\\A1 x; ", "\\H2.5 a; ", "\\C1 of 2; "
    ].map(code => [code, `25${code}69`, `25${code}69`]),
    ["\\S1 ", "25\\S1 69", "25\\S1 69"],
    ["\\S1^2 ", "25|1|2 69|", "25 1 2 69"],
    ["\\A1 \\C1;", "25\\A1 69", "25\\A1 69"],
    ["\\fArial \\C1;", "25\\fArial 69", "25\\fArial 69"],
    ["\\pqc \\A1;", "25\\pqc 69", "25\\pqc 69"],
    ["\\fArial \\P", "25\\fArial |69", "25\\fArial 69"],
    ["{\\H2.5 }", "25\\H2.5 69", "25\\H2.5 69"]
]

for (const [code, asText, asLine] of TABLE) {
    test(`25${JSON.stringify(code)}69 loses nothing and joins nothing`, () => {
        const parser = Parse(`25${code}69`)
        assert.strictEqual(Flatten(parser.GetContent()), asText, "text")
        assert.strictEqual(parser.GetLine(), asLine, "dimension")
    })
}

test("a code with a letter which means nothing is shown as it stands", () => {
    const letters = Array.from("abcdefghijklmnopqrstuvwxyz").flatMap(c => [c, c.toUpperCase()])
    const known = new Set(TABLE.map(([code]) => code).filter(code => /^\\[a-z]/i.test(code))
        .map(code => code[1]))
    assert.deepStrictEqual([...known].sort().join(""), "ACFHKLNOPQSTWXcfklop")
    for (const letter of letters.filter(letter => !known.has(letter))) {
        for (const code of [`\\${letter}`, `\\${letter}1;`]) {
            assert.strictEqual(Flatten(Parse(`25${code}69`).GetContent()), `25${code}69`)
            assert.strictEqual(Parse(`25${code}69`).GetLine(), `25${code}69`)
        }
    }
})

test("nothing at the end of a text vanishes, and nothing is added", () => {
    for (const [text, expected] of [
        ["25\\", "25\\"], ["25\\S", "25\\S"], ["25^", "25^"], ["^", "^"], ["25\\A", "25\\A"], ["25\\A1", "25\\A1"], ["25\\C1", "25\\C1"],
        ["25\\fArial", "25\\fArial"], ["25\\pqc", "25\\pqc"], ["25\\P", "25"], ["\\X25", "25"],
        ["25\\S1^2;", "25 1 2"], ["\\S1/2;", "1/2"], [" 25 ", " 25 "]
    ]) {
        assert.strictEqual(Parse(text).GetLine(), expected, text)
    }
})

test("\\c is a color of its own, with red in the lowest byte", () => {
    assert.deepStrictEqual(Parse("\\c255;A").GetContent()[0],
                           {type: EntityType.COLOR, color: 0xff0000})
    assert.deepStrictEqual(Parse("\\c16711680;A").GetContent()[0],
                           {type: EntityType.COLOR, color: 0x0000ff})
})

test("what a dimension has under its line does not join its number", async () => {
    const Dimension = text => `0 DIMENSION 8 0 70 0 10 0 20 9 13 0 23 0 14 9 24 0 1 ${text}`
    const Glyphs = async text => Triangles((await Build(Dimension(text))).primitives)
    assert.deepStrictEqual(await Glyphs("A\\XB"), await Glyphs("A\\~B"))
    assert.notDeepStrictEqual(await Glyphs("A\\XB"), await Glyphs("AB"))
})
