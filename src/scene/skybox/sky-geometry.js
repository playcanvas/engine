import { Debug } from '../../core/debug.js';
import { SKYTYPE_BOX, SKYTYPE_DOME, SKYTYPE_INFINITE } from '../constants.js';
import { Mesh } from '../mesh.js';
import { BoxGeometry } from '../geometry/box-geometry.js';
import { DomeGeometry } from '../geometry/dome-geometry.js';

/**
 * @import { GraphicsDevice } from '../../platform/graphics/graphics-device.js'
 */

// the height of the dome, whose width and depth are 1, as those of the box
const DOME_HEIGHT = 0.55;

/**
 * The geometry of the background. A dome and a box stand on the y = 0 plane, centered on it.
 *
 * @ignore
 */
class SkyGeometry {
    /**
     * Returns the height of a dome or a box, whose width and depth are 1.
     *
     * @param {string} type - The type of the sky. One of the SKYTYPE_* constants.
     * @returns {number} The height.
     */
    static height(type) {
        return type === SKYTYPE_DOME ? DOME_HEIGHT : 1;
    }

    static create(device, type) {
        switch (type) {
            case SKYTYPE_BOX: return SkyGeometry.box(device);
            case SKYTYPE_DOME: return SkyGeometry.dome(device);
        }
        Debug.assert(type === SKYTYPE_INFINITE, `Unsupported sky geometry type ${type}`);
        return SkyGeometry.infinite(device);
    }

    /**
     * A single triangle covering the screen, its positions given in clip space. The vertex shader
     * rebuilds the view direction of each corner from the projection, so the sky does not depend
     * on the clip planes of the camera.
     *
     * @param {GraphicsDevice} device - The graphics device.
     * @returns {Mesh} The mesh.
     */
    static infinite(device) {
        const mesh = new Mesh(device);
        mesh.setPositions([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
        mesh.update();
        return mesh;
    }

    static box(device) {
        return Mesh.fromGeometry(device, new BoxGeometry({ yOffset: 0.5 }));
    }

    static dome(device) {

        const geom = new DomeGeometry({
            latitudeBands: 50,
            longitudeBands: 50
        });

        // remove unused normals and uvs
        geom.normals = undefined;
        geom.uvs = undefined;

        return Mesh.fromGeometry(device, geom);
    }
}

export { SkyGeometry };
