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

// the message of the error a device throws when created with the given package conditions, or an
// empty string when it throws none about the platform condition. Without a GPU in node, a device
// that passes the check fails later, for a reason that is not checked here.
const deviceError = (conditions, file, className) => runWithConditions(conditions, `
    const { ${className} } = await import('./src/platform/graphics/${file}');
    try {
        new ${className}({}, {});
    } catch (e) {
        if (e.message.includes('package condition')) {
            console.log(e.message);
        }
    }
`);

const webglError = conditions => deviceError(conditions, 'webgl/webgl-graphics-device.js', 'WebglGraphicsDevice');
const webgpuError = conditions => deviceError(conditions, 'webgpu/webgpu-graphics-device.js', 'WebgpuGraphicsDevice');

describe('platform package condition', function () {

    // each test starts node processes
    this.timeout(30000);

    it('resolves #platform-condition to the platform of the package condition', function () {
        const script = 'import(\'#platform-condition\').then(m => console.log(String(m.platformCondition)))';
        expect(runWithConditions([], script)).to.equal('null');
        expect(runWithConditions(['playcanvas-webgl'], script)).to.equal('webgl');
        expect(runWithConditions(['playcanvas-webgpu'], script)).to.equal('webgpu');
    });

    it('creates either device without a platform condition', function () {
        expect(webglError([])).to.equal('');
        expect(webgpuError([])).to.equal('');
    });

    it('creates the device of the platform condition', function () {
        expect(webglError(['playcanvas-webgl'])).to.equal('');
        expect(webgpuError(['playcanvas-webgpu'])).to.equal('');
    });

    it('throws when a device is created for the other platform than the package condition', function () {
        expect(webgpuError(['playcanvas-webgl'])).to.include('A WebGPU device cannot be created')
        .and.to.include('\'playcanvas-webgl\'');
        expect(webglError(['playcanvas-webgpu'])).to.include('A WebGL device cannot be created')
        .and.to.include('\'playcanvas-webgpu\'');
    });
});
