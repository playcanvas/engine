import { DebugHelper } from '../../core/debug.js';
import { Feature } from '../../scene/features/feature.js';
import { ButtonComponentSystem } from '../components/button/system.js';
import { ElementComponentSystem } from '../components/element/system.js';
import { LayoutChildComponentSystem } from '../components/layout-child/system.js';
import { LayoutGroupComponentSystem } from '../components/layout-group/system.js';
import { ScreenComponentSystem } from '../components/screen/system.js';
import { ScrollViewComponentSystem } from '../components/scroll-view/system.js';
import { ScrollbarComponentSystem } from '../components/scrollbar/system.js';
import { FEATURE_UI } from './constants.js';

/**
 * User interfaces: the {@link ElementComponent}, {@link ScreenComponent},
 * {@link ButtonComponent}, {@link LayoutGroupComponent}, {@link LayoutChildComponent},
 * {@link ScrollViewComponent} and {@link ScrollbarComponent}, with their component systems. Add
 * it to {@link AppOptions#features} to use these components. Text elements need
 * {@link featureFontAssets} too, and localized text {@link featureI18n}. Input to elements needs
 * {@link AppOptions#elementInput}.
 *
 * @type {Feature}
 * @category User Interface
 * @example
 * const options = new AppOptions();
 * options.elementInput = new ElementInput(canvas);
 * options.features = [featureUi, featureFontAssets];
 */
export const featureUi = /* #__PURE__ */ new Feature({
    componentSystems: [
        ElementComponentSystem,
        ScreenComponentSystem,
        ButtonComponentSystem,
        LayoutGroupComponentSystem,
        LayoutChildComponentSystem,
        ScrollViewComponentSystem,
        ScrollbarComponentSystem
    ]
});
DebugHelper.setName(featureUi, FEATURE_UI);
