import { BindingTwoWay, LabelGroup, Panel, SelectInput, SliderInput } from '@playcanvas/pcui/react';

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
        <Panel headerText='Performance'>
            <LabelGroup text='Lighting'>
                <SelectInput
                    type='number'
                    options={[
                        { v: 0, t: 'Baked' },
                        { v: 1, t: 'Lit' },
                        { v: 2, t: 'Shadows' },
                        { v: 3, t: 'All shadows' },
                        { v: 4, t: 'Soft shadows' }
                    ]}
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.lighting' }}
                />
            </LabelGroup>
            <LabelGroup text='Foveation'>
                <SliderInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.foveation' }}
                    min={0}
                    max={1}
                    precision={2}
                    step={0.25}
                />
            </LabelGroup>
            <LabelGroup text='Resolution'>
                <SliderInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.resolution' }}
                    min={0.5}
                    max={1.5}
                    precision={1}
                    step={0.1}
                />
            </LabelGroup>
            <LabelGroup text='Refresh rate'>
                <SelectInput
                    type='number'
                    options={[
                        { v: 0, t: 'Headset default' },
                        { v: 72, t: '72 Hz' },
                        { v: 80, t: '80 Hz' },
                        { v: 90, t: '90 Hz' },
                        { v: 120, t: '120 Hz' }
                    ]}
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.refreshRate' }}
                />
            </LabelGroup>
        </Panel>
    );
}
