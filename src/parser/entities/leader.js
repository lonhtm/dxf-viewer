import * as helpers from "../ParseHelpers.js"

export default function EntityParser() {}

EntityParser.ForEntityName = "LEADER"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {type: curr.value, vertices: []}
    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }

        switch (curr.code) {
        case 3:
            entity.styleName = curr.value
            break
        case 10:
            entity.vertices.push(helpers.parsePoint(scanner))
            break
        case 40:
            entity.annotationHeight = curr.value
            break
        case 41:
            entity.annotationWidth = curr.value
            break
        case 71:
            entity.hasArrowHead = curr.value !== 0
            break
        case 72:
            entity.isSpline = curr.value === 1
            break
        case 73: // 0 text, 1 tolerance, 2 block, 3 nothing
            entity.annotationType = curr.value
            break
        case 74: // Whether the hook line goes against the horizontal direction
            entity.isHookLineReversed = curr.value !== 0
            break
        case 77: // Color number to use when DIMCLRD is BYBLOCK
            entity.blockColorIndex = curr.value
            break
        case 210:
            entity.extrusionDirection = helpers.parsePoint(scanner)
            break
        case 211:
            entity.horizontalDirection = helpers.parsePoint(scanner)
            break
        case 212: // Offsets of the annotation, which is an entity of its own
        case 213:
            helpers.parsePoint(scanner)
            break
        default:
            helpers.checkCommonEntityProperties(entity, curr, scanner)
            break
        }
        curr = scanner.next()
    }

    return entity
}
