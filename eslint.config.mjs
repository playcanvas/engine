import javascriptConfig from '@playcanvas/eslint-config/javascript';
import { esmScriptTags } from '@playcanvas/eslint-config';
import globals from 'globals';

export default [
    ...javascriptConfig,
    {
        files: ['**/*.js', '**/*.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                ...globals.browser,
                ...globals.node,
                'Ammo': 'readonly',
                'earcut': 'readonly',
                'opentype': 'readonly',
                'pc': 'readonly',
                'TWEEN': 'readonly',
                'webkitAudioContext': 'readonly'
            }
        },
        rules: {
            'import/order': 'off',
            'jsdoc/check-tag-names': [
                'error',
                {
                    // esmScriptTags (range/step/precision included) plus the shared config's own
                    // extra tags, which this override would otherwise drop by replacing the rule
                    definedTags: [...new Set([...esmScriptTags, 'alpha', 'beta', 'category', 'import'])]
                }
            ]
        }
    },
    {
        files: ['scripts/**/*.js'],
        rules: {
            'no-var': 'off'
        }
    },
    {
        files: ['scripts/**/*.mjs'],
        rules: {
            'jsdoc/no-defaults': 'off', // Attributes use default values
            'import/no-unresolved': 'off' // PlayCanvas is not installed for scripts
        }
    },
    {
        // '#...' specifiers are the package's internal imports, resolved through package.json by
        // condition, such as '#chunks/particle', so they name no file and take no extension
        files: ['src/**/*.js'],
        rules: {
            'import/extensions': ['error', 'ignorePackages', {
                pattern: { ts: 'never', tsx: 'never' },
                pathGroupOverrides: [{ pattern: '#*/**', action: 'ignore' }]
            }]
        }
    },
    {
        files: ['test/**/*.mjs'],
        rules: {
            'import/order': 'error'
        }
    },
    {
        ignores: [
            'examples/assets/wasm/*',
            'scripts/textmesh/*.min.js',
            'src/polyfill/*',
            'scripts/spine/*'
        ]
    }
];
