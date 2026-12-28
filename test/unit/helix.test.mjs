/** HELIX entities, which are splines with the parameters of the helix after them. */
import {test} from "node:test"
import assert from "node:assert"

import {Build, Lines} from "./annotation-drawing.mjs"

const CURVE = "70 0 71 3 72 8 73 4 74 0 40 0 40 0 40 0 40 0 40 1 40 1 40 1 40 1 " +
    "10 0 20 0 30 0 10 10 20 0 30 1 10 10 20 10 30 2 10 0 20 10 30 3"
const PARAMETERS = "100 AcDbHelix 90 29 91 63 10 500 20 500 30 0 11 600 21 500 31 0 12 0 22 0 " +
    "32 1 40 10 41 2 42 5 290 1 280 1"

test("a helix is drawn as its spline, and what follows it as well", async () => {
    const Draw = async (type, more) => Lines((await Build(
        `0 ${type} 8 0 100 AcDbSpline ${CURVE} ${more} 0 LINE 8 0 10 0 20 20 11 9 21 20`
    )).primitives)
    const helix = await Draw("HELIX", PARAMETERS)
    assert.strictEqual(helix.length, 2)
    assert.deepStrictEqual(helix, await Draw("SPLINE", ""))
})
