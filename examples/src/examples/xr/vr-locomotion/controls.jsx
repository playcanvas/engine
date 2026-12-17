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
        <Panel headerText='Locomotion'>
            <LabelGroup text='Teleport'>
                <BooleanInput
                    type='toggle'
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.teleport' }}
                />
            </LabelGroup>
            <LabelGroup text='Move speed'>
                <SliderInput
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.speed' }}
                    min={0}
                    max={3}
                    precision={1}
                    step={0.5}
                />
            </LabelGroup>
            <LabelGroup text='Turn'>
                <SelectInput
                    options={[
                        { v: 'snap', t: 'Snap' },
                        { v: 'smooth', t: 'Smooth' },
                        { v: 'none', t: 'Off' }
                    ]}
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.turn' }}
                />
            </LabelGroup>
            <LabelGroup text='Follow ground'>
                <BooleanInput
                    type='toggle'
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.followGround' }}
                />
            </LabelGroup>
            <LabelGroup text='Snap up and down'>
                <BooleanInput
                    type='toggle'
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'data.snapVertical' }}
                />
            </LabelGroup>
        </Panel>
    );
}
