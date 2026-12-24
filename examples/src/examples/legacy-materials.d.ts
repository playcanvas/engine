import type { BoundingBox, Texture } from 'playcanvas';

// The environment properties of the materials of engine V2, which featureLegacyMaterials defines and
// the types of the engine no longer have. Remove this file when no example uses them.
declare module 'playcanvas' {
    interface StandardMaterial {
        envAtlas: Texture | null;
        cubeMap: Texture | null;
        sphereMap: Texture | null;
        ambientSH: Float32Array | null;
        cubeMapProjection: number;
        get cubeMapProjectionBox(): BoundingBox | null;
        set cubeMapProjectionBox(value: BoundingBox | null);
        useSkybox: boolean;
    }
}
