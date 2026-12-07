import {
    BindingTwoWay,
    BooleanInput,
    LabelGroup,
    Panel,
    SelectInput,
    SliderInput
} from '@playcanvas/pcui/react';

/**
 * @import { Observer } from '@playcanvas/observer'
 * @import { ReactElement } from 'react'
 */

const COLOR_MODES = [
    { v: 'patches', t: 'Patches' },
    { v: 'gradient', t: 'Gradient' },
    { v: 'noise', t: 'Noise' },
    { v: 'white', t: 'White' },
    { v: 'black', t: 'Black' },
    { v: 'gray', t: 'Mid Gray' }
];

/**
 * @param {{ observer: Observer }} props - The control panel props.
 * @returns {ReactElement} The control panel.
 */
export function Controls({ observer }) {
    /**
     * @param {string} text - The label.
     * @param {string} path - The observer path.
     * @returns {ReactElement} The toggle.
     */
    const toggle = (text, path) => (
        <LabelGroup text={text}>
            <BooleanInput type='toggle' binding={new BindingTwoWay()} link={{ observer, path }} />
        </LabelGroup>
    );

    /**
     * @param {string} text - The label.
     * @param {string} path - The observer path.
     * @param {{ v: string, t: string }[]} options - The options.
     * @returns {ReactElement} The select.
     */
    const select = (text, path, options) => (
        <LabelGroup text={text}>
            <SelectInput
                options={options}
                binding={new BindingTwoWay()}
                link={{ observer, path }}
            />
        </LabelGroup>
    );

    /**
     * @param {string} text - The label.
     * @param {string} path - The observer path.
     * @param {number} min - The minimum.
     * @param {number} max - The maximum.
     * @param {number} [precision] - The precision.
     * @returns {ReactElement} The slider.
     */
    const slider = (text, path, min, max, precision = 1) => (
        <LabelGroup text={text}>
            <SliderInput
                binding={new BindingTwoWay()}
                link={{ observer, path }}
                min={min}
                max={max}
                precision={precision}
            />
        </LabelGroup>
    );

    return (
        <>
            <Panel headerText='Gizmo'>
                {select('Shape', 'shape', [
                    { v: 'box', t: 'Box' },
                    { v: 'sphere', t: 'Sphere' },
                    { v: 'capsule', t: 'Capsule' },
                    { v: 'cylinder', t: 'Cylinder' },
                    { v: 'cone', t: 'Cone' }
                ])}
                {slider('Contrast', 'gizmo.contrast', 0, 1, 2)}
                {slider('Occluded Opacity', 'gizmo.occludedAlpha', 0, 1, 2)}
                {slider('Line Thickness', 'gizmo.lineThickness', 1, 10)}
                {slider('Handle Size', 'gizmo.handleSize', 2, 20)}
            </Panel>
            <Panel headerText='Splats'>
                {select('Background', 'splats.shell', COLOR_MODES)}
                {select('Ball', 'splats.ball', COLOR_MODES)}
                {toggle('Show Ball', 'splats.showBall')}
                {toggle('Grab After Splats', 'splats.grabAfterSplats')}
            </Panel>
        </>
    );
}
