# Agent Guidelines for PlayCanvas Engine

This document contains rules, conventions, and best practices for AI agents and developers working on the PlayCanvas Engine codebase.

## Project Overview

PlayCanvas is an open-source WebGL/WebGPU game engine written in JavaScript. It's a performance-critical library used by thousands of developers worldwide.

- **Language**: JavaScript (ES2022) with JSDoc for TypeScript type definitions
- **Module System**: ES Modules
- **Node Version**: >=18.3.0 (see `engines` in `package.json`)
- **Build System**: esbuild for the JavaScript bundles (`build.mjs`); TypeScript plus Rollup (`rollup-plugin-dts`) for the bundled `.d.ts`
- **Testing**: Mocha + Chai + Sinon
- **Linting**: ESLint with @playcanvas/eslint-config
- **License**: MIT

## General Code Rules

### 1. Code Style and Formatting

- **Follow ESLint rules**: Always run `npm run lint` before committing
  - **Important**: Only fix lint issues in code you are actively modifying or creating
  - Do not fix pre-existing lint issues in unrelated code unless specifically asked
  - Focus on ensuring new and refactored code is lint-free
- **Use JSDoc comments**: All public APIs must have comprehensive JSDoc documentation
- **Module imports**: Use ES6 import/export syntax
- **Naming conventions**:
  - Classes: PascalCase (e.g., `GraphicsDevice`, `Entity`)
  - Functions/methods: camelCase (e.g., `createShader`, `setPosition`)
  - Constants: UPPER_SNAKE_CASE (e.g., `PIXELFORMAT_RGBA8`)

### 2. File Organization

- **Source files**: All engine source code goes in `src/`
- **Directory structure**:
  - `src/core/` - Core utilities and data structures
  - `src/platform/` - Platform-specific code (graphics, audio, input)
  - `src/scene/` - Scene graph, rendering, materials, shaders
  - `src/framework/` - High-level components and application framework
  - `src/extras/` - Optional extras and utilities
  - `src/deprecated/` - Side-effect-free aliases for deprecated APIs (see section 9)
- **Build output**: Generated files go in `build/` (never edit these directly)
- **Examples**: Live in `examples/src/examples/<category>/<example>/`, one folder per example
- **Tests**: Unit tests go in `test/` with `.mjs` extension
- **File naming**: Module file names should match the main class they contain
  - Use kebab-case for file names (e.g., `graphics-device.js` for `GraphicsDevice` class)
  - If a class is renamed, the file should be renamed to match
  - Multiple related classes can share a file if they're tightly coupled

#### Module Dependency Hierarchy

The codebase follows a strict hierarchical structure to maintain clean architecture:

```
core → platform → scene → framework
```

**Rules**:
- Lower-level modules **cannot import** from higher-level modules
- Lower-level modules **cannot use instances** from higher-level modules
- Example: `core/` cannot import from `platform/`, `scene/`, or `framework/`
- Example: `scene/` cannot import from `framework/`

**Known Exception**:
- `CameraComponent` (from `framework/`) is currently used in multiple places at the `scene/` level
- **Do not introduce new exceptions** unless explicitly requested and confirmed
- When in doubt, ask before breaking the hierarchy

This hierarchy ensures:
- Clean separation of concerns
- Prevents circular dependencies
- Makes the codebase more maintainable and testable

### 3. Documentation Standards

- **JSDoc is mandatory** for all public APIs:
  ```javascript
  /**
   * Brief description of the function.
   *
   * @param {string} name - Parameter description.
   * @param {number} [optional=0] - Optional parameter with default.
   * @returns {boolean} Return value description.
   * @example
   * const result = myFunction('test', 5);
   */
  ```
- **Include examples** for complex APIs
- **Document side effects**: Mention if a function modifies state
- **Link related APIs**: Use `@see` tags to cross-reference
- **Mark deprecations**: Use `@deprecated` with migration instructions

### 4. TypeScript Definitions

- JSDoc comments are used to generate TypeScript definitions
- Run `npm run build:types` to generate `.d.ts` files
- Test types with `npm run test:types`. This compiles the bundled declarations on their own (`test/type-tests/tsconfig.declarations.json`: strict, with no `@types` packages loaded unless the bundle references them) and the consumer-side type tests in `test/type-tests`, which check inference and augmentation against `build/playcanvas.d.ts`
- Use proper JSDoc type annotations:
  - `@type {TypeName}` for variables
  - `@param {TypeName} paramName` for parameters
  - `@returns {TypeName}` for return values
  - Support for generics, unions, and complex types
- **Type-only imports**: Use `@import` for types referenced in JSDoc comments
  - These imports are only for type information, not runtime code
  - Place at the top of the file in a JSDoc comment block
  - Example:
    ```javascript
    /**
     * @import { Texture } from './texture.js'
     * @import { Shader } from './shader.js'
     */
    ```
  - These help TypeScript understand types without adding runtime dependencies

### 5. Testing

- **Write tests** for new features and bug fixes
- **Test location**: `test/` directory, organized by module
- **Test naming**: Use descriptive names that explain what is being tested
- **Run tests**: `npm test` (or `npm run test:coverage` for coverage)
- **Bundle tests**: `test/bundles/` checks the built bundles (exports, tree shaking, live bindings). Run `npm run build` first, then `npm run test:build`
- **Test structure**:
  ```javascript
  describe('ClassName', function () {
      describe('#methodName', function () {
          it('should do something specific', function () {
              // Test implementation
          });
      });
  });
  ```

### 6. Performance Considerations

This is a **performance-critical** engine. The rules below apply to hot paths: code that runs every frame, or per draw call, mesh instance, particle or vertex. Elsewhere (setup, loading, editor-facing APIs), prefer clear code.

- **Avoid allocations**: Reuse objects and use object pools. Per-frame garbage triggers garbage collection pauses, which show up as frame hitches
- **Inline only where it is measured**: In the innermost loops, inline small calls when profiling shows the call overhead matters; don't inline speculatively
- **Cache property access**: Store repeated lookups in local variables inside loops, since a property may be a getter that does work on every access
- **Use typed arrays**: For numeric data (Float32Array, Uint8Array, etc.). They are compact, avoid boxing and can be uploaded to the GPU directly

### 7. Graphics API Considerations

- **Multi-backend support**: Code must work with both WebGL2 and WebGPU
- **Use abstraction layers**: Don't call WebGL/WebGPU APIs directly in high-level code
- **Shader code**: Maintain both GLSL and WGSL versions
  - GLSL: `src/scene/shader-lib/glsl/`
  - WGSL: `src/scene/shader-lib/wgsl/`
- **NullGraphicsDevice**: A dummy graphics device for headless/testing scenarios
  - When adding public API methods to `GraphicsDevice`, add stub implementations to `NullGraphicsDevice`
  - Stub methods should be empty or return safe default values to avoid crashes
  - This ensures the engine can run without a real graphics backend for testing/server-side use

## Project-Specific Rules

### 8. API Stability and Deprecation

- **Backward compatibility matters**: Breaking changes require major version bump
- **Deprecation process**:
  1. Mark API as `@deprecated` with alternatives
  2. Add console warning in development builds
  3. Keep deprecated code for at least one major version
  4. Consider removing jsdocs completely
- **Deprecated or removed**: an API that still works is deprecated, one that no longer does anything is removed
  - Deprecated: keep it working, and call `Debug.deprecated()` with a message naming the replacement
  - Removed: keep a stub of the same name, such as a getter returning `undefined` or a function doing nothing, which calls `Debug.removed()` with a message naming the replacement. Without the stub, code using a removed setter, option or function keeps running and its author never learns that it does nothing
  - Tag both `@deprecated` and `@ignore`; accessors take `@type`, not `@returns`
- **Where they live**: in the module that owns the functionality, next to the code that replaces them, so they ship only with it. A class member is a getter, setter or method of the class, and a function stays in the module it was exported from. `src/deprecated/deprecated.js` only holds constant aliases and functions whose module no longer exists (see section 9)
- **Never remove public APIs** without proper deprecation cycle

### 9. Build System

- **Source is in `src/`**: Never edit files in `build/` directory
- **Module exports**: Main exports defined in `src/index.js`
- **Bundler**: `build.mjs` drives esbuild (`utils/esbuild-build-target.mjs`). Each build type (`rel`, `dbg`, `min`) is emitted as a UMD bundle (`build/playcanvas*.js`) and an ESM bundle (`build/playcanvas*.mjs`). The `rel` and `dbg` ESM builds also emit an unbundled module tree (`build/playcanvas/src/`, `build/playcanvas.dbg/src/`), which is what `import 'playcanvas'` resolves to
- **Type declarations**: `npm run build:types` runs `tsc` over the JSDoc, patches the output with `utils/plugins/rollup-types-fixup.mjs` (hand-declared `StandardMaterial` accessors, optional `ScriptType` lifecycle methods, and the `AssetMap` typedef rewritten into an augmentable interface) and bundles it with Rollup (`rollup-plugin-dts`) into `build/playcanvas.d.ts`
- **Debug stripping**: the `Debug`, `DebugHelper`, `DebugGraphics` and `WebgpuDebug` calls listed in `STRIP_FUNCTIONS` (`utils/esbuild-build-target.mjs`) are removed from every build except `dbg`. `// #if _DEBUG` blocks survive only in `dbg`. There is no profiler build, so profiling code ships in release: keep it cheap (no per-draw-call work)
- **Tree shaking**: `package.json` declares `"sideEffects": false`, so consumers' bundlers drop every module they don't import from. Therefore:
  - Never add module-scope side effects (top-level calls, prototype patches, registry writes, `window` access). Do registration inside constructors or functions
  - Deprecated and removed members are getters, setters or methods of their class, not prototype patches (`Object.defineProperty(Foo.prototype, ...)`), which are module-scope side effects. A patch the class syntax cannot express, such as accessors generated in a loop, goes at the bottom of the module that defines the class, so it ships only when that class does
  - `src/deprecated/deprecated.js` holds the constant aliases and functions whose module no longer exists, and must stay free of module-scope side effects
  - `test/bundles/treeshake.test.mjs` guards both rules

### 10. Dependencies

- **Minimal dependencies**: Avoid adding new dependencies unless absolutely necessary
- **Types only**: `@types/webxr` is the only runtime dependency, because the published declarations use the WebXR types. Type packages needed only to check the engine source, such as `@webgpu/types`, are dev dependencies

### 11. Error Handling

- **Debug class**: Use `Debug` class (`src/core/debug.js`) for logging and assertions
  - Methods include: `assert()`, `warn()`, `warnOnce()`, `error()`, `errorOnce()`, `deprecated()`, `removed()`, `log()`, `logOnce()`, `trace()`
  - **Important**: All Debug methods are stripped out in production builds
  - Use `*Once()` variants to avoid spam in loops or frequent calls
  - Don't use Debug in hot paths - even in debug builds, excessive logging impacts performance
- **DebugHelper class**: Helper methods for debugging (also stripped in production)
  - `setName()`, `setLabel()`, `setDestroyed()` for marking objects

### 12. Code Comments

- **Match the surrounding code**: Follow its comment density and style
- **TODOs**: Include issue reference or context
  ```javascript
  // TODO: Optimize this when texture streaming is implemented (#1234)
  ```

### 13. Commit and PR Guidelines

- **Clear commit messages**: Use conventional commits format
  - `feat: Add feature description`
  - `fix: Bug fix description`
  - `perf: Performance improvement description`
  - `docs: Documentation update`
  - `refactor: Code refactoring`
  - `test: Test updates`
- **Reference issues**: Include issue number in commit message in format 'Fixed #1234'
- **Small, focused commits**: Each commit should be a logical unit
- **No generated files**: Don't commit files in `build/` directory

### 14. Browser Compatibility

- **Modern browsers only**: ES6+ features are allowed
- **No polyfills in engine**: Users can add their own if needed
- **WebGL 2.0 minimum**: WebGL 1.0 is not supported
- **WebGPU support**: Must maintain compatibility with WebGPU API

## Common Patterns

### 15. Object Creation

```javascript
// Prefer class syntax with TypeScript-like property declarations
class MyClass {
    /**
     * @type {GraphicsDevice}
     */
    device;

    /**
     * @type {string}
     */
    name;

    constructor(device, options = {}) {
        this.device = device;
        this.name = options.name ?? 'default';
    }

    destroy() {
        // Clean up resources
        this.device = null;
    }
}
```

### 16. Resource Management

```javascript
// Always provide destroy() method for objects holding resources
class Resource {
    constructor() {
        this._resource = createResource();
    }

    destroy() {
        this._resource?.destroy();
        this._resource = null;
    }
}
```

## Things to Avoid

### 17. Anti-Patterns

- **Don't use `var`**: Use `const` or `let` (except in legacy `scripts/` directory)
- **Avoid `any` types**: Be specific in JSDoc type annotations
- **No global state**: Everything should be instance-based
  - Exception: Module-scope variables for local optimization are allowed (e.g., reusable Mat4 instances)
  - These must never be exported and should only be used within the module
- **Don't bypass abstractions**: Use the platform API, not direct WebGL/WebGPU calls
- **Don't suppress linter warnings**: Fix the underlying issue

### 18. Performance Anti-Patterns

These apply to hot paths (see section 6), where per-frame garbage causes collection pauses and frame hitches:

- **No allocations in the render loop**: Pre-allocate and reuse if feasible
- **Don't use `try/catch`**: It prevents optimizations
- **No string building**: Each concatenation allocates a new string. Build strings such as cache keys or shader source once and cache them
- **Don't create functions in loops**: Each iteration allocates a new closure. Define functions once, outside the loop

## AI Agent-Specific Guidelines

### 19. When Making Changes

- **Lint your changes**: Run `npm run lint`. It does not cover `examples/`, see section 20 for the checks of changed examples
- **Update documentation**: Modify JSDoc comments when changing APIs
- **Consider performance**: This is a real-time engine; see section 6 for hot paths
- **Check both WebGL and WebGPU**: Changes may affect both backends

### 20. When Creating Examples

- Each example is a folder, `examples/src/examples/<category>/<example>/`, holding `example.mjs`, optional `controls.jsx`, any other files it imports, and its `thumbnail-large.webp` / `thumbnail-small.webp`
- Follow existing example structure (see other `example.mjs` files)
- Include descriptive comments
- Keep examples simple and focused on one feature
- Commit PNG and JPEG files losslessly optimized: run `npm run optimize:images` in `examples/` before committing them, as CI fails on an added or changed image that would shrink (`npm run check:images`). Scripts that generate PNGs write them with `encodePng` from `examples/utils/image-optimizer.mjs`
- New examples need their thumbnails: generate them with `npm run build` then `npm run build:thumbnails` in `examples/`, which only generates the missing ones
- Before opening a PR that changes examples, run the checks of the CI "Build Examples Browser" job in `examples/`, as the root `npm run lint` does not cover them:
  - `npm run fmt` - Prettier check, fix reported files with `npx prettier --write <file>`
  - `npm run lint`
  - `npm run check:thumbnails`
  - `npm run check:images -- --base <base-branch>`
  - `npm run typecheck`, after `npm run build:types` in the root, which type checks the JSDoc types of the example code against the engine types

### 21. When Authoring Scripts

- Reusable scripts live in `scripts/esm/` and expose their configuration as script attributes
- **Attribute enums must use readable string values**: declare them as `@enum {string}` with
  human-readable values (e.g., `LINEAR: 'linear'`), never as raw numeric engine constants
  - Numeric constant values (e.g., `PIXELFORMAT_RGBA16F = 12`) are implementation details that
    can change between releases and make attribute data unreadable (`"renderFormat": 12`)
  - Import the engine constants and resolve the strings via lookup maps where the script applies
    them (see `scripts/esm/camera-frame.mjs` for the pattern)
  - Keep accepting raw numeric values (pass them through unchanged) so existing attribute data
    continues to work

## Resources

- **API Reference**: https://api.playcanvas.com/engine/
- **User Manual**: https://developer.playcanvas.com/user-manual/engine/
- **Developer Site**: https://github.com/playcanvas/developer-site
  - For large features, ask to add documentation to the User Manual
  - Manual pages are Markdown files in the `docs/` directory
- **Examples**: https://playcanvas.github.io
- **Forum**: https://forum.playcanvas.com
- **Discord**: https://discord.gg/RSaMRzg
- **GitHub Issues**: https://github.com/playcanvas/engine/issues

## Questions?

When in doubt:
1. Look at similar existing code in the codebase
2. Check the ESLint configuration
3. Review recent commits for patterns
4. If unclear or multiple valid approaches exist, ask instead of picking a possibly incorrect solution

---

**Remember**: This is a library used by thousands of developers. Quality, performance, and stability are paramount. When in doubt, prefer conservative, well-tested changes over clever optimizations.

