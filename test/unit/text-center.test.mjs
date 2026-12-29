/** Where a text stands which is centered on a point. A digit, a capital letter and the comma of the
 * test font are boxes: a capital is 800 units high, and the comma hangs 200 below the baseline.
 */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Triangles} from "./annotation-drawing.mjs"

const HEIGHT = 7.2
/** Rendered size of a unit of the font. */
const UNIT = HEIGHT / 720

const Text = (content, groups) =>
    `0 TEXT 5 A1 8 0 10 0 20 0 11 50 21 30 40 ${HEIGHT} 1 ${content} ${groups}`

/** @returns {{left: number, right: number, base: number, top: number}} Of the whole text, with the
 *  base line the first glyph stands on.
 */
async function Extent(entity, options) {
    const triangles = Triangles((await Build(entity, options)).primitives)
    const xs = triangles.flat().map(p => p[0])
    const first = triangles.slice(0, 2).flat().map(p => p[1])
    return {left: Math.min(...xs), right: Math.max(...xs),
            base: Math.min(...first), top: Math.max(...first)}
}

function AssertNear(actual, expected, message) {
    assert.ok(Math.abs(actual - expected) < 0.002, `${message}: ${actual}, expected ${expected}`)
}

/** Every way a TEXT asks for its middle: groups 72 and 73. */
const MIDDLES = ["72 4", "72 0 73 2", "72 1 73 2", "72 2 73 2"]

test("a number stands on the same base line whether it has a comma or not", async () => {
    for (const groups of MIDDLES) {
        for (const content of ["895", "89,5", "8.5", "H", "8-"]) {
            const {base, top} = await Extent(Text(content, groups))
            AssertNear(base, 30 - 400 * UNIT, `base of ${content} with ${groups}`)
            AssertNear(top, 30 + 400 * UNIT, `top of ${content} with ${groups}`)
        }
    }
})

test("the middle of a text is as far from its left edge as from its right one", async () => {
    for (const groups of ["72 1", "72 1 73 2", "72 4", "72 1 73 3"]) {
        for (const content of ["30", "89,5", "I", "-A"]) {
            const {left, right} = await Extent(Text(content, groups))
            AssertNear((left + right) / 2, 50, `${content} with ${groups}`)
        }
    }
})

test("the middle between the edges is not the middle of the way the pen went", async () => {
    /* The ideographic comma has 90 units free before it and 450 after it. */
    for (const groups of ["72 1", "72 1 73 2", "72 4"]) {
        const {left, right} = await Extent(Text("9、", groups))
        AssertNear(right - left, 770 * UNIT, `width with ${groups}`)
        AssertNear((left + right) / 2, 50, `middle with ${groups}`)
    }
})

test("a text which is not centered stays where it was", async () => {
    const start = await Extent(Text("89,5", "72 0"))
    AssertNear(start.left, 0, "left edge")
    AssertNear(start.base, 0, "base line")
    const right = await Extent(Text("89,5", "72 2"))
    AssertNear(right.right, 50, "right edge")
    AssertNear(right.base, 30, "base line")
    AssertNear((await Extent(Text("89,5", "72 0 73 1"))).base, 30 + 200 * UNIT, "lowest point")
    AssertNear((await Extent(Text("89,5", "72 0 73 3"))).top, 30, "top")
})

test("the number of a dimension without its block stands above its line, comma and all", async () => {
    const style = "77 1 147 0.875 140 3.5 41 3.5 42 0 44 1.75 271 1 278 44"
    const dimension = "0 DIMENSION 5 C1 8 0 100 AcDbDimension 3 STYLE 70 160 10 89.5 20 10 " +
        "13 0 23 0 14 89.5 24 0 11 44.75 21 10 1 <>"
    const {primitives} = await Build(dimension, {style})
    const glyphs = Triangles(primitives).slice(2)
    assert.strictEqual(glyphs.length, 8, "three digits and a comma")
    const ys = glyphs.slice(0, 2).flat().map(p => p[1])
    AssertNear((Math.min(...ys) + Math.max(...ys)) / 2, 12.625, "middle of a digit")
    AssertNear(Math.min(...glyphs.flat().map(p => p[1])), 12.625 - 600 * 3.5 / 720, "lowest point")
})
