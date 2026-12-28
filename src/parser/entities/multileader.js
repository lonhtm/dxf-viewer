import * as helpers from "../ParseHelpers.js"

/** MULTILEADER, which older files name MLEADER.
 *
 * Its geometry is nested: `300 CONTEXT_DATA{` holds the content and, in `302 LEADER{` up to
 * `303 }`, the leaders, each with its lines in `304 LEADER_LINE{` up to `305 }`. One group code
 * means different things in each of them.
 */
export default function EntityParser() {}

EntityParser.ForEntityName = "MULTILEADER"

EntityParser.prototype.parseEntity = function(scanner, curr) {
    const entity = {
        type: curr.value,
        leaders: [],
        text: null,
        block: null,
        arrowHeads: new Map(),
        attributes: new Map()
    }
    /* Functions which take a group each, innermost last. */
    const sections = [ParseProperties]
    let arrowHeadIndex = null
    let attributeHandle = null

    curr = scanner.next()
    while (curr !== "EOF") {
        if (curr.code === 0) {
            break
        }
        sections.at(-1)(curr)
        curr = scanner.next()
    }

    function Point() {
        return helpers.parsePoint(scanner)
    }

    function ParseProperties(curr) {
        switch (curr.code) {
        case 300:
            sections.push(ParseContext)
            break
        case 91:
            entity.leaderColor = curr.value
            break
        case 94:
            arrowHeadIndex = curr.value
            break
        case 170: // 0 none, 1 straight, 2 spline
            entity.leaderType = curr.value
            break
        case 173:
            entity.leftAttachment = curr.value
            break
        case 95:
            entity.rightAttachment = curr.value
            break
        case 272:
            entity.bottomAttachment = curr.value
            break
        case 273:
            entity.topAttachment = curr.value
            break
        case 291:
            entity.hasDogleg = curr.value !== 0 && curr.value !== false
            break
        case 292:
            entity.hasTextFrame = curr.value !== 0 && curr.value !== false
            break
        case 302:
            if (attributeHandle !== null) {
                entity.attributes.set(attributeHandle, curr.value)
                attributeHandle = null
            }
            break
        case 330:
            if (entity.context) {
                attributeHandle = curr.value
            }
            break
        case 341:
            entity.leaderLineTypeHandle = curr.value
            break
        case 342:
            entity.arrowHeadHandle = curr.value
            break
        case 345:
            if (arrowHeadIndex !== null) {
                entity.arrowHeads.set(arrowHeadIndex, curr.value)
                arrowHeadIndex = null
            }
            break
        case 10: // Scale of the block content, which the context has as well
            Point()
            break
        default:
            helpers.checkCommonEntityProperties(entity, curr, scanner)
            break
        }
    }

    function ParseContext(curr) {
        const context = entity.context ??= {}
        const Text = () => entity.text ??= {}
        const Block = () => entity.block ??= {matrix: []}
        switch (curr.code) {
        case 301:
            sections.pop()
            break
        case 302:
            entity.leaders.push({lines: [], breaks: []})
            sections.push(ParseLeader)
            break
        case 40:
            context.scale = curr.value
            break
        case 41:
            context.textHeight = curr.value
            break
        case 140:
            context.arrowHeadSize = curr.value
            break
        case 145:
            context.landingGap = curr.value
            break
        case 304:
            Text().content = curr.value
            break
        case 11:
            Text().extrusionDirection = Point()
            break
        case 12:
            Text().position = Point()
            break
        case 13:
            Text().direction = Point()
            break
        case 43:
            Text().width = curr.value
            break
        case 45:
            Text().lineSpacing = curr.value
            break
        case 90:
            Text().color = curr.value
            break
        case 171: // 1 left, 2 center, 3 right
            Text().alignment = curr.value
            break
        case 340:
            Text().styleHandle = curr.value
            break
        case 341:
            Block().handle = curr.value
            break
        case 14:
            Block().extrusionDirection = Point()
            break
        case 15:
            Block().position = Point()
            break
        case 16:
            Block().scale = Point()
            break
        case 46:
            Block().rotation = curr.value
            break
        case 93:
            Block().color = curr.value
            break
        case 47:
            Block().matrix.push(curr.value)
            break
        case 10:
        case 110:
        case 111:
        case 112:
            Point()
            break
        }
    }

    function ParseLeader(curr) {
        const leader = entity.leaders.at(-1)
        switch (curr.code) {
        case 303:
            sections.pop()
            break
        case 304:
            leader.lines.push({vertices: [], breaks: [], index: leader.lines.length})
            sections.push(ParseLine)
            break
        case 10:
            leader.lastPoint = Point()
            break
        case 11:
            leader.doglegDirection = Point()
            break
        case 12:
            leader.breaks.push({start: Point(), end: null})
            break
        case 13:
            leader.breaks.at(-1).end = Point()
            break
        case 40:
            leader.doglegLength = curr.value
            break
        case 271: // 0 on the sides of the text, 1 over and under it
            leader.isVertical = curr.value === 1
            break
        }
    }

    function ParseLine(curr) {
        const line = entity.leaders.at(-1).lines.at(-1)
        switch (curr.code) {
        case 305:
            sections.pop()
            break
        case 10:
            line.vertices.push(Point())
            break
        case 90:
            line.breakSegment = curr.value
            break
        case 11:
            line.breaks.push({segment: line.breakSegment ?? 0, start: Point(), end: null})
            break
        case 12:
            line.breaks.at(-1).end = Point()
            break
        case 91:
            line.index = curr.value
            break
        case 92:
            line.color = curr.value
            break
        }
    }

    return entity
}
