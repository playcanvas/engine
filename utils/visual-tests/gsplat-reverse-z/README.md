# Gaussian splats with two depth conventions

Run the WebGPU raster regression on a local Chrome or Edge hardware adapter. It needs Node.js and a browser with hardware acceleration. From the compiled engine checkout:

```sh
npm ci
npm run build:rel:esm
node utils/visual-tests/gsplat-reverse-z/run.mjs --hardware
```

In the standalone archive, run `node run.mjs --hardware` next to the supplied `playcanvas.mjs`. This uses only Node built-ins and serves the local files on loopback. Add `--manual` to open the printed URL in a chosen browser. Omit `--hardware` to allow software adapters. The runner checks the current Git HEAD in a checkout and the packaged revision in the standalone archive. Use `--expect=<commit-sha>` to select a specific build. The browser checks the engine's embedded revision. The report records the full SHA-256 of the loaded bundle.

Each invocation writes PNGs and `results.json` in a new `gsplat-results/run-*` directory. Exit codes are 0 for pass, 1 for a failed check or browser error, and 2 for timeout. Missing WebGPU, renderer fallback, device loss and unfinished CPU sorting cannot produce a pass.

## Scene and scoring

Two coincident cameras render the same world into separate single-sampled RGBA8 targets with depth32float. Green and red splats straddle an opaque strip. A small cluster of 36 overlapping, equal-depth splats exercises sorting. The two fixed-clip quads at the right compete with depth values 0.25 and 0.75. Their center must be magenta for standard depth and cyan for reversed depth. Their 12 × 12 area has its own check and is excluded from image differences.

The 18 cases cross perspective, orthographic and fisheye projection with the unified CPU and GPU raster sorters and three distance regimes.

| Regime | Near | Far | Front / wall / rear eye distance |
| --- | ---: | ---: | --- |
| base | 0.1 | 1000 | 4 / 6 / 8 |
| wide | 0.01 | 1000000 | 4 / 6 / 8 |
| distant | 0.01 | 1000000 | 4000 / 6000 / 8000 |

Each case waits for both cameras' sorter readiness and checks the active renderer. Four two-camera draws in each same-depth mode alternate camera priority. All 28 pairs of captures per mode estimate the noise. Seven subsequent frames exercise both orders, one-camera toggles and a return to the initial state. Depth changes happen on the application's `prerender` event. The scene event only records actual render order. The first frame after each transition is compared camera-to-camera and against a same-mode reference.

An RGB pixel differs if any channel changes by more than 3 codes. The GPU pixel budget is the larger of 12 pixels and twice the measured same-mode maximum, capped at 37 of the 36,720 scored pixels. CPU sorting has a floor of zero. A reference that exceeds the cap fails separately. Probe checks apply independently of this image budget. These tolerances are specific to this synthetic scene and resolution.

The wall-free render locates a 5 × 5 control patch on each splat. The front splat must stay visible and the rear patch must return the wall color after the wall is enabled. A separate black linear-fog capture checks the production vertex depth used for shading. Fisheye is a splat projection, so the opaque strip uses an independent linear eye-depth encoding for the fisheye cases. A diagnostic fragment hook also encodes raster position.z into RGB24. At near 0.1 and far 1000 the decoded reversed value must yield the known splat distance via `1000 - 999.9 * zReverse`. Reporting both this value and the fog estimate separates projected depth from its downstream use. No camera prepass, scene depth map or picking pass is required.

The saved normal and reverse images are the mixed pair with the most changed pixels. The difference image amplifies the maximum RGB delta by 12 in red and marks over-threshold pixels in green. The worst image also considers each camera against its corresponding same-mode reference.

## Captured frames

![Gaussian splat occlusion before and after the Reverse-Z fix for perspective, orthographic and fisheye cameras](comparison.png)

Chromium 158 on SwiftShader, WebGPU rasterization with GPU sorting, near 0.1 and far 1000. The first two columns show Reverse-Z and the amplified difference on `aa43fdd`. The last three show the standard frame, Reverse-Z frame and difference on `ab104e7`. Green is in front of the wall and red is behind it. The magenta/cyan square is the depth-test witness.

Two independent runs of the full matrix passed 18/18 cases on `ab104e7`. On the parent, 12/18 cases failed. Hardware captures are pending.
