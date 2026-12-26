import type { Geometry, GeometryUtils, Mat4 } from '../../build/playcanvas.js';

declare const geometryUtils: typeof GeometryUtils;
declare const matrix: Mat4;
declare const tagged: Geometry & { tag: string };

// the geometry is returned with the type it was passed with
const tag: string = geometryUtils.transform(tagged, matrix).tag;

// @ts-expect-error Only a Geometry can be transformed.
geometryUtils.transform({}, matrix);
// @ts-expect-error The transform must be a Mat4.
geometryUtils.transform(tagged, [1, 0, 0, 0]);
