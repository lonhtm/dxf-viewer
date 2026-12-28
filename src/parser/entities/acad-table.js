import * as helpers from "../ParseHelpers.js"

/** ACAD_TABLE. Only the reference to the block which shows the table is read, not its cells, whose
 * groups follow the subclass marker AcDbTable and reuse the codes of the reference.
 */
export default function EntityParser() {}

EntityParser.ForEntityName = "ACAD_TABLE"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {type: curr.value}
    let isInCells = false
    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }

        if (curr.code === 100) {
            isInCells = curr.value === "AcDbTable"
        } else if (curr.code === 11 && !entity.direction) {
            entity.direction = helpers.parsePoint(scanner)
        } else if (!isInCells) {
            switch (curr.code) {
            case 2:
                entity.block = curr.value
                break
            case 10:
                entity.position = helpers.parsePoint(scanner)
                break
            case 210:
                entity.extrusionDirection = helpers.parsePoint(scanner)
                break
            default:
                helpers.checkCommonEntityProperties(entity, curr, scanner)
                break
            }
        }
        curr = scanner.next()
    }

    return entity
}
