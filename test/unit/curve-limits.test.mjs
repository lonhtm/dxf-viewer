/** Curves which ask for more points than a page can draw: what they show stays, with fewer points
 * between the ones which are given.
 */
import {test} from "node:test"
import assert from "node:assert"

import DxfParser from "../../src/parser/DxfParser.js"
import {DxfScene} from "../../src/DxfScene.js"
import {Build, Lines} from "./annotation-drawing.mjs"

const Zigzag = (size, codes, bottom = 0) => Array.from(
    {length: size}, (_, i) => `${codes[0]} ${i} ${codes[1]} ${bottom + i % 2}`).join(" ")
const SplinedLeader = size => `0 LEADER 8 0 3 STYLE 71 0 72 1 73 3 ${Zigzag(size, [10, 20])}`
const FitSpline = (size, flags, bottom = 0) =>
    `0 SPLINE 8 0 70 ${flags} 71 3 72 0 73 0 74 ${size} ${Zigzag(size, [11, 21], bottom)}`

const Block = (name, content) => `0 BLOCK 8 0 2 ${name} 70 0 10 0 20 0 3 ${name} ${content} 0 ENDBLK `
const Insert = name => `0 INSERT 8 0 2 ${name} 10 0 20 0 `

/** Without the points as objects, which are too many here.
 * @returns {{numPoints: number, skipped: number, warnings: string[]}}
 */
async function Measure(entities, blocks = "") {
    const {log, warn} = console
    const warnings = []
    console.log = () => {}
    console.warn = (...args) => warnings.push(args.join(" "))
    try {
        const builder = new DxfScene()
        await builder.Build(new DxfParser().parseSync(
            `0 SECTION 2 BLOCKS ${blocks} 0 ENDSEC 0 SECTION 2 ENTITIES ${entities} 0 ENDSEC 0 EOF`
                .split(/\s+/).join("\n")), [])
        const {vertices, numEntitiesSkipped} = builder.scene
        /* Two numbers of 32 bits each. */
        return {numPoints: vertices.byteLength / 8, skipped: numEntitiesSkipped, warnings}
    } finally {
        Object.assign(console, {log, warn})
    }
}

test("the smooth curves of a drawing share a number of points", async () => {
    for (const [curve, count] of [
        [SplinedLeader(2000), 40], [FitSpline(2000, 8), 80], [FitSpline(2000, 9), 80]
    ]) {
        const {numPoints, skipped, warnings} = await Measure(Array(count).fill(curve).join(" "))
        assert.ok(numPoints > 1900000 && numPoints < 2200000, `${numPoints} points`)
        /* The ones which got less than they need, each once. */
        assert.ok(skipped > 0 && skipped <= count / 2, `${skipped} skipped`)
        assert.strictEqual(warnings.filter(w => w.includes("fewer points")).length, 1)
    }
})

test("a drawing within the number has all its curves smooth, and nothing is counted", async () => {
    const {numPoints, skipped} = await Measure(Array(60).fill(FitSpline(2000, 8)).join(" "))
    assert.strictEqual(skipped, 0)
    assert.ok(numPoints > 60 * 1999 * 16)
})

test("a block which nobody inserts takes nothing from the drawing", async () => {
    const curves = Array(80).fill(FitSpline(2000, 8)).join(" ")
    const alone = await Measure(FitSpline(2000, 8))
    const spare = `${curves} 0 LEADER 8 0 71 1 10 5 ${Insert("NONE")}`
    assert.deepStrictEqual(await Measure(FitSpline(2000, 8), Block("SPARE", spare)).then(
        ({skipped}) => skipped), 0)
    const used = await Measure(`${Insert("SPARE")} ${FitSpline(2000, 8)}`, Block("SPARE", curves))
    assert.ok(used.skipped > 0, "but one which is inserted does")
    assert.ok(alone.numPoints > 1999 * 16)
})

test("what a block nobody inserts copies is not counted either", async () => {
    const line = "0 LINE 8 0 10 0 20 0 11 1 21 1"
    const grid = "0 INSERT 8 0 2 ONE 10 0 20 0 70 300 71 300 44 5 45 5 "
    const spares = Array.from({length: 6}, (_, i) => Block(`SPARE${i}`, grid)).join("")
    const {skipped} = await Measure(Insert("USED"),
                                    Block("ONE", line) + spares + Block("USED", Insert("ONE")))
    assert.strictEqual(skipped, 0)
})

test("a curve for which no point is left still goes through its own", async () => {
    const before = Array(32).fill(SplinedLeader(2000)).join(" ")
    const drawn = new Set()
    for (const {vertices} of (await Build(`${before} ${FitSpline(500, 8, 50)}`)).primitives) {
        vertices.forEach(([x, y]) => y > 40 && drawn.add(`${Math.round(x)} ${Math.round(y)}`))
    }
    for (let i = 0; i < 500; i++) {
        assert.ok(drawn.has(`${i} ${50 + i % 2}`), `point ${i}`)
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
