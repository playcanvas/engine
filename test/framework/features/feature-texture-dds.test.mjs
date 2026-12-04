import { describeTextureFormatFeature } from './texture-format-feature.mjs';
import { FEATURE_TEXTURE_DDS } from '../../../src/framework/features/constants.js';
import { featureTextureDds } from '../../../src/framework/features/feature-texture-dds.js';
import { DdsParser } from '../../../src/framework/parsers/texture/dds.js';

describeTextureFormatFeature({
    format: 'DDS',
    ext: 'dds',
    feature: featureTextureDds,
    featureName: 'featureTextureDds',
    name: FEATURE_TEXTURE_DDS,
    Parser: DdsParser
});
