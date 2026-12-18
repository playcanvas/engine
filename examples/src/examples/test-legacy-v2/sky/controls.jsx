import { BindingTwoWay, LabelGroup, SelectInput } from '@playcanvas/pcui/react';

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
            <LabelGroup text='API'>
                <SelectInput
                    type='string'
                    binding={new BindingTwoWay()}
                    link={{ observer, path: 'api' }}
                    value={observer.get('api') ?? 'legacy'}
                    options={[
                        { v: 'legacy', t: 'Legacy (engine V2)' },
                        { v: 'current', t: 'Current' }
                    ]}
                />
            </LabelGroup>
        </>
    );
}
