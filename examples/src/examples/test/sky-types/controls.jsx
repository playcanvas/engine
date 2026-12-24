import {
    BindingTwoWay,
    ColorPicker,
    LabelGroup,
    Panel,
    SelectInput,
    SliderInput,
    VectorInput
} from '@playcanvas/pcui/react';

import { SKYTYPE_BOX, SKYTYPE_DOME, SKYTYPE_INFINITE } from 'playcanvas';

/**
 * @import { Observer } from '@playcanvas/observer'
 * @import { ReactElement } from 'react'
 */

const skies = [
    { v: 'image', t: 'Image' },
    { v: 'constant', t: 'Constant' },
    { v: 'hemisphere', t: 'Hemisphere (Two Colors)' },
    { v: 'sh', t: 'Spherical Harmonics' },
    { v: 'sphereMap', t: 'Sphere Map' }
];

/**
 * The controls the environment and the background have in common.
 *
 * @param {{ observer: Observer, path: string, dome?: boolean }} props - The path of the settings,
 * and whether the sky can be projected onto a dome.
 * @returns {ReactElement} The controls.
 */
function CommonControls({ observer, path, dome = false }) {
    const projections = [
        { v: SKYTYPE_INFINITE, t: 'Infinite' },
        ...(dome ? [{ v: SKYTYPE_DOME, t: 'Dome' }] : []),
        { v: SKYTYPE_BOX, t: 'Box' }
    ];

    // The box is limited to keep the camera inside, as its sides are not drawn from the outside
    return (
        <>
            <LabelGroup text='Sky'>
                <SelectInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: `${path}.sky` }}
                    type='string'
                    options={[{ v: 'none', t: 'None' }, ...skies]}
                />
            </LabelGroup>
            <LabelGroup text='Intensity'>
                <SliderInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: `${path}.intensity` }}
                    min={0}
                    max={3}
                    precision={2}
                />
            </LabelGroup>
            <LabelGroup text='Rotation'>
                <SliderInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: `${path}.rotation` }}
                    min={0}
                    max={360}
                    precision={0}
                />
            </LabelGroup>
            <LabelGroup text='Projection'>
                <SelectInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: `${path}.projection` }}
                    type='string'
                    options={projections}
                />
            </LabelGroup>
            <LabelGroup text='Box Size'>
                <VectorInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: `${path}.boxSize` }}
                    min={24}
                    max={100}
                    step={0.5}
                    precision={2}
                />
            </LabelGroup>
            <LabelGroup text='Box Position'>
                <VectorInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: `${path}.boxPosition` }}
                    min={-1.5}
                    max={1.5}
                    step={0.2}
                    precision={2}
                />
            </LabelGroup>
            <LabelGroup text='Center'>
                <VectorInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: `${path}.center` }}
                    min={-0.95}
                    max={0.95}
                    step={0.1}
                    precision={3}
                />
            </LabelGroup>
        </>
    );
}

/**
 * @param {{ observer: Observer }} props - The control panel props.
 * @returns {ReactElement} The control panel.
 */
export function Controls({ observer }) {
    return (
        <>
            <Panel headerText='Sky'>
                <LabelGroup text='Preset'>
                    <SelectInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.preset' }}
                        type='string'
                        options={skies}
                    />
                </LabelGroup>
                <LabelGroup text='Constant'>
                    <ColorPicker
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.color' }}
                    />
                </LabelGroup>
                <LabelGroup text='Hemisphere Up'>
                    <ColorPicker
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.up' }}
                    />
                </LabelGroup>
                <LabelGroup text='Hemisphere Down'>
                    <ColorPicker
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.down' }}
                    />
                </LabelGroup>
            </Panel>
            <Panel headerText='Environment (Lighting)' collapsible>
                <CommonControls observer={observer} path='data.environment' />
            </Panel>
            <Panel headerText='Material Environment' collapsible>
                <CommonControls observer={observer} path='data.material' />
            </Panel>
            <Panel headerText='Background' collapsible>
                <CommonControls observer={observer} path='data.background' dome />
                <LabelGroup text='Blur'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.background.blur' }}
                        min={0}
                        max={1}
                        precision={2}
                    />
                </LabelGroup>
                <LabelGroup text='Fisheye'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.background.fisheye' }}
                        min={0}
                        max={1}
                        precision={2}
                    />
                </LabelGroup>
            </Panel>
        </>
    );
}
