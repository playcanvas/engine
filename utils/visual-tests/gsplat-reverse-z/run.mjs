import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const requireHardware = process.argv.includes('--hardware');
const here = path.dirname(fileURLToPath(import.meta.url));
const bundled = path.join(here, 'playcanvas.mjs');
const standalone = existsSync(bundled);
const checkout = path.resolve(here, '../../..');
const expectedHead = process.argv.find(arg => arg.startsWith('--expect='))?.slice(9) ??
    (standalone ? 'ab104e7ade846e33098b2088d82980a74d375024' : execFileSync('git', ['rev-parse', 'HEAD'], { cwd: checkout, encoding: 'utf8' }).trim());
if (!/^[a-f0-9]{7,40}$/.test(expectedHead)) throw new Error('Expected a Git revision in hex');
const engine = await readFile(standalone ? bundled : path.join(checkout, 'build/playcanvas.mjs'));
const scene = await readFile(path.join(here, 'raster.mjs'));
const root = path.resolve('gsplat-results');
await mkdir(root, { recursive: true });
const output = await mkdtemp(path.join(root, 'run-'));
const prefix = `/${randomBytes(16).toString('hex')}/`;
const report = { expectedHead, requireHardware, engineSha256: createHash('sha256').update(engine).digest('hex'), cases: [], status: 'incomplete' };
// written to a temporary file and renamed over results.json, one save at a time, so a timeout
// during a write leaves the last complete report; a failed save does not stop the later ones
let saving = Promise.resolve();
const save = () => {
    saving = saving.catch(() => {}).then(async () => {
        const temporary = path.join(output, 'results.json.tmp');
        await writeFile(temporary, JSON.stringify(report, null, 2));
        await rename(temporary, path.join(output, 'results.json'));
    });
    return saving;
};
await save();
const shell = `<!doctype html><meta charset=utf-8><title>PlayCanvas Reverse-Z raster test</title>
<canvas id="view" width="192" height="192" hidden></canvas><pre id="state">Starting WebGPU…</pre>
<script type="module">
const state = document.querySelector('#state');
const post = async (name, data) => {
    const r = await fetch(name, {method: 'POST', body: JSON.stringify(data), headers: {'Content-Type':'application/json'}});
    if (!r.ok) throw new Error(await r.text());
    return r.text();
};
try {
    const { run } = await import('./raster.mjs');
    const { errors } = await run(post, message => { state.textContent = message; }, ${JSON.stringify(expectedHead)}, ${requireHardware});
    state.textContent = (await post('finish', { errors })).toUpperCase();
    state.textContent += '\\nFinished. See results.json in the printed directory.';
} catch (error) {
    state.textContent = String(error.stack || error);
    await post('error', {message: state.textContent});
}
</script>`;
const timeout = setTimeout(() => {
    console.error('Timed out. Partial results:', output);
    process.exit(2);
}, 15 * 60_000);
const server = createServer(async (req, res) => {
    try {
        const route = req.url?.startsWith(prefix) && req.url.slice(prefix.length);
        if (req.method === 'GET' && ['', 'playcanvas.mjs', 'raster.mjs'].includes(route)) {
            res.writeHead(200, { 'Content-Type': route ? 'text/javascript' : 'text/html; charset=utf-8' });
            res.end(route === '' ? shell : route === 'raster.mjs' ? scene : engine);
            return;
        }
        if (req.method !== 'POST' || !['info', 'case', 'finish', 'error'].includes(route) ||
            req.headers.origin !== `http://127.0.0.1:${server.address().port}`) {
            res.writeHead(404).end();
            return;
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > 8 * 1024 * 1024) throw new Error('Oversized result');
            chunks.push(chunk);
        }
        const data = JSON.parse(Buffer.concat(chunks).toString());
        if (route === 'info') report.device = data;
        if (route === 'case') {
            const { images, ...row } = data;
            if (!/^[a-z0-9-]+$/.test(row.id) || report.cases.some(c => c.id === row.id)) throw new Error('Invalid or repeated case');
            await Promise.all(Object.entries(images).map(async ([label, png]) => {
                if (!/^[a-z0-9-]+$/.test(label)) throw new Error('Invalid frame name');
                await writeFile(path.join(output, `${row.id}-${label}.png`), Buffer.from(png, 'base64'));
            }));
            report.cases.push(row);
            console.log(`${row.pass ? 'PASS' : 'FAIL'} ${row.id} (${row.worstChanged}/${row.pixels} pixels; baseline ${row.noise})`);
        }
        if (route === 'error') {
            report.error = data.message;
            report.status = 'error';
            console.error(report.error);
        }
        if (route === 'finish') {
            const uniqueCases = new Set(report.cases.map(row => row.id));
            const passed = report.cases.filter(row => row.pass).length;
            // WebGPU errors and device losses recorded until the run finished, including after the last
            // case check; a finish without the list cannot pass
            report.errors = Array.isArray(data.errors) ? data.errors.map(String) : null;
            const clean = report.errors !== null && report.errors.length === 0;
            report.status = report.cases.length === 18 && uniqueCases.size === 18 && passed === 18 && clean ? 'pass' : 'fail';
            if (report.errors?.length) console.error(report.errors.join('\n'));
            console.log(`${report.status.toUpperCase()} • ${passed}/18 cases • ${output}`);
        }
        await save();
        res.end(route === 'finish' ? report.status : 'ok');
        if (['finish', 'error'].includes(route)) {
            clearTimeout(timeout);
            process.exitCode = report.status === 'pass' ? 0 : 1;
            server.close();
        }
    } catch (err) {
        res.writeHead(400).end(String(err));
    }
});
server.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}${prefix}`;
    console.log(url, '\nResults:', output);
    if (!process.argv.includes('--manual')) {
        const [command, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] :
            process.platform === 'darwin' ? ['open', url] : ['xdg-open', url];
        const child = spawn(command, args, { stdio: 'ignore', detached: true });
        child.on('error', () => console.log('Open the printed URL in Chrome or Edge.'));
        child.unref();
    }
});
