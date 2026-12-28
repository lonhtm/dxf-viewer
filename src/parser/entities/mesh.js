import * as helpers from "../ParseHelpers.js"

/** MESH: vertices, and faces which refer to them. Other groups use the same codes before the
 * subclass marker, and 90 has the members of several lists, each announced by its length.
 */
export default function EntityParser() {}

EntityParser.ForEntityName = "MESH"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {type: curr.value, vertices: [], faceList: []}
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
            entity.faceList = faceList
            faceList = null
        } else if (curr.code === 90) {
            faceList?.push(curr.value)
        }
        curr = scanner.next()
    }
    if (faceList) {
        entity.faceList = faceList
    }

    return entity
}
