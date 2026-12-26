/** Four corners that make a triangle, since one of them repeats another.
 *
 * Any corner may be the repeated one. Tool makers' drawings hold dimension arrowheads written as a
 * SOLID whose fourth corner is its first one.
 */
import {test} from "node:test"
import assert from "node:assert"

import DxfParser from "../../src/parser/DxfParser.js"
import {DxfScene, Entity} from "../../src/DxfScene.js"

const CORNERS = [[0, 0], [4, 0], [2, 3]]

/** @returns {Promise<number>} Area the only face of the drawing covers. */
async function Area(type, corners) {
    const codes = corners.flatMap(([x, y], i) => [10 + i, x, 20 + i, y])
    const text = [0, "SECTION", 2, "ENTITIES", 0, type, 8, 0, ...codes, 0, "ENDSEC", 0, "EOF"]
    const triangles = []
    class RecordingScene extends DxfScene {
        _ProcessEntity(entity, blockCtx) {
            if (entity.type === Entity.Type.TRIANGLES) {
                triangles.push(...entity.indices.map(i => entity.vertices[i]))
            }
            super._ProcessEntity(entity, blockCtx)
        }
    }
    const {log} = console
    console.log = () => {}
    try {
        await new RecordingScene().Build(new DxfParser().parseSync(text.join("\n") + "\n"), [])
    } finally {
        console.log = log
    }
    let area = 0
    for (let i = 0; i < triangles.length; i += 3) {
        const [a, b, c] = triangles.slice(i, i + 3)
        area += Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2
    }
    return area
}

for (const type of ["SOLID", "3DFACE"]) {
    for (const repeated of [0, 1, 2]) {
        test(`${type} whose fourth corner repeats corner ${repeated + 1} is a triangle`, async () => {
            assert.strictEqual(await Area(type, [...CORNERS, CORNERS[repeated]]), 6)
        })
    }
}

test("a face with no more than two different corners draws nothing", async () => {
    assert.strictEqual(await Area("SOLID", [[0, 0], [4, 0], [0, 0], [4, 0]]), 0)
})
