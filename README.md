# line-label-positioner

Pick label positions for lines on a map, on a stretch that stays clear of the other lines.

Extracted from [Cupperly](https://cupperly.app/).

<img width="1367" height="653" alt="Two routes from Northampton to Lowell, each labelled on the stretch the other doesn't share." src="https://raw.githubusercontent.com/yigithaneroglu/line-label-positioner/main/screenshot.png" />

```bash
npm install line-label-positioner
```

```ts
import {lineLabelPositions} from 'line-label-positioner'

// Two routes that start at the same point, then split
lineLabelPositions([
  [[4, 52], [5, 51], [6, 50]], // each line is a list of [longitude, latitude] points
  [[4, 52], [5, 53], [6, 54]],
], {clearanceMeters: 100})
// Each label goes on the part of its route that's away from the other one:
// [[5.5, 50.5], [5.5, 53.5]]
```

For each line, it returns a point in the middle of the longest stretch that is at least `clearanceMeters` (default 100) away from every other line, or `null` if there is no such stretch.

## Notes

- Built for city to regional scale route geometries from routing engines.
- Known limitations:
  - No antimeridian support.
  - Distances get less accurate over very long ranges (it uses one flat-earth approximation).
- Only picks a point. It doesn't measure text or avoid overlapping labels.
- Throws a `RangeError` on invalid input.
