import * as helpers from "../ParseHelpers.js"

/** MESH: vertices, and faces which refer to them. Other groups use the same codes before the
 * subclass marker, and 90 has the members of several lists, each announced by its length.
 */
export default function EntityParser() {}

EntityParser.ForEntityName = "MESH"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {type: curr.value, vertices: [], faces: []}
    let isInMesh = false
    /* Members of the list of faces: a number of vertices, and as many indices, by turns. */
    let faceList = null
    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }

        if (curr.code === 100) {
            isInMesh = curr.value === "AcDbSubDMesh"
        } else if (!isInMesh || curr.code >= 1000) {
            helpers.checkCommonEntityProperties(entity, curr, scanner)
        } else if (curr.code === 10) {
            entity.vertices.push(helpers.parsePoint(scanner))
        } else if (curr.code === 93) {
            faceList = []
        } else if (curr.code === 94) {
            entity.faces = SplitFaces(faceList ?? [])
            faceList = null
        } else if (curr.code === 90) {
            faceList?.push(curr.value)
        }
        curr = scanner.next()
    }
    if (faceList) {
        entity.faces = SplitFaces(faceList)
    }

    return entity
}

function SplitFaces(list) {
    const faces = []
    for (let i = 0; i < list.length; i += list[i] + 1) {
        faces.push(list.slice(i + 1, i + 1 + list[i]))
    }
    return faces
}
