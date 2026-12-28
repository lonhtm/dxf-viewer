import * as helpers from "../ParseHelpers.js"

export default function EntityParser() {}

EntityParser.ForEntityName = "MLINE"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {type: curr.value, vertices: []}
    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }

        const vertex = entity.vertices.at(-1)
        switch (curr.code) {
        case 10: // Repeats the first vertex
            helpers.parsePoint(scanner)
            break
        case 11:
            entity.vertices.push({position: helpers.parsePoint(scanner), elements: []})
            break
        case 12:
            vertex.direction = helpers.parsePoint(scanner)
            break
        case 13:
            vertex.miter = helpers.parsePoint(scanner)
            break
        case 74: // Starts the parameters of the next element
            vertex.elements.push([])
            break
        case 41:
            vertex.elements.at(-1).push(curr.value)
            break
        case 71:
            entity.isClosed = (curr.value & 2) !== 0
            entity.hasNoStartCap = (curr.value & 4) !== 0
            entity.hasNoEndCap = (curr.value & 8) !== 0
            break
        case 340:
            entity.styleHandle = curr.value
            break
        case 210:
            entity.extrusionDirection = helpers.parsePoint(scanner)
            break
        default:
            helpers.checkCommonEntityProperties(entity, curr, scanner)
            break
        }
        curr = scanner.next()
    }

    return entity
}
