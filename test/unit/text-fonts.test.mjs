/** The font of a text, for every kind of text and every place which may name it. It matters for the
 * fonts of drawing symbols: a letter in place of one is another statement.
 *
 * The test font has no lower-case letters, so an "n" which is drawn as a letter is a missing
 * character, and one which is drawn as a symbol is not.
 */
import {test} from "node:test"
import assert from "node:assert"

import DxfParser from "../../src/parser/DxfParser.js"
import {Build, Lines, Triangles} from "./annotation-drawing.mjs"

const STYLES = "0 STYLE 5 F1 2 Signs 70 0 40 0 FONT_GROUPS 0 STYLE 5 F2 2 PLAIN 70 0 40 0 3 txt"
const HANDLES = {Signs: "F1", PLAIN: "F2"}
const BLOCKS = style => `0 BLOCK 5 A3 330 B3 8 0 2 BALLOON 70 2 10 0 20 0 3 BALLOON
    0 ATTDEF 5 A5 8 0 10 0 20 0 40 1 1 A 2 TAG 3 P 7 ${style} 70 0 0 ENDBLK`
const Override = style =>
    `1001 ACAD 1000 DSTYLE 1002 { 1070 340 1005 ${HANDLES[style]} 1002 }`
const Leader = content =>
    `0 MULTILEADER 5 AA 8 0 300 CONTEXT_DATA{ 40 1 41 1 140 1 145 1 ${content} 301 }`
const LeaderText = (text, groups = "") => Leader(
    `290 1 304 ${text} 11 0 21 0 31 1 ${groups} 12 0 22 0 32 0 13 1 23 0 33 0 45 1 171 1 296 0`)

/* For each kind its record with a text, then the records of that text in a style. Only a text with
 * format codes may name the font itself. */
const KINDS = {
    TEXT: {
        styles: {name: (t, s) => `0 TEXT 8 0 10 0 20 0 40 1 1 ${t} 7 ${s}`}
    },
    ATTRIB: {
        styles: {name: (t, s) => `0 ATTRIB 8 0 10 0 20 0 40 1 1 ${t} 2 TAG 70 0 7 ${s}`}
    },
    MTEXT: {
        code: t => `0 MTEXT 8 0 10 0 20 0 40 1 41 99 71 7 1 ${t} 7 PLAIN`,
        styles: {name: (t, s) => `0 MTEXT 8 0 10 0 20 0 40 1 41 99 71 7 1 ${t} 7 ${s}`}
    },
    MULTILEADER: {
        code: t => LeaderText(t, "340 F2"),
        styles: {
            handle: (t, s) => LeaderText(t, `340 ${HANDLES[s]}`),
            "attribute of its block": t => Leader("290 0 296 1 341 B3 15 0 25 0 35 0 16 1 26 1 36 1") +
                ` 330 A5 177 1 44 0 302 ${t}`
        }
    },
    TOLERANCE: {
        code: t => `0 TOLERANCE 8 0 3 STYLE 10 0 20 0 1 ${t}`,
        styles: {
            "dimension style": t => `0 TOLERANCE 8 0 3 style 10 0 20 0 1 ${t}`,
            override: (t, s) => `0 TOLERANCE 8 0 3 NONE 10 0 20 0 1 ${t} ${Override(s)}`
        }
    },
    DIMENSION: {
        code: t => `0 DIMENSION 8 0 3 STYLE 70 0 10 0 20 9 13 0 23 0 14 9 24 0 1 ${t}`,
        styles: {
            "dimension style": t => "0 DIMENSION 8 0 3 style 70 0 10 0 20 9 13 0 23 0 14 9 24 0 " +
                `1 ${t}`,
            override: (t, s) => "0 DIMENSION 8 0 3 NONE 70 0 10 0 20 9 13 0 23 0 14 9 24 0 " +
                `1 ${t} ${Override(s)}`
        }
    }
}
const OTHER_NAMES = {
    ATTDEF: "drawn as its ATTRIB is, or in the block of a multileader",
    MLEADER: "MULTILEADER", ARC_DIMENSION: "by its block", LARGE_RADIAL_DIMENSION: "by its block"
}
const WITHOUT_TEXT = [
    "3DFACE", "ACAD_TABLE", "ARC", "CIRCLE", "ELLIPSE", "HATCH", "HELIX", "INSERT", "LEADER",
    "LINE", "LWPOLYLINE", "MESH", "MLINE", "POINT", "POLYLINE", "RAY", "SOLID", "SPLINE", "TRACE",
    "XLINE"
]

/** @param {string[]} fontGroups Lines of the style "Signs" which name its font. */
const Draw = (entity, style, fontGroups = ["3", "gdt.shx"]) => Build(entity, {
    textStyles: STYLES, fontGroups, blocks: BLOCKS(style), style: `41 1 147 0.5 140 1 340 ${HANDLES[style]}`
})

/** @returns {boolean} False when a character is missing or the entity was left out. */
function IsDrawn({scene, primitives}) {
    return !scene.hasMissingChars && scene.numEntitiesSkipped === 0 &&
        Triangles(primitives).length + Lines(primitives).length > 0
}

test("every kind the parser knows is in the table, or has no text", () => {
    assert.deepStrictEqual(
        [...Object.keys(KINDS), ...Object.keys(OTHER_NAMES), ...WITHOUT_TEXT].sort(),
        Object.keys(new DxfParser()._entityHandlers).sort())
})

for (const [kind, {code, styles}] of Object.entries(KINDS)) {
    if (code) {
        test(`${kind}: a format code names the font`, async () => {
            assert.ok(IsDrawn(await Draw(code("{\\Fgdt;n}A"), "PLAIN")), "symbol")
            assert.ok(!IsDrawn(await Draw(code("{\\Fgdt;q}A"), "PLAIN")), "unknown symbol")
            assert.ok(IsDrawn(await Draw(code("{\\Fgdt;}A"), "Signs")), "capital")
            const plain = await Draw(code("{\\Ftxt;n}A"), "Signs")
            assert.ok(plain.scene.hasMissingChars, "a letter of another font, whatever the style")
        })
    }
    for (const [source, Record] of Object.entries(styles)) {
        test(`${kind}: the style names the font, by ${source}`, async () => {
            assert.ok(IsDrawn(await Draw(Record("nA", "Signs"), "Signs")), "symbol")
            assert.ok(!IsDrawn(await Draw(Record("qA", "Signs"), "Signs")), "unknown symbol")
            const plain = await Draw(Record("nA", "PLAIN"), "PLAIN")
            assert.ok(plain.scene.hasMissingChars, "a letter in another style")
        })
        if (source === "name") {
            test(`${kind}: the case of the name of a style does not matter`, async () => {
                assert.ok(IsDrawn(await Draw(Record("nA", "sIGNS"), "PLAIN")))
            })
        }
    }
}

/* A style may leave its font file empty, or out, and name a TrueType font in its extended data. It
 * is the string after "1001 ACAD", and other programs have strings of their own there.
 */
const TYPEFACES = {
    "the file left out": ["1001", "ACAD", "1000", "GDT", "1071", "0"],
    "the file left empty": ["3", "", "1001", "ACAD", "1000", "AIGDT", "1071", "0"],
    "another string after it": ["3", "", "1001", "ACAD", "1000", "GDT", "1000", "Arial"],
    "another program before": ["3", "", "1001", "OTHER", "1000", "Arial", "1001", "ACAD",
                               "1000", "GDT"],
    "another program after": ["3", "", "1001", "ACAD", "1000", "GDT", "1001", "OTHER",
                              "1000", "Arial"]
}
const NO_TYPEFACES = {
    "another font": ["3", "", "1001", "ACAD", "1000", "Arial", "1071", "0"],
    "a file, which wins": ["3", "txt.shx", "1001", "ACAD", "1000", "GDT", "1071", "0"],
    "a string of another program": ["3", "", "1001", "OTHER", "1000", "GDT"]
}

for (const [kind, {styles}] of Object.entries(KINDS)) {
    for (const [source, Record] of Object.entries(styles)) {
        test(`${kind}: the style names a typeface, by ${source}`, async () => {
            const DrawIn = groups => Draw(Record("nA", "Signs"), "Signs", groups)
            for (const [what, groups] of Object.entries(TYPEFACES)) {
                assert.ok(IsDrawn(await DrawIn(groups)), what)
            }
            for (const [what, groups] of Object.entries(NO_TYPEFACES)) {
                assert.ok((await DrawIn(groups)).scene.hasMissingChars, what)
            }
        })
    }
}

test("a text without a style has the one named STANDARD", async () => {
    const {scene} = await Build("0 TEXT 8 0 10 0 20 0 40 1 1 n",
                                {textStyles: "0 STYLE 5 F1 2 Standard 70 0 40 0 3 gdt.shx"})
    assert.strictEqual(scene.hasMissingChars, false)
})

test("a dimension without its block shows its text without the format codes", async () => {
    const Dimension = KINDS.DIMENSION.code
    const Glyphs = async text => Triangles((await Draw(Dimension(text), "PLAIN")).primitives)
    assert.deepStrictEqual(await Glyphs("{\\Fgdt;}\\A1;AB"), await Glyphs("AB"))
    assert.deepStrictEqual(await Glyphs("A\\SB^I;"), await Glyphs("A\\~B\\~I"))
})
