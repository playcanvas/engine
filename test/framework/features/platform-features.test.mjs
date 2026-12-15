import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

// the debug names of the platform parts of features that '#features/*' resolves to in node with
// the given package conditions, as a bundler with the same conditions would resolve them, with
// the names of the features each requires
const resolvedParts = (conditions) => {
    const script = `
        const names = feature => [feature.name, ...feature.requires.map(required => required.name)].join();
        const { localShadowsPlatform } = await import('#features/local-shadows');
        const { xrPlatform } = await import('#features/xr');
        const { gsplatPlatform } = await import('#features/gsplat');
        console.log(JSON.stringify({ localShadows: names(localShadowsPlatform), xr: names(xrPlatform), gsplat: names(gsplatPlatform) }));
    `;
    return JSON.parse(execFileSync(process.execPath, [
        ...conditions.map(condition => `--conditions=${condition}`),
        '--input-type=module', '--eval', script
    ], { cwd: ROOT, encoding: 'utf8' }));
};

describe('#features/* package imports', function () {

    this.timeout(30000);

    it('resolve to the platform parts of both devices without a condition', function () {
        expect(resolvedParts([])).to.deep.equal({ localShadows: 'localShadows-webgl,vsm', xr: 'xr-all,xr-webgl,xr-webgpu', gsplat: 'gsplat-webgpu' });
    });

    it('resolve to the platform parts of WebGL under playcanvas-webgl', function () {
        expect(resolvedParts(['playcanvas-webgl'])).to.deep.equal({ localShadows: 'localShadows-webgl,vsm', xr: 'xr-webgl', gsplat: 'gsplat-webgl' });
    });

    it('resolve to the platform parts of WebGPU under playcanvas-webgpu', function () {
        expect(resolvedParts(['playcanvas-webgpu'])).to.deep.equal({ localShadows: 'localShadows-webgpu', xr: 'xr-webgpu', gsplat: 'gsplat-webgpu' });
    });
});
