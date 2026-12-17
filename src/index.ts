import CheapRuler from 'cheap-ruler'
import RBush, {type BBox} from 'rbush'

const DEFAULT_CLEARANCE_METERS = 100

export type Position = [longitude: number, latitude: number]
export type Line = readonly Position[]
export type Options = {clearanceMeters?: number}
type Segment = { start: Position, end: Position }
type IndexedSegment = BBox & { line: number, segment: Segment }
const segmentBBox = ({start, end}: Segment): BBox => ({
  minX: Math.min(start[0], end[0]),
  minY: Math.min(start[1], end[1]),
  maxX: Math.max(start[0], end[0]),
  maxY: Math.max(start[1], end[1]),
})


/**
 * Returns one possible label position for each line.
 */
export function lineLabelPositions(lines: readonly Line[], options: Options = {}): (Position | null)[] {
  const clearanceMeters = options.clearanceMeters ?? DEFAULT_CLEARANCE_METERS

  if (!Number.isFinite(clearanceMeters) || clearanceMeters <= 0)
    throw new RangeError('clearanceMeters must be a finite positive number')

  if (!lines.length) return []

  const range = latitudeRange(lines)
  if (!range) return lines.map(() => null)

  const ruler = new CheapRuler((range[0] + range[1]) / 2, 'kilometers')
  const clearanceKm = clearanceMeters / 1000
  const index = buildLineIndex(lines)

  return lines.map((line, i) =>
    calculateLabelPosition(line, i, ruler, index, clearanceKm),
  )
}

/**
 * Validates all positions and returns their latitude range.
 */
function latitudeRange(lines: readonly Line[]): [min: number, max: number] | null {
  let min = 90
  let max = -90

  for (const line of lines) {
    for (const [lon, lat] of line) {
      if (!Number.isFinite(lon) || lon < -180 || lon > 180 || !Number.isFinite(lat) || lat < -90 || lat > 90)
        throw new RangeError('coordinates must be finite [longitude, latitude] values in geographic bounds')

      min = Math.min(min, lat)
      max = Math.max(max, lat)
    }
  }

  return max < min ? null : [min, max]
}

/**
 * Builds a spatial RBush index of all line segments for fast clearance checks.
 */
function buildLineIndex(lines: readonly Line[]): RBush<IndexedSegment> {
  const index = new RBush<IndexedSegment>()
  const segments: IndexedSegment[] = []
  const samePosition = (a: Position, b: Position): boolean => a[0] === b[0] && a[1] === b[1]

  for (const [lineIndex, line] of lines.entries()) {
    line.slice(1).forEach((end, i) => { // pair each point with the previous one
      const segment = {start: line[i], end}
      if (samePosition(segment.start, segment.end)) return // ignore zero-length segments
      segments.push({...segmentBBox(segment), line: lineIndex, segment})
    })
  }

  index.load(segments)
  return index
}

/**
 * Calculates the best position for a label on one line.
 */
function calculateLabelPosition(line: Line, lineIndex: number, ruler: CheapRuler, index: RBush<IndexedSegment>, clearanceKm: number): Position | null {
  const midpoint = (line: Line): Position => ruler.along(line, ruler.lineDistance(line) / 2) as Position

  let best: Position[] = []
  let bestLength = 0
  let current: Position[] = []

  const saveCurrent = () => {
    if (current.length) {
      const length = ruler.lineDistance(current)
      if (length > bestLength) {
        best = current
        bestLength = length
      }
    }
    current = []
  }

  for (let i = 1; i < line.length; i++) {
    const start = line[i - 1], end = line[i]
    if (ruler.distance(start, end) === 0) continue // ignore zero-length segments

    if (hasClearance({start, end}, lineIndex, ruler, index, clearanceKm)) current.length ? current.push(end) : current.push(start, end)
    else saveCurrent()
  }

  saveCurrent()
  return best.length ? midpoint(best) : null
}

/**
 * Returns whether this segment stays at least clearanceKm away from every other line.
 */
function hasClearance(segment: Segment, lineIndex: number, ruler: CheapRuler, index: RBush<IndexedSegment>, clearanceKm: number): boolean {
  const {minX, minY, maxX, maxY} = segmentBBox(segment)
  const [x1, y1, x2, y2] = ruler.bufferBBox([minX, minY, maxX, maxY], clearanceKm)

  for (const other of index.search({minX: x1, minY: y1, maxX: x2, maxY: y2})) {
    if (other.line !== lineIndex && segmentDistance(ruler, segment, other.segment) < clearanceKm) return false
  }

  return true
}

/**
 * Returns the minimum distance in kilometers between two line segments.
 *
 * CheapRuler provides point-to-segment distance but not segment-to-segment
 * distance, so intersecting segments are handled explicitly first.
 */
function segmentDistance(ruler: CheapRuler, first: Segment, second: Segment): number {

  function intersects(first: Segment, second: Segment): boolean {
    // Which side of the segment's line the point lies on.
    const orientation = (segment: Segment, point: Position) =>
      (segment.end[0] - segment.start[0]) * (point[1] - segment.start[1]) -
      (segment.end[1] - segment.start[1]) * (point[0] - segment.start[0])

    // Whether the endpoints of one segment lie on opposite sides of the other's line.
    const straddles = (segment: Segment, other: Segment) =>
      orientation(segment, other.start) * orientation(segment, other.end) <= 0

    // Whether the segments' bounding boxes overlap on both axes.
    const boundsOverlap =
      // Check the x-axis first
      Math.max(first.start[0], first.end[0]) >= Math.min(second.start[0], second.end[0]) &&
      Math.max(second.start[0], second.end[0]) >= Math.min(first.start[0], first.end[0]) &&
      // Check the y-axis as well
      Math.max(first.start[1], first.end[1]) >= Math.min(second.start[1], second.end[1]) &&
      Math.max(second.start[1], second.end[1]) >= Math.min(first.start[1], first.end[1])

    // Segments intersect if their bounding boxes overlap and each segment straddles the other.
    return boundsOverlap && straddles(first, second) && straddles(second, first)
  }

  if (intersects(first, second)) return 0

  // Otherwise the shortest distance is from one endpoint to the other segment.
  return Math.min(
    ruler.pointToSegmentDistance(first.start, second.start, second.end),
    ruler.pointToSegmentDistance(first.end, second.start, second.end),
    ruler.pointToSegmentDistance(second.start, first.start, first.end),
    ruler.pointToSegmentDistance(second.end, first.start, first.end),
  )
}
