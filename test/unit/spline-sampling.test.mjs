/** Points along a B-spline: the same ones, to the last bit, as when each was computed from a copy
 * of all control points, in a time in line with their number.
 */
import {test} from "node:test"
import assert from "node:assert"

import {InterpolateBSpline, SampleBSpline} from "../../src/math/Spline.js"
import {Build, CheckLinearTime} from "./annotation-drawing.mjs"

/** The algorithm as it was: https://github.com/thibauts/b-spline */
function Reference(t, degree, points, knots = null, weights = null) {
    const n = points.length
    const d = points[0].length
    weights ??= points.map(() => 1)
    knots ??= Array.from({length: n + degree + 1}, (_, i) => i)
    const domain = [degree, knots.length - 1 - degree]
    const low = knots[domain[0]]
    const high = knots[domain[1]]
    t = t * (high - low) + low
    if (t < low) {
        t = low
    } else if (t > high) {
        t = high
    }
    let s
    for (s = domain[0]; s < domain[1]; s++) {
        if (t >= knots[s] && t <= knots[s + 1]) {
            break
        }
    }
    const v = points.map((p, i) => [...p.map(x => x * weights[i]), weights[i]])
    for (let l = 1; l <= degree + 1; l++) {
        for (let i = s; i > s - degree - 1 + l; i--) {
            const alpha = (t - knots[i]) / (knots[i + degree + 1 - l] - knots[i])
            for (let j = 0; j < d + 1; j++) {
                v[i][j] = (1 - alpha) * v[i - 1][j] + alpha * v[i][j]
            }
        }
    }
    return v[s].slice(0, d).map(x => x / v[s][d])
}

/** @returns {number[]|string} What a function returns, or that it throws. */
function Outcome(Run) {
    try {
        return Run()
    } catch {
        return "an error"
    }
}

/** Deterministic pseudo-random numbers in [0, 1), so that a failure reproduces. */
function* Random(state) {
    for (;;) {
        state = (state * 1103515245 + 12345) % 2147483648
        yield state / 2147483648
    }
}

const Zigzag = size => Array.from({length: size}, (_, i) => [i, Math.sin(i) * 9])

/** Knots 0 to `size - degree`, the first and the last one as often as makes the ends clamped. */
const ClampedKnots = (size, degree) => Array.from(
    {length: size + degree + 1}, (_, i) => Math.min(Math.max(i - degree, 0), size - degree))

/** @returns {Iterable<[string, number[]]>} Knot vectors of every kind a file may hold. */
function KnotVectors(size, degree, Next) {
    const count = size + degree + 1
    const uneven = Array.from({length: count}, () => Next() * 10).sort((a, b) => a - b)
    return [
        ["clamped", ClampedKnots(size, degree)],
        ["uneven", uneven],
        ["repeated", uneven.map(x => Math.floor(x / 3))],
        ["negative", uneven.map(x => x - 7)],
        ["all the same", uneven.map(() => 1)],
        ["out of order", uneven.toReversed()],
        ["mixed up", uneven.map((_, i) => uneven[(i * 7) % count])]
    ]
}

test("every point is the one it was, to the last bit", () => {
    const random = Random(7)
    const Next = () => random.next().value
    for (let degree = 1; degree <= 5; degree++) {
        for (const size of [degree + 1, degree + 2, 9, 40]) {
            const points = Array.from({length: size}, () => [Next() * 200 - 100, Next() * 1e5])
            const segments = size * 4
            for (const [name, knots] of KnotVectors(size, degree, Next)) {
                const message = `degree ${degree}, ${size} points, knots ${name}`
                const expected = Outcome(() => Array.from({length: segments + 1}, (_, i) =>
                    Reference(i * (1 / segments), degree, points, knots)))
                assert.deepStrictEqual(
                    Outcome(() => SampleBSpline(segments, degree, points, knots)), expected,
                    message)
                const weights = points.map(() => Next() * 3)
                for (const t of [-1, 0, Next(), Next(), 0.5, 1, 2]) {
                    assert.deepStrictEqual(
                        Outcome(() => InterpolateBSpline(t, degree, points, knots, weights)),
                        Outcome(() => Reference(t, degree, points, knots, weights)), `${message}, with weights`)
                }
            }
            assert.deepStrictEqual(InterpolateBSpline(0.3, degree, points),
                                   Reference(0.3, degree, points), "without knots")
        }
    }
})

test("what is no spline is still an error", () => {
    const points = Zigzag(4)
    for (const [message, degree, knots] of [
        [/at least 1/, 0, null], [/point count - 1/, 4, null], [/knot vector/, 3, [0, 1, 2]]
    ]) {
        assert.throws(() => InterpolateBSpline(0.5, degree, points, knots), message)
        assert.throws(() => SampleBSpline(4, degree, points, knots), message)
    }
})

test("a point is read as often as it bends the curve, however many there are", () => {
    /** @returns {number} Reads of control points and knots for each point of the curve. */
    const Reads = size => {
        let count = 0
        const Counted = values => new Proxy(values, {
            get(target, key) {
                count++
                return target[key]
            }
        })
        SampleBSpline(size * 4, 3, Counted(Zigzag(size)), Counted(ClampedKnots(size, 3)))
        return count / (size * 4)
    }
    const few = Reads(50)
    const many = Reads(4000)
    assert.ok(many < few * 1.5, `${many} reads for a point of the curve, ${few} in a short one`)
})

const Groups = (points, knots) => knots.map(k => `40 ${k}`).join(" ") + " " +
    points.map(([x, y]) => `10 ${x} 20 ${y}`).join(" ")

for (const [name, Entity] of [
    ["a spline", (size, groups) => `0 SPLINE 8 0 70 8 71 3 72 ${size + 4} 73 ${size} 74 0 ${groups}`],
    ["the edge of a hatch", (size, groups) => "0 HATCH 8 0 2 LINES 70 0 71 0 91 1 92 0 93 1 72 4 " +
        `94 3 73 0 74 0 95 ${size + 4} 96 ${size} ${groups} ` +
        "97 0 97 0 75 0 76 1 52 0 41 1 77 0 78 1 53 0 43 0 44 0 45 0 46 40 79 0 98 0"]
]) {
    test(`${name} with thousands of control points takes no time to speak of`, async () => {
        const Curve = size => Entity(size, Groups(Array.from({length: size}, (_, i) => {
            const angle = i / size * 6
            return [Math.cos(angle) * 90, Math.sin(angle) * 90]
        }), ClampedKnots(size, 3)))
        const {primitives, scene} = await Build(Curve(20))
        assert.ok(primitives.length > 0 && scene.numEntitiesSkipped === 0, "is drawn")
        await CheckLinearTime(size => Build(Curve(size)), 200)
    })
}
