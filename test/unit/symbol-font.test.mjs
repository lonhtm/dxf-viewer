/** Drawing symbols in texts: the lower-case letters of the font gdt.shx and its kin. */
import {test} from "node:test"
import assert from "node:assert"

import {EncodeSymbols, GetSymbolGlyph, IsSymbolFont} from "../../src/SymbolFont.js"
import {Build, Triangles} from "./annotation-drawing.mjs"

const Text = (content, style = "PLAIN") =>
    `0 TEXT 5 A1 8 0 10 0 20 0 40 1 1 ${content} 7 ${style}`
const MText = (content, style = "PLAIN") =>
    `0 MTEXT 5 A2 8 0 10 0 20 0 40 1 41 99 71 7 1 ${content} 7 ${style}`
const STYLES = "0 STYLE 2 PLAIN 70 0 40 0 3 txt 0 STYLE 2 SIGNS 70 0 40 0 3 gdt.shx"

const Drawn = async entity => Triangles((await Build(entity, {textStyles: STYLES})).primitives)

test("the font is known by the names of AutoCAD, Mechanical and Inventor", () => {
    for (const name of ["gdt", "GDT.SHX", "gdt_iv25", "amgdt.shx", "amgdtans.shx", "AIGDT",
                        "AIGDT___.TTF", "gdt_____.ttf"]) {
        assert.ok(IsSymbolFont(name), name)
    }
    for (const name of ["Arial", "txt", "SWGDT", "gdtext", "", undefined, null]) {
        assert.ok(!IsSymbolFont(name), `${name}`)
    }
})

test("only lower-case letters are symbols, and a grave accent is a plus-minus sign", () => {
    const coded = [...EncodeSymbols("n10 A", "gdt")]
    assert.strictEqual(coded.length, 5)
    assert.ok(GetSymbolGlyph(coded[0]))
    assert.strictEqual(coded.slice(1).join(""), "10 A")
    assert.strictEqual(EncodeSymbols("`.02", "AIGDT"), "\xb1.02")
    assert.strictEqual(EncodeSymbols("\u2205\xb1\xb0\xd8", "gdt"), "\u2205\xb1\xb0\xd8")
    assert.strictEqual(EncodeSymbols("n10", "Arial"), "n10")
    assert.strictEqual(EncodeSymbols("n10", undefined), "n10")
})

test("the notes at a hole have their symbols", () => {
    const Shape = letter => {
        const {vertices, indices, bounds} = GetSymbolGlyph(EncodeSymbols(letter, "gdt"))
        const Covers = (x, y) => indices.some((_, i) => {
            if (i % 3) {
                return false
            }
            const [a, b, c] = [0, 1, 2].map(k => vertices[indices[i + k]])
            const Side = (p, q) => (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)
            const sides = [Side(a, b), Side(b, c), Side(c, a)]
            return sides.every(s => s <= 1e-9) || sides.every(s => s >= -1e-9)
        })
        const [w, h] = [bounds.xMax - bounds.xMin, bounds.yMax - bounds.yMin]
        /* Rows from the top, columns from the left, a little inside of the edges. */
        return [0.97, 0.5, 0.03].map(v => [0.03, 0.5, 0.97].map(
            u => Covers(bounds.xMin + u * w, bounds.yMin + v * h) ? "#" : ".").join(""))
    }
    assert.deepStrictEqual(Shape("v"), ["#.#", "#.#", "###"], "counterbore")
    assert.deepStrictEqual(Shape("w"), ["#.#", "...", ".#."], "countersink")
    assert.deepStrictEqual(Shape("x"), ["###", ".#.", ".#."], "depth")
    assert.deepStrictEqual(Shape("o"), ["###", "#.#", "###"], "square")
})

test("a font code switches to the symbols up to the next one or the end of its group", async () => {
    const plain = await Drawn(MText("nA"))
    const sign = await Drawn(MText("{\\Fgdt;n}A"))
    assert.notDeepStrictEqual(sign, plain)
    for (const content of ["{\\fAIGDT|b0|i0;n}A", "\\Fgdt;n\\Ftxt;A", "\\Fgdt;nA",
                           "\\Fgdt;{n}A", "{\\Ftxt;{\\Famgdt.shx;\\H2.5;n}}A"]) {
        assert.deepStrictEqual(await Drawn(MText(content)), sign, content)
    }
    assert.deepStrictEqual(await Drawn(MText("{\\Fgdt;}nA")), plain, "after its group")
})

test("a text style with the font shows symbols in every kind of text", async () => {
    const letter = await Drawn(Text("nA"))
    const sign = await Drawn(Text("nA", "SIGNS"))
    assert.notDeepStrictEqual(sign, letter)
    const attribute = "0 ATTRIB 5 A3 8 0 10 0 20 0 40 1 1 nA 2 TAG 70 0 7"
    assert.deepStrictEqual(await Drawn(`${attribute} SIGNS`), sign)
    assert.deepStrictEqual(await Drawn(`${attribute} PLAIN`), letter)
    assert.deepStrictEqual(await Drawn(MText("nA", "SIGNS")), await Drawn(MText("{\\Fgdt;n}A")))
    assert.deepStrictEqual(await Drawn(MText("\\Ftxt;nA", "SIGNS")), await Drawn(MText("nA")))
})

test("symbols may follow each other, and stand in a stack", async () => {
    const one = await Drawn(MText("\\Fgdt;x"))
    assert.strictEqual((await Drawn(MText("\\Fgdt;xx"))).length, 2 * one.length)
    assert.strictEqual((await Drawn(MText("\\Fgdt;\\Sx^x;"))).length, 2 * one.length)
})

test("a symbol which is not known shows as a missing character", async () => {
    for (const [text, font] of [["q", "gdt"], ["~", "gdt"], ["\xc2", "AIGDT"], ["n", "SWGDT"]]) {
        const coded = EncodeSymbols(text, font)
        assert.notStrictEqual(coded, text, `${text} in ${font}`)
        assert.strictEqual(GetSymbolGlyph(coded), null, `${text} in ${font}`)
    }
    for (const content of ["{\\Fgdt;q}A", "{\\fSWGDT|b0;n}A"]) {
        const {scene} = await Build(MText(content), {textStyles: STYLES})
        assert.strictEqual(scene.hasMissingChars, true, content)
    }
    const {scene} = await Build(MText("{\\Fgdt;nvwxo}A"), {textStyles: STYLES})
    assert.strictEqual(scene.hasMissingChars, false)
})
