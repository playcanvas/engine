import type { Color, GraphNode, Quat, Texture, Vec3 } from 'playcanvas';

// The sky API of engine V2, which featureLegacySky defines and the types of the engine no longer
// have. Remove this file when no example uses it.
declare module 'playcanvas' {
    interface Scene {
        ambientLight: Color;
        ambientLuminance: number;
        envAtlas: Texture | null;
        skybox: Texture | null;
        skyboxIntensity: number;
        skyboxLuminance: number;
        skyboxMip: number;
        skyboxHighlightMultiplier: number;
        get skyboxRotation(): Readonly<Quat>;
        set skyboxRotation(value: Readonly<Quat>);
        readonly sky: {
            enabled: boolean;
            type: string;
            center: Vec3;
            depthWrite: boolean;
            fisheye: number;
            readonly node: GraphNode;
        };
        setSkybox(textures?: Texture[] | null): void;
    }
}
