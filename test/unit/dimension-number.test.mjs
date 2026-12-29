/** The number a dimension without its block shows for what it measures. */
import {test} from "node:test"
import assert from "node:assert"

import {Vector2} from "three"
import {LinearDimension} from "../../src/LinearDimension.js"

function Shown(length, style) {
    const dimension = new LinearDimension({
        p1: new Vector2(0, 0), p2: new Vector2(length, 0), anchor: new Vector2(0, 5),
        isAligned: false, angle: 0, text: "<>", FormatText: text => ({text, widthFactor: 1})
    }, name => style[name] ?? null, () => 1)
    return dimension.GetTexts()[0]
}

test("only the zeros after the decimal separator are left out at the end of a number", () => {
    for (const [length, decimals, shown] of [
        [12.5, 2, "12.5"], [12.5, 3, "12.5"], [0.5, 2, "0.5"], [10.2, 2, "10.2"],
        [10.25, 2, "10.25"],
        [10.205, 3, "10.205"], [30, 2, "30"], [100, 2, "100"],
        [30, 0, "30"], [120, 0, "120"], [100, 0, "100"], [7, 0, "7"]
    ]) {
        assert.strictEqual(Shown(length, {DIMZIN: 8, DIMDEC: decimals}), shown)
    }
    assert.strictEqual(Shown(12.5, {DIMZIN: 8, DIMDEC: 2, DIMDSEP: 44}), "12,5")
})

test("a style which keeps the zeros shows them", () => {
    assert.strictEqual(Shown(12.5, {DIMZIN: 0, DIMDEC: 2}), "12.50")
    assert.strictEqual(Shown(30, {DIMZIN: 0, DIMDEC: 0}), "30")
})
