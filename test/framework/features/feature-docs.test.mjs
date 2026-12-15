import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';

import * as engine from '../../../src/index.js';
import { Feature } from '../../../src/scene/features/feature.js';

// The docs name the feature an application lists for each part of the engine: the classes of the
// components, the component names of Entity#addComponent, the asset types of the Asset constructor
// and the index in AppOptions#features. They are read from the source, so a feature added without
// its docs, or docs naming a feature that does not bring the part, fail here.
describe('Feature docs', function () {

    const src = fileURLToPath(new URL('../../../src/', import.meta.url));
    const read = file => fs.readFileSync(path.join(src, file), 'utf8');

    // the JSDoc block right before a declaration matching the pattern, or null
    const docBefore = (source, declaration) => {
        const match = source.match(new RegExp(`/\\*\\*\\n((?:[ \\t]*\\*[^\\n]*\\n)+?)[ \\t]*\\*/\\n[ \\t]*${declaration}`));
        return match ? match[1] : null;
    };

    // the documented features, and the features each brings with the features it requires
    const featureFiles = fs.readdirSync(path.join(src, 'framework/features')).filter(file => file.endsWith('.js')).map(file => read(`framework/features/${file}`));
    const isDocumented = (name) => {
        const doc = featureFiles.map(source => docBefore(source, `export const ${name} = `)).find(Boolean);
        return !!doc && !doc.includes('@ignore');
    };
    const engineExports = new Map(Object.entries(engine));
    const features = [...engineExports].filter(([name, value]) => value instanceof Feature && isDocumented(name));
    const brought = (feature, seen = new Set()) => {
        if (!seen.has(feature)) {
            seen.add(feature);
            feature.requires.forEach(required => brought(required, seen));
        }
        return seen;
    };

    // the names of the documented features that bring a component system, featureAll aside
    const featuresOfSystem = (system) => {
        return features.filter(([name, feature]) => name !== 'featureAll' &&
            [...brought(feature)].some(f => f.componentSystems.includes(system))).map(([name]) => name);
    };

    // the documented component classes, by name, with their docs and the features of their systems
    const components = fs.readdirSync(path.join(src, 'framework/components'), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(src, 'framework/components', entry.name, 'component.js')))
    .map((entry) => {
        const source = read(`framework/components/${entry.name}/component.js`);
        const name = source.match(/^class (\w+Component) extends Component/m)?.[1];
        return name && { name, doc: docBefore(source, `class ${name} extends`) };
    })
    .filter(component => component && component.doc && !component.doc.includes('@ignore'))
    .map(component => ({ ...component, features: featuresOfSystem(engineExports.get(`${component.name}System`)) }));

    const names = text => [...text.matchAll(/\{@link (feature\w+)\}/g)].map(match => match[1]);

    it('finds the documented features and components', function () {
        expect(features.length).to.be.greaterThan(30);
        expect(components.length).to.be.greaterThan(15);
    });

    it('the index in AppOptions#features names every documented feature', function () {
        const doc = docBefore(read('framework/app-options-base.js'), 'features = \\[\\];');
        const missing = features.map(([name]) => name).filter(name => !names(doc).includes(name));
        expect(missing, 'features missing from the AppOptions#features docs').to.deep.equal([]);
    });

    // the public features a feature brings directly. A documented feature made of the features of
    // each device, such as featureLights of featureLightsWebgl and featureLightsWebgpu, stands for
    // them, and internal features are looked through
    const featureNames = new Map(features.map(([name, feature]) => [feature, name]));
    const deviceVariants = new Map();
    for (const [feature] of featureNames) {
        if (feature.requires.length === 2 && feature.requires.every(required => !featureNames.has(required) && /(?:webgl|webgpu)$/.test(required.name))) {
            feature.requires.forEach(required => deviceVariants.set(required, feature));
        }
    }
    const publicChildren = (feature) => {
        const found = new Set();
        const walk = (node, top) => {
            for (const required of node.requires) {
                const named = featureNames.has(required) ? required : deviceVariants.get(required);
                if (named && !(top && named === feature)) {
                    found.add(named);
                } else {
                    walk(required, false);
                }
            }
        };
        walk(feature, true);
        found.delete(feature);
        return [...found].map(child => featureNames.get(child)).sort();
    };

    it('the tree in AppOptions#features is the tree of the features', function () {
        const doc = docBefore(read('framework/app-options-base.js'), 'features = \\[\\];');
        const lines = doc.split('\n');
        const start = lines.findIndex(line => line.endsWith('```text'));
        const end = lines.findIndex((line, index) => index > start && line.endsWith('```'));
        const block = lines.slice(start + 1, end).join('\n');

        // each line holds a feature, indented three characters per level below its parent, and
        // blank lines separate the trees
        const listed = new Map();
        const parents = [];
        for (const line of block.split('\n')) {
            const text = line.replace(/^\s*\* ?/, '');
            const match = text.match(/feature\w+/);
            if (!match) {
                continue;
            }
            const depth = match.index / 3;
            parents.length = depth;
            const name = match[0];
            expect(listed.has(name), `${name} is listed once`).to.equal(false);
            listed.set(name, []);
            if (depth > 0) {
                listed.get(parents[depth - 1]).push(name);
            }
            parents[depth] = name;
        }

        expect([...listed.keys()].sort(), 'the features of the tree').to.deep.equal(features.map(([name]) => name).sort());
        for (const [name, children] of listed) {
            expect([...children].sort(), `the features below ${name}`).to.deep.equal(publicChildren(engineExports.get(name)));
        }
    });

    it('the class of every component names a feature that brings its system', function () {
        for (const { name, doc, features: bringing } of components) {
            if (bringing.length === 0) {
                expect(doc, `${name} is part of the core`).to.include('Part of the core');
                continue;
            }
            expect(names(doc).filter(feature => bringing.includes(feature)), `the features named by ${name}, of ${bringing.join(', ')}`).to.not.be.empty;
        }
    });

    // the entry of a component in the list of Entity#addComponent, with the lines it wraps to
    const addComponentDoc = () => docBefore(read('framework/entity.js'), 'addComponent\\(');
    const addComponentEntry = (doc, component) => {
        return doc.match(new RegExp(`\\* - "(\\w+)" - see \\{@link ${component}\\}[^\\n]*(\\n {5}\\* (?!- )[^\\n]+)*`));
    };

    it('Entity#addComponent names a feature that brings each component', function () {
        const doc = addComponentDoc();
        for (const { name, features: bringing } of components) {
            const entry = addComponentEntry(doc, name)?.[0];
            expect(entry, `the entry of ${name}`).to.be.a('string');
            if (bringing.length === 0) {
                expect(entry, `the entry of ${name}`).to.include('part of the core');
            } else {
                expect(names(entry).filter(feature => bringing.includes(feature)), `the features named for ${name}, of ${bringing.join(', ')}`).to.not.be.empty;
            }
        }
    });

    // Entity#addComponent names the feature of a component without its system, and its docs
    // name the same features
    it('Entity#addComponent reports the features its docs name', function () {
        const doc = addComponentDoc();
        const hints = Object.fromEntries([...read('framework/entity.js')
        .match(/const feature = \{([^}]*)\}/)[1]
        .matchAll(/(\w+): '([^']+)'/g)].map(match => [match[1], match[2].split(' or ')]));

        for (const { name } of components) {
            const entry = addComponentEntry(doc, name);
            const hint = hints[entry[1]] ?? [];
            expect([...names(entry[0])].sort(), `the features of "${entry[1]}"`).to.deep.equal([...hint].sort());
        }
    });

    // the loader names the feature of an asset type without a handler, and the docs of the type
    // parameter of the Asset constructor name the same feature
    it('the Asset constructor names the feature of each asset type the loader reports', function () {
        const typeFeatures = Object.fromEntries([...read('framework/handlers/loader.js')
        .match(/const typeFeatures = \{([^}]*)\}/)[1]
        .matchAll(/(\w+): '(feature\w+)'/g)].map(match => [match[1], match[2]]));
        expect(Object.keys(typeFeatures).length).to.be.greaterThan(15);

        const doc = read('framework/asset/asset.js').match(/@param \{Type\} type - ([\s\S]*?)\n {5}\* @param/)[1];
        for (const [type, feature] of Object.entries(typeFeatures)) {
            // the entry of the type in the list, with the lines it wraps to, or else the sentence
            // naming the types the engine creates
            const entry = doc.match(new RegExp(`\\* - "${type}" - [^\\n]*(\\n {5}\\* (?!- )[^\\n]+)*`))?.[0] ??
                doc.match(new RegExp(`[^.]*"${type}"[^.]*\\.`))?.[0];
            expect(entry, `the docs of asset type ${type}`).to.be.a('string');
            expect(names(entry), `the features named for asset type ${type}`).to.include(feature);
        }
    });
});
