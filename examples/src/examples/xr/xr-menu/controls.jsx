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
        <Panel headerText='Lighting'>
            <LabelGroup text='Time of day'>
                <SelectInput
                    options={[
                        { v: 'day', t: 'Day' },
                        { v: 'dusk', t: 'Dusk' },
                        { v: 'night', t: 'Night' }
                    ]}
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.lighting' }}
                />
            </LabelGroup>
            <LabelGroup text='Brightness %'>
                <SliderInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.brightness' }}
                    min={50}
                    max={150}
                    precision={0}
                    step={10}
                />
            </LabelGroup>
        </Panel>
    );
}
