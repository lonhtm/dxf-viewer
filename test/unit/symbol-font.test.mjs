/** Drawing symbols in texts: the lower-case letters of the font gdt.shx and its kin. */
import {test} from "node:test"
import assert from "node:assert"

import {EncodeSymbols, GetSymbolGlyph, IsSymbolFont} from "../../src/SymbolFont.js"
import {TestFontFetcher} from "../scene-dump.mjs"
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

/** @returns {string[]} The symbol of a letter as rows of characters, each a tenth of the height of
 *  a text wide and 0.15 high, with `#` where it is drawn.
 */
function Picture(letter) {
    const {vertices, indices, advance} = GetSymbolGlyph(EncodeSymbols(letter, "gdt"))
    assert.ok(advance < 2.4, `${letter} is wider than its picture`)
    const triangles = []
    for (let i = 0; i < indices.length; i += 3) {
        triangles.push(indices.slice(i, i + 3).map(index => vertices[index]))
    }
    const Side = (p, q, x, y) => (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)
    const IsDrawn = (x, y) => triangles.some(([a, b, c]) => {
        const sides = [Side(a, b, x, y), Side(b, c, x, y), Side(c, a, x, y)]
        return sides.some(s => Math.abs(s) > 1e-9) &&
            (sides.every(s => s <= 0) || sides.every(s => s >= 0))
    })
    const near = [-0.3, 0, 0.3]
    return Array.from({length: 11}, (_, row) => Array.from({length: 21}, (_, column) =>
        near.some(dx => near.some(
            dy => IsDrawn(0.15 + (column + dx) * 0.1, 1.25 - (row + dy) * 0.15))) ? "#" : "."
    ).join(""))
}

/* Straight from the source, and compared by eye with the pictures in Autodesk's help. The names are
 * in SymbolFont.js.
 */
const PICTURES = `
a                      b                      c                      d
.....................  .....................  .....................  .....................
.....................  .......#.............  .....................  .....................
............##.......  .......#.............  ....##############...  .....#######.........
..........###........  .......#.............  ...###.........###...  ...#####.#####.......
.......####..........  .......#.............  ...##..........##....  .###.........###.....
.....####............  .......#.............  ..##..........##.....  ###...........###....
...####..............  .......#.............  .##..........##......  ##.............##....
.###.................  .......#.............  ##..........##.......  #...............#....
################.....  .......#.............  #############........  #################....
.....................  ###############......  .....................  .....................
.....................  .....................  .....................  .....................
e                      f                      g                      h
.....................  .....................  .....................  .....................
...######............  ......##...##........  ......##........##...  ...........###.......
.##########..........  .....###..###........  .....######....##....  .........###.........
###......###.........  .....##...##.........  .....###.####.##.....  .......####..........
##........##.........  ....##...##..........  ....##.....####......  .......###...........
#..........#.........  ...##...##...........  ...##.......##.......  .....###.............
##........##.........  ..##...##............  ..####.....##........  ....##...............
###......###.........  .##...##.............  .##..###.####........  ..###................
.##########..........  ###..###.............  ###...######.........  .##..................
...######............  ##...##..............  ##.......##..........  ##...................
.....................  .....................  .....................  .....................
i                      j                      k                      l
.....................  .......#.............  .....................  ....########.........
.....................  .......#.............  .....................  ..####....####.......
...###########.......  ....#######..........  .....#######.........  .##..#.......##......
.....................  ...###.#.###.........  ...#####.#####.......  ##...#........##.....
.....................  ..##...#...##........  .###.........###.....  ##...#........##.....
#################....  ###############......  ###...........###....  #....#.........#.....
.....................  ..##...#...##........  ##.............##....  ##...#........##.....
.....................  ...###.#.###.........  #...............#....  ##...#........##.....
...###########.......  ....#######..........  #...............#....  .##..#######.##......
.....................  .......#.............  .....................  ..####....####.......
.....................  .......#.............  .....................  ....########.........
m                      n                      o                      p
....########.........  .........##..........  .....................  ....########.........
..####....####.......  ........###..........  .....................  ..####....####.......
.##.##....##.##......  ..########...........  ###########..........  .##..######..##......
##..###..###..##.....  .##....####..........  #.........#..........  ##...##..###..##.....
##..########..##.....  ##....##..##.........  #.........#..........  ##...##...##..##.....
#...########...#.....  ##...##...##.........  #.........#..........  #....######....#.....
##..##.##.##..##.....  ##..##....##.........  #.........#..........  ##...##.......##.....
##..##....##..##.....  .####....##..........  #.........#..........  ##...##.......##.....
.##.##....##.##......  ..########...........  ###########..........  .##..##......##......
..####....####.......  .###.................  .....................  ..####....####.......
....########.........  .##..................  .....................  ....########.........
r                      s                      t                      u
.....#####...........  ....########.........  .....................  .....................
..#####.#####........  ..####....####.......  ...........###.....##  .....................
.###.#####.###.......  .##...####...##......  .........###.....###.  .....................
##.####.####.##......  ##...##..##...##.....  .......####....####..  .....................
##.##.....##.##......  ##...##.......##.....  .......###.....###...  .....................
#..#.......#..#......  #.....####.....#.....  .....###.....###.....  ################.....
##.##.....##.##......  ##.......##...##.....  ....##......##.......  .....................
##.####.####.##......  ##...##..##...##.....  ..###.....###........  .....................
.###.#####.###.......  .##...####...##......  .##......##..........  .....................
..#####.#####........  ..####....####.......  ##########...........  .....................
.....#####...........  ....########.........  .....................  .....................
v                      w                      x
.....................  .....................  .....................
.....................  .....................  .....................
.....................  #.............#......  ###########..........
#.............#......  ##...........##......  .....#...............
#.............#......  .###.......###.......  .....#...............
#.............#......  ...##.....##.........  .....#...............
#.............#......  ....###.###..........  ...#####.............
###############......  ......###............  ....###..............
.....................  .......#.............  .....#...............
.....................  .....................  .....................
.....................  .....................  .....................
`

test("every symbol is the one of its letter, the right way round", () => {
    const rows = PICTURES.trim().split("\n")
    const seen = []
    for (let i = 0; i < rows.length; i += 12) {
        const letters = rows[i].trim().split(/ +/)
        const pictures = letters.map(Picture)
        letters.forEach((letter, n) => {
            const expected = rows.slice(i + 1, i + 12).map(row => row.split("  ")[n])
            assert.strictEqual(pictures[n].join("\n"), expected.join("\n"), letter)
        })
        seen.push(...letters)
    }
    const known = Array.from("abcdefghijklmnopqrstuvwxyz")
        .filter(letter => GetSymbolGlyph(EncodeSymbols(letter, "gdt")))
    assert.deepStrictEqual(seen, known)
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

test("the letter O of Solid Edge's font of symbols is a diameter sign", async () => {
    for (const font of ["semeca1.ttf", "SEMECA1.TTF", "semeca1", " Semeca1 "]) {
        assert.strictEqual(EncodeSymbols("O", font), "\u2205", font)
        assert.strictEqual(EncodeSymbols("O 40", font), "\u2205 40", font)
        assert.ok(!IsSymbolFont(font), "its other letters are not the ones of gdt")
    }
    for (const font of ["semeca2.ttf", "semeca1b", "xsemeca1", "txt.shx", "", null]) {
        assert.strictEqual(EncodeSymbols("O", font), "O", `${font}`)
    }
})

test("a text of that font which holds another letter is left as it is", () => {
    for (const text of ["OA", "NO", "o", "Oo", "n10", "40", "\u2205"]) {
        assert.strictEqual(EncodeSymbols(text, "semeca1.ttf"), text)
    }
})

/** @returns {Promise<{}>} The test font, which has the letter O and the diameter sign besides. */
async function FontWithSign() {
    const font = await TestFontFetcher()()
    const Like = (char, like) => Object.create(font.charToGlyph(like), {
        unicode: {value: char.codePointAt(0)}, unicodes: {value: [char.codePointAt(0)]}
    })
    const glyphs = [...Object.values(font.glyphs.glyphs), Like("O", "A"), Like("\u2205", "I")]
    return Object.create(font, {glyphs: {value: {glyphs}}})
}

test("a style with that font shows the sign in a text, an attribute and an MTEXT", async () => {
    const textStyles = `${STYLES} 0 STYLE 2 EDGE 70 0 40 0 3 semeca1.ttf`
    const Shown = async entity => {
        const {scene, primitives} = await Build(entity, {textStyles, fonts: [FontWithSign]})
        assert.strictEqual(scene.hasMissingChars, false)
        return Triangles(primitives)
    }
    const Attribute = (content, style) =>
        `0 ATTRIB 5 A3 8 0 10 0 20 0 40 1 1 ${content} 2 TAG 70 0 7 ${style}`
    for (const Entity of [Text, Attribute, MText]) {
        const sign = await Shown(Entity("%%c", "PLAIN"))
        assert.deepStrictEqual(await Shown(Entity("O", "EDGE")), sign)
        assert.notDeepStrictEqual(await Shown(Entity("O", "PLAIN")), sign)
    }
})
