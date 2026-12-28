import * as helpers from "../ParseHelpers.js"

export default function EntityParser() {}

EntityParser.ForEntityName = "TOLERANCE"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {type: curr.value}
    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }

        switch (curr.code) {
        case 1:
            entity.text = curr.value
            break
        case 3:
            entity.styleName = curr.value
            break
        case 10:
            entity.position = helpers.parsePoint(scanner)
            break
        case 11:
            entity.direction = helpers.parsePoint(scanner)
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
