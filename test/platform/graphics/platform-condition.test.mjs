import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

// runs a module script in node with the given package conditions, as a bundler with the same
// conditions would resolve the engine, and returns what it prints
const runWithConditions = (conditions, script) => {
    return execFileSync(process.execPath, [
        ...conditions.map(condition => `--conditions=${condition}`),
        '--input-type=module', '--eval', script
    ], { cwd: ROOT, encoding: 'utf8' }).trim();
};

// the debug error a device reports about the platform condition when created with the given
// package conditions, or an empty string when it reports none. Without a GPU in node, the device
// fails after the check, for a reason that is not checked here.
const deviceError = (conditions, file, className) => runWithConditions(conditions, `
    const { Debug } = await import('./src/core/debug.js');
    const { ${className} } = await import('./src/platform/graphics/${file}');
    Debug.error = (message) => {
        if (message.includes('package condition')) {
            console.log(message);
        }
    };
    try {
        new ${className}({}, {});
    } catch (e) {
        // only the debug error matters
    }
`);

const webglError = conditions => deviceError(conditions, 'webgl/webgl-graphics-device.js', 'WebglGraphicsDevice');
const webgpuError = conditions => deviceError(conditions, 'webgpu/webgpu-graphics-device.js', 'WebgpuGraphicsDevice');

describe('platform package condition', function () {

    // each test starts node processes
    this.timeout(30000);

    it('reports no error for either device without a platform condition', function () {
        expect(webglError([])).to.equal('');
        expect(webgpuError([])).to.equal('');
    });

    it('reports no error for the device of the platform condition', function () {
        expect(webglError(['playcanvas-webgl'])).to.equal('');
        expect(webgpuError(['playcanvas-webgpu'])).to.equal('');
    });

    it('reports a debug error for a device of the other platform than the package condition', function () {
        expect(webgpuError(['playcanvas-webgl'])).to.include('A WebGPU device is created')
        .and.to.include('\'playcanvas-webgl\'');
        expect(webglError(['playcanvas-webgpu'])).to.include('A WebGL device is created')
        .and.to.include('\'playcanvas-webgpu\'');
    });
});
