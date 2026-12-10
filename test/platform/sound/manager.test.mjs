import { expect } from 'chai';

import { SoundManager } from '../../../src/platform/sound/manager.js';
import { jsdomSetup, jsdomTeardown } from '../../jsdom.mjs';

// Whether the input event being dispatched carries user activation
let userActivation = false;

// An AudioContext that, like Safari's, only starts when resume is called during an event that
// carries user activation. A call made without it is held until the context runs, and the
// context starts asynchronously. Closing it rejects the calls still held, as some browsers do.
class FakeAudioContext {
    state = 'suspended';

    sampleRate = 48000;

    destination = {};

    resumeCalls = 0;

    held = [];

    resume() {
        this.resumeCalls++;
        if (this.state === 'running') {
            return Promise.resolve();
        }

        const promise = new Promise((resolve, reject) => {
            this.held.push({ resolve, reject });
        });
        if (userActivation) {
            queueMicrotask(() => this.run());
        }
        return promise;
    }

    run() {
        this.state = 'running';
        this.held.splice(0).forEach(({ resolve }) => resolve());
    }

    suspend() {
        this.state = 'suspended';
        return Promise.resolve();
    }

    close() {
        this.state = 'closed';
        this.held.splice(0).forEach(({ reject }) => reject(new Error('The context was closed')));
        return Promise.resolve();
    }

    createBuffer() {
        return {};
    }

    createBufferSource() {
        const source = {
            connect: () => {},
            disconnect: () => {},
            start: () => queueMicrotask(() => source.onended())
        };
        return source;
    }
}

// Dispatch an input event on the window, with or without user activation
function dispatch(type, activation = false) {
    userActivation = activation;
    window.dispatchEvent(new window.Event(type));
    userActivation = false;
}

// Let the context start and the manager follow up
function settle() {
    return new Promise((resolve) => {
        setTimeout(resolve);
    });
}

describe('SoundManager', function () {
    let manager;

    beforeEach(function () {
        jsdomSetup();
        global.AudioContext = FakeAudioContext;
        manager = new SoundManager();
    });

    afterEach(function () {
        manager.destroy();
        delete global.AudioContext;
        jsdomTeardown();
    });

    describe('#context', function () {
        ['click', 'keydown', 'mousedown', 'pointerup', 'touchend', 'touchstart'].forEach((type) => {
            it(`starts on a ${type} that carries user activation`, async function () {
                const context = manager.context;

                dispatch(type, true);
                await settle();

                expect(context.state).to.equal('running');
            });
        });

        it('starts on the touchend of a tap whose touchstart carries no user activation', async function () {
            const context = manager.context;

            dispatch('touchstart');
            dispatch('pointerup', true);
            dispatch('touchend', true);
            await settle();

            expect(context.state).to.equal('running');
        });

        it('keeps waiting for user activation after a drag, which carries none', async function () {
            const context = manager.context;

            dispatch('touchstart');
            dispatch('touchend');
            await settle();

            expect(context.state).to.equal('suspended');

            dispatch('touchstart');
            dispatch('touchend', true);
            await settle();

            expect(context.state).to.equal('running');
        });

        it('fires one resume event however many attempts were held', async function () {
            const context = manager.context;
            let resumes = 0;
            manager.on('resume', () => resumes++);

            dispatch('touchstart');
            dispatch('touchend');
            dispatch('touchstart');
            dispatch('pointerup', true);
            dispatch('touchend', true);
            await settle();

            expect(context.state).to.equal('running');
            expect(resumes).to.equal(1);
        });

        it('stops listening for input once the context runs', async function () {
            const context = manager.context;

            dispatch('touchend', true);
            await settle();

            // were the listeners still registered, these events would try to resume the context
            context.state = 'suspended';
            const calls = context.resumeCalls;
            dispatch('touchstart');
            dispatch('touchend', true);
            dispatch('click', true);

            expect(context.resumeCalls).to.equal(calls);
        });

        it('waits for user activation when resumed after being suspended before it started', async function () {
            const context = manager.context;

            manager.suspend();
            dispatch('touchend', true);
            await settle();

            expect(context.resumeCalls).to.equal(0);

            manager.resume();
            await settle();

            expect(context.state).to.equal('suspended');

            dispatch('touchend', true);
            await settle();

            expect(context.state).to.equal('running');
        });
    });

    describe('#destroy', function () {
        it('handles every held call that closing the context rejects', async function () {
            const unhandled = [];
            const onUnhandled = reason => unhandled.push(reason);
            process.on('unhandledRejection', onUnhandled);

            const context = manager.context;
            dispatch('touchstart');
            dispatch('touchend');
            manager.destroy();
            await settle();
            process.off('unhandledRejection', onUnhandled);

            expect(context.state).to.equal('closed');
            expect(unhandled).to.be.empty;
        });

        it('does not follow up a held call that settles as the manager is destroyed', async function () {
            const context = manager.context;
            let resumes = 0;
            manager.on('resume', () => resumes++);

            dispatch('touchstart');
            context.run();
            manager.destroy();
            await settle();

            expect(resumes).to.equal(0);
        });
    });
});
