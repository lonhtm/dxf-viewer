/** Where the text of a dimension without its block stands. */
import {test} from "node:test"
import assert from "node:assert"

import {BuildScene} from "../scene-dump.mjs"
import {SceneReader} from "../../src/SceneReader.js"
import {Build, Triangles} from "./annotation-drawing.mjs"

const STYLE = "77 1 147 0.875 140 3.5 41 3.5 42 0 44 1.75"
/* From (0, 0) to (30, 0), the line at y = 10 and the middle of the text on it. */
const HORIZONTAL = "10 30 20 10 13 0 23 0 14 30 24 0"

const Dimension = ({points = HORIZONTAL, middle = [15, 10], type = 160, more = ""} = {}) =>
    `0 DIMENSION 5 C1 8 0 100 AcDbDimension 3 STYLE 70 ${type} ${points} ` +
    `11 ${middle[0]} 21 ${middle[1]} 1 <> ${more}`

const Middle = points => [0, 1].map(axis => {
    const values = points.map(p => p[axis])
    return (Math.min(...values) + Math.max(...values)) / 2
})

/** A digit of the test font is a box, and its two triangles come after the ones of the arrows.
 * @param {number[][][]} triangles
 * @param {number} dimensions Each has two arrows.
 * @returns {number[][]} Where each text of two digits is centered.
 */
function TextCenters(triangles, dimensions = 1) {
    assert.strictEqual(triangles.length, 6 * dimensions, "two arrows and two digits each")
    return Array.from({length: dimensions}, (_, i) => {
        const first = Middle(triangles.slice(i * 6 + 2, i * 6 + 4).flat())
        const second = Middle(triangles.slice(i * 6 + 4, i * 6 + 6).flat())
        return [0, 1].map(axis => (first[axis] + second[axis]) / 2)
    })
}

async function TextCenter(entity, options) {
    const {primitives, scene} = await Build(entity, {style: STYLE, ...options})
    assert.strictEqual(scene.numEntitiesSkipped, 0)
    return TextCenters(Triangles(primitives))[0]
}

function AssertNear(actual, expected, message) {
    assert.ok(Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < 0.002,
              `${message ?? "text"} at (${actual}), expected (${expected})`)
}

for (const gap of [1.75, 0.875, 0.35, 1.25]) {
    test(`a text on its line stands above it with DIMGAP ${gap}`, async () => {
        const style = STYLE.replace("147 0.875", `147 ${gap}`)
        AssertNear(await TextCenter(Dimension(), {style}), [15, 10 + 1.75 + gap])
    })
}

test("a vertical text on its line stands left of it, whichever way the line was measured",
     async () => {
         const middle = [10, 15]
         for (const points of ["10 10 20 30 13 0 23 0 14 0 24 30",
                               "10 10 20 0 13 0 23 30 14 0 24 0"]) {
             AssertNear(await TextCenter(Dimension({points, middle, more: "50 90"})),
                        [10 - 2.625, 15], points)
         }
     })

test("the text of an aligned dimension moves square to its line", async () => {
    /* Along (4, 3) / 5, at a distance of 5 to the left: 30 long from (-3, 4) to (21, 22). */
    const points = "10 21 20 22 13 0 23 0 14 24 24 18"
    AssertNear(await TextCenter(Dimension({points, middle: [9, 13], type: 161})),
               [9 - 0.6 * 2.625, 13 + 0.8 * 2.625])
})

test("a text beside the measured length, still on its line, stands above the line", async () => {
    AssertNear(await TextCenter(Dimension({middle: [45, 10]})), [45, 12.625])
})

test("a text which its line crosses stands above the line, wherever on it the file puts it",
     async () => {
         for (const y of [8.3, 9.75, 10.1, 11.7]) {
             AssertNear(await TextCenter(Dimension({middle: [15, y]})), [15, 12.625], `from ${y}`)
         }
     })

test("the text of an aligned dimension which leans a little stands square above its line",
     async () => {
         /* A real drawing: the line falls by a quarter of a degree, so the middle of the text is
          * 0.25 off it, which is 7 % of its height. ezdxf puts it at the same place.
          */
         const points = "10 0 20 106.4039278328 13 0 23 48 14 110 24 47.499114543"
         const middle = [54.999999702, 106.4039278328]
         const {primitives} = await Build(Dimension({points, middle, type: 161}), {style: STYLE})
         const triangles = Triangles(primitives)
         assert.strictEqual(triangles.length, 8, "two arrows and three digits")
         const [x, y] = Middle(triangles.slice(4, 6).flat())
         assert.ok(Math.abs(x - 55.011) < 0.002, `${x}`)
         const slope = (47.499114543 - 48) / 110
         const above = (y - 106.4039278328 - slope * x) / Math.hypot(1, slope)
         assert.ok(Math.abs(above - 2.625) < 0.002, `${above} above the line`)
     })

test("a text half its height or more from its line stays", async () => {
    for (const middle of [[15, 12.625], [15, 7], [15, 11.76], [15, 8.24], [15, 80]]) {
        AssertNear(await TextCenter(Dimension({middle})), middle)
    }
})

test("a style which does not ask for the text above the line leaves it there", async () => {
    for (const tad of ["77 0", "77 2", "77 4", ""]) {
        AssertNear(await TextCenter(Dimension(), {style: STYLE.replace("77 1", tad)}), [15, 10],
                   `DIMTAD "${tad}"`)
    }
    /* The header has the values for the next dimension to be made. */
    AssertNear(await TextCenter(Dimension(), {
        style: STYLE.replace("77 1", ""), header: "9 $DIMTAD 70 1"
    }), [15, 10], "DIMTAD of the header")
})

test("the overrides of a dimension count before its style", async () => {
    const Override = groups => `1001 ACAD 1000 DSTYLE 1002 { ${groups} 1002 }`
    AssertNear(await TextCenter(Dimension({more: Override("1070 77 1070 0")})), [15, 10])
    AssertNear(await TextCenter(Dimension({more: Override("1070 77 1070 1 1070 147 1040 2")}),
                                {style: STYLE.replace("77 1", "77 0")}), [15, 13.75])
    AssertNear(await TextCenter(Dimension({more: Override("1070 271 1070 1")})), [15, 12.625])
})

test("DIMSCALE scales both the text and its gap", async () => {
    AssertNear(await TextCenter(Dimension(), {style: `${STYLE} 40 2`}), [15, 15.25])
})

test("DIMSCALE scales the band in which the line crosses a text, not where in it the text was",
     async () => {
         /* The text is 7 high, so the line at 10 crosses it from 6.5 to 13.5. */
         const options = {style: `${STYLE} 40 2`}
         for (const y of [7.5, 9, 11.5, 13.4]) {
             AssertNear(await TextCenter(Dimension({middle: [15, y]}), options), [15, 15.25],
                        `from ${y}`)
         }
         for (const y of [6.4, 13.6]) {
             AssertNear(await TextCenter(Dimension({middle: [15, y]}), options), [15, y],
                        `from ${y}`)
         }
     })

test("a dimension with its block is drawn as the block shows it", async () => {
    const blocks = "0 BLOCK 5 A1 330 B1 8 0 2 *D1 70 1 10 0 20 0 3 *D1 " +
        "0 MTEXT 8 0 10 15 20 10 40 3.5 71 5 1 30 0 ENDBLK"
    const {primitives} = await Build(Dimension({more: "2 *D1"}), {style: STYLE, blocks})
    const points = Triangles(primitives).flat()
    assert.strictEqual(points.length, 12, "two digits and no arrow")
    const ys = points.map(p => p[1])
    assert.ok(Math.min(...ys) < 10 && Math.max(...ys) > 10, "the text is on the line")
})

test("the numbers of a drawing of Solid Edge stand beside their lines", async () => {
    const scene = await BuildScene(
        new URL("../fixtures/dimension-text-above.dxf", import.meta.url).pathname)
    const [thirty, twentyFive] = TextCenters(
        Triangles([...new SceneReader(scene).ReadPrimitives()]), 2)
    AssertNear(thirty, [15, 59.2956])
    AssertNear(twentyFive, [40.2624, 12.5])
})
