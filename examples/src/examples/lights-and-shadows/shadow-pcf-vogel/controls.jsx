import {
    BindingTwoWay,
    BooleanInput,
    LabelGroup,
    Panel,
    SelectInput,
    SliderInput
} from '@playcanvas/pcui/react';

import {
    SHADOW_PCF1_32F,
    SHADOW_PCF3_32F,
    SHADOW_PCF5_32F,
    SHADOW_PCF_VOGEL_16F,
    SHADOW_PCF_VOGEL_32F,
    SHADOW_PCSS_32F
} from 'playcanvas';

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
                <LabelGroup text='Type'>
                    <SelectInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.type' }}
                        type='number'
                        options={[
                            { v: SHADOW_PCF1_32F, t: 'PCF1_32F' },
                            { v: SHADOW_PCF3_32F, t: 'PCF3_32F' },
                            { v: SHADOW_PCF5_32F, t: 'PCF5_32F' },
                            { v: SHADOW_PCF_VOGEL_32F, t: 'PCF_VOGEL_32F' },
                            { v: SHADOW_PCF_VOGEL_16F, t: 'PCF_VOGEL_16F' },
                            { v: SHADOW_PCSS_32F, t: 'PCSS_32F' }
                        ]}
                    />
                </LabelGroup>
                <LabelGroup text='Resolution'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.resolution' }}
                        min={512}
                        max={4096}
                        precision={0}
                    />
                </LabelGroup>
                <LabelGroup text='Cascades'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.cascades' }}
                        min={1}
                        max={4}
                        precision={0}
                    />
                </LabelGroup>
                <LabelGroup text='Samples'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.samples' }}
                        min={1}
                        max={64}
                        precision={0}
                    />
                </LabelGroup>
                <LabelGroup text='Filter radius'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.shadow.radius' }}
                        min={0}
                        max={8}
                        precision={1}
                    />
                </LabelGroup>
            </Panel>
            <Panel headerText='Sun'>
                <LabelGroup text='Elevation'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.sun.elevation' }}
                        min={2}
                        max={89}
                        precision={0}
                    />
                </LabelGroup>
                <LabelGroup text='Azimuth'>
                    <SliderInput
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.sun.azimuth' }}
                        min={0}
                        max={360}
                        precision={0}
                    />
                </LabelGroup>
                <LabelGroup text='Animate'>
                    <BooleanInput
                        type='toggle'
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.sun.animate' }}
                    />
                </LabelGroup>
            </Panel>
            <Panel headerText='Scene'>
                <LabelGroup text='TAA'>
                    <BooleanInput
                        type='toggle'
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.scene.taa' }}
                    />
                </LabelGroup>
                <LabelGroup text='Sway'>
                    <BooleanInput
                        type='toggle'
                        binding={new BindingTwoWay()}
                        link={{ observer, path: 'data.scene.sway' }}
                    />
                </LabelGroup>
            </Panel>
        </>
    );
}
