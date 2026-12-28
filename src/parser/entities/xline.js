import * as helpers from "../ParseHelpers.js"

/** XLINE, and RAY, which has the same groups. */
export default function EntityParser() {}

EntityParser.ForEntityName = "XLINE"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {type: curr.value}
    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }

        switch (curr.code) {
        case 10:
            entity.position = helpers.parsePoint(scanner)
            break
        case 11:
            entity.direction = helpers.parsePoint(scanner)
            break
        default:
            helpers.checkCommonEntityProperties(entity, curr, scanner)
            break
        }
        curr = scanner.next()
    }

    return entity
}
