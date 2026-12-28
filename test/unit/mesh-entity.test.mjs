/** MESH entities, drawn by their edges. */
import {test} from "node:test"
import assert from "node:assert"

import {Build} from "./annotation-drawing.mjs"

/* A square and a triangle on its right side. The groups before the marker, the edges and the
 * creases repeat the codes of the mesh.
 */
const Mesh = (faces = "4 0 1 2 3 3 1 4 2") => {
    const list = faces.split(" ")
    return "0 MESH 5 C1 330 1F 100 AcDbEntity 8 RED 92 3 90 9 100 AcDbSubDMesh 71 2 72 0 91 0 92 5 " +
        "10 0 20 0 30 1 10 10 20 0 30 1 10 10 20 10 30 1 10 0 20 10 30 1 10 15 20 5 30 1 " +
        `93 ${list.length} ${list.map(v => `90 ${v}`).join(" ")} 94 2 90 0 90 4 90 3 90 4 ` +
        "95 2 140 0 140 0 90 0"
}

test("each edge of a mesh is drawn once", async () => {
    const {primitives} = await Build(Mesh())
    const edges = primitives.map(({vertices}) => vertices.map(String).sort().join(" ")).sort()
    assert.deepStrictEqual(edges, ["0,0 0,10", "0,0 10,0", "0,10 10,10", "10,0 10,10", "10,0 15,5",
                                   "10,10 15,5"])
    assert.deepStrictEqual([...new Set(primitives.map(({color}) => color))], [0xff0000])
})

test("a mesh which refers to a vertex it does not have is counted as skipped", async () => {
    const {scene} = await Build(Mesh("3 0 1 7"))
    assert.strictEqual(scene.numEntitiesSkipped, 1)
    assert.strictEqual(scene.bounds, null)
})
