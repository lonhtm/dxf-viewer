/** Curves which ask for more points than a page can draw: what they show stays, with fewer points
 * between the ones which are given.
 */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines} from "./annotation-drawing.mjs"

const Zigzag = (size, codes, bottom = 0) => Array.from(
    {length: size}, (_, i) => `${codes[0]} ${i} ${codes[1]} ${bottom + i % 2}`).join(" ")
const SplinedLeader = size => `0 LEADER 8 0 3 STYLE 71 0 72 1 73 3 ${Zigzag(size, [10, 20])}`
const FitSpline = (size, flags, bottom = 0) =>
    `0 SPLINE 8 0 70 ${flags} 71 3 72 0 73 0 74 ${size} ${Zigzag(size, [11, 21], bottom)}`

const CountPoints = primitives =>
    primitives.reduce((count, {vertices}) => count + vertices.length, 0)

test("the smooth curves of a drawing share a number of points", async () => {
    const curves = [
        Array(10).fill(SplinedLeader(2000)).join(" "),
        Array(20).fill(FitSpline(2000, 8)).join(" "),
        Array(20).fill(FitSpline(2000, 9)).join(" ")
    ]
    for (const curve of curves) {
        const {scene, primitives} = await Build(curve)
        assert.strictEqual(scene.numEntitiesSkipped, 0)
        assert.ok(CountPoints(primitives) < 560000, `${CountPoints(primitives)} points`)
    }
})

test("a curve for which no point is left still goes through its own", async () => {
    const before = SplinedLeader(20000)
    const [number, numbers] = [CountPoints((await Build(before)).primitives), new Set()]
    for (const {vertices} of (await Build(`${before} ${FitSpline(500, 8, 50)}`)).primitives) {
        vertices.forEach(p => numbers.add(p.map(Math.round).join(" ")))
    }
    assert.ok(number > 100000, "a leader is smooth while there is room")
    for (let i = 0; i < 500; i++) {
        assert.ok(numbers.has(`${i} ${50 + i % 2}`), `point ${i}`)
    }
})

test("a spline without any points is left out", async () => {
    const {scene} = await Build("0 SPLINE 8 0 70 8 71 3 72 0 73 0 74 0")
    assert.strictEqual(scene.bounds, null)
    assert.strictEqual(scene.numEntitiesSkipped, 0)
})

const Arc = (from, to) => `0 ARC 8 0 10 0 20 0 40 10 50 ${from} 51 ${to}`

test("an arc of many turns is the arc its angles show", async () => {
    for (const [from, to, sameTo] of [
        [0, 450, 90], [350, 1450, 370], [0, 570000 + 90, 210], [-720, 30, 30 - 720]
    ]) {
        const many = Lines((await Build(Arc(from, to))).primitives)
        const once = Lines((await Build(Arc(from, sameTo))).primitives)
        assert.deepStrictEqual(many, once, `${from} to ${to}`)
    }
})

test("whole turns are a circle", async () => {
    const circle = Lines((await Build(Arc(0, 360))).primitives)
    assert.deepStrictEqual(Lines((await Build(Arc(0, 720))).primitives), circle)
    assert.deepStrictEqual(Lines((await Build(Arc(0, 0))).primitives), circle)
})
