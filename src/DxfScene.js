import {DynamicBuffer, NativeType} from "./DynamicBuffer.js"
import {BatchingKey} from "./BatchingKey.js"
import {Matrix3, Vector2, Vector3} from "three"
import {MatrixRotateCW, MatrixScale, MatrixTranslate} from "./math/utils.js"
import {OcsBasis, OcsToWcsMatrix, WcsToOcs} from "./math/Ocs.js"
import {
    InterpolateBSpline, InterpolateClosedFitPoints, InterpolateFitPoints
} from "./math/Spline.js"
import {TextRenderer, ParseSpecialChars, HAlign, VAlign} from "./TextRenderer.js"
import {DefaultTextOptions} from "./TextRendererOptions.js"
import {RBTree} from "./RBTree.js"
import {EncodeSymbols} from "./SymbolFont.js"
import {MTextFormatParser} from "./MTextFormatParser.js"
import dimStyleCodes from "./parser/DimStyleCodes.js"
import {LinearDimension} from "./LinearDimension.js"
import {GetArrowHeadShape} from "./ArrowHead.js"
import {LayOutMultiLine} from "./MultiLine.js"
import {FillWideSegments} from "./WidePolyline.js"
import {GetToleranceTexts, LayOutTolerance} from "./Tolerance.js"
import colorTable from "./parser/AutoCadColorIndex.js"
import {HatchCalculator, HatchStyle} from "./HatchCalculator.js"
import {LookupPattern, Pattern} from "./Pattern.js"
import "./patterns/index.js"
import earcut from "earcut"


/** Use 16-bit indices for indexed geometry. */
const INDEXED_CHUNK_SIZE = 0x10000
/** Arc angle for tessellating point circle shape. */
const POINT_CIRCLE_TESSELLATION_ANGLE = 15 * Math.PI / 180
const POINT_SHAPE_BLOCK_NAME = "__point_shape"
/** Flatten a block if its total vertices count in all instances is less than this value. */
const BLOCK_FLATTENING_VERTICES_THRESHOLD = 1024
/** Number of subdivisions per spline point. */
const SPLINE_SUBDIVISION = 4
/** Segments between two fit points of a spline. */
const FIT_SPLINE_SUBDIVISION = 16
/** Segments between two vertices of a leader drawn as a spline. */
const LEADER_SPLINE_SUBDIVISION = 32

/** BYBLOCK as a color of a multileader. */
const RAW_BY_BLOCK = 0xc1000000
/** Text attachments of a multileader which draw a line under the text: under its last line, under
 * its first one, and under all of it.
 */
const UNDERLINE_ATTACHMENTS = new Set([5, 6, 8])
/** Text attachment which draws a line between the text and a leader over or under it. */
const OVERLINE_ATTACHMENT = 10
/** Limit hatch lines number to some reasonable value to mitigate hanging and out-of-memory issues
 * on bad files.
 */
const MAX_HATCH_LINES = 20000
/** Limit hatch segments number per line to some reasonable value to mitigate hanging and
 * out-of-memory issues on bad files.
 */
const MAX_HATCH_SEGMENTS = 20000
/** In radians, some 1600 turns. */
const MAX_ANGLE = 10000

/** Limit the number of cells in a MINSERT grid, to mitigate out-of-memory issues on bad files. A
 * group 70 or 71 count can reach 32767, so a grid can otherwise ask for a billion instances.
 */
const MAX_INSERT_GRID_CELLS = 100000
/** How much a RAY or an XLINE may be off a horizontal or vertical one, and may lie outside of the
 * drawing, relative to the size of either.
 */
const ENDLESS_LINE_TOLERANCE = 1e-9
/** Entities which inserts in blocks, and grids, may add to a drawing. */
const MAX_COPIES = 500000
/** Points which smooth curves may add between the ones they are given, all of them together. */
const MAX_CURVE_POINTS = 2000000

/** Dash patterns of the common line types, used when the LTYPE table lacks the one an entity or
 * its layer names. In drawing units, for a line type scale of 1. A positive element is a dash, a
 * negative one a gap, zero is a dot.
 */
const BUILTIN_LINE_TYPES = Object.freeze({
    CENTER: [12.7, -2.54, 0, -2.54],
    CENTER2: [6.35, -2.54, 0, -2.54],
    CENTERX2: [25.4, -5.08, 0, -5.08],
    DASHED: [6, -3],
    DASHED2: [3, -1.5],
    DASHEDX2: [12, -6],
    HIDDEN: [3, -1.5],
    HIDDEN2: [1.5, -0.75],
    HIDDENX2: [6, -3],
    PHANTOM: [12, -3, 0.5, -3, 0.5, -3],
    DOT: [0, -3]
})
/** Limit pattern repetitions along an entity, and the pattern elements they come to, to some
 * reasonable values to mitigate hanging and out-of-memory issues on bad files. A denser line is
 * drawn solid, which is what it looks like.
 */
const MAX_LINE_TYPE_REPETITIONS = 20000
const MAX_LINE_TYPE_ELEMENTS = 80000
/** Length a dot is drawn with, for a line type scale of 1. */
const LINE_TYPE_DOT_LENGTH = 0.5


/** Default values for system variables. Entry may be either value or function to call for obtaining
 * a value, the function `this` argument is DxfScene.
 */
const DEFAULT_VARS = {
    /* https://knowledge.autodesk.com/support/autocad/learn-explore/caas/CloudHelp/cloudhelp/2016/ENU/AutoCAD-Core/files/GUID-A17A69D7-25EF-4F57-B4EB-D53A56AB909C-htm.html */
    DIMTXT: function() {
        //XXX should select value for imperial or metric units
        return 2.5 //XXX 0.18 for imperial
    },
    DIMASZ: 2.5, //XXX 0.18 for imperial
    DIMCLRD: 0,
    DIMCLRE: 0,
    DIMCLRT: 0,
    DIMDEC: 2, //XXX 4 for imperial,
    DIMDLE: 0,
    DIMDSEP: ".".charCodeAt(0), //XXX "," for imperial,
    DIMEXE: 1.25, //XXX 0.18 for imperial
    DIMEXO: 0.625, // XXX 0.0625 for imperial
    DIMFXL: 1,
    DIMFXLON: false,
    DIMGAP: 0.625, //XXX for imperial
    DIMLFAC: 1,
    DIMRND: 0,
    DIMSAH: 0,
    DIMSCALE: 1,
    DIMSD1: 0,
    DIMSD2: 0,
    DIMSE1: 0,
    DIMSE2: 0,
    DIMSOXD: false,
    DIMTSZ: 0,
    DIMZIN: 8 //XXX 0 for imperial,
}

/** @param {?{x: number, y: number}} v
 * @param {string} what Names the point in the error message.
 * @throws {Error} When the point is missing or has a non-finite coordinate, as one does when a
 *  file lacks the group code, or spells it "nan".
 */
function CheckFinitePoint(v, what) {
    if (!Number.isFinite(v?.x) || !Number.isFinite(v?.y)) {
        throw new Error(`Non-finite ${what} (${v?.x}, ${v?.y})`)
    }
}

/** @param {number[]} list Faces of a MESH: a number of vertices, and as many indices, by turns.
 * @returns {number[][]}
 * @throws {Error} When a number can not be one of vertices in the list.
 */
function SplitFaces(list) {
    const faces = []
    let i = 0
    while (i < list.length) {
        const count = list[i]
        if (!Number.isInteger(count) || count < 1 || i + count >= list.length) {
            throw new Error(`Bad mesh face of ${count} vertices`)
        }
        faces.push(list.slice(i + 1, i + 1 + count))
        i += count + 1
    }
    return faces
}

/** @param {number} angle
 * @param {number} start
 * @returns {number} The angle, with as many turns added or taken as it takes to come after the
 *  start, by one turn at most.
 * @throws {Error} When it is no angle of a drawing. The turns to one of 1e300 would never end, nor
 *  would an arc to it.
 */
function GetAngleAfter(angle, start) {
    if (Math.abs(angle) > MAX_ANGLE || Math.abs(start) > MAX_ANGLE) {
        throw new Error(`Bad arc angles: ${start}, ${angle}`)
    }
    while (angle <= start) {
        angle += Math.PI * 2
    }
    /* Rounding must not make nothing of a whole turn. */
    const numExtraTurns = Math.floor((angle - start - 1e-6) / (Math.PI * 2))
    return numExtraTurns > 0 ? angle - numExtraTurns * Math.PI * 2 : angle
}

/** @returns {boolean} False when a loop from one to the other would never end, since a number so
 *  big is the same after adding one to it.
 */
function IsCountable(from, to) {
    return Number.isSafeInteger(from) && Number.isSafeInteger(to)
}

/** Scale and rotation of the block of a multileader. CAD programs go by these two values. The
 * matrix beside them is the identity in files of other programs, whatever the two are, so it only
 * tells what they can not: that the block is mirrored.
 *
 * @param {object} block `block` of a MULTILEADER entity.
 * @returns {{xScale: number, yScale: number, rotation: number}} Rotation is in degrees.
 */
function GetBlockPlacement({scale, rotation, extrusionDirection, matrix}) {
    const [xx, yx, , , xy, yy] = matrix.length === 16 ? matrix : [1, 0, 0, 0, 0, 1]
    const isGiven = scale !== undefined || rotation !== undefined
    const placement = {
        xScale: isGiven ? scale?.x ?? 1 : Math.hypot(xx, xy),
        yScale: isGiven ? scale?.y ?? 1 : Math.hypot(yx, yy),
        rotation: (isGiven ? rotation ?? 0 : Math.atan2(xy, xx)) * 180 / Math.PI
    }
    const isMirrored = placement.xScale * placement.yScale < 0 || extrusionDirection?.z < 0
    if (xx * yy - yx * xy < 0 && !isMirrored) {
        placement.yScale = -placement.yScale
    }
    return placement
}

const DIMENSION_TYPES = new Set(["DIMENSION", "ARC_DIMENSION", "LARGE_RADIAL_DIMENSION"])

function IsDimension(entity) {
    return DIMENSION_TYPES.has(entity.type)
}

/** @returns {boolean} True for a dimension which can be laid out without its block. */
function IsLinearDimension(entity) {
    return entity.type === "DIMENSION" && ((entity.dimensionType || 0) & 0xf) <= 1
}

/** @returns {boolean} True for both names the entity has had. */
function IsMultiLeader(entity) {
    return entity.type === "MULTILEADER" || entity.type === "MLEADER"
}

function IsRawByBlock(color) {
    return color === undefined || color >>> 24 === RAW_BY_BLOCK >>> 24
}

/** @param {?{x: number, y: number}} v
 * @returns {?{x: number, y: number}} Null for a vector without a direction.
 */
function Normalize(v) {
    const length = v ? Math.hypot(v.x, v.y) : 0
    return length > 0 ? {x: v.x / length, y: v.y / length} : null
}

/** Cut the breaks out of a line, where it crosses another one.
 * @param {Array<{x: number, y: number}>} points
 * @param {Array<{segment: number, start: {x: number, y: number}, end: ?{x: number, y: number}}>}
 *  breaks Ordered along the line. `segment` is the index of the point which it starts in.
 * @returns {Array<Array<{x: number, y: number}>>}
 */
function SplitByBreaks(points, breaks) {
    const parts = [[points[0]]]
    for (let i = 0; i < points.length - 1; i++) {
        for (const {start, end} of breaks.filter(({segment}) => segment === i)) {
            parts.at(-1).push(start)
            parts.push([end ?? start])
        }
        parts.at(-1).push(points[i + 1])
    }
    return parts.map(DistinctNeighbours).filter(part => part.length > 1)
}

/** @param {Array<{x: number, y: number}>} points
 * @returns {Array<{x: number, y: number}>} A copy without the points which repeat the one before.
 */
function DistinctNeighbours(points) {
    return points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y)
}

/** @param {?string} layerName
 * @returns {boolean} True for the layer an entity of a block takes from the insert of the block.
 */
function IsInheritedLayer(layerName) {
    return (layerName ?? "0") === "0"
}

/** Size of the grid a MINSERT repeats its block over. A plain INSERT is a grid of one cell.
 *
 * A zero spacing puts every cell along its axis on the same spot, so that axis collapses to a
 * single cell rather than drawing the block several times over itself.
 *
 * @param {object} entity Raw DXF INSERT entity.
 * @returns {{columns: number, rows: number}}
 */
function GetInsertGridSize(entity) {
    function Count(n, spacing) {
        return Number.isInteger(n) && n > 1 && (spacing ?? 0) !== 0 ? n : 1
    }
    return {
        columns: Count(entity.columnCount, entity.columnSpacing),
        rows: Count(entity.rowCount, entity.rowSpacing)
    }
}

/** @param {object} entity Raw DXF INSERT entity.
 * @returns {number} Cells of its grid, 1 for a plain INSERT.
 * @throws {Error} When the grid has more than MAX_INSERT_GRID_CELLS cells.
 */
function CountInsertGridCells(entity) {
    const {columns, rows} = GetInsertGridSize(entity)
    if (columns * rows > MAX_INSERT_GRID_CELLS) {
        throw new Error(`MINSERT grid of ${columns} x ${rows} cells exceeds the limit of ` +
                        `${MAX_INSERT_GRID_CELLS}`)
    }
    return columns * rows
}

/** Cells of the grid a MINSERT repeats its block over, as offsets from the insertion point along
 * the block reference's own axes: before its rotation is applied, and never scaled.
 *
 * @param {object} entity Raw DXF INSERT entity.
 * @returns {Array<{x: number, y: number}>} One offset per cell, the first one zero.
 */
function GetInsertGridOffsets(entity) {
    const {columns, rows} = GetInsertGridSize(entity)
    const offsets = []
    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            offsets.push({
                x: column * (entity.columnSpacing ?? 0),
                y: row * (entity.rowSpacing ?? 0)
            })
        }
    }
    return offsets
}

/** @param {Array<{x: number, y: number}>} vertices
 * @param {Matrix3} transform
 * @returns {Vector2[]} New vertices, the source ones are left untouched.
 */
function TransformVertices(vertices, transform) {
    return vertices.map(v => new Vector2(v.x, v.y).applyMatrix3(transform))
}

/** @param {{x: number, y: number}} a
 * @param {{x: number, y: number}} b
 * @param {{x: number, y: number}} c
 * @returns {number} Twice the signed area of the triangle, positive when it is counter-clockwise.
 */
function DoubledSignedArea(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

const QUAD_SPLIT_02 = Object.freeze([[0, 1, 2], [0, 2, 3]])
const QUAD_SPLIT_13 = Object.freeze([[0, 1, 3], [1, 2, 3]])

/** Split a quad into two triangles along whichever diagonal lies inside it.
 *
 * Either diagonal does for a convex quad. A concave one has a single inner diagonal, the one from
 * its reflex corner, and when corners 1 and 3 lie on the same side of the 0-2 diagonal the reflex
 * corner is one of them.
 *
 * @param {Array<{x: number, y: number}>} corners Four corners in outline order.
 * @returns {Array<number[]>} Two triangles, as indices into `corners`. Shared, not to be modified.
 */
function SplitQuad(corners) {
    const [c0, c1, c2, c3] = corners
    return DoubledSignedArea(c0, c1, c2) * DoubledSignedArea(c0, c2, c3) >= 0 ?
        QUAD_SPLIT_02 : QUAD_SPLIT_13
}

/** This class prepares an internal representation of a DXF file, optimized fo WebGL rendering. It
 * is decoupled in such a way so that it should be possible to build it in a web-worker, effectively
 * transfer it to the main thread, and easily apply it to a Three.js scene there.
 */
export class DxfScene {

    constructor(options) {
        this.options = Object.create(DxfScene.DefaultOptions)
        if (options) {
            Object.assign(this.options, options.sceneOptions)
        }

        /* Scene origin. All input coordinates are made local to this point to minimize precision
        * loss.
        */
        this.origin = null
        /* RBTree<BatchingKey, RenderBatch> */
        this.batches = new RBTree((b1, b2) => b1.key.Compare(b2.key))
        /* Indexed by layer name, value is layer object from parsed DXF. */
        this.layers = new Map()
        /* Indexed by block name, value is Block. */
        this.blocks = new Map()
        /* Block names, indexed by handle of the BLOCK_RECORD, which other records refer to. */
        this.blockNames = new Map()
        /** Indexed by dimension style name, value is DIMSTYLE object from parsed DXF. */
        this.dimStyles = new Map()
        /** Indexed by variable name (without leading '$'). */
        this.vars = new Map()
        this.fontStyles = new Map()
        /* The same, indexed by handle. */
        this.fontStylesByHandle = new Map()
        /* Indexed by entity handle. */
        this.inserts = new Map()
        this.bounds = null
        this.pointShapeBlock = null
        this.numBlocksFlattened = 0
        this.numEntitiesFiltered = 0
        /* Entities dropped because they are malformed, see _ProcessDxfEntity(). */
        this.numEntitiesSkipped = 0
        /** Entities drawn for nested inserts and for the cells of grids. */
        this.numCopies = 0
        /** Points of smooth curves, see _GetSubdivisions(). */
        this.numCurvePoints = 0
        /* Curves which got fewer points than they need. */
        this.coarseCurves = new Set()
        /* Smooth lines of the leader which is being drawn. */
        this.leaderPaths = new Map()
        /* True while leaders are laid out only to see which blocks they use. */
        this.isScanning = false
    }

    /** Build the scene from the provided parsed DXF.
     * @param {{}} dxf Parsed DXF file.
     * @param {?Function[]} fontFetchers List of font fetchers. Fetcher should return promise with
     *  loaded font object (opentype.js). They are invoked only when necessary. Each glyph is being
     *  searched sequentially in each provided font.
     */
    async Build(dxf, fontFetchers) {
        const header = dxf.header || {}

        for (const [name, value] of Object.entries(header)) {
            if (name.startsWith("$")) {
                this.vars.set(name.slice(1), value)
            }
        }

        /* Zero angle direction, 0 is +X. */
        this.angBase = this.vars.get("ANGBASE") ?? 0
        /* 0 - CCW, 1 - CW */
        this.angDir = this.vars.get("ANGDIR") ?? 0
        this.pdMode = this.vars.get("PDMODE") ?? 0
        this.pdSize = this.vars.get("PDSIZE") ?? 0
        this.isMetric = (this.vars.get("MEASUREMENT") ?? 1) == 1

        if (dxf.tables && dxf.tables.layer) {
            for (const [, layer] of Object.entries(dxf.tables.layer.layers)) {
                layer.displayName = ParseSpecialChars(layer.name)
                this.layers.set(layer.name, layer)
            }
        }

        this._LoadHidingLayers()

        this.lineTypeScale = this.vars.get("LTSCALE") ?? 1
        this._LoadLineTypes(dxf.tables?.lineType?.lineTypes ?? {})

        if (dxf.tables && dxf.tables.dimstyle) {
            for (const [, style] of Object.entries(dxf.tables.dimstyle.dimStyles)) {
                this.dimStyles.set(style.name?.toUpperCase(), style)
            }
        }

        if (dxf.tables && dxf.tables.style) {
            for (const [, style] of Object.entries(dxf.tables.style.styles)) {
                this.fontStyles.set(style.styleName?.toUpperCase(), style)
                if (style.handle !== undefined) {
                    this.fontStylesByHandle.set(style.handle, style)
                }
            }
        }

        if (dxf.blocks) {
            for (const [, block] of Object.entries(dxf.blocks)) {
                this.blocks.set(block.name, new Block(block))
                if (block.ownerHandle !== undefined) {
                    this.blockNames.set(block.ownerHandle, block.name)
                }
            }
        }

        this.multiLineStyles = dxf.multiLineStyles ?? new Map()

        this.textRenderer = new TextRenderer(fontFetchers, this.options.textOptions)
        this.hasMissingChars = false
        /* Hidden ones included, for the attributes which follow them. */
        this.allInserts = new Map(dxf.entities.filter(entity => entity.type === "INSERT")
            .map(entity => [entity.handle, entity]))
        await this._FetchFonts(dxf)

        /* Scan all entities to analyze block usage statistics. */
        this.isScanning = true
        for (const entity of dxf.entities) {
            if (!this._FilterEntity(entity)) {
                continue
            }
            if (entity.type === "INSERT") {
                this.inserts.set(entity.handle, entity)
                const block = this._GetInsertedBlock(entity)
                block?.RegisterInsert(entity)

            } else if (IsDimension(entity)) {
                if ((entity.block ?? null) !== null) {
                    const insert = {name: entity.block, layer: entity.layer}
                    const block = this._GetInsertedBlock(insert)
                    block?.RegisterInsert(entity)
                }
            } else {
                let inserts = []
                try {
                    inserts = this._GetImpliedInserts(entity)
                } catch {
                    /* Malformed. It fails the same way when it is rendered, which is where it is
                     * reported and skipped.
                     */
                }
                for (const insert of inserts) {
                    this._GetInsertedBlock(insert)?.RegisterInsert(insert)
                }
            }
        }

        this.isScanning = false

        for (const block of this.blocks.values()) {
            const totals = this._GetTotals()
            if (block.data.hasOwnProperty("entities")) {
                const blockCtx = block.DefinitionContext()
                for (const entity of block.data.entities) {
                    if (!this._FilterEntity(entity, blockCtx)) {
                        continue
                    }
                    this._ProcessDxfEntity(entity, blockCtx)
                }
            }
            if (block.useCount === 0) {
                /* It is not to be seen by itself. In another block it is drawn, and counted, as a
                 * part of that one.
                 */
                this._SetTotals(totals)
            }
            if (block.SetFlatten()) {
                this.numBlocksFlattened++
            }
        }
        console.log(`${this.numBlocksFlattened} blocks flattened`)

        const endlessLines = []
        for (const entity of dxf.entities) {
            if (!this._FilterEntity(entity)) {
                this.numEntitiesFiltered++
                continue
            }
            if (entity.type === "XLINE" || entity.type === "RAY") {
                endlessLines.push(entity)
                continue
            }
            this._ProcessDxfEntity(entity)
        }
        /* They go as far as everything else does, which is known only now. */
        for (const entity of endlessLines) {
            this._ProcessDxfEntity(entity)
        }
        console.log(`${this.numEntitiesFiltered} entities filtered`)
        if (this.numEntitiesSkipped > 0) {
            console.warn(`${this.numEntitiesSkipped} malformed entities skipped`)
        }

        this.scene = this._BuildScene()

        delete this.batches
        delete this.layers
        delete this.blocks
        delete this.textRenderer
    }

    /** Index the dash patterns. Line type ID is an index in `lineTypePatterns`, zero is the solid
     * line, which is what a line type without a pattern is as well.
     *
     * @param {{}} lineTypes Records of the LTYPE table.
     */
    _LoadLineTypes(lineTypes) {
        this.lineTypePatterns = [null]
        /* Indexed by upper-case name, value is line type ID. */
        this.lineTypes = new Map()
        /* Lengths are kept for a scale of 1. Entities scale what they use of them, since a file may
         * hold a pattern of very many elements and many short lines drawn with it.
         */
        const Add = (name, elements) => {
            const lengths = elements.map(
                element => element === 0 ? LINE_TYPE_DOT_LENGTH : Math.abs(element))
            const totalLength = lengths.reduce((sum, length) => sum + length, 0)
            this.lineTypePatterns.push({elements, lengths, totalLength})
            this.lineTypes.set(name, this.lineTypePatterns.length - 1)
        }
        /* Names, indexed by handle. */
        this.lineTypeNames = new Map()
        for (const lineType of Object.values(lineTypes)) {
            if (lineType.handle !== undefined) {
                this.lineTypeNames.set(lineType.handle, lineType.name)
            }
            const name = lineType.name?.toUpperCase()
            if (name && lineType.pattern?.length > 0 && lineType.patternLength) {
                Add(name, lineType.pattern)
            }
        }
        for (const [name, pattern] of Object.entries(BUILTIN_LINE_TYPES)) {
            if (!this.lineTypes.has(name)) {
                Add(name, pattern)
            }
        }
    }

    /** Index the layers which hide what is on them, by upper-case name, since layer names are not
     * case-sensitive. Value is the state which hides, "frozen" when the layer is off as well.
     */
    _LoadHidingLayers() {
        const states = this.options.hidingLayerStates
        this.hidingLayers = new Map()
        for (const layer of states ? this.layers.values() : []) {
            if (layer.frozen && states.includes("frozen")) {
                this.hidingLayers.set(layer.name.toUpperCase(), "frozen")
            } else if (layer.visible === false && states.includes("off")) {
                this.hidingLayers.set(layer.name.toUpperCase(), "off")
            }
        }
    }

    /** @param {?string} layerName
     * @returns {?string} State of the layer which hides what is on it, null if none does.
     */
    _GetHidingState(layerName) {
        return this.hidingLayers.get(layerName?.toUpperCase()) ?? null
    }

    /** @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     * @returns {boolean} True if the state of a layer hides the entity.
     */
    _IsHiddenByLayer(entity, blockCtx) {
        const layerName = this._GetEntityLayer(entity, blockCtx)
        const isInsert = entity.type === "INSERT" ||
            (IsDimension(entity) && this.blocks.has(entity.block))
        if (blockCtx && IsInheritedLayer(layerName)) {
            return !isInsert && blockCtx.isLayerZeroHidden
        }
        if (entity.type === "ATTRIB" && this.allInserts.has(entity.ownerHandle)) {
            const insertState =
                this._GetHidingState(this.allInserts.get(entity.ownerHandle).layer ?? "0")
            if (insertState === "frozen" || (insertState && IsInheritedLayer(layerName))) {
                return true
            }
            if (IsInheritedLayer(layerName)) {
                return false
            }
        }
        const state = this._GetHidingState(layerName)
        /* What is in the block of an insert has layers of its own. */
        return isInsert ? state === "frozen" : state !== null
    }

    /** Get the block an insert refers to. Entities on layer "0" of the block are on the layer of
     * the insert. When that one is off, they are left out of a copy of the block, which such
     * inserts share.
     *
     * @param {{name: string, layer: ?string}} insert Not nested in a block.
     * @returns {?Block}
     */
    _GetInsertedBlock(insert) {
        const block = this.blocks.get(insert.name)
        if (!block || this._GetHidingState(insert.layer ?? "0") !== "off") {
            return block
        }
        /* No DXF name has a line break. */
        const name = `${insert.name}\nlayer 0 off`
        if (!this.blocks.has(name)) {
            const data = {...block.data, name, originalName: insert.name}
            this.blocks.set(name, new Block(data, true))
        }
        return this.blocks.get(name)
    }

    /** @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     * @returns {boolean} False to suppress the specified entity, true to permit rendering.
     */
    _FilterEntity(entity, blockCtx = null) {
        if (entity.hidden) {
            return false
        }
        if (this.options.hidingLayerStates) {
            return !this._IsHiddenByLayer(entity, blockCtx) &&
                (!this.options.suppressPaperSpace || !entity.inPaperSpace)
        }
        const layerName = this._GetEntityLayer(entity)
        if (layerName != "0") {
            const layer = this.layers.get(layerName)
            if (layer?.frozen) {
                return false
            }
        }
        return !this.options.suppressPaperSpace || !entity.inPaperSpace
    }

    async _FetchFonts(dxf) {

        function IsTextEntity(entity) {
            return entity.type === "TEXT" || entity.type === "MTEXT" ||
                   IsDimension(entity) || entity.type === "ATTDEF" ||
                   entity.type === "ATTRIB" || entity.type === "TOLERANCE" ||
                   IsMultiLeader(entity)
        }

        /** @returns {string[]} The strings a text entity renders. */
        const GetTexts = (entity) => {
            if (entity.type === "TEXT" || entity.type === "ATTRIB" || entity.type === "ATTDEF") {
                return [this._GetShownText(entity)]
            }
            if (IsMultiLeader(entity)) {
                const texts = Array.from(this._GetMultiLeaderAttributes(entity),
                                         ({template, text}) => this._GetShownText(template, text))
                if (entity.text?.content) {
                    texts.push(...this._ParseMText(entity.text, entity.text.content).GetText())
                }
                return texts
            }
            if (entity.type === "MTEXT") {
                return Array.from(this._ParseMText(entity, entity.text).GetText())
            }
            if (entity.type === "TOLERANCE") {
                return GetToleranceTexts(entity.text, this._GetTextFont(entity))
            }
            /* DIMENSION. No block context: this pre-scan only wants the texts, and resolved colors
             * are discarded with the rest of the dimension. Whether the geometry is renderable is
             * reported when it is rendered, not here.
             */
            return this._CreateLinearDimension(entity, null, false)?.GetTexts() ?? []
        }

        /* Should return false if unable to resolve some characters, true otherwise. */
        const ProcessEntity = async (entity, blockCtx = null) => {
            if (!this._FilterEntity(entity, blockCtx)) {
                return true
            }
            let texts
            try {
                texts = GetTexts(entity)
            } catch {
                /* Malformed, e.g. no text at all. Decomposition fails on it the same way, and that
                 * is where it is reported and skipped.
                 */
                return true
            }
            for (const text of texts) {
                if (!await this.textRenderer.FetchFonts(text)) {
                    this.hasMissingChars = true
                    return false
                }
            }
            return true
        }

        for (const entity of dxf.entities) {
            if (IsTextEntity(entity)) {
                if (!await ProcessEntity(entity)) {
                    /* Failing to resolve some character means that all fonts have been loaded and
                     * checked. No mean to check the rest strings. However until it is encountered,
                     * all strings should be checked, even if all fonts already loaded. This needed
                     * to properly set `hasMissingChars` which allows displaying some warning in a
                     * viewer.
                     */
                    return
                }
            }
        }
        for (const block of this.blocks.values()) {
            if (block.data.hasOwnProperty("entities")) {
                for (const entity of block.data.entities) {
                    if (IsTextEntity(entity)) {
                        if (!await ProcessEntity(entity, block.DefinitionContext())) {
                            return
                        }
                    }
                }
            }
        }
    }

    /** Render one DXF entity into the batches.
     *
     * A malformed entity is skipped rather than failing the whole drawing. Everything that can
     * fail on bad input happens in _DecomposeDxfEntity(), before anything is written to a batch,
     * so a skipped entity never leaves part of itself behind. A throw from the writes themselves
     * is a bug here, not in the file, and is deliberately left to fail the build.
     *
     * @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     */
    _ProcessDxfEntity(entity, blockCtx = null) {
        let renderEntities
        this.leaderPaths.clear()
        try {
            renderEntities = this._DecomposeDxfEntity(entity, blockCtx)
        } catch (error) {
            this.numEntitiesSkipped++
            const handle = entity.handle !== undefined ? ` ${entity.handle}` : ""
            const block = blockCtx ? ` in block ${blockCtx.name}` : ""
            const type = entity.unreadableType ?? entity.type
            console.warn(`Skipped malformed ${type} entity${handle}${block}:`, error)
            return
        }
        for (const renderEntity of renderEntities) {
            this._ProcessEntity(renderEntity, blockCtx)
        }
    }

    /**
     * @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     * @returns {Entity[]} Validated render entities, still to be written to the batches.
     * @throws {Error} When the entity is malformed.
     */
    _DecomposeDxfEntity(entity, blockCtx) {
        let renderEntities
        switch (entity.type) {
        case "UNREADABLE":
            throw entity.error
        case "LINE":
            renderEntities = this._DecomposeLine(entity, blockCtx)
            break
        case "POLYLINE":
        case "LWPOLYLINE":
            renderEntities = this._DecomposePolyline(entity, blockCtx)
            break
        case "ARC":
            renderEntities = this._DecomposeArc(entity, blockCtx)
            break
        case "CIRCLE":
            renderEntities = this._DecomposeCircle(entity, blockCtx)
            break
        case "ELLIPSE":
            renderEntities = this._DecomposeEllipse(entity, blockCtx)
            break
        case "POINT":
            renderEntities = this._DecomposePoint(entity, blockCtx)
            break
        case "HELIX":
        case "SPLINE":
            renderEntities = this._DecomposeSpline(entity, blockCtx)
            break
        case "INSERT":
            /* Works with rendering batches without intermediate entities. */
            this._ProcessInsert(entity, blockCtx)
            return []
        case "TEXT":
            renderEntities = this._DecomposeText(entity, blockCtx)
            break
        case "MTEXT":
            renderEntities = this._DecomposeMText(entity, blockCtx)
            break
        case "3DFACE":
            renderEntities = this._Decompose3DFace(entity, blockCtx)
            break
        case "SOLID":
        case "TRACE":
            renderEntities = this._DecomposeSolid(entity, blockCtx)
            break
        case "ARC_DIMENSION":
        case "DIMENSION":
        case "LARGE_RADIAL_DIMENSION":
            renderEntities = this._DecomposeDimension(entity, blockCtx)
            break
        case "ATTRIB":
            renderEntities = this._DecomposeAttribute(entity, blockCtx)
            break
        case "HATCH":
            renderEntities = this._DecomposeHatch(entity, blockCtx)
            break
        case "LEADER":
            renderEntities = this._DecomposeLeader(entity, blockCtx)
            break
        case "TOLERANCE":
            renderEntities = this._DecomposeTolerance(entity, blockCtx)
            break
        case "ACAD_TABLE":
            if (this._GetImpliedInserts(entity).length === 0) {
                throw new Error("Table without the block which shows it")
            }
            for (const insert of this._GetImpliedInserts(entity)) {
                this._ProcessInsert(insert, blockCtx)
            }
            return []
        case "RAY":
        case "XLINE":
            renderEntities = this._DecomposeEndlessLine(entity, blockCtx)
            break
        case "MESH":
            renderEntities = this._DecomposeMesh(entity, blockCtx)
            break
        case "MLINE":
            renderEntities = this._DecomposeMultiLine(entity, blockCtx)
            break
        case "MLEADER":
        case "MULTILEADER":
            renderEntities = this._DecomposeMultiLeader(entity, blockCtx)
            break
        default:
            console.log("Unhandled entity type: " + entity.type)
            return []
        }
        /* Materialized so that a throw part way through leaves nothing written. */
        renderEntities = Array.from(renderEntities)
        /* Decomposers work in the entity's OCS; this is the one place it is mapped to WCS. Fresh
         * vertices are made rather than transforming in place, because render entities may hold
         * the parsed vertex objects themselves, and a block definition is decomposed again for
         * every nested insert of it.
         */
        const ocsTransform = this._GetEntityOcsTransform(entity)
        for (const renderEntity of renderEntities) {
            if (renderEntity.lineType) {
                /* An infinite coordinate would never run out of dashes. */
                renderEntity.Validate()
                this._DashEntity(renderEntity, (entity.lineTypeScale ?? 1) * this.lineTypeScale)
            }
            if (ocsTransform) {
                renderEntity.vertices = TransformVertices(renderEntity.vertices, ocsTransform)
            }
            renderEntity.Validate()
        }
        return renderEntities
    }
    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessEntity(entity, blockCtx = null) {
        switch (entity.type) {
        case Entity.Type.POINTS:
            this._ProcessPoints(entity, blockCtx)
            break
        case Entity.Type.LINE_SEGMENTS:
            this._ProcessLineSegments(entity, blockCtx)
            break
        case Entity.Type.POLYLINE:
            this._ProcessPolyline(entity, blockCtx)
            break
        case Entity.Type.TRIANGLES:
            this._ProcessTriangles(entity, blockCtx)
            break
        default:
            throw new Error("Unhandled entity type: " + entity.type)
        }
    }

    /**
     * @param {object} entity Raw DXF entity.
     * @param {?object} vertex Polyline vertex the line type is queried for, if any.
     * @param {?BlockContext} blockCtx
     * @returns {number} Line type ID, zero for a solid line.
     */
    _GetLineType(entity, vertex = null, blockCtx = null) {
        let name = (vertex?.lineType ?? entity.lineType)?.toUpperCase()
        if (!name || name === "BYLAYER") {
            const layer = this.layers.get(this._GetEntityLayer(entity, blockCtx))
            name = layer?.lineType?.toUpperCase()
        }
        //XXX BYBLOCK is drawn solid
        return this.lineTypes.get(name) ?? 0
    }

    /** Replace a line or polyline with the dashes of its line type. The pattern starts over with
     * each entity and runs on through a polyline's vertices.
     *
     * @param {Entity} entity Rendering entity with a line type.
     * @param {number} scale Line type scale.
     */
    _DashEntity(entity, scale) {
        const pattern = this.lineTypePatterns[entity.lineType]
        /* Dashes are solid lines themselves, so they are batched with the other ones. */
        entity.lineType = 0
        const patternLength = pattern.totalLength * scale
        if (!(patternLength > 1e-10)) {
            return
        }
        /* A LINE is a path of two vertices. */
        const path = entity.shape ? [...entity.vertices, entity.vertices[0]] : entity.vertices
        let pathLength = 0
        for (let i = 1; i < path.length; i++) {
            pathLength += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
        }
        const repetitions = pathLength / patternLength
        if (repetitions > MAX_LINE_TYPE_REPETITIONS ||
            repetitions * pattern.elements.length > MAX_LINE_TYPE_ELEMENTS) {
            return
        }
        const dashes = this._DashPath(path, pattern, scale)
        if (dashes.length > 0) {
            entity.type = Entity.Type.LINE_SEGMENTS
            entity.vertices = dashes
            entity.shape = false
        }
    }

    /**
     * @param {Array<{x: number, y: number}>} path Connected vertices.
     * @param {{elements: number[], lengths: number[]}} pattern
     * @param {number} scale Line type scale.
     * @returns {Array<{x: number, y: number}>} Start and end of each dash.
     */
    _DashPath(path, {elements, lengths}, scale) {
        const dashes = []
        let index = 0
        let consumed = 0
        for (let i = 1; i < path.length; i++) {
            const start = path[i - 1]
            const dx = path[i].x - start.x
            const dy = path[i].y - start.y
            const length = Math.hypot(dx, dy)
            if (length < 1e-10) {
                continue
            }
            let position = 0
            while (position < length - 1e-10) {
                /* Counted by the step itself: far along a line `position` is too coarse to tell how
                 * much of the pattern element a short step has taken, or to move by it at all.
                 */
                const step = Math.min(lengths[index] * scale - consumed, length - position)
                const end = position + step
                if (elements[index] >= 0 && end > position) {
                    dashes.push({x: start.x + dx * position / length,
                                 y: start.y + dy * position / length},
                                {x: start.x + dx * end / length, y: start.y + dy * end / length})
                }
                consumed += step
                position = end
                if (consumed >= lengths[index] * scale - 1e-10) {
                    consumed = 0
                    index = (index + 1) % elements.length
                }
            }
        }
        return dashes
    }

    /** Check if start/end with are not specified. */
    _IsPlainLine(entity) {
        //XXX until shaped polylines rendering implemented
        return true
        // return !Boolean(entity.startWidth || entity.endWidth)
    }

    *_DecomposeLine(entity, blockCtx) {
        /* start/end width, bulge - seems cannot be present, at least with current parser */
        if (entity.vertices.length !== 2) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        yield new Entity({
            type: Entity.Type.LINE_SEGMENTS,
            vertices: entity.vertices,
            layer, color,
            lineType: this._GetLineType(entity, entity.vertices[0], blockCtx)
        })
    }

    /** Generate vertices for bulged line segment.
     *
     * @param {Vector2[]} vertices Generated vertices pushed here.
     * @param {{x: number, y: number}} startVtx Starting vertex. Assuming it is already present in
     *  the vertices array.
     * @param {{x: number, y: number}} endVtx Ending vertex.
     * @param {number} bulge Bulge value (see DXF specification).
     */
    _GenerateBulgeVertices(vertices, startVtx, endVtx, bulge) {
        const a = 4 * Math.atan(bulge)
        const aAbs = Math.abs(a)
        if (aAbs < this.options.arcTessellationAngle) {
            vertices.push(new Vector2(endVtx.x, endVtx.y))
            return
        }
        const ha = a / 2
        const sha = Math.sin(ha)
        const cha = Math.cos(ha)
        const d = {x: endVtx.x - startVtx.x, y: endVtx.y - startVtx.y}
        const dSq = d.x * d.x + d.y * d.y
        if (dSq < Number.MIN_VALUE * 2) {
            /* No vertex is pushed since end vertex is duplicate of start vertex. */
            return
        }
        const D = Math.sqrt(dSq)
        let R = D / 2 / sha
        d.x /= D
        d.y /= D
        const center = {
            x: (d.x * sha - d.y * cha) * R + startVtx.x,
            y: (d.x * cha + d.y * sha) * R + startVtx.y
        }

        let numSegments = Math.floor(aAbs / this.options.arcTessellationAngle)
        if (numSegments < this.options.minArcTessellationSubdivisions) {
            numSegments = this.options.minArcTessellationSubdivisions
        }
        if (numSegments > 1) {
            const startAngle = Math.atan2(startVtx.y - center.y, startVtx.x - center.x)
            const step = a / numSegments
            if (a < 0) {
                R = -R
            }
            for (let i = 1; i < numSegments; i++) {
                const a = startAngle + i * step
                const v = new Vector2(
                    center.x + R * Math.cos(a),
                    center.y + R * Math.sin(a)
                )
                vertices.push(v)
            }
        }
        vertices.push(new Vector2(endVtx.x, endVtx.y))
    }

    /** Generate vertices for arc segment.
     *
     * @param {object} params
     * @param {Vector2[]} params.vertices Generated vertices pushed here.
     * @param {{x: number, y: number}} params.center Center vector.
     * @param {number} params.radius
     * @param {?number} params.startAngle Start angle in radians. Zero if not specified. Arc is
     *  drawn in CCW direction from start angle towards end angle.
     * @param {?number} params.endAngle Optional end angle in radians. Full circle is drawn if not
     *  specified.
     * @param {?number} params.tessellationAngle Arc tessellation angle in radians, default value
     *  is taken from scene options.
     * @param {?number} params.yRadius Specify to get ellipse arc. `radius` parameter used as X
     *  radius.
     * @param {?Matrix3} params.transform Optional transform matrix for the arc. Applied as last
     *  operation.
     * @param {?number} params.rotation Optional rotation angle for generated arc. Mostly for
     *  ellipses.
     * @param {?boolean} params.ccwAngleDir True (the default) counts angles counter-clockwise from
     *  the positive X direction, false counts them clockwise.
     * @returns {Vector2[]} List of generated vertices.
     */
    _GenerateArcVertices({vertices, center, radius, startAngle = null, endAngle = null,
                          tessellationAngle = null, yRadius = null, transform = null,
                          rotation = null, ccwAngleDir = true}) {
        if (!center || !radius) {
            return
        }
        if (!tessellationAngle) {
            tessellationAngle = this.options.arcTessellationAngle
        }
        if (yRadius === null) {
            yRadius = radius
        }
        /* Normalize angles - make them starting from +X in CCW direction. End angle should be
         * greater than start angle.
         */
        if (startAngle === undefined || startAngle === null) {
            startAngle = 0
        } else {
            startAngle += this.angBase
        }
        let isClosed = false
        if (endAngle === undefined || endAngle === null) {
            endAngle = startAngle + 2 * Math.PI
            isClosed = true
        } else {
            endAngle += this.angBase
        }

        //XXX this.angDir - not clear, seem in practice it does not alter arcs rendering.
        if (!ccwAngleDir) {
            const tmp = startAngle
            startAngle = -endAngle
            endAngle = -tmp
        }

        endAngle = GetAngleAfter(endAngle, startAngle)

        const arcAngle = endAngle - startAngle

        let numSegments = Math.floor(arcAngle / tessellationAngle)
        if (numSegments === 0) {
            numSegments = 1
        }
        const step = arcAngle / numSegments

        let rotationTransform = null
        if (rotation) {
            rotationTransform = new Matrix3().makeRotation(rotation)
        }

        for (let i = 0; i <= numSegments; i++) {
            if (i === numSegments && isClosed) {
                break
            }
            let a
            if (ccwAngleDir) {
                a = startAngle + i * step
            } else {
                a = startAngle + (numSegments - i) * step
            }
            const v = new Vector2(radius * Math.cos(a), yRadius * Math.sin(a))

            if (rotationTransform) {
                v.applyMatrix3(rotationTransform)
            }
            v.add(center)
            if (transform) {
                v.applyMatrix3(transform)
            }
            vertices.push(v)
        }
    }

    *_DecomposeArc(entity, blockCtx) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        const vertices = []
        this._GenerateArcVertices({vertices, center: entity.center, radius: entity.radius,
                                   startAngle: entity.startAngle, endAngle: entity.endAngle})
        yield new Entity({
            type: Entity.Type.POLYLINE,
            vertices, layer, color, lineType,
            shape: entity.endAngle === undefined
        })
    }

    *_DecomposeCircle(entity, blockCtx) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        const vertices = []
        this._GenerateArcVertices({vertices, center: entity.center, radius: entity.radius})
        yield new Entity({
            type: Entity.Type.POLYLINE,
            vertices, layer, color, lineType,
            shape: true
        })
    }

    *_DecomposeEllipse(entity, blockCtx) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        const vertices = []
        /* Center and major axis are in WCS, but the ellipse lies in the plane its extrusion
         * direction is normal to. It is generated in its own frame - X along the major axis, Y
         * along the minor one - and that frame is projected onto WCS XY.
         */
        const center = entity.center
        if (!center) {
            return
        }
        const major = new Vector3(entity.majorAxisEndPoint.x, entity.majorAxisEndPoint.y,
                                  entity.majorAxisEndPoint.z ?? 0)
        const xR = major.length()
        const yR = xR * entity.axisRatio
        const xAxis = major.divideScalar(xR)
        const normal = OcsBasis(entity.extrusionDirection)?.az ?? new Vector3(0, 0, 1)
        const yAxis = new Vector3().crossVectors(normal, xAxis)
        const transform = new Matrix3().set(xAxis.x, yAxis.x, center.x,
                                            xAxis.y, yAxis.y, center.y,
                                            0, 0, 1)

        const startAngle = entity.startAngle ?? 0
        let endAngle = entity.endAngle ?? startAngle + 2 * Math.PI
        endAngle = GetAngleAfter(endAngle, startAngle)
        const isClosed = (entity.endAngle ?? null) === null ||
            Math.abs(endAngle - startAngle - 2 * Math.PI) < 1e-6

        this._GenerateArcVertices({vertices, center: {x: 0, y: 0}, radius: xR,
                                   startAngle: entity.startAngle,
                                   endAngle: isClosed ? null : entity.endAngle,
                                   yRadius: yR,
                                   transform})

        yield new Entity({
            type: Entity.Type.POLYLINE,
            vertices, layer, color, lineType,
            shape: isClosed
        })
    }

    *_DecomposePoint(entity, blockCtx) {
        if (this.pdMode === PdMode.NONE) {
            /* Points not displayed. */
            return
        }
        if (this.pdMode !== PdMode.DOT && this.pdSize <= 0) {
            /* Currently not supported. */
            return
        }
        /* Checked up front: the instanced path below writes the position without a render entity
         * to validate, and _CreatePointMarker() would draw a missing one at zero.
         */
        CheckFinitePoint(entity.position, "position")
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const markType = this.pdMode & PdMode.MARK_MASK
        const isShaped = (this.pdMode & PdMode.SHAPE_MASK) !== 0

        if (isShaped) {
            if (blockCtx) {
                /* Instancing only ever happens at top level: a nested INSERT is flattened into its
                 * enclosing block definition rather than instanced, and the point shape is no
                 * different. Emitting it inline also keeps the deferred colour out of the batch
                 * key -- an instance batch resolves BYLAYER/BYBLOCK, it cannot carry one.
                 */
                yield* this._GeneratePointShapeEntities(entity.position, layer, color, null, true)
                return
            }
            /* Shaped mark should be instanced. */
            const key = new BatchingKey(layer, POINT_SHAPE_BLOCK_NAME,
                                        BatchingKey.GeometryType.POINT_INSTANCE, color, 0)
            const batch = this._GetBatch(key)
            batch.PushVertex(this._TransformVertex(entity.position, blockCtx))
            this._CreatePointShapeBlock()
            return
        }

        if (markType === PdMode.DOT) {
            yield new Entity({
                type: Entity.Type.POINTS,
                vertices: [entity.position],
                layer, color,
                lineType: null
            })
            return
        }

        const vertices = []
        this._CreatePointMarker(vertices, markType, entity.position)
        yield new Entity({
            type: Entity.Type.LINE_SEGMENTS,
            vertices, layer, color,
            lineType: null
        })
    }

    *_DecomposeAttribute(entity, blockCtx) {
        if (!this.textRenderer.canRender) {
            return
        }

        const insertEntity = this.inserts.get(entity.ownerHandle)
        const layer = this._GetEntityLayer(insertEntity ?? entity, blockCtx)
        const color = this._GetEntityColor(insertEntity ?? entity, blockCtx)

        //XXX lookup font style attributes
        /* XXX An ATTRIB of a MINSERT is drawn once, at its own position, not once per grid cell
         * as ezdxf's multi_insert() repeats it. Which of the two AutoCAD does is unconfirmed.
         */

        yield* this.textRenderer.Render({
            text: this._GetShownText(entity),
            fontSize: entity.textHeight,
            startPos: entity.startPoint,
            endPos: entity.endPoint,
            rotation: entity.rotation,
            widthFactor: entity.scale,
            hAlign: entity.horizontalJustification,
            vAlign: entity.verticalJustification,
            color,
            layer
        })
    }


    /** Create line segments for point marker.
     * @param {Vector2[]} vertices Generated vertices pushed here.
     * @param {number} markType One of PdMode values.
     * @param {?{x: number, y: number}} position point center position, default is zero.
     */
    _CreatePointMarker(vertices, markType, position = null) {
        const _this = this
        function PushVertex(offsetX, offsetY) {
            vertices.push({
                x: (position?.x ?? 0) + offsetX * _this.pdSize * 0.5,
                y: (position?.y ?? 0) + offsetY * _this.pdSize * 0.5
            })
        }

        switch (markType) {
        case PdMode.PLUS:
            PushVertex(0, 1.5)
            PushVertex(0, -1.5)
            PushVertex(-1.5, 0)
            PushVertex(1.5, 0)
            break
        case PdMode.CROSS:
            PushVertex(-1, 1)
            PushVertex(1, -1)
            PushVertex(1, 1)
            PushVertex(-1, -1)
            break
        case PdMode.TICK:
            PushVertex(0, 1)
            PushVertex(0, 0)
            break
        default:
            console.warn("Unsupported point display type: " + markType)
        }
    }

    /** Create point shape block if not yet done. */
    _CreatePointShapeBlock() {
        if (this.pointShapeBlock) {
            return
        }
        /* This mimics DXF block entity. */
        this.pointShapeBlock = new Block({
            name: POINT_SHAPE_BLOCK_NAME,
            position: {x: 0, y: 0}
        })
        /* Fix block origin at zero. */
        this.pointShapeBlock.offset = new Vector2(0, 0)
        const blockCtx = this.pointShapeBlock.DefinitionContext()

        /* The block is the shape itself, centred on zero; the dot is excluded because the
         * instanced path draws it from the instance translations instead.
         */
        for (const entity of this._GeneratePointShapeEntities({x: 0, y: 0}, null,
                                                              ColorCode.BY_BLOCK, 0, false)) {
            this._ProcessEntity(entity, blockCtx)
        }
    }

    /** Geometry of one point display marker, as configured by $PDMODE and $PDSIZE.
     *
     * Shared by the two ways a marker is drawn: once at the origin for the instanced shape block,
     * and inline at the point's own position when the point is inside a block definition.
     *
     * @param {{x: number, y: number}} position Centre of the marker.
     * @param {?string} layer
     * @param {number} color
     * @param {?number} lineType
     * @param {Boolean} includeDot False for the shape block, whose dot comes from the instance
     *  translations instead -- that is what `scene.pointShapeHasDot` tells the renderer.
     * @returns {Generator<Entity>}
     */
    *_GeneratePointShapeEntities(position, layer, color, lineType, includeDot) {
        const markType = this.pdMode & PdMode.MARK_MASK
        if (markType === PdMode.DOT) {
            if (includeDot) {
                yield new Entity({
                    type: Entity.Type.POINTS,
                    vertices: [position],
                    layer, color, lineType
                })
            }
        } else if (markType !== PdMode.NONE) {
            const vertices = []
            this._CreatePointMarker(vertices, markType, position)
            yield new Entity({
                type: Entity.Type.LINE_SEGMENTS,
                vertices, layer, color, lineType
            })
        }

        if (this.pdMode & PdMode.SQUARE) {
            const r = this.pdSize * 0.5
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: [
                    {x: position.x - r, y: position.y + r},
                    {x: position.x + r, y: position.y + r},
                    {x: position.x + r, y: position.y - r},
                    {x: position.x - r, y: position.y - r}
                ],
                layer, color, lineType,
                shape: true
            })
        }
        if (this.pdMode & PdMode.CIRCLE) {
            const vertices = []
            this._GenerateArcVertices({vertices, center: position,
                                       radius: this.pdSize * 0.5,
                                       tessellationAngle: POINT_CIRCLE_TESSELLATION_ANGLE})
            yield new Entity({
                type: Entity.Type.POLYLINE, vertices,
                layer, color, lineType,
                shape: true
            })
        }
    }

    *_Decompose3DFace(entity, blockCtx) {
        yield *this._DecomposeFace(entity, entity.vertices, blockCtx, this.options.wireframeMesh)
    }

    *_DecomposeSolid(entity, blockCtx) {
        /* SOLID corners go in "Z" order: the third and the fourth are swapped against the outline,
         * which is the order 3DFACE uses.
         */
        const p = entity.points
        const vertices = p.length > 3 ? [p[0], p[1], p[3], p[2]] : p
        yield *this._DecomposeFace(entity, vertices, blockCtx, false)
    }

    /**
     * @param {object} entity
     * @param {Array<{x: number, y: number}>} vertices Three or four corners, in outline order. The
     *  fourth one may repeat one of the others, which makes the face a triangle.
     * @param {?BlockContext} blockCtx
     * @param {boolean} wireframe Yield the visible edges instead of the triangles.
     * @returns {Generator<Entity>}
     */
    *_DecomposeFace(entity, vertices, blockCtx, wireframe) {
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        const corners = vertices.slice(0, 4).map(v => new Vector2(v.x, v.y))
        if (corners.length < 3) {
            throw new Error(`Face with ${corners.length} corners`)
        }

        if (wireframe) {
            yield* this._GenerateFaceOutline(corners, entity.invisibleEdges ?? 0, layer, color)
            return
        }

        /* A repeated corner is left out. Across the outline from the one it repeats, it would give
         * the 0-2 or the 1-3 diagonal no length, and both triangles of that split no area.
         */
        const outline = corners.filter(
            (corner, i) => corners.findIndex(other => other.equals(corner)) === i)
        if (outline.length < 3) {
            return
        }
        const triangles = (outline.length == 4 ? SplitQuad(outline) : [[0, 1, 2]])
            .filter(t => Math.abs(DoubledSignedArea(...t.map(i => outline[i]))) > Number.EPSILON)
        if (triangles.length == 0) {
            return
        }

        /* A single triangle leaves a corner unused, which is not worth storing: a TIN is often
         * made of nothing but three-corner faces.
         */
        if (triangles.length == 1) {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: triangles[0].map(i => outline[i]), indices: [0, 1, 2], layer, color
            })
        } else {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: outline, indices: triangles.flat(), layer, color
            })
        }
    }

    *_DecomposeText(entity, blockCtx) {
        if (!this.textRenderer.canRender) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        const style = this._GetEntityTextStyle(entity)
        const fixedHeight = style?.fixedTextHeight === 0 ? null : style?.fixedTextHeight
        yield* this.textRenderer.Render({
            text: this._GetShownText(entity),
            fontSize: entity.textHeight ?? (fixedHeight ?? 1),
            startPos: entity.startPoint,
            endPos: entity.endPoint,
            rotation: entity.rotation,
            hAlign: entity.halign,
            vAlign: entity.valign,
            widthFactor: entity.xScale,
            color, layer
        })
    }

    *_DecomposeMText(entity, blockCtx) {
        if (!this.textRenderer.canRender) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)
        const style = this._GetEntityTextStyle(entity)
        const fixedHeight = style?.fixedTextHeight === 0 ? null : style?.fixedTextHeight
        const parser = this._ParseMText(entity, entity.text)

        let position = entity.position
        let rotation = entity.rotation
        let direction = entity.direction
        let transform = null
        const basis = OcsBasis(entity.extrusionDirection)
        if (basis) {
            /* The text plane is tilted. The insertion point and direction are in WCS, while a
             * rotation angle is measured from the OCS X axis. The text is laid out unrotated at
             * zero, and that layout frame is projected onto WCS XY.
             */
            let xAxis = null
            if (direction) {
                xAxis = new Vector3(direction.x, direction.y, direction.z ?? 0)
            }
            if (!xAxis || xAxis.lengthSq() === 0) {
                const angle = (rotation ?? 0) * Math.PI / 180
                xAxis = basis.ax.clone().multiplyScalar(Math.cos(angle))
                    .addScaledVector(basis.ay, Math.sin(angle))
            }
            xAxis.normalize()
            const yAxis = new Vector3().crossVectors(basis.az, xAxis)
            transform = new Matrix3().set(xAxis.x, yAxis.x, position.x,
                                          xAxis.y, yAxis.y, position.y,
                                          0, 0, 1)
            position = {x: 0, y: 0}
            rotation = 0
            direction = null
        }

        const renderEntities = this.textRenderer.RenderMText({
            formattedText: parser.GetContent(),
            // May still be overwritten by inline formatting codes
            fontSize: entity.height ?? fixedHeight,
            position, rotation, direction,
            attachment: entity.attachmentPoint,
            lineSpacing: entity.lineSpacing,
            width: entity.width,
            color, layer
        })
        if (!transform) {
            yield* renderEntities
            return
        }
        for (const renderEntity of renderEntities) {
            renderEntity.vertices = TransformVertices(renderEntity.vertices, transform)
            yield renderEntity
        }
    }

    /**
     * @param {object} entity Raw DXF DIMENSION entity.
     * @param {?BlockContext} blockCtx
     * @param {Boolean} reportInvalid Warn about geometry which cannot be laid out. Only the call
     *  which renders the dimension does, so that a dimension the font pre-scan also builds is not
     *  reported twice.
     * @returns {?LinearDimension} Dimension handler instance, null if not possible to create from
     * the provided entity.
     */
    _CreateLinearDimension(entity, blockCtx = null, reportInvalid = true) {
        const type = (entity.dimensionType || 0) & 0xf
        /* For now support linear dimensions only. */
        if (!IsLinearDimension(entity) || !entity.linearOrAngularPoint1 ||
            !entity.linearOrAngularPoint2 || !entity.anchorPoint) {

            return null
        }

        let style = null
        if (entity.hasOwnProperty("styleName")) {
            style = this.dimStyles.get(entity.styleName?.toUpperCase())
        }

        /* The definition points are in WCS while the layout is made in the dimension's OCS, like
         * the text midpoint, and taken to WCS along with everything else the entity produces.
         */
        const basis = OcsBasis(entity.extrusionDirection)
        const ToOcs = p => new Vector2().copy(basis ? WcsToOcs(basis, p) : p)

        const dim = new LinearDimension({
            p1: ToOcs(entity.linearOrAngularPoint1),
            p2: ToOcs(entity.linearOrAngularPoint2),
            anchor: ToOcs(entity.anchorPoint),
            isAligned: type == 1,
            angle: entity.angle,
            text: entity.text,
            FormatText: text => {
                const parser = this._ParseMText(entity, text)
                return {text: parser.GetLine(), widthFactor: parser.GetLineWidthFactor()}
            },
            textAnchor: entity.middleOfText ? new Vector2().copy(entity.middleOfText) : null,
            textRotation: entity.textRotation

        /* styleResolver */
        }, valueName => {
            if (DIM_TEXT_PLACE_VARS.has(valueName)) {
                return this._GetAnnotationStyleValue(valueName, entity)
            }
            const value = this._GetDimStyleValue(valueName, entity, style)
            if (DIM_COLOR_VARS.has(valueName)) {
                return this._ResolveDimStyleColor(value, entity, blockCtx)
            }
            return value

        /* textWidthCalculator */
        }, ({text, widthFactor}, fontSize) => {
            return this.textRenderer.GetLineWidth(text, fontSize, widthFactor)
        })

        if (!dim.IsValid()) {
            if (reportInvalid) {
                console.warn("Invalid dimension geometry detected for " + entity.handle)
            }
            return null
        }

        return dim
    }

    /** Resolve a DIMSTYLE color variable to an RGB value.
     *
     * DIMCLRD, DIMCLRE and DIMCLRT hold DXF *color numbers*, not colors: 0 is BYBLOCK, 256 is
     * BYLAYER and 1..255 index the ACI table. They default to 0. Using one directly as an RGB
     * value - which is what happened until 2026-09-16 - paints every synthesized dimension
     * 0x000000, and would turn a DIMCLRD of 1 ("red") into 0x000001.
     *
     * A dimension's geometry lives in a block, so BYBLOCK means the DIMENSION entity's own color.
     *
     * @param {?number} value Raw variable value.
     * @param {{}} entity The DIMENSION entity.
     * @param {?BlockContext} blockCtx
     * @returns {number} RGB value, or a ColorCode sentinel when inside a block definition, exactly
     *  as _GetEntityColor would return.
     */
    _ResolveDimStyleColor(value, entity, blockCtx) {
        if (value === null || value === undefined || value === 0) {
            /* BYBLOCK: the dimension's geometry takes the entity's color. */
            return this._GetEntityColor(entity, blockCtx)
        }
        if (value === 256) {
            const layerName = this._GetEntityLayer(entity, blockCtx)
            const layer = layerName !== null ? this.layers.get(layerName) : null
            if (layer) {
                return layer.color
            }
            return blockCtx ? ColorCode.BY_LAYER : 0
        }
        const color = colorTable[value]
        if (color === undefined) {
            console.warn(`Unrecognized dimension style color index: ${value}`)
            return this._GetEntityColor(entity, blockCtx)
        }
        return color
    }

    *_DecomposeDimension(entity, blockCtx) {
        if ((entity.block ?? null) !== null && this.blocks.has(entity.block)) {
            /* Dimension may have pre-rendered block attached. Then just render this block instead
             * of synthesizing dimension geometry from parameters.
             *
             * Create dummy INSERT entity. The block content is in the dimension's OCS, at the
             * elevation of its text midpoint.
             */
            const insert = {
                name: entity.block,
                position: {
                    x: 0, y: 0,
                    z: this._GetDimensionElevation(entity, OcsBasis(entity.extrusionDirection))
                },
                extrusionDirection: entity.extrusionDirection,
                layer: entity.layer,
                color: entity.color,
                colorIndex: entity.colorIndex
            }
            this._ProcessInsert(insert, blockCtx)
            return
        }

        /* https://ezdxf.readthedocs.io/en/stable/tutorials/linear_dimension.html
         * https://ezdxf.readthedocs.io/en/stable/tables/dimstyle_table_entry.html
         */

        if (!IsLinearDimension(entity)) {
            throw new Error("Dimension without the block which shows it")
        }
        const dim = this._CreateLinearDimension(entity, blockCtx)
        if (!dim) {
            return
        }

        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        const layout = dim.GenerateLayout()

        for (const line of layout.lines) {
            const vertices = [line.start, line.end]

            yield new Entity({
                type: Entity.Type.LINE_SEGMENTS,
                vertices,
                layer,
                color: line.color ?? color
            })
        }

        for (const triangle of layout.triangles) {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: triangle.vertices,
                indices: triangle.indices,
                layer,
                color: triangle.color ?? color
            })
        }

        if (this.textRenderer.canRender) {
            for (const text of layout.texts) {
                yield* this.textRenderer.Render({
                    text: text.text,
                    fontSize: text.size,
                    startPos: text.position,
                    rotation: text.angle,
                    widthFactor: text.widthFactor,
                    hAlign: HAlign.CENTER,
                    vAlign: VAlign.MIDDLE,
                    color: text.color ?? color,
                    layer
                })
            }
        }
    }


    /**
     * @param {Vector2[]} loop Loop vertices.
     * @param {number[] | null} result Resulting coordinates appended to this array.
     * @returns {number[]} Each pair of numbers form vertex coordinate. This format is required for
     *  `earcut` library.
     */
    _GetBoundaryLoopCoords(loop, result) {
        if (!result) {
            result = []
        }
        for (const v of loop) {
            result.push(v.x)
            result.push(v.y)
        }
        return result
    }

    *_DecomposeLeader(entity, blockCtx) {
        const layout = this._GetLeaderLayout(entity)
        if (!layout) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._ResolveDimStyleColor(this._GetLeaderColorIndex(entity), entity,
                                                 blockCtx)
        yield new Entity({
            type: Entity.Type.POLYLINE,
            vertices: layout.path,
            layer, color,
            lineType: this._GetLineType(entity, null, blockCtx)
        })
        if (layout.arrow?.shape) {
            yield* this._GenerateArrowHead(layout.arrow, layer, color)
        }
        for (const insert of this._GetImpliedInserts(entity)) {
            this._ProcessInsert(insert, blockCtx)
        }
    }

    /** @param {object} entity Raw DXF LEADER entity.
     * @returns {number} Color number of its lines, zero for BYBLOCK.
     */
    _GetLeaderColorIndex(entity) {
        return this._GetAnnotationStyleValue("DIMCLRD", entity) || (entity.blockColorIndex ?? 0)
    }

    /** Geometry of a leader. The rules are the ones GDAL found AutoCAD to follow
     * (`ogrdxf_leader.cpp`), since the specification says little about them.
     *
     * @param {object} entity Raw DXF LEADER entity.
     * @returns {?{path: Array<{x: number, y: number}>, arrow: ?LeaderArrow}} Null when there is
     *  nothing to draw.
     */
    _GetLeaderLayout(entity) {
        const points = DistinctNeighbours(entity.vertices)
        if (points.length < 2) {
            return null
        }
        const GetStyle = name => this._GetAnnotationStyleValue(name, entity)
        const hasText = entity.annotationType === 0
        let scale = GetStyle("DIMSCALE")
        if (scale === 0) {
            /* An annotative leader has the scale of its text. */
            scale = hasText && entity.annotationHeight > 0 && GetStyle("DIMTXT") > 0 ?
                entity.annotationHeight / GetStyle("DIMTXT") : 1
        }

        const arrow = entity.hasArrowHead === false ? null :
            this._PlaceArrowHead(points, GetStyle("DIMLDRBLK"), GetStyle("DIMASZ") * scale)

        const direction = entity.horizontalDirection ?? {x: 1, y: 0}
        const sign = entity.isHookLineReversed === false ? 1 : -1
        const endDirection = {x: direction.x * sign, y: direction.y * sign}

        const path = entity.isSpline ?
            this._InterpolateLeader(entity, entity, points, hasText ? endDirection : null) : points
        if (hasText && GetStyle("DIMTAD") > 0 && entity.annotationWidth > 0) {
            /* The text stands on the line, which goes on under it. */
            const end = path[path.length - 1]
            const length = GetStyle("DIMGAP") * scale + entity.annotationWidth
            path.push({
                x: end.x + endDirection.x * length,
                y: end.y + endDirection.y * length
            })
        }
        return {path, arrow}
    }

    /** @typedef {object} LeaderArrow
     * @property {{x: number, y: number}} position The point it marks.
     * @property {number} angle Direction from that point along the leader, in radians.
     * @property {number} size
     * @property {?ArrowHeadShape} shape Null for a block of the drawing.
     * @property {string} blockName
     */

    /** Place an arrowhead at the first point of a leader line, which is moved out of its way.
     * @param {Array<{x: number, y: number}>} points
     * @param {string} blockName
     * @param {number} size
     * @returns {?LeaderArrow} Null when there is no room for it on the first segment.
     */
    _PlaceArrowHead(points, blockName, size) {
        const [position, next] = points
        const dx = next.x - position.x
        const dy = next.y - position.y
        const length = Math.hypot(dx, dy)
        if (!(size > 0) || size > length / 2) {
            return null
        }
        let shape = GetArrowHeadShape(blockName)
        if (!shape && !this.blocks.has(blockName)) {
            shape = GetArrowHeadShape("")
        }
        points[0] = {
            x: position.x + dx / length * size * (shape?.length ?? 1),
            y: position.y + dy / length * size * (shape?.length ?? 1)
        }
        return {position, angle: Math.atan2(dy, dx), size, shape, blockName}
    }

    /** @param {LeaderArrow} arrow One with a built-in shape.
     * @param {?string} layer
     * @param {number} color
     * @returns {Generator<Entity>}
     */
    *_GenerateArrowHead({position, angle, size, shape}, layer, color) {
        const cos = Math.cos(angle) * size
        const sin = Math.sin(angle) * size
        const Place = p => ({
            x: position.x + p.x * cos - p.y * sin,
            y: position.y + p.x * sin + p.y * cos
        })
        for (const area of shape.areas) {
            const indices = []
            for (let i = 2; i < area.length; i++) {
                indices.push(0, i - 1, i)
            }
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: area.map(Place), indices, layer, color
            })
        }
        for (const line of shape.lines) {
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: line.points.map(Place),
                layer, color,
                shape: line.closed
            })
        }
    }

    /** @param {object} entity Raw DXF LEADER or MULTILEADER entity.
     * @param {object} line The one of its lines which is laid out, or the entity itself.
     * @param {Array<{x: number, y: number}>} points
     * @param {?{x: number, y: number}} endDirection Direction the curve ends in, by default the one
     *  of the last segment.
     * @returns {Array<{x: number, y: number}>}
     */
    _InterpolateLeader(entity, line, points, endDirection) {
        const Direction = (a, b) => ({x: b.x - a.x, y: b.y - a.y})
        const n = points.length
        points.forEach(p => CheckFinitePoint(p, "leader vertex"))
        if (this.isScanning) {
            return points
        }
        /* A leader is laid out for its lines and once more for its blocks. */
        if (!this.leaderPaths.has(line)) {
            this.leaderPaths.set(line, InterpolateFitPoints(
                points, Direction(points[0], points[1]),
                endDirection ?? Direction(points[n - 2], points[n - 1]),
                this._GetSubdivisions(entity, n, LEADER_SPLINE_SUBDIVISION)))
        }
        return this.leaderPaths.get(line).map(([x, y]) => ({x, y}))
    }

    /** @param {object} entity Raw DXF entity of a curve.
     * @param {number} numPoints Points it is given.
     * @param {number} wanted Segments between two of them for a smooth one.
     * @returns {number} Less when the curves of the drawing have used up what there is for them.
     *  Such a one counts as skipped, since it is not shown as it should be.
     */
    _GetSubdivisions(entity, numPoints, wanted) {
        const left = Math.floor((MAX_CURVE_POINTS - this.numCurvePoints) / numPoints)
        const subdivisions = Math.min(Math.max(left, 1), wanted)
        this.numCurvePoints += numPoints * subdivisions
        if (subdivisions < wanted && !this.coarseCurves.has(entity)) {
            if (this.coarseCurves.size === 0) {
                console.warn("Curves drawn with fewer points than they need, the first is " +
                             `${entity.type} ${entity.handle}`)
            }
            this.coarseCurves.add(entity)
            this.numEntitiesSkipped++
        }
        return subdivisions
    }

    /** @returns {object} What the entities drawn so far have used up and left out. */
    _GetTotals() {
        const {numCurvePoints, numCopies, numEntitiesSkipped, coarseCurves} = this
        return {numCurvePoints, numCopies, numEntitiesSkipped, coarseCurves: [...coarseCurves]}
    }

    /** @param {object} totals What _GetTotals() returned before what is not to be counted. */
    _SetTotals({coarseCurves, ...totals}) {
        Object.assign(this, totals)
        this.coarseCurves = new Set(coarseCurves)
    }

    *_DecomposeTolerance(entity, blockCtx) {
        const font = this._GetTextFont(entity)
        if (!this.textRenderer.canRender && GetToleranceTexts(entity.text, font).length > 0) {
            /* A frame must not be shown without its values. */
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const GetColor = name => this._ResolveDimStyleColor(
            this._GetAnnotationStyleValue(name, entity), entity, blockCtx)
        const frameColor = GetColor("DIMCLRD")
        const color = GetColor("DIMCLRT")
        const size = this._GetAnnotationStyleValue("DIMTXT", entity) *
            (this._GetAnnotationStyleValue("DIMSCALE", entity) || 1)

        const widthFactor = this._GetStyleWidthFactor(entity)
        const layout = LayOutTolerance(
            entity.text, text => this.textRenderer.GetLineWidth(text, size, widthFactor) / size,
            font)
        const transform = this._GetToleranceTransform(entity)
        const PlaceLine = (points, color) => new Entity({
            type: Entity.Type.POLYLINE,
            vertices: TransformVertices(points.map(([x, y]) => ({x: x * size, y: y * size})),
                                        transform),
            layer, color
        })
        for (const points of layout.frame) {
            yield PlaceLine(points, frameColor)
        }
        for (const points of layout.lines) {
            yield PlaceLine(points, color)
        }
        for (const points of layout.areas) {
            const {vertices} = PlaceLine(points, color)
            yield new Entity({
                type: Entity.Type.TRIANGLES, vertices, indices: [0, 1, 2], layer, color
            })
        }
        for (const {text, x, y} of layout.texts) {
            for (const glyph of this.textRenderer.Render({
                text,
                fontSize: size,
                startPos: {x: x * size, y: (y - 0.5) * size},
                widthFactor,
                hAlign: HAlign.LEFT,
                vAlign: VAlign.BASELINE,
                color, layer
            })) {
                glyph.vertices = TransformVertices(glyph.vertices, transform)
                yield glyph
            }
        }
    }

    /** @param {object} entity Raw DXF TOLERANCE entity. Its position and direction are in WCS.
     * @returns {Matrix3} Transform of its plane, with X along the frame, to WCS XY.
     */
    _GetToleranceTransform(entity) {
        CheckFinitePoint(entity.position, "insertion point")
        const xAxis = new Vector3(entity.direction?.x ?? 1, entity.direction?.y ?? 0,
                                  entity.direction?.z ?? 0)
        if (xAxis.lengthSq() === 0) {
            xAxis.set(1, 0, 0)
        }
        xAxis.normalize()
        const zAxis = OcsBasis(entity.extrusionDirection)?.az ?? new Vector3(0, 0, 1)
        const yAxis = new Vector3().crossVectors(zAxis, xAxis)
        return new Matrix3().set(xAxis.x, yAxis.x, entity.position.x,
                                 xAxis.y, yAxis.y, entity.position.y,
                                 0, 0, 1)
    }

    /** A line without an end, or without a start either, cut to the bounds of the drawing. In a
     * block there are none to cut it to, and it is left out.
     */
    *_DecomposeEndlessLine(entity, blockCtx) {
        const {position, direction, type} = entity
        if (blockCtx || !this.bounds || !position || !direction) {
            return
        }
        const length = Math.hypot(direction.x, direction.y)
        /* Room for what programs round: one along the edge is not to be cut off by it. */
        const margin = ENDLESS_LINE_TOLERANCE * Math.max(
            ...Object.values(this.bounds).map(Math.abs), 1)
        let start = type === "RAY" ? 0 : -Infinity
        let end = Infinity
        for (const [axis, min, max] of [["x", this.bounds.minX, this.bounds.maxX],
                                        ["y", this.bounds.minY, this.bounds.maxY]]) {
            if (Math.abs(direction[axis]) <= ENDLESS_LINE_TOLERANCE * length) {
                if (position[axis] < min - margin || position[axis] > max + margin) {
                    return
                }
                continue
            }
            const a = (min - position[axis]) / direction[axis]
            const b = (max - position[axis]) / direction[axis]
            start = Math.max(start, Math.min(a, b))
            end = Math.min(end, Math.max(a, b))
        }
        if (!(start < end) || end === Infinity) {
            return
        }
        yield new Entity({
            type: Entity.Type.LINE_SEGMENTS,
            vertices: [start, end].map(t => ({
                x: Math.min(Math.max(position.x + direction.x * t, this.bounds.minX),
                            this.bounds.maxX),
                y: Math.min(Math.max(position.y + direction.y * t, this.bounds.minY),
                            this.bounds.maxY)
            })),
            layer: this._GetEntityLayer(entity, blockCtx),
            color: this._GetEntityColor(entity, blockCtx),
            lineType: this._GetLineType(entity, null, blockCtx)
        })
    }

    /** The edges of the mesh as it is stored. A smooth one is shown by a CAD program with each face
     * cut into smaller ones, which is not done here.
     */
    *_DecomposeMesh(entity, blockCtx) {
        const edges = new Map()
        for (const face of SplitFaces(entity.faceList ?? [])) {
            face.forEach((a, i) => {
                const b = face[(i + 1) % face.length]
                edges.set(a < b ? `${a} ${b}` : `${b} ${a}`, [a, b])
            })
        }
        const vertices = Array.from(edges.values()).flat().map(i => {
            CheckFinitePoint(entity.vertices[i], "mesh vertex")
            return entity.vertices[i]
        })
        if (vertices.length > 0) {
            yield new Entity({
                type: Entity.Type.LINE_SEGMENTS,
                vertices,
                layer: this._GetEntityLayer(entity, blockCtx),
                color: this._GetEntityColor(entity, blockCtx)
            })
        }
    }

    *_DecomposeMultiLine(entity, blockCtx) {
        const style = this.multiLineStyles.get(entity.styleHandle)
        const layer = this._GetEntityLayer(entity, blockCtx)
        for (const {points, element} of LayOutMultiLine(entity, style)) {
            const {colorIndex, lineType} = style?.elements[element] ?? {}
            const isLineTypeOfEntity = !lineType || lineType.toUpperCase() === "BYBLOCK"
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: points,
                layer,
                color: this._ResolveDimStyleColor(colorIndex, entity, blockCtx),
                lineType: this._GetLineType(
                    isLineTypeOfEntity ? entity : {...entity, lineType}, null, blockCtx)
            })
        }
    }

    /** Get the blocks an entity shows without being an INSERT.
     * @param {object} entity Raw DXF entity.
     * @returns {object[]} An INSERT for each of them.
     */
    _GetImpliedInserts(entity) {
        if (IsMultiLeader(entity)) {
            return this._GetMultiLeaderInserts(entity)
        }
        if (entity.type === "ACAD_TABLE") {
            /* The program which wrote the file has laid the table out in a block. */
            const {block, position, direction, extrusionDirection, layer} = entity
            return this.blocks.has(block) && position ? [{
                type: "INSERT", name: block, position, extrusionDirection, layer,
                rotation: direction ? Math.atan2(direction.y, direction.x) * 180 / Math.PI : 0,
                color: entity.color, colorIndex: entity.colorIndex
            }] : []
        }
        if (entity.type !== "LEADER") {
            return []
        }
        const arrow = this._GetLeaderLayout(entity)?.arrow
        if (!arrow || arrow.shape) {
            return []
        }
        const colorIndex = this._GetLeaderColorIndex(entity)
        return [this._CreateArrowHeadInsert(arrow, {
            layer: entity.layer,
            colorIndex: colorIndex === 0 ? entity.colorIndex : colorIndex,
            color: colorIndex === 0 ? entity.color : colorTable[colorIndex]
        })]
    }

    /** The entity holds the outcome of its style, with every point where it belongs, so the style
     * is not needed.
     */
    *_DecomposeMultiLeader(entity, blockCtx) {
        if (!entity.context) {
            throw new Error("Multileader without geometry")
        }
        if (entity.context.scale === 0) {
            return
        }
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetMultiLeaderLineType(entity, blockCtx)
        for (const {segments, arrow, color: rawColor} of this._GetMultiLeaderLines(entity)) {
            const color = this._ResolveRawColor(rawColor, entity, blockCtx)
            for (const vertices of segments) {
                yield new Entity({
                    type: Entity.Type.POLYLINE,
                    vertices, layer, color, lineType
                })
            }
            if (arrow?.shape) {
                yield* this._GenerateArrowHead(arrow, layer, color)
            }
        }
        for (const insert of this._GetMultiLeaderInserts(entity, blockCtx)) {
            this._ProcessInsert(insert, blockCtx)
        }
        if (entity.block) {
            if (!this.blocks.has(this.blockNames.get(entity.block.handle))) {
                /* What there is of it is drawn all the same. */
                this.numEntitiesSkipped++
                console.warn(`Unresolved block ${entity.block.handle} of multileader ` +
                             `${entity.handle}`)
            }
            yield* this._GenerateMultiLeaderAttributes(entity, blockCtx)
        }
        if (entity.text?.content && entity.text.position && this.textRenderer.canRender) {
            const text = Array.from(this._DecomposeMText({
                text: entity.text.content,
                styleHandle: entity.text.styleHandle,
                layer: entity.layer,
                color: this._ResolveRawColor(entity.text.color, entity, blockCtx),
                position: entity.text.position,
                direction: entity.text.direction,
                height: entity.context.textHeight,
                width: (entity.text.width ?? 0) * (entity.context.scale ?? 1),
                lineSpacing: entity.text.lineSpacing,
                attachmentPoint: entity.text.alignment,
                extrusionDirection: entity.text.extrusionDirection
            }, blockCtx))
            yield* text
            yield* this._GenerateMultiLeaderTextLines(entity, text, layer, lineType, blockCtx)
        }
    }

    /** @typedef {object} MultiLeaderLine
     * @property {Array<Array<{x: number, y: number}>>} segments Points of its parts, of which there
     *  are several when it has breaks.
     * @property {?LeaderArrow} arrow
     * @property {?number} color Color as a multileader holds it.
     */

    /** @param {object} entity Raw DXF MULTILEADER entity.
     * @returns {MultiLeaderLine[]}
     */
    _GetMultiLeaderLines(entity) {
        const result = []
        const isSpline = entity.leaderType === 2
        if (entity.leaderType === 0) {
            return result
        }
        for (const leader of entity.leaders) {
            const last = leader.lastPoint
            if (!last) {
                continue
            }
            const direction = Normalize(leader.doglegDirection)
            const length = leader.isVertical ? 0 : leader.doglegLength ?? 0
            const end = {
                x: last.x + (direction?.x ?? 0) * length,
                y: last.y + (direction?.y ?? 0) * length
            }
            /* Without a landing the lines end where it would. */
            const hasDogleg = entity.hasDogleg !== false && !isSpline
            const landing = hasDogleg ? last : end
            for (const line of leader.lines) {
                const points = DistinctNeighbours([...line.vertices, landing])
                if (points.length < 2) {
                    continue
                }
                const handle = entity.arrowHeads.get(line.index) ?? entity.arrowHeadHandle
                const arrow = this._PlaceArrowHead(points, this.blockNames.get(handle) ?? "",
                                                   entity.context.arrowHeadSize)
                const color = IsRawByBlock(line.color) ? entity.leaderColor : line.color
                const segments = isSpline ?
                    [this._InterpolateLeader(entity, line, points,
                                             entity.text ? direction : null)] :
                    SplitByBreaks(points, line.breaks)
                result.push({segments, arrow, color})
            }
            if (hasDogleg && length > 0 && direction) {
                result.push({
                    segments: SplitByBreaks([last, end],
                                            leader.breaks.map(b => ({...b, segment: 0}))),
                    arrow: null,
                    color: entity.leaderColor
                })
            }
        }
        return result
    }

    /** @param {object} entity Raw DXF MULTILEADER entity.
     * @param {?BlockContext} blockCtx
     * @returns {object[]} An INSERT for its content and each arrowhead which is a block.
     */
    _GetMultiLeaderInserts(entity, blockCtx = null) {
        if (!entity.context || entity.context.scale === 0) {
            return []
        }
        const inserts = this._GetMultiLeaderLines(entity)
            .filter(({arrow}) => arrow && !arrow.shape)
            .map(({arrow, color}) => this._CreateArrowHeadInsert(arrow, {
                layer: entity.layer,
                color: this._ResolveRawColor(color, entity, blockCtx)
            }))
        const {block} = entity
        const name = this.blockNames.get(block?.handle)
        if (name !== undefined && block.position) {
            const basis = OcsBasis(block.extrusionDirection)
            inserts.push({
                type: "INSERT",
                name,
                layer: entity.layer,
                color: this._ResolveRawColor(block.color, entity, blockCtx),
                /* Unlike the one of an INSERT, it is in WCS. */
                position: basis ? WcsToOcs(basis, block.position) : block.position,
                extrusionDirection: block.extrusionDirection,
                ...GetBlockPlacement(block)
            })
        }
        return inserts
    }

    /** @param {object} entity Raw DXF MULTILEADER entity.
     * @param {?BlockContext} blockCtx
     * @returns {Array<{template: object, text: string}>} Values it gives to the attributes of its
     *  block which are to be seen, each with the ATTDEF it stands in for. That one is on the layer
     *  of the multileader where it takes the one of the insert.
     */
    _GetMultiLeaderAttributes(entity, blockCtx = null) {
        const block = this.blocks.get(this.blockNames.get(entity.block?.handle))
        return (block?.data.entities ?? [])
            .filter(({type}) => type === "ATTDEF")
            .map(template => ({
                template: IsInheritedLayer(template.layer) ?
                    {...template, layer: entity.layer} : template,
                text: entity.attributes.get(template.handle)
            }))
            .filter(({template, text}) => text && this._FilterEntity(template, blockCtx))
    }

    /** Render the values a multileader gives to the attributes of its block, such as the number in
     * a balloon. The block has a template for each.
     */
    *_GenerateMultiLeaderAttributes(entity, blockCtx) {
        const name = this.blockNames.get(entity.block.handle)
        const block = this.blocks.get(name)
        if (!block || !this.textRenderer.canRender) {
            return
        }
        const insert = this._GetMultiLeaderInserts(entity, blockCtx).at(-1)
        const transform = block.DefinitionContext().GetInsertionTransform(insert)
        for (const {template, text} of this._GetMultiLeaderAttributes(entity, blockCtx)) {
            const isColorOfInsert = template.colorIndex === 0
            for (const glyph of this.textRenderer.Render({
                text: this._GetShownText(template, text),
                fontSize: template.textHeight ?? 1,
                startPos: template.startPoint,
                endPos: template.endPoint,
                rotation: template.rotation,
                widthFactor: template.scale,
                hAlign: template.horizontalJustification,
                vAlign: template.verticalJustification,
                color: isColorOfInsert ? insert.color : this._GetEntityColor(template, blockCtx),
                layer: this._GetEntityLayer(template, blockCtx)
            })) {
                glyph.vertices = TransformVertices(glyph.vertices, transform)
                yield glyph
            }
        }
    }

    /** Render the lines which belong to the text of a multileader: its frame, and the line under or
     * over it which goes on from the leader.
     * @param {object} entity Raw DXF MULTILEADER entity.
     * @param {Entity[]} text Glyphs of the text.
     */
    *_GenerateMultiLeaderTextLines(entity, text, layer, lineType, blockCtx) {
        const {position} = entity.text
        const xAxis = Normalize(entity.text.direction) ?? {x: 1, y: 0}
        const yAxis = {x: -xAxis.y, y: xAxis.x}
        const Place = (x, y) => ({
            x: position.x + x * xAxis.x + y * yAxis.x,
            y: position.y + x * xAxis.y + y * yAxis.y
        })
        const Project = p => {
            const dx = p.x - position.x
            const dy = p.y - position.y
            return {x: dx * xAxis.x + dy * xAxis.y, y: dx * yAxis.x + dy * yAxis.y}
        }
        const box = {left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity}
        for (const glyph of text) {
            for (const {x, y} of glyph.vertices.map(Project)) {
                box.left = Math.min(box.left, x)
                box.right = Math.max(box.right, x)
                box.bottom = Math.min(box.bottom, y)
                box.top = Math.max(box.top, y)
            }
        }
        if (!(box.right > box.left)) {
            return
        }
        const color = this._ResolveRawColor(entity.leaderColor, entity, blockCtx)
        if (entity.hasTextFrame) {
            const gap = Math.abs(entity.context.landingGap ?? 0)
            const left = box.left - gap, right = box.right + gap
            const bottom = box.bottom - gap, top = box.top + gap
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: [Place(left, bottom), Place(right, bottom), Place(right, top),
                           Place(left, top)],
                layer,
                color: this._ResolveRawColor(entity.text.color, entity, blockCtx),
                shape: true
            })
        }
        if (entity.leaderType === 0) {
            return
        }
        for (const leader of entity.leaders) {
            if (!leader.lastPoint) {
                continue
            }
            let start, end
            if (leader.isVertical) {
                const {x, y} = Project(leader.lastPoint)
                const attachment = y > (box.bottom + box.top) / 2 ?
                    entity.topAttachment : entity.bottomAttachment
                if (attachment !== OVERLINE_ATTACHMENT) {
                    continue
                }
                const halfWidth = (box.right - box.left) / 2
                start = Place(x - halfWidth, y)
                end = Place(x + halfWidth, y)
            } else {
                const direction = Normalize(leader.doglegDirection) ?? {x: 0, y: 0}
                const length = leader.doglegLength ?? 0
                start = {
                    x: leader.lastPoint.x + direction.x * length,
                    y: leader.lastPoint.y + direction.y * length
                }
                const {x, y} = Project(start)
                const isOnLeft = x < (box.left + box.right) / 2
                const attachment = isOnLeft ? entity.leftAttachment : entity.rightAttachment
                if (!UNDERLINE_ATTACHMENTS.has(attachment)) {
                    continue
                }
                end = Place(isOnLeft ? box.right : box.left, y)
            }
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: [start, end],
                layer, color, lineType
            })
        }
    }

    _GetMultiLeaderLineType(entity, blockCtx) {
        const name = this.lineTypeNames.get(entity.leaderLineTypeHandle)
        const isOfEntity = !name || name.toUpperCase() === "BYBLOCK"
        return this._GetLineType(isOfEntity ? entity : {...entity, lineType: name}, null, blockCtx)
    }

    /** Resolve a color as multileaders hold it: how it is meant in the high byte, the color below.
     * @param {?number} value
     * @param {object} entity The entity BYBLOCK and BYLAYER refer to.
     * @param {?BlockContext} blockCtx
     * @returns {number} RGB value, or a ColorCode sentinel, exactly as _GetEntityColor() returns.
     */
    _ResolveRawColor(value, entity, blockCtx) {
        switch ((value ?? RAW_BY_BLOCK) >>> 24) {
        case 0xc0:
            return this._ResolveDimStyleColor(256, entity, blockCtx)
        case 0xc2:
            return value & 0xffffff
        case 0xc3:
            return this._ResolveDimStyleColor(value & 0xff, entity, blockCtx)
        default:
            return this._GetEntityColor(entity, blockCtx)
        }
    }

    /** @param {LeaderArrow} arrow One which is a block of the drawing. It points along +X, away
     *  from the leader.
     * @param {object} properties Common properties of the INSERT.
     * @returns {object} The INSERT.
     */
    _CreateArrowHeadInsert(arrow, properties) {
        return {
            type: "INSERT",
            name: arrow.blockName,
            position: arrow.position,
            rotation: arrow.angle * 180 / Math.PI + 180,
            xScale: arrow.size,
            yScale: arrow.size,
            ...properties
        }
    }

    *_DecomposeHatch(entity, blockCtx) {
        const boundaryLoops = this._GetHatchBoundaryLoops(entity)
        if (boundaryLoops.length == 0) {
            console.warn("HATCH entity with empty boundary loops array " +
                "(perhaps some loop types are not implemented yet)")
            return
        }

        const style = entity.hatchStyle ?? 0
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        let filteredBoundaryLoops = null

        /* Make external loop first, outermost the second, all the rest in arbitrary order. Now is
         * required only for solid infill.
         */
        boundaryLoops.sort((a, b) => {
            if (a.isExternal != b.isExternal) {
                return a.isExternal ? -1 : 1
            }
            if (a.isOutermost != b.isOutermost) {
                return a.isOutermost ? -1 : 1
            }
            return 0
        })

        if (style == HatchStyle.THROUGH_ENTIRE_AREA) {
            /* Leave external loops only. A hatch can have several of them - the inner structure is
             * what this style ignores, not the other outlines.
             */
            filteredBoundaryLoops = []
            for (const loop of boundaryLoops) {
                if (loop.isExternal) {
                    filteredBoundaryLoops.push(loop.vertices)
                }
            }
            if (filteredBoundaryLoops.length == 0) {
                filteredBoundaryLoops = null
            }

        } else if (style == HatchStyle.OUTERMOST) {
            /* Leave external and outermost loop. */
            filteredBoundaryLoops = []
            for (const loop of boundaryLoops) {
                if (loop.isExternal || loop.isOutermost) {
                    filteredBoundaryLoops.push(loop.vertices)
                }
            }
            if (filteredBoundaryLoops.length == 0) {
                filteredBoundaryLoops = null
            }
        }

        if (!filteredBoundaryLoops) {
            /* Fall-back to full list. */
            filteredBoundaryLoops = boundaryLoops.map(loop => loop.vertices)
        }

        const calc = new HatchCalculator(filteredBoundaryLoops, style)

        if (entity.isSolid) {
            /* Each region is triangulated on its own: the loops of one hatch may well be disjoint
             * areas rather than a single contour with its islands.
             */
            for (const {contour, holes} of calc.GetSolidRegions()) {
                const coords = this._GetBoundaryLoopCoords(contour)
                const vertices = [...contour]
                const holeIndices = []
                for (const hole of holes) {
                    holeIndices.push(coords.length / 2)
                    this._GetBoundaryLoopCoords(hole, coords)
                    vertices.push(...hole)
                }
                const indices = earcut(coords, holeIndices)
                if (indices.length == 0) {
                    continue
                }
                yield new Entity({
                    type: Entity.Type.TRIANGLES,
                    vertices, indices, layer, color
                })
            }
            return
        }

        let pattern = null
        if (entity.definitionLines) {
            pattern = new Pattern(entity.definitionLines, entity.patternName, false)
        }
        /* QCAD embeds a single 45 degree solid line into every hatch it exports, whatever the
         * pattern is named, so a definition of that shape may be a placeholder for the named
         * pattern - but it may equally be the truth, because ANSI31 is that line. Only the named
         * pattern can tell the two apart, and where it agrees the embedded copy is the one to
         * keep: it records the spacing the hatch was actually drawn at, while the registry's has
         * still to be scaled, and `$MEASUREMENT` says by how much and is wrong by a factor of 25.4
         * in six of the drawings in test-data/.
         */
        if ((pattern == null || pattern.isQcadDefault) && entity.patternName) {
            const _pattern = LookupPattern(entity.patternName, this.isMetric)
            if (!_pattern) {
                console.log(`Hatch pattern with name ${entity.patternName} not found ` +
                            `(metric: ${this.isMetric})`)
            } else if (pattern == null || pattern.ContradictsNamedPattern(_pattern)) {
                pattern = _pattern
            }
        }
        if (pattern == null) {
            pattern = LookupPattern("ANSI31")
        }

        if (!pattern) {
            return
        }

        const seedPoints = entity.seedPoints ? entity.seedPoints : [{x: 0, y: 0}]

        for (const seedPoint of seedPoints) {

            /* Seems pattern transform is not applied at all if using lines definition embedded into
             * HATCH entity (according to observation of AutoDesk viewer behavior).
             */
            const patTransform = pattern.offsetInLineSpace ? calc.GetPatternTransform({
                seedPoint,
                angle: entity.patternAngle,
                scale: entity.patternScale
            }) : new Matrix3()

            for (const line of pattern.lines) {
                yield* this._DecomposeHatchPatternLine(line, calc, patTransform,
                                                       pattern.offsetInLineSpace,
                                                       {layer, color})
            }
        }
    }

    /**
     * Generate segments for one line of a hatch pattern. The pattern line defines a whole family
     * of parallel lines, each one `offset` further than the previous one; this covers the part of
     * the family which intersects the hatch bounding box.
     * @param {Object} line Pattern line definition.
     * @param {HatchCalculator} calc
     * @param {Matrix3} patTransform Pattern transform, identity matrix when the pattern is taken
     *  from the lines definition embedded into the HATCH entity.
     * @param {Boolean} offsetInLineSpace Pattern offsets are already rotated by the line angle.
     * @param {Object} renderParams `layer` and `color` for produced entities.
     */
    *_DecomposeHatchPatternLine(line, calc, patTransform, offsetInLineSpace, renderParams) {
        let offsetX
        let offsetY
        if (offsetInLineSpace) {
            offsetX = line.offset.x
            offsetY = line.offset.y
        } else {
            const sin = Math.sin(-(line.angle ?? 0))
            const cos = Math.cos(-(line.angle ?? 0))
            offsetX = line.offset.x * cos - line.offset.y * sin
            offsetY = line.offset.x * sin + line.offset.y * cos
        }

        /* Normalize offset so that Y is always non-negative. Inverting offset vector direction
         * does not change lines positions.
         */
        if (offsetY < 0) {
            offsetY = -offsetY
            offsetX = -offsetX
        }

        const lineTransform = calc.GetLineTransform({
            patTransform,
            basePoint: line.base,
            angle: line.angle ?? 0
        })

        const bbox = calc.GetBoundingBox(lineTransform)
        const margin = (bbox.max.x - bbox.min.x) * 0.05

        /* First determine range of line indices. Line with index 0 goes through base point
         * (which is [0; 0] in line coordinates system). Line with index `n`` starts in `n`
         * offset vectors added to the base point.
         */
        let minLineIdx, maxLineIdx
        if (offsetY == 0) {
            /* Degenerated to single line. */
            minLineIdx = 0
            maxLineIdx = 0
        } else {
            minLineIdx = Math.ceil(bbox.min.y / offsetY)
            maxLineIdx = Math.floor(bbox.max.y / offsetY)
        }

        if (!IsCountable(minLineIdx, maxLineIdx) || maxLineIdx - minLineIdx > MAX_HATCH_LINES) {
            console.warn("Too many lines produced by hatching pattern")
            return
        }

        let dashPatLength
        if (line.dashes && line.dashes.length > 1) {
            dashPatLength = 0
            for (const dash of line.dashes) {
                if (dash < 0) {
                    dashPatLength -= dash
                } else {
                    dashPatLength += dash
                }
            }
        } else {
            dashPatLength = null
        }

        const ocsTransform = lineTransform.clone().invert()

        for (let lineIdx = minLineIdx; lineIdx <= maxLineIdx; lineIdx++) {
            yield* this._DecomposeHatchLine(line.dashes, calc, {
                y: lineIdx * offsetY,
                xBase: lineIdx * offsetX,
                xStart: bbox.min.x - margin,
                xEnd: bbox.max.x + margin,
                ocsTransform,
                dashPatLength
            }, renderParams)
        }
    }

    /**
     * Generate segments for a single line of a hatch pattern line family, clipping it against the
     * boundary loops and applying the dash pattern if there is one.
     * @param {?number[]} dashes Dash pattern of the pattern line, negative values are spaces.
     * @param {HatchCalculator} calc
     * @param {Object} lineParams Position of the line in line space (`y`, `xBase`, `xStart`,
     *  `xEnd`), `ocsTransform` back into OCS, and `dashPatLength` (null for a solid line).
     * @param {Object} renderParams `layer` and `color` for produced entities.
     */
    *_DecomposeHatchLine(dashes, calc, {y, xBase, xStart, xEnd, ocsTransform, dashPatLength},
                         {layer, color}) {

        const lineLength = xEnd - xStart
        const start = new Vector2(xStart, y).applyMatrix3(ocsTransform)
        const end = new Vector2(xEnd, y).applyMatrix3(ocsTransform)
        const lineVec = end.clone().sub(start)
        const clippedSegments = calc.ClipLine([start, end])

        function GetParam(x) {
            return (x - xStart) / lineLength
        }

        function RenderSegment(seg) {
            const p1 = lineVec.clone().multiplyScalar(seg[0]).add(start)
            const p2 = lineVec.clone().multiplyScalar(seg[1]).add(start)
            if (seg[1] - seg[0] <= Number.EPSILON) {
                return new Entity({
                    type: Entity.Type.POINTS,
                    vertices: [p1],
                    layer, color
                })
            }
            return new Entity({
                type: Entity.Type.LINE_SEGMENTS,
                vertices: [p1, p2],
                layer, color
            })
        }

        /** Clip segment against `clippedSegments`. */
        function *ClipSegment(segStart, segEnd) {
            for (const seg of clippedSegments) {
                if (seg[0] >= segEnd) {
                    return
                }
                if (seg[1] <= segStart) {
                    continue
                }
                const _start = Math.max(segStart, seg[0])
                const _end = Math.min(segEnd, seg[1])
                yield [_start, _end]
                segStart = _end
            }
        }

        if (dashPatLength === null) {
            /* Single solid line. */
            for (const seg of clippedSegments) {
                yield RenderSegment(seg)
            }
            return
        }

        /* Determine range for segment indices. One segment is one full sequence of dashes. */
        const minSegIdx = Math.floor((xStart - xBase) / dashPatLength)
        const maxSegIdx = Math.floor((xEnd - xBase) / dashPatLength)
        if (!IsCountable(minSegIdx, maxSegIdx) || maxSegIdx - minSegIdx >= MAX_HATCH_SEGMENTS) {
            console.warn("Too many segments produced by hatching pattern line")
            return
        }

        for (let segIdx = minSegIdx; segIdx <= maxSegIdx; segIdx++) {
            let segStartParam = GetParam(xBase + segIdx * dashPatLength)

            for (let dashLength of dashes) {
                const isSpace = dashLength < 0
                if (isSpace) {
                    dashLength = -dashLength
                }
                const dashLengthParam = dashLength / lineLength
                if (!isSpace) {
                    for (const seg of ClipSegment(segStartParam,
                                                  segStartParam + dashLengthParam)) {
                        yield RenderSegment(seg)
                    }
                }
                segStartParam += dashLengthParam
            }
        }
    }

    /**
     * @typedef {Object} HatchBoundaryLoop
     * @property {Vector2[]} vertices List of points in OCS coordinates.
     * @property {Boolean} isExternal
     * @property {Boolean} isOutermost
     */

    /** @returns {HatchBoundaryLoop[]} Each loop is a list of points in OCS coordinates. */
    _GetHatchBoundaryLoops(entity) {
        if (!entity.boundaryLoops) {
            return []
        }

        const result = []

        const AddPoints = (vertices, points) => {
            const n = points.length
            if (n == 0) {
                return
            }
            if (vertices.length == 0) {
                vertices.push(points[0])
            } else {
                const lastPt = vertices[vertices.length - 1]
                if (lastPt.x != points[0].x || lastPt.y != points[0].y) {
                    vertices.push(points[0])
                }
            }
            for (let i = 1; i < n; i++) {
                vertices.push(points[i])
            }
        }

        for (const loop of entity.boundaryLoops) {
            /* A textbox path (group 92 bit 8) is the bounding box of a text entity the
             * associative hatch was created from, not a piece of its outline: AutoCAD writes one
             * per label in the boundary set, and hatching them paints a rectangle wherever that
             * label happens to sit. They are marked external like a real outline, so the style
             * filters below keep them. ezdxf ignores them when building hatch paths
             * (`filter_text_boxes`) and the Autodesk viewer shows no such rectangles; that they
             * may be the box of text *inside* the hatch, where island detection would want them
             * as holes, does not change what they are - a text box is never a fill area.
             */
            if (loop.isTextbox) {
                continue
            }

            const vertices = []

            if (loop.type & 2) {
                /* Polyline. */
                for (let vtxIdx = 0; vtxIdx < loop.polyline.vertices.length; vtxIdx++) {
                    const vtx = loop.polyline.vertices[vtxIdx]
                    if ((vtx.bulge ?? 0) == 0) {
                        vertices.push(new Vector2(vtx.x, vtx.y))
                    } else {
                        const prevVtx = loop.polyline.vertices[vtxIdx == 0 ?
                            loop.polyline.vertices.length - 1 : vtxIdx - 1]
                        if ((prevVtx.bulge ?? 0) == 0) {
                            /* Start vertex is not produced by _GenerateBulgeVertices(). */
                            vertices.push(new Vector2(vtx.x, vtx.y))
                        }
                        const nextVtx = loop.polyline.vertices[
                            vtxIdx == loop.polyline.vertices.length - 1 ? 0 : vtxIdx + 1]
                        this._GenerateBulgeVertices(vertices, vtx, nextVtx, vtx.bulge)
                    }
                }

            } else if (loop.edges && loop.edges.length > 0) {
                for (const edge of loop.edges) {
                    switch (edge.type) {
                    case 1:
                        /* Line segment. */
                        AddPoints(vertices, [new Vector2(edge.start.x, edge.start.y),
                                             new Vector2(edge.end.x, edge.end.y)])
                        break
                    case 2: {
                        /* Circular arc. */
                        const arcVertices = []
                        this._GenerateArcVertices({
                            vertices: arcVertices,
                            center: edge.start,
                            radius: edge.radius,
                            startAngle: edge.startAngle,
                            endAngle: edge.endAngle,
                            ccwAngleDir: edge.isCcw
                        })
                        AddPoints(vertices, arcVertices)
                        break
                    }
                    case 3: {
                        /* Elliptic arc. */
                        const center = edge.start
                        const majorAxisEndPoint = edge.end
                        const xR = Math.sqrt(majorAxisEndPoint.x * majorAxisEndPoint.x +
                                             majorAxisEndPoint.y * majorAxisEndPoint.y)
                        const axisRatio = edge.radius
                        const yR = xR * axisRatio
                        const rotation = Math.atan2(majorAxisEndPoint.y, majorAxisEndPoint.x)
                        const arcVertices = []
                        this._GenerateArcVertices({
                            vertices: arcVertices,
                            center,
                            radius: xR,
                            startAngle: edge.startAngle,
                            endAngle: edge.endAngle,
                            yRadius: yR,
                            ccwAngleDir: edge.isCcw
                        })
                        if (rotation !== 0) {
                            //XXX should account angDir?
                            const cos = Math.cos(rotation)
                            const sin = Math.sin(rotation)
                            for (const v of arcVertices) {
                                const tx = v.x - center.x
                                const ty = v.y - center.y
                                /* Rotate the vertex around the ellipse center point. */
                                v.x = tx * cos - ty * sin + center.x
                                v.y = tx * sin + ty * cos + center.y
                            }
                        }
                        AddPoints(vertices, arcVertices)
                        break
                    }
                    case 4:
                        /* Spline. */
                        if (!edge.controlPoints) {
                            //XXX an edge given by fit points is not converted the way a SPLINE
                            //entity is by FitPointsToBSpline(), for want of a drawing that has one.
                            //Skipping the edge leaves the loop open, which is what dropping the
                            //whole path used to do.
                            console.warn("Hatch boundary spline edge without control points")
                            break
                        }
                        const controlPoints = edge.controlPoints.map(p => [p.x, p.y])
                        const subdivisions = controlPoints.length * SPLINE_SUBDIVISION
                        const step = 1 / subdivisions
                        for (let i = 0; i <= subdivisions; i++) {
                            const pt = InterpolateBSpline(i * step, edge.degreeOfSplineCurve,
                                                          controlPoints, edge.knotValues)
                            vertices.push(new Vector2(pt[0], pt[1]))
                        }
                        break
                    default:
                        console.warn("Unhandled hatch boundary loop edge type: " + edge.type)
                    }
                }
            }

            if (vertices.length > 2) {
                const first = vertices[0]
                const last = vertices[vertices.length - 1]
                if (last.x == first.x && last.y == first.y) {
                    vertices.length = vertices.length - 1
                }
            }
            if (vertices.length > 2) {
                result.push({
                    vertices,
                    isExternal: loop.isExternal,
                    isOutermost: loop.isOutermost
                })
            }
        }

        return result
    }

    /** @param {string} valueName
     * @param {?object} entity Entity which may override its dimension style in XDATA.
     * @returns {*} Undefined when the entity does not override the value.
     */
    _GetDimStyleOverride(valueName, entity) {
        const entries = entity?.xdata?.ACAD?.DSTYLE?.values
        if (entries) {
            let isVarCode = true
            let found = false
            for (const e of entries) {
                if (isVarCode) {
                    if (e.code != 1070) {
                        /* Unexpected group code. */
                        break
                    }
                    if (dimStyleCodes.get(e.value) == valueName) {
                        found = true
                    }
                } else if (found) {
                    return e.value
                }
                isVarCode = !isVarCode
            }
        }
        return undefined
    }

    _GetDimStyleValue(valueName, entity, style) {
        const override = this._GetDimStyleOverride(valueName, entity)
        if (override !== undefined) {
            return override
        }
        if (style && style.hasOwnProperty(valueName)) {
            return style[valueName]
        }
        if (this.vars.has(valueName)) {
            return this.vars.get(valueName)
        }
        if (DEFAULT_VARS.hasOwnProperty(valueName)) {
            const value = DEFAULT_VARS[valueName]
            if (value instanceof Function) {
                return value.call(this)
            }
            return value
        }
        return null
    }

    /** Get a dimension style variable for an entity which is not a dimension. Unlike
     * _GetDimStyleValue(), it finds a style whatever the case of its name, and takes a variable
     * the style does not hold for AutoCAD's default. The header is not asked: it holds the values
     * for the next dimension to be made.
     * @param {string} valueName
     * @param {object} entity
     * @returns {*}
     */
    _GetAnnotationStyleValue(valueName, entity) {
        if (valueName === "DIMLDRBLK") {
            const handle = this._GetDimStyleOverride("DIMLDRBLK_handle", entity)
            if (handle !== undefined) {
                return this.blockNames.get(handle) ?? ""
            }
        }
        const override = this._GetDimStyleOverride(valueName, entity)
        if (override !== undefined) {
            return override
        }
        const style = this.dimStyles.get(entity.styleName?.toUpperCase())
        return style?.[valueName] ?? OMITTED_DIM_STYLE_VALUES[valueName]
    }

    /**
     * Updates batches directly.
     * @param {object} entity Raw DXF INSERT entity.
     * @param {?BlockContext} blockCtx Nested block insert when non-null.
     */
    _ProcessInsert(entity, blockCtx = null) {
        if (blockCtx) {
            if (blockCtx.IsRecursiveReference(entity.name)) {
                console.warn("Recursive block reference: " +
                             blockCtx.DescribeBlockPath(entity.name))
                return
            }
            /* Flatten nested blocks definition. */
            const block = this.blocks.get(entity.name)
            if (!block) {
                console.warn("Unresolved nested block reference: " + entity.name)
                return
            }
            /* All cells are resolved before any is processed, so a malformed one skips the whole
             * insert rather than leaving part of the grid behind.
             */
            this._CountCopies(CountInsertGridCells(entity) *
                              Math.max(block.data.entities?.length ?? 0, 1))
            const nestedContexts = GetInsertGridOffsets(entity).map(
                offset => blockCtx.NestedBlockContext(block, entity, offset))
            if (!IsInheritedLayer(entity.layer)) {
                for (const nestedCtx of nestedContexts) {
                    nestedCtx.isLayerZeroHidden = this._GetHidingState(entity.layer) !== null
                }
            }
            if (block.data.entities) {
                for (const nestedCtx of nestedContexts) {
                    for (const entity of block.data.entities) {
                        if (this.options.hidingLayerStates &&
                            !this._FilterEntity(entity, nestedCtx)) {

                            continue
                        }
                        this._ProcessDxfEntity(entity, nestedCtx)
                    }
                }
            }
            return
        }

        const block = this._GetInsertedBlock(entity)
        if (!block) {
            console.warn("Unresolved block reference in INSERT: " + entity.name)
            return
        }
        if (!block.HasGeometry()) {
            return
        }

        const layer = this._GetEntityLayer(entity, null)
        const color = this._GetEntityColor(entity, null)
        const lineType = this._GetLineType(entity, null, null)
        /* One transform per MINSERT grid cell, all of them computed before anything is written,
         * since this is the part which throws on a malformed entity.
         */
        const ctx = block.InstantiationContext()
        /* The first one is in the file itself, so there may be any number of them. */
        this._CountCopies(CountInsertGridCells(entity) - 1)
        const transforms = GetInsertGridOffsets(entity).map(
            offset => ctx.GetInsertionTransform(entity, offset))

        const bounds = block.bounds
        for (const transform of transforms) {
            /* Update bounding box and origin with transformed block bounds corner points. */
            this._UpdateBounds(new Vector2(bounds.minX, bounds.minY).applyMatrix3(transform))
            this._UpdateBounds(new Vector2(bounds.maxX, bounds.maxY).applyMatrix3(transform))
            this._UpdateBounds(new Vector2(bounds.minX, bounds.maxY).applyMatrix3(transform))
            this._UpdateBounds(new Vector2(bounds.maxX, bounds.minY).applyMatrix3(transform))

            MatrixTranslate(transform, -this.origin.x, -this.origin.y)
            if (block.flatten) {
                for (const batch of block.batches) {
                    this._FlattenBatch(batch, layer, color, lineType, transform)
                }
            } else {
                const key = new BatchingKey(layer, block.data.name,
                                            BatchingKey.GeometryType.BLOCK_INSTANCE, color,
                                            lineType)
                const batch = this._GetBatch(key)
                batch.PushInstanceTransform(transform)
            }
        }
    }

    /** Keep a small file from asking for more than a page can draw: blocks nested in blocks, or
     * grids in grids, multiply. All inserts of the drawing share one limit, since a limit for each
     * one would multiply as well.
     * @param {number} count Entities to draw for an insert, all its cells together.
     * @throws {Error} When there are too many, which skips this insert and all later ones which
     *  need any: to go on with the smaller ones would take as long as to draw them.
     */
    _CountCopies(count) {
        this.numCopies += count
        if (count > 0 && this.numCopies > MAX_COPIES) {
            throw new Error(`Copies of blocks exceed the limit of ${MAX_COPIES} entities`)
        }
    }

    /** Flatten block definition batch. It is merged into suitable instant rendering batch. */
    _FlattenBatch(blockBatch, layerName, blockColor, blockLineType, transform) {
        /* INSERT layer (if specified) takes precedence over layer specified in block definition.
         * Use layer from block definition only if no layer in INSERT.
         */
        layerName ??= blockBatch.key.layerName
        const layer = layerName ? this.layers.get(layerName) : null
        let color, lineType = 0
        if (blockBatch.key.color === ColorCode.BY_BLOCK) {
            color = blockColor
        } else if (blockBatch.key.color === ColorCode.BY_LAYER) {
            color = layer?.color ?? 0
        } else {
            color = blockBatch.key.color
        }
        //XXX line type
        const key = new BatchingKey(layerName, null, blockBatch.key.geometryType, color, lineType)
        const batch = this._GetBatch(key)
        batch.Merge(blockBatch, transform)
    }

    /**
     * Generate entities for shaped polyline (e.g. line resulting in mesh). All segments are shaped
     * (have start/end width). Segments may be bulge.
     * @param {Array<{x: number, y: number}>} vertices
     * @param {?string} layer
     * @param {number} color
     * @param {?number} lineType
     * @param {Boolean} shape True if closed polyline.
     * @returns {Generator<Entity>}
     */
    *_GenerateShapedPolyline(vertices, layer, color, lineType, shape) {
        //XXX
        yield new Entity({
                             type: Entity.Type.POLYLINE,
                             vertices,
                             layer,
                             color,
                             lineType,
                             shape
        })
    }

    *_DecomposePolyline(entity, blockCtx = null) {

        if (entity.isPolyfaceMesh) {
            yield *this._DecomposePolyfaceMesh(entity, blockCtx)
            return
        }

        let entityVertices, verticesCount
        if (entity.includesCurveFitVertices || entity.includesSplineFitVertices) {
            entityVertices = entity.vertices.filter(v => v.splineVertex || v.curveFittingVertex)
            verticesCount = entityVertices.length
        } else {
            entityVertices = entity.vertices
            verticesCount = entity.vertices.length
        }
        if (entity.shape && verticesCount > 1) {
            const first = entityVertices[0]
            const last = entityVertices[verticesCount - 1]
            if (last.x === first.x && last.y === first.y) {
                /* Closed explicitly as well as by the flag. A closed shape returns to its first
                 * vertex by itself, and the segment from the repeated one is zero-length, so its
                 * bulge and widths do not matter either.
                 */
                entityVertices = entityVertices.slice(0, -1)
                verticesCount--
            }
        }
        if (verticesCount < 2) {
            return
        }
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        /* Beside the line in its middle, which is all there is of a segment without a width. */
        yield* this._GenerateWidePolyline(entity, entityVertices, layer, color, blockCtx)
        const _this = this
        let startIdx = 0
        let curPlainLine = this._IsPlainLine(entityVertices[0])
        let curLineType = this._GetLineType(entity, entityVertices[0], blockCtx)
        let curVertices = null

        function *CommitSegment(endIdx) {
            if (endIdx === startIdx) {
                return
            }
            let isClosed = false
            let vertices = curVertices
            if (endIdx === verticesCount && startIdx === 0) {
                isClosed = true
                if (vertices === null) {
                    vertices = entityVertices
                } else {
                    /* Generated vertices include the closing segment, so they end back at the
                     * first vertex - which a closed shape returns to by itself.
                     */
                    const first = vertices[0]
                    const last = vertices[vertices.length - 1]
                    if (last.x === first.x && last.y === first.y) {
                        vertices.pop()
                    }
                }
            } else if (endIdx === verticesCount - 1 && startIdx === 0) {
                if (vertices === null) {
                    vertices = entityVertices
                }
            } else if (endIdx === verticesCount) {
                if (vertices === null) {
                    vertices = entityVertices.slice(startIdx, endIdx)
                    vertices.push(entityVertices[0])
                }
            } else {
                if (vertices === null) {
                    vertices = entityVertices.slice(startIdx, endIdx + 1)
                }
            }

            if (curPlainLine) {
                yield new Entity({
                                     type: Entity.Type.POLYLINE,
                                     vertices, layer, color,
                                     lineType: curLineType,
                                     shape: isClosed
                })
            } else {
                yield* _this._GenerateShapedPolyline(vertices, layer, color, curLineType, isClosed)
            }

            startIdx = endIdx
            if (endIdx !== verticesCount) {
                curPlainLine = _this._IsPlainLine(entityVertices[endIdx])
                curLineType = _this._GetLineType(entity, entityVertices[endIdx], blockCtx)
            }
            curVertices = null
        }

        for (let vIdx = 1; vIdx <= verticesCount; vIdx++) {
            const prevVtx = entityVertices[vIdx - 1]
            let vtx
            if (vIdx === verticesCount) {
                if (!entity.shape) {
                    yield* CommitSegment(vIdx - 1)
                    break
                }
                vtx = entityVertices[0]
            } else {
                vtx = entityVertices[vIdx]
            }

            if (Boolean(prevVtx.bulge) && curPlainLine) {
                if (curVertices === null) {
                    curVertices = entityVertices.slice(startIdx, vIdx)
                }
                this._GenerateBulgeVertices(curVertices, prevVtx, vtx, prevVtx.bulge)
            } else if (curVertices !== null) {
                curVertices.push(vtx)
            }

            if (vIdx === verticesCount) {
                yield* CommitSegment(vIdx)
                break
            }

            const isPlainLine = this._IsPlainLine(vtx)
            const lineType = this._GetLineType(entity, vtx, blockCtx)
            if (isPlainLine !== curPlainLine ||
                /* Line type is accounted for plain lines only. */
                (curPlainLine && lineType !== curLineType)) {

                yield* CommitSegment(vIdx)
            }
        }
    }

    /** Fill the segments of a polyline which have a width.
     * @param {object} entity Raw DXF LWPOLYLINE or POLYLINE entity.
     * @param {object[]} entityVertices The ones it is drawn through.
     * @param {?string} layer
     * @param {number} color
     * @param {?BlockContext} blockCtx
     * @returns {Generator<Entity>}
     */
    *_GenerateWidePolyline(entity, entityVertices, layer, color, blockCtx) {
        const GetWidth = (vertex, name) => entity.width ?? vertex[name] ?? entity[name] ?? 0
        const segments = []
        let hasThinSegments = false
        const count = entity.shape ? entityVertices.length : entityVertices.length - 1
        for (let i = 0; i < count; i++) {
            const start = entityVertices[i]
            const end = entityVertices[(i + 1) % entityVertices.length]
            const startWidth = GetWidth(start, "startWidth")
            const endWidth = GetWidth(start, "endWidth")
            if (!(startWidth > 0 || endWidth > 0)) {
                hasThinSegments = true
                continue
            }
            const points = [start]
            if (start.bulge) {
                this._GenerateBulgeVertices(points, start, end, start.bulge)
            } else {
                points.push(end)
            }
            const steps = points.length - 1
            for (let j = 0; j < steps; j++) {
                segments.push({
                    start: points[j],
                    end: points[j + 1],
                    startWidth: startWidth + (endWidth - startWidth) * j / steps,
                    endWidth: startWidth + (endWidth - startWidth) * (j + 1) / steps
                })
            }
        }
        if (segments.length === 0) {
            return
        }
        const lineType = this._GetLineType(entity, null, blockCtx)
        const width = segments[0].startWidth
        const isEven = !hasThinSegments &&
            segments.every(s => s.startWidth === width && s.endWidth === width)
        const {vertices, indices} = FillWideSegments(lineType !== 0 && isEven ?
            this._DashWideSegments(entity, segments, lineType) : segments)
        yield new Entity({type: Entity.Type.TRIANGLES, vertices, indices, layer, color})
    }

    /** @returns {WideSegment[]} What the line type leaves of segments of one width. */
    _DashWideSegments(entity, segments, lineType) {
        const line = new Entity({
            type: Entity.Type.POLYLINE,
            vertices: [segments[0].start, ...segments.map(({end}) => end)],
            lineType
        })
        line.Validate()
        this._DashEntity(line, (entity.lineTypeScale ?? 1) * this.lineTypeScale)
        if (line.type !== Entity.Type.LINE_SEGMENTS) {
            return segments
        }
        const {startWidth, endWidth} = segments[0]
        const dashes = []
        for (let i = 0; i < line.vertices.length; i += 2) {
            dashes.push({start: line.vertices[i], end: line.vertices[i + 1], startWidth, endWidth})
        }
        return dashes
    }

    *_DecomposePolyfaceMesh(entity, blockCtx = null) {
        const layer = this._GetEntityLayer(entity, blockCtx)
        const color = this._GetEntityColor(entity, blockCtx)

        const vertices = []
        const faces = []

        for (const v of entity.vertices) {
            if (v.faces) {
                const face = {
                    indices: [],
                    hiddenEdges: []
                }
                for (let vIdx of v.faces) {
                    if (vIdx == 0) {
                        break
                    }
                    if (vIdx > vertices.length) {
                        /* It was observed that some software may produce negative values as 16-bits
                         * complements. Seen this in files produced by `dwg2dxf`.
                         */
                        if (0x10000 - vIdx > vertices.length) {
                            /* Index out of range, give up. */
                            continue
                        }
                        vIdx = vIdx - 0x10000
                    }
                    face.indices.push(vIdx < 0 ? -vIdx - 1 : vIdx - 1)
                    face.hiddenEdges.push(vIdx < 0)
                }
                if (face.indices.length == 3 || face.indices.length == 4) {
                    faces.push(face)
                }
            } else {
                vertices.push(new Vector2(v.x, v.y))
            }
        }

        if (!this.options.wireframeMesh) {
            yield* this._GeneratePolyfaceTriangles(vertices, faces, layer, color)
            return
        }
        yield* this._GenerateFaceEdges(vertices, faces, layer, color)
    }

    /** The outline of a single face, 3DFACE in wireframe mode, without its invisible edges.
     *
     * A face seen edge-on still has its edges drawn, as AutoCAD draws them in a plan view.
     *
     * @param {Vector2[]} corners Three or four corners, in outline order.
     * @param {number} invisibleEdges Bit 1 hides the edge from the first corner to the second,
     *  bit 2 the one from the second to the third, and so on.
     * @param {?string} layer
     * @param {number} color
     * @returns {Generator<Entity>}
     */
    *_GenerateFaceOutline(corners, invisibleEdges, layer, color) {
        /* A repeated corner is dropped along with the zero-length edge it starts, so that a
         * triangle given as four corners draws as one.
         */
        const outline = []
        const hiddenEdges = []
        for (let i = 0; i < corners.length; i++) {
            if (corners[i].equals(corners[(i + 1) % corners.length])) {
                continue
            }
            outline.push(corners[i])
            hiddenEdges.push((invisibleEdges & (1 << i)) != 0)
        }
        if (outline.length < 2) {
            return
        }
        if (outline.length == 2) {
            /* Both edges are the same segment, so it is drawn once if either of them is visible. */
            hiddenEdges[0] &&= hiddenEdges[1]
            hiddenEdges[1] = true
        }
        yield* this._GenerateFaceEdges(outline, [{indices: [...outline.keys()], hiddenEdges}],
                                       layer, color)
    }

    /** Visible edges of mesh faces, as polylines.
     *
     * @param {Vector2[]} vertices All vertices of the mesh.
     * @param {Array<{indices: number[], hiddenEdges: boolean[]}>} faces Faces as indices into
     *  `vertices`, in outline order. `hiddenEdges[i]` hides the edge starting at `indices[i]`.
     * @param {?string} layer
     * @param {number} color
     * @returns {Generator<Entity>}
     */
    *_GenerateFaceEdges(vertices, faces, layer, color) {
        /* Runs of mesh vertex indices. A face edge extends the previous run when it starts where
         * that one ends, so a face with every edge visible comes out as one run with its first
         * vertex repeated at the end. That repeat is what closes it; flagging the run as a closed
         * shape as well would add a zero-length closing segment.
         */
        const runs = []
        for (const face of faces) {
            for (let i = 0; i < face.indices.length; i++) {
                if (face.hiddenEdges[i]) {
                    continue
                }
                const startIdx = face.indices[i]
                const endIdx = face.indices[i < face.indices.length - 1 ? i + 1 : 0]
                const prev = runs.at(-1)
                if (prev?.at(-1) === startIdx) {
                    prev.push(endIdx)
                } else {
                    runs.push([startIdx, endIdx])
                }
            }
        }

        /* A two-vertex run needs no special case: _ProcessPolyline() already writes short
         * polylines un-indexed.
         */
        for (const run of runs) {
            yield new Entity({
                type: Entity.Type.POLYLINE,
                vertices: run.map(vIdx => vertices[vIdx]),
                layer, color
            })
        }
    }

    /** Triangles for the faces of a polyface mesh, as few entities as the chunk size allows.
     *
     * Faces share the mesh vertices, so they go into one entity holding each referenced vertex
     * once. Emitting one entity per face would have to hand each of them the whole vertex array,
     * which is then written in full per face -- vertices times faces.
     *
     * @param {Vector2[]} vertices All vertices of the mesh.
     * @param {Array<{indices: number[]}>} faces Faces of three or four zero-based indices into
     *  `vertices`.
     * @param {?string} layer
     * @param {number} color
     * @returns {Generator<Entity>}
     */
    *_GeneratePolyfaceTriangles(vertices, faces, layer, color) {
        const meshVertices = []
        const indices = []
        /* Mesh vertex index -> index in meshVertices. Unreferenced vertices are left out, so they
         * do not extend the bounds either.
         */
        const remap = new Map()

        for (const face of faces) {
            const idx = face.indices.map(meshIdx => {
                let i = remap.get(meshIdx)
                if (i === undefined) {
                    i = meshVertices.length
                    remap.set(meshIdx, i)
                    meshVertices.push(vertices[meshIdx])
                }
                return i
            })
            if (idx.length == 3) {
                indices.push(idx[0], idx[1], idx[2])
            } else {
                for (const t of SplitQuad(idx.map(i => meshVertices[i]))) {
                    indices.push(idx[t[0]], idx[t[1]], idx[t[2]])
                }
            }
        }
        if (indices.length > 0) {
            yield new Entity({
                type: Entity.Type.TRIANGLES,
                vertices: meshVertices, indices, layer, color
            })
        }
    }

    *_DecomposeSpline(entity, blockCtx = null) {
        const color = this._GetEntityColor(entity, blockCtx)
        const layer = this._GetEntityLayer(entity, blockCtx)
        const lineType = this._GetLineType(entity, null, blockCtx)
        if (!entity.controlPoints) {
            const subdivisions = this._GetSubdivisions(entity, entity.fitPoints?.length ?? 1,
                                                       FIT_SPLINE_SUBDIVISION)
            const closed = entity.closed ?
                InterpolateClosedFitPoints(entity.fitPoints, subdivisions) : null
            const points = closed ??
                InterpolateFitPoints(entity.fitPoints, entity.startTangent, entity.endTangent,
                                     subdivisions)
            if (points) {
                yield new Entity({
                    type: Entity.Type.POLYLINE,
                    vertices: points.map(([x, y]) => ({x, y})),
                    layer, color, lineType, shape: closed !== null
                })
            }
            return
        }
        const degree = entity.degreeOfSplineCurve
        const controlPoints = entity.controlPoints.map(p => [p.x, p.y])
        const knots = entity.knotValues
        const vertices = []
        const subdivisions = controlPoints.length * SPLINE_SUBDIVISION
        const step = 1 / subdivisions
        for (let i = 0; i <= subdivisions; i++) {
            const pt = InterpolateBSpline(i * step, degree, controlPoints, knots)
            vertices.push({x: pt[0], y: pt[1]})
        }
        yield new Entity({type: Entity.Type.POLYLINE, vertices, layer, color, lineType})
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessPoints(entity, blockCtx = null) {
        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.POINTS, entity.color, 0)
        const batch = this._GetBatch(key)
        for (const v of entity.vertices) {
            batch.PushVertex(this._TransformVertex(v, blockCtx))
        }
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessLineSegments(entity, blockCtx = null) {
        if (entity.vertices.length % 2 !== 0) {
            throw Error("Even number of vertices expected")
        }
        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.LINES, entity.color, entity.lineType)
        const batch = this._GetBatch(key)
        for (const v of entity.vertices) {
            batch.PushVertex(this._TransformVertex(v, blockCtx))
        }
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessPolyline(entity, blockCtx = null) {
        if (entity.vertices.length < 2) {
            return
        }
        /* It is more optimal to render short polylines un-indexed. Also DXF often contains
         * polylines with just two points.
         */
        const verticesCount = entity.vertices.length
        if (verticesCount <= 3) {
            const key = new BatchingKey(entity.layer, blockCtx?.name,
                                        BatchingKey.GeometryType.LINES, entity.color,
                                        entity.lineType)
            const batch = this._GetBatch(key)
            let prev = null
            for (const v of entity.vertices) {
                if (prev !== null) {
                    batch.PushVertex(this._TransformVertex(prev, blockCtx))
                    batch.PushVertex(this._TransformVertex(v, blockCtx))
                }
                prev = v
            }
            if (entity.shape && verticesCount > 2) {
                batch.PushVertex(this._TransformVertex(entity.vertices[verticesCount - 1],
                                                       blockCtx))
                batch.PushVertex(this._TransformVertex(entity.vertices[0], blockCtx))
            }
            return
        }

        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.INDEXED_LINES,
                                    entity.color, entity.lineType)
        const batch = this._GetBatch(key)
        /* Line may be split if exceeds chunk limit. */
        for (const lineChunk of entity._IterateLineChunks()) {
            const chunk = batch.PushChunk(lineChunk.verticesCount)
            for (const v of lineChunk.vertices) {
                chunk.PushVertex(this._TransformVertex(v, blockCtx))
            }
            for (const idx of lineChunk.indices) {
                chunk.PushIndex(idx)
            }
            chunk.Finish()
        }
    }

    /**
     * @param {Entity} entity
     * @param {?BlockContext} blockCtx
     */
    _ProcessTriangles(entity, blockCtx = null) {
        if (entity.vertices.length < 3) {
            return
        }
        if (entity.indices.length % 3 !== 0) {
            console.error("Unexpected size of indices array: " + entity.indices.length)
            return
        }
        const key = new BatchingKey(entity.layer, blockCtx?.name,
                                    BatchingKey.GeometryType.INDEXED_TRIANGLES,
                                    entity.color, 0)
        const batch = this._GetBatch(key)
        /* A large solid hatch may exceed the chunk limit. */
        for (const triChunk of entity._IterateTriangleChunks()) {
            const chunk = batch.PushChunk(triChunk.verticesCount)
            for (const v of triChunk.vertices) {
                chunk.PushVertex(this._TransformVertex(v, blockCtx))
            }
            for (const idx of triChunk.indices) {
                chunk.PushIndex(idx)
            }
            chunk.Finish()
        }
    }

    /** Resolve entity color.
     *
     * @param {object} entity Raw DXF entity.
     * @param {?BlockContext} blockCtx
     * @returns {number} RGB color value. For block entity it also may be one of ColorCode values
     *  which are resolved on block instantiation.
     */
    _GetEntityColor(entity, blockCtx = null) {
        let color = ColorCode.BY_LAYER
        if (entity.colorIndex === 0) {
            color = ColorCode.BY_BLOCK
        } else if (entity.colorIndex === 256) {
            /* Resolve color instantly if the entity has layer assigned, otherwise the layer is
             * is taken from `INSERT` layer when rendering.
             */
            if (entity.hasOwnProperty("layer")) {
                const layer = this.layers.get(entity.layer)
                if (layer) {
                    return layer.color
                }
            }
            color = ColorCode.BY_LAYER
        } else if (entity.hasOwnProperty("color") && entity.color != null) {
            /* Index is converted to color value by parser now. */
            color = entity.color
        }

        if (blockCtx) {
            return color
        }
        if (color === ColorCode.BY_BLOCK) {
            /* BY_BLOCK is not useful when not in block. As reported by users, AutoCAD uses white
             * color in such case.
             */
            return 0xffffff
        }
        if (color === ColorCode.BY_LAYER) {
            if (entity.hasOwnProperty("layer")) {
                const layer = this.layers.get(entity.layer)
                if (layer && layer.color != null) {
                    return layer.color
                }
            }
        } else {
            return color
        }
        /* Fallback to black. */
        return 0
    }

    /** @returns {?string} Layer name, null for block entity. */
    _GetEntityLayer(entity, blockCtx = null) {
        if (entity.hasOwnProperty("layer") && entity.layer != null) {
            return entity.layer
        }
        /* For block definition missing layer means taking layer from corresponding `INSERT` entity,
         * for instant entities use layer "0" as fallback to match reference software behavior.
         */
        return blockCtx ? null : "0"
    }

    /** The one place which knows the text style of a text.
     *
     * @param {object} entity Raw DXF entity, or the part of one which names the style of its text.
     * @returns {?object} Text style record from the STYLE table, null if there is none.
     */
    _GetTextStyle(entity) {
        let style
        if (entity.type === "TOLERANCE" || IsDimension(entity)) {
            const handle = this._GetAnnotationStyleValue("DIMTXSTY", entity)
            style = this.fontStylesByHandle.get(handle)
        } else {
            style = this._GetEntityTextStyle(entity)
        }
        return style ?? this._GetFontStyle()
    }

    /** The one place which knows the font of a text, as far as it matters: whether it is one of
     * drawing symbols. A format code in the text itself may name another one.
     *
     * @param {object} entity What _GetTextStyle() takes.
     * @returns {?string} Name of the font file, null when it is not known.
     */
    _GetTextFont(entity) {
        const style = this._GetTextStyle(entity)
        /* A TrueType font may be named in the extended data alone. */
        return style?.font?.trim() || style?.typeface || null
    }

    /** The width factor of a text which has none of its own. A TEXT, an ATTRIB and an ATTDEF have
     * one, group 41, which is 1 when it is absent: the one of their style is only what new ones are
     * made with. A format code in the text itself may set another one.
     *
     * @param {object} entity What _GetTextStyle() takes, of another kind than those.
     * @returns {number}
     */
    _GetStyleWidthFactor(entity) {
        const factor = this._GetTextStyle(entity)?.widthFactor
        return factor > 0 ? factor : 1
    }

    /** @param {object} entity Raw DXF TEXT, ATTRIB or ATTDEF entity.
     * @param {string} text Its text, or the one it is the template for.
     * @returns {string} The text with special characters and symbols resolved.
     */
    _GetShownText(entity, text = entity.text) {
        return EncodeSymbols(ParseSpecialChars(text), this._GetTextFont(entity))
    }

    /** @param {object} entity What _GetTextFont() takes.
     * @param {string} text Text with format codes.
     * @returns {MTextFormatParser} It has special characters and symbols resolved.
     */
    _ParseMText(entity, text) {
        const parser = new MTextFormatParser(this._GetTextFont(entity),
                                             this._GetStyleWidthFactor(entity))
        parser.Parse(ParseSpecialChars(text))
        return parser
    }

    /** @param {string} name In any case. By default the one a text has which names no style.
     * @returns {?object} Text style record from the STYLE table.
     */
    _GetFontStyle(name = "STANDARD") {
        return this.fontStyles.get(name.toUpperCase()) ?? null
    }

    /** @returns {?object} Text style record from the STYLE table, null if the entity names
     *  none or it is not found.
     */
    _GetEntityTextStyle(entity) {
        /* An attribute and a multileader hold it in ways of their own. */
        const name = entity.styleName ?? entity.textStyle
        return this.fontStylesByHandle.get(entity.styleHandle) ??
            (name === undefined ? null : this._GetFontStyle(name))
    }

    /** The OCS Z of the plane a DIMENSION lies in. The text midpoint is in OCS and carries it,
     * which is where AutoCAD and ezdxf take it from; a dimension written without one still has
     * its definition point, which is in WCS but in the same plane.
     *
     * @param {object} entity Raw DXF DIMENSION entity.
     * @param {?Object} basis The entity's OCS axes from OcsBasis(), null for the default OCS.
     * @returns {number}
     */
    _GetDimensionElevation(entity, basis) {
        if (entity.middleOfText) {
            return entity.middleOfText.z ?? 0
        }
        if (basis && entity.anchorPoint) {
            return WcsToOcs(basis, entity.anchorPoint).z
        }
        return entity.anchorPoint?.z ?? 0
    }

    /** Transform from the entity's OCS to WCS XY, applied to everything its decomposer produces.
     *
     * Only the entity types whose coordinates are in OCS have one. LINE, POINT, 3DFACE, SPLINE and
     * 3D polylines and meshes are in WCS already; ELLIPSE and MTEXT are in WCS too, but lie in a
     * plane their extrusion direction tilts, so their decomposers account for it themselves. Each
     * type keeps its elevation - the OCS Z of its plane - somewhere different.
     *
     * @param {object} entity Raw DXF entity.
     * @returns {?Matrix3} Null if no transform is required.
     */
    _GetEntityOcsTransform(entity) {
        const basis = OcsBasis(entity.extrusionDirection)
        if (!basis) {
            return null
        }
        let elevation
        switch (entity.type) {
        case "ARC":
        case "CIRCLE":
            elevation = entity.center?.z
            break
        case "LWPOLYLINE":
        case "HATCH":
            elevation = entity.elevation
            break
        case "POLYLINE":
            if (entity.is3dPolyline || entity.is3dPolygonMesh || entity.isPolyfaceMesh) {
                return null
            }
            elevation = entity.elevation
            break
        case "SOLID":
        case "TRACE":
            elevation = entity.points?.[0]?.z
            break
        case "TEXT":
        case "ATTRIB":
            elevation = entity.startPoint?.z
            break
        case "ARC_DIMENSION":
        case "DIMENSION":
        case "LARGE_RADIAL_DIMENSION":
            elevation = this._GetDimensionElevation(entity, basis)
            break
        default:
            return null
        }
        return OcsToWcsMatrix(basis, elevation ?? 0)
    }

    /** @returns {RenderBatch} */
    _GetBatch(key) {
        let batch = this.batches.find({key})
        if (batch !== null) {
            return batch
        }
        batch = new RenderBatch(key)
        this.batches.insert(batch)
        if (key.blockName !== null && !key.IsInstanced()) {
            /* Block definition batch. */
            const block = this.blocks.get(key.blockName)
            if (block) {
                block.batches.push(batch)
            }
        }
        return batch
    }

    /**
     * Apply all necessary final transforms to a vertex before just before storing it in a rendering
     * batch.
     * @param {{x: number, y: number}} v
     * @param {BlockContext} blockCtx
     * @returns {{x: number, y: number}}
     */
    _TransformVertex(v, blockCtx = null) {
        if (blockCtx) {
            /* Block definition in block coordinates. So it should not touch bounds and origin. */
            return blockCtx.TransformVertex(v)
        }
        this._UpdateBounds(v)
        return {x: v.x - this.origin.x, y: v.y - this.origin.y}
    }

    /** @param {{x: number, y: number}} v Vertex to extend bounding box with and set origin. */
    _UpdateBounds(v) {
        if (this.bounds === null) {
            this.bounds = {minX: v.x, maxX: v.x, minY: v.y, maxY: v.y}
        } else {
            if (v.x < this.bounds.minX) {
                this.bounds.minX = v.x
            } else if (v.x > this.bounds.maxX) {
                this.bounds.maxX = v.x
            }
            if (v.y < this.bounds.minY) {
                this.bounds.minY = v.y
            } else if (v.y > this.bounds.maxY) {
                this.bounds.maxY = v.y
            }
        }
        if (this.origin === null) {
            this.origin = {x: v.x, y: v.y}
        }
    }

    _BuildScene() {
        let verticesSize = 0
        let indicesSize = 0
        let transformsSize = 0
        this.batches.each(b => {
            verticesSize += b.GetVerticesBufferSize()
            indicesSize += b.GetIndicesBufferSize()
            transformsSize += b.GetTransformsSize()
        })

        const scene = {
            vertices: new ArrayBuffer(verticesSize),
            indices: new ArrayBuffer(indicesSize),
            transforms: new ArrayBuffer(transformsSize),
            batches: [],
            layers: [],
            origin: this.origin,
            bounds: this.bounds,
            hasMissingChars: this.hasMissingChars,
            numEntitiesSkipped: this.numEntitiesSkipped
        }

        const buffers = {
            vertices: new Float32Array(scene.vertices),
            verticesOffset: 0,
            indices: new Uint16Array(scene.indices),
            indicesOffset: 0,
            transforms: new Float32Array(scene.transforms),
            transformsOffset: 0
        }

        this.batches.each(b => {
            scene.batches.push(b.Serialize(buffers))
        })

        const states = this.options.hidingLayerStates
        for (const layer of this.layers.values()) {
            if (layer.frozen && (states?.includes("frozen") ?? true)) {
                continue
            }
            scene.layers.push({
                name: layer.name,
                displayName: layer.displayName,
                color: layer.color,
                /* A layer switched off keeps its geometry - unlike a frozen one it is a view
                 * setting the user may turn back on, so the viewer hides the objects rather than
                 * the scene dropping them. Absent group 62 means the layer is on.
                 */
                visible: states ? true : layer.visible ?? true
            })
        }

        scene.pointShapeHasDot = (this.pdMode & PdMode.MARK_MASK) === PdMode.DOT

        return scene
    }
}

class RenderBatch {
    constructor(key) {
        this.key = key
        if (key.IsIndexed()) {
            this.chunks = []
        } else if (key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            this.transforms = new DynamicBuffer(NativeType.FLOAT32)
        } else {
            this.vertices = new DynamicBuffer(NativeType.FLOAT32)
        }
    }

    PushVertex(v) {
        const idx = this.vertices.Push(v.x)
        this.vertices.Push(v.y)
        return idx
    }

    /**
     * @param {Matrix3} matrix 3x3 Transform matrix. Assuming 2D affine transform so only top 3x2
     *  sub-matrix is taken.
     */
    PushInstanceTransform(matrix) {
        /* Storing in row-major order as expected by renderer. */
        for (let row = 0; row < 2; row++) {
            for (let col = 0; col < 3; col++) {
                this.transforms.Push(matrix.elements[col * 3 + row])
            }
        }
    }

    /** This method actually reserves space for the specified number of indexed vertices in some
     * chunk. The returned object should be used to push exactly the same amount vertices and any
     * number of their referring indices.
     * @param {number} verticesCount Number of vertices in the chunk.
     * @returns {IndexedChunkWriter}
     */
    PushChunk(verticesCount) {
        if (verticesCount > INDEXED_CHUNK_SIZE) {
            throw new Error("Vertices count exceeds chunk limit: " + verticesCount)
        }
        /* Find suitable chunk with minimal remaining space to fill them as fully as possible. */
        let curChunk = null
        let curSpace = 0
        for (const chunk of this.chunks) {
            const space = INDEXED_CHUNK_SIZE - chunk.vertices.GetSize() / 2
            if (space < verticesCount) {
                continue
            }
            if (curChunk === null || space < curSpace) {
                curChunk = chunk
                curSpace = space
            }
        }
        if (curChunk === null) {
            curChunk = this._NewChunk(verticesCount)
        }
        return new IndexedChunkWriter(curChunk, verticesCount)
    }

    /** Merge other batch into this one. They should have the same geometry type. Instanced batches
     * are disallowed.
     *
     * @param {RenderBatch} batch
     * @param {?Matrix3} transform Optional transform to apply for merged vertices.
     */
    Merge(batch, transform = null) {
        if (this.key.geometryType !== batch.key.geometryType) {
            throw new Error("Rendering batch merging geometry type mismatch: " +
                            `${this.key.geometryType} !== ${batch.key.geometryType}`)
        }
        if (this.key.IsInstanced()) {
            throw new Error("Attempted to merge instanced batch")
        }
        if (this.key.IsIndexed()) {
            /* Merge chunks. */
            for (const chunk of batch.chunks) {
                const verticesSize = chunk.vertices.size
                const chunkWriter = this.PushChunk(verticesSize / 2)
                for (let i = 0; i < verticesSize; i += 2) {
                    const v = new Vector2(chunk.vertices.Get(i), chunk.vertices.Get(i + 1))
                    if (transform) {
                        v.applyMatrix3(transform)
                    }
                    chunkWriter.PushVertex(v)
                }
                const numIndices = chunk.indices.size
                for (let i = 0; i < numIndices; i++) {
                    chunkWriter.PushIndex(chunk.indices.Get(i))
                }
                chunkWriter.Finish()
            }
        } else {
            const n = batch.vertices.size
            for (let i = 0; i < n; i += 2) {
                const v = new Vector2(batch.vertices.Get(i), batch.vertices.Get(i + 1))
                if (transform) {
                    v.applyMatrix3(transform)
                }
                this.PushVertex(v)
            }
        }
    }

    /** @returns {number} Vertices buffer required size in bytes. */
    GetVerticesBufferSize() {
        if (this.key.IsIndexed()) {
            let size = 0
            for (const chunk of this.chunks) {
                size += chunk.vertices.GetSize()
            }
            return size * Float32Array.BYTES_PER_ELEMENT
        } else if (this.key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            return 0
        } else {
            return this.vertices.GetSize() * Float32Array.BYTES_PER_ELEMENT
        }
    }

    /** @returns {number} Indices buffer required size in bytes. */
    GetIndicesBufferSize() {
        if (this.key.IsIndexed()) {
            let size = 0
            for (const chunk of this.chunks) {
                size += chunk.indices.GetSize()
            }
            return size * Uint16Array.BYTES_PER_ELEMENT
        } else {
            return 0
        }
    }

    /** @returns {number} Instances transforms buffer required size in bytes. */
    GetTransformsSize() {
        if (this.key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            return this.transforms.GetSize() * Float32Array.BYTES_PER_ELEMENT
        } else {
            return 0
        }
    }

    Serialize(buffers) {
        if (this.key.IsIndexed()) {
            const batch = {
                key: this.key,
                chunks: []
            }
            for (const chunk of this.chunks) {
                batch.chunks.push(chunk.Serialize(buffers))
            }
            return batch

        } else if (this.key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE) {
            const size = this.transforms.GetSize()
            const batch = {
                key: this.key,
                transformsOffset: buffers.transformsOffset,
                transformsSize: size
            }
            this.transforms.CopyTo(buffers.transforms, buffers.transformsOffset)
            buffers.transformsOffset += size
            return batch

        } else {
            const size = this.vertices.GetSize()
            const batch = {
                key: this.key,
                verticesOffset: buffers.verticesOffset,
                verticesSize: size
            }
            this.vertices.CopyTo(buffers.vertices, buffers.verticesOffset)
            buffers.verticesOffset += size
            return batch
        }
    }

    _NewChunk(initialCapacity) {
        const chunk = new IndexedChunk(initialCapacity)
        this.chunks.push(chunk)
        return chunk
    }
}

class Block {
    /** @param {{}} data Raw DXF entity.
     * @param {boolean} isLayerZeroHidden See `BlockContext.isLayerZeroHidden`.
     */
    constructor(data, isLayerZeroHidden = false) {
        this.data = data
        this.isLayerZeroHidden = isLayerZeroHidden
        /* Number of times referenced from top-level entities (INSERT). */
        this.useCount = 0
        /* Number of times referenced by other block. */
        this.nestedUseCount = 0
        /* Total number of vertices in this block. Used for flattening decision. */
        this.verticesCount = 0
        /* Offset {x,y} to apply for all vertices. Used to move origin near vertices location to
         * minimize precision loss.
         */
        this.offset = null
        /* Definition batches. Used for root blocks flattening. */
        this.batches = []
        this.flatten = false
        /** Bounds in block coordinates (with offset applied). */
        this.bounds = null
    }

    /** Set block flattening flag based on usage statistics.
     * @returns {Boolean} New flatten flag state.
     */
    SetFlatten() {
        if (!this.HasGeometry()) {
            return false
        }
        /* Flatten if a block is used once (pure optimization if shares its layer with other
         * geometry) or if total instanced vertices number is less than a threshold (trade some
         * space for draw calls number).
         */
        this.flatten = this.useCount === 1 ||
                       this.useCount * this.verticesCount <= BLOCK_FLATTENING_VERTICES_THRESHOLD
        return this.flatten
    }

    /** @returns {Boolean} True if has something to draw. */
    HasGeometry() {
        /* Offset is set on first geometry vertex encountered. */
        return this.offset !== null
    }

    /** Counts the instances one reference creates, which a MINSERT grid multiplies.
     *
     * @param {{}} entity May be either INSERT or DIMENSION.
     */
    RegisterInsert(entity) {
        const {columns, rows} = GetInsertGridSize(entity)
        const count = columns * rows
        /* A grid over the limit is skipped when processed, so it creates no instances. */
        if (count <= MAX_INSERT_GRID_CELLS) {
            this.useCount += count
        }
    }

    RegisterNestedUse(usedByBlock) {
        this.nestedUseCount++
    }

    /** @returns {BlockContext} Context for block definition. */
    DefinitionContext() {
        return new BlockContext(this, BlockContext.Type.DEFINITION)
    }

    InstantiationContext() {
        return new BlockContext(this, BlockContext.Type.INSTANTIATION)
    }

    UpdateBounds(v) {
        if (this.bounds === null) {
            this.bounds = {minX: v.x, maxX: v.x, minY: v.y, maxY: v.y}
        } else {
            if (v.x < this.bounds.minX) {
                this.bounds.minX = v.x
            } else if (v.x > this.bounds.maxX) {
                this.bounds.maxX = v.x
            }
            if (v.y < this.bounds.minY) {
                this.bounds.minY = v.y
            } else if (v.y > this.bounds.maxY) {
                this.bounds.maxY = v.y
            }
        }
    }
}

class BlockContext {
    constructor(block, type) {
        this.block = block
        this.type = type
        this.origin = this.block.data.position
        /* Transform to apply for block definition entities not including block offset. */
        this.transform = new Matrix3()
        /* Names of the blocks being expanded, outermost first. A nested context keeps `block`
         * pointing to the outermost block, so this is the only record of what is on the expansion
         * path, and thus the only way to detect a reference cycle which does not include the
         * outermost block.
         */
        this.blockPath = [block.data.originalName ?? this.name]
        /* True if the layer entities on layer "0" take from the insert is one which hides them. */
        this.isLayerZeroHidden = block.isLayerZeroHidden
    }

    /** @returns {string} Block name */
    get name() {
        return this.block.data.name
    }

    /** Check if instantiating the specified block would re-enter a block which is already being
     * expanded, which would recurse indefinitely.
     *
     * @param {string} blockName Name of the block referenced by a nested `INSERT`.
     * @returns {Boolean} True if the reference closes a cycle.
     */
    IsRecursiveReference(blockName) {
        return this.blockPath.includes(blockName)
    }

    /** @returns {string} Block reference chain, for diagnostic messages. */
    DescribeBlockPath(blockName) {
        return this.blockPath.concat(blockName).join(" -> ")
    }

    /**
     * @param {{x: number, y: number}} v
     * @returns {{x: number, y: number}}
     */
    TransformVertex(v) {
        const result = new Vector2(v.x, v.y).applyMatrix3(this.transform)
        if (this.type !== BlockContext.Type.DEFINITION &&
            this.type !== BlockContext.Type.NESTED_DEFINITION) {

            throw new Error("Unexpected transform type")
        }
        this.block.verticesCount++
        if (this.block.offset === null) {
            /* This is the first vertex. Take it as a block origin. So the result is always zero
             * vector for the first vertex.
             */
            this.block.offset = result
            const v = new Vector2()
            this.block.UpdateBounds(v)
            return v
        }
        result.sub(this.block.offset)
        this.block.UpdateBounds(result)
        return result
    }

    /**
     * Get transform for block instance.
     * @param {object} entity Raw DXF INSERT entity.
     * @param {?{x: number, y: number}} cellOffset Offset of a MINSERT grid cell, as
     *  GetInsertGridOffsets() gives it. It is rotated with the block but not scaled, and is in the
     *  OCS of the insert, like the insertion point it is added to.
     * @returns {Matrix3} Transform matrix for block instance to apply to the block definition.
     * @throws {Error} When the transform comes out non-finite.
     */
    GetInsertionTransform(entity, cellOffset = null) {
        CheckFinitePoint(this.origin, "block base point")
        CheckFinitePoint(entity.position, "insertion point")
        const mInsert = new Matrix3().makeTranslation(-this.origin.x, -this.origin.y)
        const yScale = entity.yScale || 1
        const xScale = entity.xScale || 1
        const angle = (entity.rotation || 0) * Math.PI / 180
        let x = entity.position.x
        let y = entity.position.y
        if (cellOffset) {
            const cos = Math.cos(angle)
            const sin = Math.sin(angle)
            x += cellOffset.x * cos - cellOffset.y * sin
            y += cellOffset.x * sin + cellOffset.y * cos
        }
        MatrixScale(mInsert, xScale, yScale)
        MatrixRotateCW(mInsert, -angle)
        MatrixTranslate(mInsert, x, y)
        /* XXX Exact only while the block content is flat at z = 0 of the block: a tilted insert
         * also maps block-local Z into WCS X and Y, and that Z is dropped when the block
         * definition is decomposed. Elevated or tilted entities inside a block inserted with a
         * tilted extrusion direction - directly or through a nested INSERT - land off their true
         * position.
         */
        const ocsTransform = OcsToWcsMatrix(OcsBasis(entity.extrusionDirection),
                                            entity.position.z ?? 0)
        if (ocsTransform) {
            mInsert.premultiply(ocsTransform)
        }
        if (this.type === BlockContext.Type.INSTANTIATION) {
            mInsert.multiply(new Matrix3().makeTranslation(this.block.offset.x,
                                                           this.block.offset.y))
        }
        /* An infinite scale gets past the fallbacks above, and an instance written with a
         * non-finite transform poisons the scene bounds the same way a NaN vertex does.
         */
        if (!mInsert.elements.every(Number.isFinite)) {
            throw new Error("Non-finite insertion transform")
        }
        return mInsert
    }

    /**
     * Create context for nested block.
     * @param {Block} block Nested block.
     * @param {object} entity Raw DXF INSERT entity.
     * @param {?{x: number, y: number}} cellOffset Offset of the MINSERT grid cell, see
     *  GetInsertionTransform().
     * @returns {BlockContext} Context to use for nested block entities.
     */
    NestedBlockContext(block, entity, cellOffset = null) {
        block.RegisterNestedUse(this.block)
        const nestedCtx = new BlockContext(block, BlockContext.Type.NESTED_DEFINITION)
        const nestedTransform = nestedCtx.GetInsertionTransform(entity, cellOffset)
        const ctx = new BlockContext(this.block, BlockContext.Type.NESTED_DEFINITION)
        ctx.transform = new Matrix3().multiplyMatrices(this.transform, nestedTransform)
        ctx.blockPath = this.blockPath.concat(block.data.name)
        ctx.isLayerZeroHidden = this.isLayerZeroHidden
        return ctx
    }
}

BlockContext.Type = Object.freeze({
    DEFINITION: 0,
    NESTED_DEFINITION: 1,
    INSTANTIATION: 2
})

class IndexedChunk {
    constructor(initialCapacity) {
        if (initialCapacity < 16) {
            initialCapacity = 16
        }
        /* Average two indices per vertex. */
        this.indices = new DynamicBuffer(NativeType.UINT16, initialCapacity * 2)
        /* Two components per vertex. */
        this.vertices = new DynamicBuffer(NativeType.FLOAT32, initialCapacity * 2)
    }

    Serialize(buffers) {
        const chunk = {}
        {
            const size = this.vertices.GetSize()
            chunk.verticesOffset = buffers.verticesOffset
            chunk.verticesSize = size
            this.vertices.CopyTo(buffers.vertices, buffers.verticesOffset)
            buffers.verticesOffset += size
        }
        {
            const size = this.indices.GetSize()
            chunk.indicesOffset = buffers.indicesOffset
            chunk.indicesSize = size
            this.indices.CopyTo(buffers.indices, buffers.indicesOffset)
            buffers.indicesOffset += size
        }
        return chunk
    }
}

class IndexedChunkWriter {
    constructor(chunk, verticesCount) {
        this.chunk = chunk
        this.verticesCount = verticesCount
        this.verticesOffset = this.chunk.vertices.GetSize() / 2
        this.numVerticesPushed = 0
    }

    PushVertex(v) {
        if (this.numVerticesPushed === this.verticesCount) {
            throw new Error()
        }
        this.chunk.vertices.Push(v.x)
        this.chunk.vertices.Push(v.y)
        this.numVerticesPushed++
    }

    PushIndex(idx) {
        if (idx < 0 || idx >= this.verticesCount) {
            throw new Error(`Index out of range: ${idx}/${this.verticesCount}`)
        }
        this.chunk.indices.Push(idx + this.verticesOffset)
    }

    Finish() {
        if (this.numVerticesPushed !== this.verticesCount) {
            throw new Error(`Not all vertices pushed: ${this.numVerticesPushed}/${this.verticesCount}`)
        }
    }
}

/** Internal entity representation. DXF features are decomposed into these simpler entities. Whole
 * entity always shares single material.
 */
export class Entity {
    /** @param {object} params
     * @param {number} params.type See Entity.Type
     * @param {Array<{x: number, y: number}>} params.vertices
     * @param {?number[]} params.indices Indices for indexed geometry.
     * @param {?string} params.layer
     * @param {number} params.color
     * @param {?number} params.lineType
     * @param {Boolean} params.shape true if closed shape.
     */
    constructor({type, vertices, indices = null, layer = null, color, lineType = 0,
                 shape = false}) {
        this.type = type
        this.vertices = vertices
        this.indices = indices
        this.layer = layer
        this.color = color
        this.lineType = lineType
        this.shape = shape
    }

    /** Check the entity can be written to a batch. A non-finite vertex would otherwise poison the
     * scene origin and bounds, which blanks the whole drawing, and an index past the vertices
     * draws garbage.
     *
     * @throws {Error} When the entity is not valid.
     */
    Validate() {
        for (const v of this.vertices) {
            CheckFinitePoint(v, "vertex")
        }
        if (this.indices) {
            const n = this.vertices.length
            for (const idx of this.indices) {
                if (!Number.isInteger(idx) || idx < 0 || idx >= n) {
                    throw new Error(`Index ${idx} out of range of ${n} vertices`)
                }
            }
        }
    }

    *_IterateVertices(startIndex, count) {
        for (let idx = startIndex; idx < startIndex + count; idx++) {
            yield this.vertices[idx]
        }
    }

    /** Split line into chunks with at most INDEXED_CHUNK_SIZE vertices in each one. Each chunk is
     * an object with the following properties:
     *  * "verticesCount" - length of "vertices"
     *  * "vertices" - iterator for included vertices.
     *  * "indices" - iterator for indices.
     *  Closed shapes are handled properly.
     *
     * Consecutive chunks **overlap by one vertex**: the last vertex of a chunk is repeated as the
     * first vertex of the next one. Without that overlap the segment spanning a chunk boundary
     * belongs to no chunk at all, and a polyline longer than INDEXED_CHUNK_SIZE draws with a gap
     * at every boundary.
     */
    *_IterateLineChunks() {
        const verticesCount = this.vertices.length
        if (verticesCount < 2) {
            return
        }
        const _this = this
        let chunkOffset = 0
        let isClosingEmitted = false

        while (chunkOffset < verticesCount - 1) {
            const remaining = verticesCount - chunkOffset
            const count = Math.min(INDEXED_CHUNK_SIZE, remaining)
            const isLast = count === remaining

            let vertices, indices, chunkVerticesCount

            if (isLast && this.shape && chunkOffset === 0) {
                /* The whole shape fits in one chunk, so it is closed by an index pointing back at
                 * its own first vertex and that vertex is not stored twice. This is the common
                 * case by far - most closed polylines are small.
                 */
                vertices = this._IterateVertices(chunkOffset, count)
                indices = _IterateLineIndices(count, true)
                chunkVerticesCount = count
                isClosingEmitted = true

            } else if (isLast && this.shape && count < INDEXED_CHUNK_SIZE) {
                /* The shape's first vertex lives in an earlier chunk and cannot be addressed from
                 * here, so it is repeated to carry the closing segment. There is room for it.
                 */
                vertices = (function*() {
                    yield* _this._IterateVertices(chunkOffset, count)
                    yield _this.vertices[0]
                })()
                indices = _IterateLineIndices(count + 1, false)
                chunkVerticesCount = count + 1
                isClosingEmitted = true

            } else {
                vertices = this._IterateVertices(chunkOffset, count)
                indices = _IterateLineIndices(count, false)
                chunkVerticesCount = count
            }

            yield {
                verticesCount: chunkVerticesCount,
                vertices,
                indices
            }

            /* Step back one vertex, so the next chunk starts where this one ended. */
            chunkOffset += count - 1
        }

        if (this.shape && !isClosingEmitted) {
            /* Corner case - the closing vertex did not fit into the last chunk, so the closing
             * segment gets a chunk of its own.
             */
            yield {
                verticesCount: 2,
                vertices: (function*() {
                    yield _this.vertices[verticesCount - 1]
                    yield _this.vertices[0]
                })(),
                indices: _IterateLineIndices(2, false)
            }
        }
    }

    /** Split triangles into chunks with at most INDEXED_CHUNK_SIZE vertices in each one, in the
     * same form as _IterateLineChunks() yields. Triangles are independent, so unlike line chunks
     * these need no overlap; a vertex shared by triangles on both sides of a split is stored in
     * each chunk referring to it.
     *
     * Triangles are taken in the order of their median vertex index rather than as given. Earcut
     * emits a large polygon's triangles in z-order, so a chunk filled in that order references
     * vertices from all along the boundary, each of them stored again by a later chunk - over a
     * third of the vertices for a 500k-vertex hatch. Boundary order keeps each chunk to a
     * contiguous run of the boundary instead. The median rather than the lowest index, because
     * on a boundary with rounding noise in its coordinates earcut leaves fans of tens of thousands
     * of triangles around one vertex: by lowest index the whole fan lands in its hub's chunk and
     * drags its spokes in from all around the boundary, while by median each fan triangle goes
     * with its spokes and only the hub is repeated.
     */
    *_IterateTriangleChunks() {
        if (this.vertices.length <= INDEXED_CHUNK_SIZE) {
            /* Everything but a large solid hatch, so no remapping for the common case. */
            yield {
                verticesCount: this.vertices.length,
                vertices: this.vertices,
                indices: this.indices
            }
            return
        }
        const numTriangles = this.indices.length / 3
        const medianIndices = new Uint32Array(numTriangles)
        const order = new Uint32Array(numTriangles)
        for (let i = 0; i < numTriangles; i++) {
            const a = this.indices[i * 3]
            const b = this.indices[i * 3 + 1]
            const c = this.indices[i * 3 + 2]
            medianIndices[i] = a + b + c - Math.min(a, b, c) - Math.max(a, b, c)
            order[i] = i
        }
        order.sort((a, b) => medianIndices[a] - medianIndices[b])

        let vertices = []
        let indices = []
        /* Entity vertex index -> index in the current chunk. */
        let remap = new Map()
        for (const triangle of order) {
            const base = triangle * 3
            let numNew = 0
            for (let j = base; j < base + 3; j++) {
                if (!remap.has(this.indices[j])) {
                    numNew++
                }
            }
            if (vertices.length + numNew > INDEXED_CHUNK_SIZE) {
                yield {verticesCount: vertices.length, vertices, indices}
                vertices = []
                indices = []
                remap = new Map()
            }
            for (let j = base; j < base + 3; j++) {
                const idx = this.indices[j]
                let chunkIdx = remap.get(idx)
                if (chunkIdx === undefined) {
                    chunkIdx = vertices.length
                    remap.set(idx, chunkIdx)
                    vertices.push(this.vertices[idx])
                }
                indices.push(chunkIdx)
            }
        }
        if (indices.length > 0) {
            yield {verticesCount: vertices.length, vertices, indices}
        }
    }
}

Entity.Type = Object.freeze({
    POINTS: 0,
    /** Each vertices pair defines a segment. */
    LINE_SEGMENTS: 1,
    POLYLINE: 2,
    TRIANGLES: 3
})

function* _IterateLineIndices(verticesCount, close) {
    for (let idx = 0; idx < verticesCount - 1; idx++) {
        yield idx
        yield idx + 1
    }
    if (close && verticesCount > 2) {
        yield verticesCount - 1
        yield 0
    }
}

/** Point display mode, $PDMODE system variable. */
const PdMode = Object.freeze({
    DOT: 0,
    NONE: 1,
    PLUS: 2,
    CROSS: 3,
    TICK: 4,
    MARK_MASK: 0xf,

    CIRCLE: 0x20,
    SQUARE: 0x40,

    SHAPE_MASK: 0xf0
})

/** DIMSTYLE variables holding a DXF color number rather than a plain value. */

/** What a dimension style means by a variable it does not hold: a file leaves out the ones which
 * have these values, whatever its units.
 */
const OMITTED_DIM_STYLE_VALUES = {
    DIMTXT: 0.18,
    DIMASZ: 0.18,
    DIMGAP: 0.09,
    DIMSCALE: 1,
    DIMTAD: 0,
    DIMCLRD: 0,
    DIMCLRT: 0,
    DIMLDRBLK: ""
}

/** Where the text of a dimension stands is up to its style alone, never to the header. */
const DIM_TEXT_PLACE_VARS = new Set(["DIMTAD", "DIMGAP"])

const DIM_COLOR_VARS = new Set(["DIMCLRD", "DIMCLRE", "DIMCLRT"])

/** Special color values, used for block entities. Regular entity color is resolved instantly. */
export const ColorCode = Object.freeze({
    BY_LAYER: -1,
    BY_BLOCK: -2
})

/** Default values for `sceneOptions`, the scene generation options a viewer is constructed
 * with. An option left out takes its value from here.
 */
DxfScene.DefaultOptions = {
    /** Target angle for each segment of tessellated arc, in radians.
     * @default 10 degrees
     */
    arcTessellationAngle: 10 / 180 * Math.PI,
    /** Divide arc to at least the specified number of segments.
     * @default
     */
    minArcTessellationSubdivisions: 8,
    /** Render meshes (3DFACE group, POLYLINE polyface mesh) as wireframe instead of solid.
     * @default
     */
    wireframeMesh: false,
    /** Suppress paper-space entities when true (only model-space is rendered).
     * @default
     */
    suppressPaperSpace: false,
    /** States of a layer which hide what is on it, any of "off" and "frozen". Each entity is hidden
     * or not by itself, as CAD programs do it: an entity on layer "0" of a block takes the layer
     * the block is inserted on, a block inserted on a layer switched off loses those entities only,
     * and one inserted on a frozen layer is hidden as a whole. What is hidden is not in the scene,
     * so it does not count for the bounds, and DxfViewer.ShowLayer() can not show it.
     *
     * By default frozen layers are left out and layers switched off are hidden by the viewer, a
     * block with all its content by the layer it is inserted on, until ShowLayer() shows them.
     * @default
     */
    hidingLayerStates: null,
    /* Read from the leaf module rather than from TextRenderer.DefaultOptions, which is not yet
     * initialized at this point when the module graph is entered through TextRenderer.js. See
     * TextRendererOptions.js.
     */
    /** Text rendering options. See {@link TextRendererOptions}. */
    textOptions: DefaultTextOptions
}
