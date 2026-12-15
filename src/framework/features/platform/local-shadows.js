/**
 * The part of {@link featureLocalShadows} that `#features/local-shadows` resolves to when no
 * platform package condition is set: the one of WebGL, whose VSM shadows of spot lights the
 * application needs when it runs on WebGL. The part of WebGPU adds nothing.
 *
 * @ignore
 */
export { localShadowsPlatform } from './local-shadows-webgl.js';
