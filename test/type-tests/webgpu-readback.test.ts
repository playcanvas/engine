import type { WebgpuGraphicsDevice } from '../../build/playcanvas.js';

declare const device: WebgpuGraphicsDevice;
declare const staging: ReturnType<WebgpuGraphicsDevice['createBufferImpl']>;
declare const target: Uint32Array | null;

// Reads without a destination return bytes. A supplied destination keeps its element type.
const bytes: Promise<Uint8Array> = device.readBuffer(staging, 4);
const immediate: Promise<Uint8Array> = device.readBuffer(staging, 4, null, true);
const words: Promise<Uint32Array> = device.readBuffer(staging, 4, new Uint32Array(1));
const either: Promise<Uint32Array | Uint8Array> = device.readBuffer(staging, 4, target);

// @ts-expect-error The destination determines the element type.
const wrong: Promise<Uint8Array> = device.readBuffer(staging, 4, new Uint32Array(1));

declare const optional: Uint32Array | undefined;
const result = device.readBuffer(staging, 4, optional);
const optionalBytes: Promise<Uint32Array | Uint8Array> = result;

// @ts-expect-error An absent destination produces a byte array.
const alwaysWords: Promise<Uint32Array> = result;

// @ts-expect-error Selecting an explicit destination type requires passing a destination.
device.readBuffer<Uint32Array>(staging, 4);

// @ts-expect-error DataView does not support the typed array set operation used for readback.
device.readBuffer(staging, 4, new DataView(new ArrayBuffer(4)));
