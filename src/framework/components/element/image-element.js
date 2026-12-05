import { Debug } from '../../../core/debug.js';
import { TRACEID_ELEMENT } from '../../../core/constants.js';
import { math } from '../../../core/math/math.js';
import { Color } from '../../../core/math/color.js';
import { Vec2 } from '../../../core/math/vec2.js';
import { Vec3 } from '../../../core/math/vec3.js';
import { Vec4 } from '../../../core/math/vec4.js';
import {
    PRIMITIVE_TRISTRIP,
    SEMANTIC_POSITION, SEMANTIC_NORMAL, SEMANTIC_TEXCOORD0,
    TYPE_FLOAT32
} from '../../../platform/graphics/constants.js';
import { VertexBuffer } from '../../../platform/graphics/vertex-buffer.js';
import { VertexFormat } from '../../../platform/graphics/vertex-format.js';
import { DeviceCache } from '../../../platform/graphics/device-cache.js';
import {
    LAYER_HUD, LAYER_WORLD,
    SPRITE_RENDERMODE_SIMPLE, SPRITE_RENDERMODE_SLICED, SPRITE_RENDERMODE_TILED
} from '../../../scene/constants.js';
import { Mesh } from '../../../scene/mesh.js';
import { MeshInstance } from '../../../scene/mesh-instance.js';
import { FITMODE_STRETCH, FITMODE_CONTAIN, FITMODE_COVER } from './constants.js';
import { Asset } from '../../asset/asset.js';
import { AssetReference } from '../../asset/asset-reference.js';
import { ElementRenderable } from './element-renderable.js';

/**
 * @import { BoundingBox } from '../../../core/shape/bounding-box.js'
 * @import { EventHandle } from '../../../core/event-handle.js'
 * @import { Material } from '../../../scene/materials/material.js'
 * @import { Sprite } from '../../../scene/sprite.js'
 * @import { Texture } from '../../../platform/graphics/texture.js'
 */

const _tempColor = new Color();
const _vertexFormatDeviceCache = new DeviceCache();

class ImageRenderable extends ElementRenderable {
    constructor(element, mesh, material) {
        super(element);

        this.mesh = mesh;
        this.meshInstance = new MeshInstance(this.mesh, material, this.node);
        this.meshInstance.name = `ImageElement: ${element.entity.name}`;
        this.meshInstance.castShadows = false;
        this.meshInstance.receiveShadows = false;
        this.addMeshInstance(this.meshInstance);

        this.unmaskMeshInstance = null;
    }

    destroy() {
        this.setMaterial(null); // clear material references
        super.destroy();

        this.mesh = null;
        this.meshInstance = null;
        this.unmaskMeshInstance = null;
    }

    setMesh(mesh) {
        if (!this.meshInstance) return;

        this.mesh = mesh;

        this.meshInstance.mesh = mesh;
        this.meshInstance.visible = !!mesh;

        if (this.unmaskMeshInstance) {
            this.unmaskMeshInstance.mesh = mesh;
        }
        this.forceUpdateAabb();
    }

    setMask(mask) {
        if (!this.meshInstance) return;

        if (mask) {
            const entity = this._element.entity;
            this.unmaskMeshInstance = new MeshInstance(this.mesh, this.meshInstance.material, this.node);
            this.unmaskMeshInstance.name = `Unmask: ${entity.name}`;
            this.unmaskMeshInstance.castShadows = false;
            this.unmaskMeshInstance.receiveShadows = false;
            this.unmaskMeshInstance.pick = false;

            // copy parameters
            for (const [name, parameter] of this.meshInstance.parameters) {
                this.unmaskMeshInstance.setParameter(name, parameter.data);
            }

            this.addMeshInstance(this.unmaskMeshInstance);
        } else if (this.unmaskMeshInstance) {
            this.removeMeshInstance(this.unmaskMeshInstance);
            this.unmaskMeshInstance.destroy();
            this.unmaskMeshInstance = null;
        }
    }

    // the unmask mesh instance has its own stencil parameters, see setUnmaskStencil
    setStencil(stencilParameters) {
        this.stencil = stencilParameters;
        if (this.meshInstance) {
            this.meshInstance.stencilFront = stencilParameters;
            this.meshInstance.stencilBack = stencilParameters;
        }
    }

    setUnmaskStencil(stencilParameters) {
        if (this.unmaskMeshInstance) {
            this.unmaskMeshInstance.stencilFront = stencilParameters;
            this.unmaskMeshInstance.stencilBack = stencilParameters;
        }
    }

    // the unmask mesh instance has its own draw order, see ElementMasks#updateUnmaskDrawOrder
    setDrawOrder(drawOrder) {
        if (!this.meshInstance) {
            return;
        }

        Debug.trace(TRACEID_ELEMENT, 'setDrawOrder: ', this.meshInstance.name, drawOrder);

        this.meshInstance.drawOrder = drawOrder;
    }
}

class ImageElement {
    /**
     * @type {EventHandle|null}
     * @private
     */
    _evtSetMeshes = null;

    constructor(element) {
        this._element = element;
        this._entity = element.entity;
        this._system = element.system;

        // the assets of the material, texture and sprite
        const assets = this._system.app.assets;
        const callbacks = {
            add: this._onAssetAdd,
            load: this._onAssetLoad,
            remove: this._onAssetRemove,
            unload: this._onAssetUnload
        };
        /** @type {AssetReference} */
        this._materialReference = new AssetReference('materialAsset', this, assets, callbacks, this);
        /** @type {AssetReference} */
        this._textureReference = new AssetReference('textureAsset', this, assets, callbacks, this);
        /** @type {AssetReference} */
        this._spriteReference = new AssetReference('spriteAsset', this, assets, callbacks, this);

        /**
         * The load of the texture atlas that the sprite asset's sprite waits for.
         *
         * @type {EventHandle|null}
         */
        this._evtAtlasLoad = null;

        /**
         * The changes of the sprite asset, whose sprite can be replaced without the asset loading.
         *
         * @type {EventHandle|null}
         */
        this._evtSpriteAssetChange = null;

        // public
        /** @type {Texture} */
        this._texture = null;
        /** @type {Material} */
        this._material = null;
        /** @type {Sprite} */
        this._sprite = null;
        this._spriteFrame = 0;
        /** @type {number} */
        this._pixelsPerUnit = null;
        this._targetAspectRatio = -1; // will be set when assigning textures

        this._rect = new Vec4(0, 0, 1, 1); // x, y, w, h

        this._mask = false; // this image element is a mask
        this._maskRef = 0; // id used in stencil buffer to mask

        // 9-slicing
        this._outerScale = new Vec2();
        this._outerScaleUniform = new Float32Array(2);
        this._innerOffset = new Vec4();
        this._innerOffsetUniform = new Float32Array(4);
        this._atlasRect = new Vec4();
        this._atlasRectUniform = new Float32Array(4);

        this._defaultMesh = this._createMesh();
        this._renderable = new ImageRenderable(element, this._defaultMesh, this._material);

        // set default colors
        this._color = new Color(1, 1, 1, 1);
        this._colorUniform = new Float32Array([1, 1, 1, 1]);
        // Custom materials can still consume the legacy vec3 emissive uniform.
        this._emissiveUniform = this._colorUniform.subarray(0, 3);
        this._updateRenderableEmissive();
        this._updateRenderableOpacity();

        this._updateAabbFunc = this._updateAabb.bind(this);

        // initialize based on screen
        this._onScreenChange(this._element.screen);

        // listen for events
        this._element.on('resize', this._onParentResizeOrPivotChange, this);
        this._element.on('set:pivot', this._onParentResizeOrPivotChange, this);
        this._element.on('screen:set:screenspace', this._onScreenSpaceChange, this);
        this._element.on('set:screen', this._onScreenChange, this);
        this._element.on('set:draworder', this._onDrawOrderChange, this);
        this._element.on('screen:set:resolution', this._onResolutionChange, this);

        // If not being initialized (i.e., type changed after component was already enabled),
        // we need to call onEnable to add the model to layers
        if (!element._beingInitialized && element.enabled && element.entity.enabled) {
            this.onEnable();
        }
    }

    destroy() {
        // reset all assets to unbind all asset events
        this.textureAsset = null;
        this.spriteAsset = null;
        this.materialAsset = null;

        this._renderable.setMesh(this._defaultMesh);
        this._renderable.destroy();
        this._defaultMesh = null;

        this._element.off('resize', this._onParentResizeOrPivotChange, this);
        this._element.off('set:pivot', this._onParentResizeOrPivotChange, this);
        this._element.off('screen:set:screenspace', this._onScreenSpaceChange, this);
        this._element.off('set:screen', this._onScreenChange, this);
        this._element.off('set:draworder', this._onDrawOrderChange, this);
        this._element.off('screen:set:resolution', this._onResolutionChange, this);
    }

    _onResolutionChange(res) {
    }

    _onParentResizeOrPivotChange() {
        if (this._renderable.mesh) {
            this._updateMesh(this._renderable.mesh);
        }
    }

    _onScreenSpaceChange(value) {
        this._updateMaterial(value);
    }

    _onScreenChange(screen, previous) {
        if (screen) {
            this._updateMaterial(screen.screen.screenSpace);

        } else {
            this._updateMaterial(false);
        }
    }

    _onDrawOrderChange(order) {
        this._renderable.setDrawOrder(order);

        // the unmask renders after the elements below the mask, so it waits for their draw order
        if (this.mask && this._element.screen) {
            this._element.screen.screen.once('syncdraworder', this._onSyncDrawOrder, this);
        }
    }

    _onSyncDrawOrder() {
        if (this._renderable.unmaskMeshInstance) {
            this._system._masks.updateUnmaskDrawOrder(this._element);
        }
    }

    // Returns true if we are using a material other than the default materials. An image with a
    // material asset uses a default material until the asset loads, and after it is unloaded or
    // removed from the registry.
    _hasUserMaterial() {
        return !!this._material &&
               this._system.defaultImageMaterials.indexOf(this._material) === -1;
    }

    _use9Slicing() {
        return this.sprite && (this.sprite.renderMode === SPRITE_RENDERMODE_SLICED || this.sprite.renderMode === SPRITE_RENDERMODE_TILED);
    }

    // The default material for the image's mask and sprite render mode. The element system
    // creates each of the default materials when it is first used.
    _getDefaultMaterial(screenSpace) {
        const mask = !!this._mask;
        const renderMode = this._sprite?.renderMode;
        const nineSliced = renderMode === SPRITE_RENDERMODE_SLICED;
        const nineTiled = renderMode === SPRITE_RENDERMODE_TILED;
        return this._system.getImageElementMaterial(screenSpace, mask, nineSliced, nineTiled);
    }

    _updateMaterial(screenSpace) {
        if (!this._hasUserMaterial()) {
            this._material = this._getDefaultMaterial(screenSpace);
        }

        if (this._renderable) {
            // culling is always true for non-screenspace (frustum is used); for screenspace, use the 'cull' property
            const elementScreenSpace = this._element._isScreenSpace();
            const cull = !elementScreenSpace || this._element._isScreenCulled();
            this._renderable.setCull(cull, cull && elementScreenSpace);
            this._renderable.setMaterial(this._material);
            this._renderable.setScreenSpace(screenSpace);
            this._renderable.setLayer(screenSpace ? LAYER_HUD : LAYER_WORLD);
        }
    }

    // build a quad for the image
    _createMesh() {
        const element = this._element;
        const w = element.calculatedWidth;
        const h = element.calculatedHeight;
        const r = this._rect;
        const device = this._system.app.graphicsDevice;

        // content of the vertex buffer for 4 vertices, rendered as a tristrip
        const vertexData = new Float32Array([
            w, 0, 0,                        // position
            0, 0, 1,                        // normal
            r.x + r.z, 1.0 - r.y,           // uv

            w, h, 0,                        // position
            0, 0, 1,                        // normal
            r.x + r.z, 1.0 - (r.y + r.w),   // uv

            0, 0, 0,                        // position
            0, 0, 1,                        // normal
            r.x, 1.0 - r.y,                 // uv

            0, h, 0,                        // position
            0, 0, 1,                        // normal
            r.x, 1.0 - (r.y + r.w)          // uv
        ]);

        // per device cached vertex format, to share it by all vertex buffers
        const vertexFormat = _vertexFormatDeviceCache.get(device, () => {
            return new VertexFormat(device, [
                { semantic: SEMANTIC_POSITION, components: 3, type: TYPE_FLOAT32 },
                { semantic: SEMANTIC_NORMAL, components: 3, type: TYPE_FLOAT32 },
                { semantic: SEMANTIC_TEXCOORD0, components: 2, type: TYPE_FLOAT32 }
            ]);
        });

        const vertexBuffer = new VertexBuffer(device, vertexFormat, 4, {
            data: vertexData.buffer
        });

        const mesh = new Mesh(device);
        mesh.vertexBuffer = vertexBuffer;
        mesh.primitive[0].type = PRIMITIVE_TRISTRIP;
        mesh.primitive[0].base = 0;
        mesh.primitive[0].count = 4;
        mesh.primitive[0].indexed = false;
        mesh.aabb.setMinMax(Vec3.ZERO, new Vec3(w, h, 0));

        this._updateMesh(mesh);

        return mesh;
    }

    _updateMesh(mesh) {
        const element = this._element;
        let w = element.calculatedWidth;
        let h = element.calculatedHeight;

        if (element.fitMode !== FITMODE_STRETCH && this._targetAspectRatio > 0) {
            const actualRatio = element.calculatedWidth / element.calculatedHeight;
            // check which coordinate must change in order to preserve the source aspect ratio
            if ((element.fitMode === FITMODE_CONTAIN && actualRatio > this._targetAspectRatio) ||
                (element.fitMode === FITMODE_COVER && actualRatio < this._targetAspectRatio)) {
                // use 'height' to re-calculate width
                w = element.calculatedHeight * this._targetAspectRatio;
            } else {
                // use 'width' to re-calculate height
                h = element.calculatedWidth / this._targetAspectRatio;
            }
        }

        // update material
        const screenSpace = element._isScreenSpace();
        this._updateMaterial(screenSpace);

        // force update meshInstance aabb
        if (this._renderable) this._renderable.forceUpdateAabb();

        if (this.sprite && (this.sprite.renderMode === SPRITE_RENDERMODE_SLICED || this.sprite.renderMode === SPRITE_RENDERMODE_TILED)) {

            // calculate inner offset from the frame's border
            const frameData = this._sprite.atlas.frames[this._sprite.frameKeys[this._spriteFrame]];
            const borderWidthScale = 2 / frameData.rect.z;
            const borderHeightScale = 2 / frameData.rect.w;

            this._innerOffset.set(
                frameData.border.x * borderWidthScale,
                frameData.border.y * borderHeightScale,
                frameData.border.z * borderWidthScale,
                frameData.border.w * borderHeightScale
            );

            const tex = this.sprite.atlas.texture;
            this._atlasRect.set(frameData.rect.x / tex.width,
                frameData.rect.y / tex.height,
                frameData.rect.z / tex.width,
                frameData.rect.w / tex.height);

            // scale: apply PPU
            const ppu = this._pixelsPerUnit !== null ? this._pixelsPerUnit : this.sprite.pixelsPerUnit;
            const scaleMulX = frameData.rect.z / ppu;
            const scaleMulY = frameData.rect.w / ppu;

            // scale borders if necessary instead of overlapping
            this._outerScale.set(Math.max(w, this._innerOffset.x * scaleMulX), Math.max(h, this._innerOffset.y * scaleMulY));

            let scaleX = scaleMulX;
            let scaleY = scaleMulY;

            this._outerScale.x /= scaleMulX;
            this._outerScale.y /= scaleMulY;

            // scale: shrinking below 1
            scaleX *= math.clamp(w / (this._innerOffset.x * scaleMulX), 0.0001, 1);
            scaleY *= math.clamp(h / (this._innerOffset.y * scaleMulY), 0.0001, 1);

            // set scale
            if (this._renderable) {
                this._innerOffsetUniform[0] = this._innerOffset.x;
                this._innerOffsetUniform[1] = this._innerOffset.y;
                this._innerOffsetUniform[2] = this._innerOffset.z;
                this._innerOffsetUniform[3] = this._innerOffset.w;
                this._renderable.setParameter('innerOffset', this._innerOffsetUniform);
                this._atlasRectUniform[0] = this._atlasRect.x;
                this._atlasRectUniform[1] = this._atlasRect.y;
                this._atlasRectUniform[2] = this._atlasRect.z;
                this._atlasRectUniform[3] = this._atlasRect.w;
                this._renderable.setParameter('atlasRect', this._atlasRectUniform);
                this._outerScaleUniform[0] = this._outerScale.x;
                this._outerScaleUniform[1] = this._outerScale.y;
                this._renderable.setParameter('outerScale', this._outerScaleUniform);
                this._renderable.setAabbFunc(this._updateAabbFunc);

                this._renderable.node.setLocalScale(scaleX, scaleY, 1);
                this._renderable.node.setLocalPosition((0.5 - element.pivot.x) * w, (0.5 - element.pivot.y) * h, 0);
            }
        } else {
            const vb = mesh.vertexBuffer;
            const vertexDataF32 = new Float32Array(vb.lock());

            // offset for pivot
            const hp = element.pivot.x;
            const vp = element.pivot.y;

            // Update vertex positions, accounting for the pivot offset
            vertexDataF32[0] = w - hp * w;
            vertexDataF32[1] = 0 - vp * h;
            vertexDataF32[8] = w - hp * w;
            vertexDataF32[9] = h - vp * h;
            vertexDataF32[16] = 0 - hp * w;
            vertexDataF32[17] = 0 - vp * h;
            vertexDataF32[24] = 0 - hp * w;
            vertexDataF32[25] = h - vp * h;

            let atlasTextureWidth = 1;
            let atlasTextureHeight = 1;
            let rect = this._rect;

            if (this._sprite && this._sprite.frameKeys[this._spriteFrame] && this._sprite.atlas) {
                const frame = this._sprite.atlas.frames[this._sprite.frameKeys[this._spriteFrame]];
                if (frame) {
                    rect = frame.rect;
                    atlasTextureWidth = this._sprite.atlas.texture.width;
                    atlasTextureHeight = this._sprite.atlas.texture.height;
                }
            }

            // Update vertex texture coordinates
            vertexDataF32[6] = (rect.x + rect.z) / atlasTextureWidth;
            vertexDataF32[7] = 1.0 - rect.y / atlasTextureHeight;
            vertexDataF32[14] = (rect.x + rect.z) / atlasTextureWidth;
            vertexDataF32[15] = 1.0 - (rect.y + rect.w) / atlasTextureHeight;
            vertexDataF32[22] = rect.x / atlasTextureWidth;
            vertexDataF32[23] = 1.0 - rect.y / atlasTextureHeight;
            vertexDataF32[30] = rect.x / atlasTextureWidth;
            vertexDataF32[31] = 1.0 - (rect.y + rect.w) / atlasTextureHeight;

            vb.unlock();

            const min = new Vec3(0 - hp * w, 0 - vp * h, 0);
            const max = new Vec3(w - hp * w, h - vp * h, 0);
            mesh.aabb.setMinMax(min, max);

            if (this._renderable) {
                this._renderable.node.setLocalScale(1, 1, 1);
                this._renderable.node.setLocalPosition(0, 0, 0);

                this._renderable.setAabbFunc(null);
            }
        }

        this._meshDirty = false;
    }

    // Gets the mesh from the sprite asset
    // if the sprite is 9-sliced or the default mesh from the
    // image element and calls _updateMesh or sets meshDirty to true
    // if the component is currently being initialized. Also updates
    // aspect ratio. We need to call _updateSprite every time
    // something related to the sprite asset changes
    _updateSprite() {
        let nineSlice = false;
        let mesh = null;

        // reset target aspect ratio
        this._targetAspectRatio = -1;

        if (this._sprite && this._sprite.atlas) {
            // take mesh from sprite
            mesh = this._sprite.meshes[this.spriteFrame];
            nineSlice = this._sprite.renderMode === SPRITE_RENDERMODE_SLICED || this._sprite.renderMode === SPRITE_RENDERMODE_TILED;

            // re-calculate aspect ratio from sprite frame
            const frameData = this._sprite.atlas.frames[this._sprite.frameKeys[this._spriteFrame]];
            if (frameData?.rect.w > 0) {
                this._targetAspectRatio = frameData.rect.z / frameData.rect.w;
            }
        }

        // if we use 9 slicing then use that mesh otherwise keep using the default mesh
        this.mesh = nineSlice ? mesh : this._defaultMesh;

        this.refreshMesh();
    }

    refreshMesh() {
        if (this.mesh) {
            if (!this._element._beingInitialized) {
                this._updateMesh(this.mesh);
            } else {
                this._meshDirty = true;
            }
        }
    }

    // updates AABB while 9-slicing
    _updateAabb(aabb) {
        aabb.center.set(0, 0, 0);
        aabb.halfExtents.set(this._outerScale.x * 0.5, this._outerScale.y * 0.5, 0.001);
        aabb.setFromTransformedAabb(aabb, this._renderable.node.getWorldTransform());
        return aabb;
    }

    _toggleMask() {
        this._element._dirtifyMask();

        const screenSpace = this._element._isScreenSpace();
        this._updateMaterial(screenSpace);

        this._renderable.setMask(!!this._mask);
    }

    // An asset in one of the asset slots is in the registry: use its resource if it is loaded,
    // or load it if the element is enabled. A disabled element loads it when it is enabled.
    _onAssetAdd(propertyName, parent, asset) {
        if (propertyName === 'spriteAsset') {
            // the sprite of a sprite asset can be replaced without the asset loading
            this._evtSpriteAssetChange?.off();
            this._evtSpriteAssetChange = asset.on('change', this._onSpriteAssetChange, this);
        }

        if (asset.resource) {
            this._onAssetLoad(propertyName, parent, asset);
        } else if (this._element.enabled && this._entity.enabled) {
            this._system.app.assets.load(asset);
        }
    }

    // An asset keeps its registry when it is removed from it, so the registry still fires the
    // load and unload events of a removed asset. They are not events of the asset in the slot.
    _isRegistered(asset) {
        return this._system.app.assets.get(asset.id) === asset;
    }

    _onAssetLoad(propertyName, parent, asset) {
        // an asset can finish loading after it is removed from the registry
        if (!this._isRegistered(asset)) return;

        if (propertyName === 'materialAsset') {
            this._setMaterial(asset.resource);
        } else if (propertyName === 'textureAsset') {
            this._setTexture(asset.resource);
        } else {
            this._onSpriteAssetChange(asset);
        }
    }

    // An unloaded asset no longer provides a resource. The slot keeps the asset, so its resource
    // is used again if it loads again.
    _onAssetUnload(propertyName, parent, asset) {
        // an asset can be unloaded after it is removed from the registry
        if (!this._isRegistered(asset)) return;

        this._clearAssetResource(propertyName);
    }

    // An asset that is removed from the registry no longer provides a resource either, and is no
    // longer followed. The slot keeps its id.
    _onAssetRemove(propertyName) {
        if (propertyName === 'spriteAsset') {
            this._evtSpriteAssetChange?.off();
            this._evtSpriteAssetChange = null;
        }

        this._clearAssetResource(propertyName);
    }

    _clearAssetResource(propertyName) {
        if (propertyName === 'materialAsset') {
            this._setMaterial(null);
        } else if (propertyName === 'textureAsset') {
            this._setTexture(null);
        } else {
            this._stopWaitingForAtlas();
            this._setSprite(null);
        }
    }

    // The sprite asset has loaded, or its sprite or data has changed. A sprite is used once it has
    // its texture atlas, which the sprite asset handler gives it when the atlas loads.
    _onSpriteAssetChange(asset) {
        this._stopWaitingForAtlas();

        const sprite = asset.resource;
        if (!sprite) {
            this._setSprite(null);
        } else if (sprite.atlas) {
            this._setSprite(sprite);
        } else if (asset.data.textureAtlasAsset) {
            this._evtAtlasLoad = this._system.app.assets.once(`load:${asset.data.textureAtlasAsset}`, this._onTextureAtlasLoad, this);
        }
    }

    _onTextureAtlasLoad() {
        this._evtAtlasLoad = null;

        const asset = this._spriteReference.asset;
        if (asset?.resource) {
            this._onSpriteAssetChange(asset);
        }
    }

    _stopWaitingForAtlas() {
        this._evtAtlasLoad?.off();
        this._evtAtlasLoad = null;
    }

    // Hook up event handlers on sprite asset
    _bindSprite(sprite) {
        this._evtSetMeshes = sprite.on('set:meshes', this._onSpriteMeshesChange, this);
        sprite.on('set:pixelsPerUnit', this._onSpritePpuChange, this);
        sprite.on('set:atlas', this._onAtlasTextureChange, this);
        if (sprite.atlas) {
            sprite.atlas.on('set:texture', this._onAtlasTextureChange, this);
        }
    }

    _unbindSprite(sprite) {
        this._evtSetMeshes?.off();
        this._evtSetMeshes = null;
        sprite.off('set:pixelsPerUnit', this._onSpritePpuChange, this);
        sprite.off('set:atlas', this._onAtlasTextureChange, this);
        if (sprite.atlas) {
            sprite.atlas.off('set:texture', this._onAtlasTextureChange, this);
        }
    }

    _onSpriteMeshesChange() {
        // clamp frame
        if (this._sprite) {
            this._spriteFrame = math.clamp(this._spriteFrame, 0, this._sprite.frameKeys.length - 1);
        }

        // force update
        this._updateSprite();
    }

    _onSpritePpuChange() {
        // force update when the sprite is 9-sliced. If it's not
        // then its mesh will change when the ppu changes which will
        // be handled by onSpriteMeshesChange
        if (this.sprite.renderMode !== SPRITE_RENDERMODE_SIMPLE && this._pixelsPerUnit === null) {
            // force update
            this._updateSprite();
        }
    }

    _onAtlasTextureChange() {
        if (this.sprite && this.sprite.atlas && this.sprite.atlas.texture) {
            this._renderable.setParameter('texture_emissiveMap', this._sprite.atlas.texture);
            this._renderable.setParameter('texture_opacityMap', this._sprite.atlas.texture);
        } else {
            this._renderable.deleteParameter('texture_emissiveMap');
            this._renderable.deleteParameter('texture_opacityMap');
        }
    }

    onEnable() {
        // assets are only loaded while the element is enabled
        this._loadAsset(this._materialReference);
        this._loadAsset(this._textureReference);
        this._loadAsset(this._spriteReference);

        this._renderable.addToLayers();
    }

    _loadAsset(reference) {
        const asset = reference.asset;
        if (asset && !asset.resource) {
            this._system.app.assets.load(asset);
        }
    }

    onDisable() {
        this._renderable.removeFromLayers();
    }

    _updateRenderableEmissive() {
        // color uniforms are in linear space
        _tempColor.linear(this._color);
        this._colorUniform[0] = _tempColor.r;
        this._colorUniform[1] = _tempColor.g;
        this._colorUniform[2] = _tempColor.b;
        if (this._material?.getDefine('MESH_COLOR') ?? true) {
            this._renderable.setParameter('mesh_color', this._colorUniform);
        } else {
            this._renderable.setParameter('material_emissive', this._emissiveUniform);
        }
    }

    _updateRenderableOpacity() {
        this._colorUniform[3] = this._color.a;
        if (this._material?.getDefine('MESH_COLOR') ?? true) {
            this._renderable.setParameter('mesh_color', this._colorUniform);
        } else {
            this._renderable.setParameter('material_opacity', this._color.a);
        }
    }

    set color(value) {

        // #if _DEBUG
        if (this._color === value) {
            Debug.warn('Setting element.color to itself will have no effect');
        }
        // #endif

        const { r, g, b } = value;

        if (this._color.r !== r || this._color.g !== g || this._color.b !== b) {
            this._color.r = r;
            this._color.g = g;
            this._color.b = b;

            this._updateRenderableEmissive();
        }

        if (this._element) {
            this._element.fire('set:color', this._color);
        }
    }

    get color() {
        return this._color;
    }

    set opacity(value) {
        if (value !== this._color.a) {
            this._color.a = value;
            this._updateRenderableOpacity();
        }

        if (this._element) {
            this._element.fire('set:opacity', value);
        }
    }

    get opacity() {
        return this._color.a;
    }

    set rect(value) {
        // #if _DEBUG
        if (this._rect === value) {
            console.warn('Setting element.rect to itself will have no effect');
        }
        // #endif

        let x, y, z, w;
        if (value instanceof Vec4) {
            x = value.x;
            y = value.y;
            z = value.z;
            w = value.w;
        } else {
            x = value[0];
            y = value[1];
            z = value[2];
            w = value[3];
        }

        if (x === this._rect.x &&
            y === this._rect.y &&
            z === this._rect.z &&
            w === this._rect.w
        ) {
            return;
        }

        this._rect.set(x, y, z, w);

        if (this._renderable.mesh) {
            if (!this._element._beingInitialized) {
                this._updateMesh(this._renderable.mesh);
            } else {
                this._meshDirty = true;
            }
        }
    }

    get rect() {
        return this._rect;
    }

    set material(value) {
        if (this._material === value) return;

        // a material set directly replaces the material asset, unless it is that asset's material
        const reference = this._materialReference;
        if (reference.id) {
            const asset = reference.asset;
            if (!asset || asset.resource !== value) {
                reference.id = null;
            }
        }

        this._setMaterial(value);
    }

    get material() {
        return this._material;
    }

    _setMaterial(value) {
        if (this._material === value) return;

        if (!value) {
            value = this._getDefaultMaterial(this._element._isScreenSpace());
        }

        this._material = value;

        if (value) {
            Debug.call(() => {
                if (!value.transparent) {
                    const composition = this._system.app.scene.layers;
                    const hasOpaquePass = this._element.layers.some((id) => {
                        const layer = composition.getLayerById(id);
                        return layer && composition.getOpaqueIndex(layer) !== -1;
                    });
                    if (!hasOpaquePass) {
                        Debug.warnOnce('Image element assigned an opaque material, but none of its layers has an opaque render pass. Enable material blending or assign the element to a layer with an opaque pass.', this._entity, value);
                    }
                }
            });

            this._renderable.setMaterial(value);

            // Preserve custom material colors until the element setters are used again.
            this._renderable.deleteParameter('material_opacity');
            this._renderable.deleteParameter('material_emissive');
            this._renderable.deleteParameter('mesh_color');
            if (!this._hasUserMaterial() || value.getDefine('MESH_COLOR')) {
                this._updateRenderableEmissive();
                this._updateRenderableOpacity();
            }
        }
    }

    set materialAsset(value) {
        const id = value instanceof Asset ? value.id : value;
        const reference = this._materialReference;
        if (reference.id !== id) {
            reference.id = id;
            if (reference.asset) {
                this._onAssetAdd('materialAsset', this, reference.asset);
            } else {
                this._setMaterial(null);
            }
        }
    }

    get materialAsset() {
        return this._materialReference.id;
    }

    set texture(value) {
        if (this._texture === value) return;

        // a texture set directly replaces the texture asset, unless it is that asset's texture
        const asset = this._textureReference.asset;
        if (this._textureReference.id && asset && asset.resource !== value) {
            this.textureAsset = null;
        }

        this._setTexture(value);
    }

    get texture() {
        return this._texture;
    }

    _setTexture(value) {
        if (this._texture === value) return;

        this._texture = value;

        if (value) {

            // clear sprite asset if texture is set
            if (this._spriteReference.id) {
                this.spriteAsset = null;
            }

            // default texture just uses emissive and opacity maps
            this._renderable.setParameter('texture_emissiveMap', this._texture);
            this._renderable.setParameter('texture_opacityMap', this._texture);
            this._updateRenderableEmissive();
            this._updateRenderableOpacity();

            // if texture's aspect ratio changed and the element needs to preserve aspect ratio, refresh the mesh
            const newAspectRatio = this._texture.width / this._texture.height;
            if (newAspectRatio !== this._targetAspectRatio) {
                this._targetAspectRatio = newAspectRatio;
                if (this._element.fitMode !== FITMODE_STRETCH) {
                    this.refreshMesh();
                }
            }
        } else {
            // clear texture params
            this._renderable.deleteParameter('texture_emissiveMap');
            this._renderable.deleteParameter('texture_opacityMap');

            // reset target aspect ratio and refresh mesh if there is an aspect ratio setting
            // this is needed in order to properly reset the mesh to 'stretch' across the entire element bounds
            // when resetting the texture
            this._targetAspectRatio = -1;
            if (this._element.fitMode !== FITMODE_STRETCH) {
                this.refreshMesh();
            }
        }
    }

    set textureAsset(value) {
        const id = value instanceof Asset ? value.id : value;
        const reference = this._textureReference;
        if (reference.id !== id) {
            reference.id = id;
            if (reference.asset) {
                this._onAssetAdd('textureAsset', this, reference.asset);
            } else {
                this._setTexture(null);
            }
        }
    }

    get textureAsset() {
        return this._textureReference.id;
    }

    set spriteAsset(value) {
        const id = value instanceof Asset ? value.id : value;
        const reference = this._spriteReference;
        if (reference.id !== id) {
            this._evtSpriteAssetChange?.off();
            this._evtSpriteAssetChange = null;
            this._stopWaitingForAtlas();
            reference.id = id;
            if (reference.asset) {
                this._onAssetAdd('spriteAsset', this, reference.asset);
            } else {
                this._setSprite(null);
            }
        }

        if (this._element) {
            this._element.fire('set:spriteAsset', id);
        }
    }

    get spriteAsset() {
        return this._spriteReference.id;
    }

    set sprite(value) {
        if (this._sprite === value) return;

        // a sprite set directly replaces the sprite asset, unless it is that asset's sprite
        const asset = this._spriteReference.asset;
        if (this._spriteReference.id && asset && asset.resource !== value) {
            this.spriteAsset = null;
        }

        this._setSprite(value);
    }

    get sprite() {
        return this._sprite;
    }

    _setSprite(value) {
        if (this._sprite === value) return;

        if (this._sprite) {
            this._unbindSprite(this._sprite);
        }

        this._sprite = value;

        if (this._sprite) {
            this._bindSprite(this._sprite);

            // clear texture if sprite is being set
            if (this._textureReference.id) {
                this.textureAsset = null;
            }
        }

        if (this._sprite && this._sprite.atlas && this._sprite.atlas.texture) {
            // default texture just uses emissive and opacity maps
            this._renderable.setParameter('texture_emissiveMap', this._sprite.atlas.texture);
            this._renderable.setParameter('texture_opacityMap', this._sprite.atlas.texture);
        } else {
            // clear texture params
            this._renderable.deleteParameter('texture_emissiveMap');
            this._renderable.deleteParameter('texture_opacityMap');
        }

        // clamp frame
        if (this._sprite) {
            this._spriteFrame = math.clamp(this._spriteFrame, 0, this._sprite.frameKeys.length - 1);
        }

        this._updateSprite();
    }

    set spriteFrame(value) {
        const oldValue = this._spriteFrame;

        if (this._sprite) {
            // clamp frame
            this._spriteFrame = math.clamp(value, 0, this._sprite.frameKeys.length - 1);
        } else {
            this._spriteFrame = value;
        }

        if (this._spriteFrame !== oldValue) {
            this._updateSprite();
        }

        if (this._element) {
            this._element.fire('set:spriteFrame', value);
        }
    }

    get spriteFrame() {
        return this._spriteFrame;
    }

    set mesh(value) {
        this._renderable.setMesh(value);
        if (this._defaultMesh === value) {
            this._renderable.setAabbFunc(null);
        } else {
            this._renderable.setAabbFunc(this._updateAabbFunc);
        }
    }

    get mesh() {
        return this._renderable.mesh;
    }

    set mask(value) {
        if (this._mask !== value) {
            this._mask = value;
            this._toggleMask();
        }
    }

    get mask() {
        return this._mask;
    }

    set pixelsPerUnit(value) {
        if (this._pixelsPerUnit === value) return;

        this._pixelsPerUnit = value;
        if (this._sprite && (this._sprite.renderMode === SPRITE_RENDERMODE_SLICED || this._sprite.renderMode === SPRITE_RENDERMODE_TILED)) {
            this._updateSprite();
        }

    }

    get pixelsPerUnit() {
        return this._pixelsPerUnit;
    }

    // private
    /**
     * @type {BoundingBox | null}
     */
    get aabb() {
        if (this._renderable.meshInstance) {
            return this._renderable.meshInstance.aabb;
        }
        return null;
    }
}

export { ImageElement };
