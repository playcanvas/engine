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

/**
 * @param {{ observer: Observer }} props - The control panel props.
 * @returns {ReactElement} The control panel.
 */
export function Controls({ observer }) {
    return (
        <>
            <Panel headerText='Shadow'>
                <LabelGroup text='Filter'>
                    <SelectInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.filter' }}
                        type='string'
                        options={[
                            { v: 'pcf1', t: 'PCF1' },
                            { v: 'pcf3', t: 'PCF3' },
                            { v: 'pcf5', t: 'PCF5' },
                            { v: 'pcss', t: 'PCSS' },
                            { v: 'jittered', t: 'Jittered disk' }
                        ]}
                    />
                </LabelGroup>
                <LabelGroup text='Resolution'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.resolution' }}
                        min={256}
                        max={4096}
                        precision={0}
                    />
                </LabelGroup>
                <LabelGroup text='Bias'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.bias' }}
                        min={0}
                        max={1}
                        precision={2}
                    />
                </LabelGroup>
                <LabelGroup text='Normal bias'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.normalBias' }}
                        min={0}
                        max={0.5}
                        precision={2}
                    />
                </LabelGroup>
            </Panel>
            <Panel headerText='Jittered disk'>
                <LabelGroup text='Taps'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.jittered.taps' }}
                        min={1}
                        max={32}
                        precision={0}
                    />
                </LabelGroup>
                <LabelGroup text='Radius (texels)'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.jittered.radius' }}
                        min={0}
                        max={8}
                        precision={1}
                    />
                </LabelGroup>
                <LabelGroup text='Noise'>
                    <SelectInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.jittered.noise' }}
                        type='string'
                        options={[
                            { v: 'none', t: 'None' },
                            { v: 'ign', t: 'Interleaved gradient' },
                            { v: 'blue', t: 'Blue noise' },
                            { v: 'temporal', t: 'Temporal only' }
                        ]}
                    />
                </LabelGroup>
                <LabelGroup text='Gaussian'>
                    <BooleanInput
                        type='toggle'
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.jittered.gaussian' }}
                    />
                </LabelGroup>
            </Panel>
            <Panel headerText='Scene'>
                <LabelGroup text='TAA'>
                    <BooleanInput
                        type='toggle'
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.taa.enabled' }}
                    />
                </LabelGroup>
                <LabelGroup text='Animate'>
                    <BooleanInput
                        type='toggle'
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.scene.animate' }}
                    />
                </LabelGroup>
                <LabelGroup text='Sun angle'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.scene.sunAngle' }}
                        min={0}
                        max={85}
                        precision={0}
                    />
                </LabelGroup>
            </Panel>
        </>
    );
}
