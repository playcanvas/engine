import { setSkyboxTextures } from '../../scene/sky/skybox-sky.js';

/**
 * @import { AppBase } from '../app-base.js'
 * @import { Asset } from './asset.js'
 */

/**
 * Lights the scene with a cubemap asset, and draws it behind the scene: loads the asset, makes a
 * sky of it, assigned to {@link Scene#environment} and {@link Scene#background}, and updates it when
 * the asset changes or is removed. It follows the skybox of the scene settings. The handler of
 * cubemap assets owns it.
 *
 * @ignore
 */
class SkyboxFollower {
    /**
     * @type {AppBase}
     * @private
     */
    _app;

    /**
     * @type {Asset|null}
     * @private
     */
    _asset = null;

    /**
     * @param {AppBase} app - The application.
     */
    constructor(app) {
        this._app = app;
    }

    /**
     * Follows the skybox of the render settings of a scene, if they have one.
     *
     * @param {object} render - The render settings.
     */
    applySettings(render) {
        if (render.hasOwnProperty('skybox')) {
            const { assets } = this._app;
            const asset = render.skybox ? assets.get(render.skybox) : null;
            if (render.skybox && !asset) {
                assets.once(`add:${render.skybox}`, this.follow, this);
            } else {
                this.follow(asset);
            }
        }
    }

    /**
     * Follows an asset instead of the current one.
     *
     * @param {Asset|null} asset - The cubemap asset, or null to remove the sky.
     */
    follow(asset) {
        if (asset !== this._asset) {
            const { assets, scene } = this._app;

            // cleanup previous asset
            const previous = this._asset;
            if (previous) {
                assets.off(`load:${previous.id}`, this._onChange, this);
                assets.off(`remove:${previous.id}`, this._onRemove, this);
                previous.off('change', this._onChange, this);
            }

            // set new asset
            this._asset = asset;
            if (asset) {
                assets.on(`load:${asset.id}`, this._onChange, this);
                assets.once(`remove:${asset.id}`, this._onRemove, this);
                asset.on('change', this._onChange, this);

                // the faces are used whatever the blur of the background, as the reflections are sharp
                asset.loadFaces = true;

                assets.load(asset);
            }

            // without the textures of the previous asset, those of the new one assign the sky again
            setSkyboxTextures(scene, null);
            this._onChange();
        }
    }

    /** @private */
    _onRemove() {
        this.follow(null);
    }

    /** @private */
    _onChange() {
        setSkyboxTextures(this._app.scene, this._asset ? this._asset.resources : null);
    }
}

export { SkyboxFollower };
