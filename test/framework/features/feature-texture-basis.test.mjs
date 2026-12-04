import { describeTextureFormatFeature } from './texture-format-feature.mjs';
import { FEATURE_TEXTURE_BASIS } from '../../../src/framework/features/constants.js';
import { featureTextureBasis } from '../../../src/framework/features/feature-texture-basis.js';
import { BasisParser } from '../../../src/framework/parsers/texture/basis.js';
import { Ktx2Parser } from '../../../src/framework/parsers/texture/ktx2.js';

// the Basis texture feature loads both containers of Basis Universal textures
describeTextureFormatFeature({
    format: 'Basis',
    ext: 'basis',
    feature: featureTextureBasis,
    featureName: 'featureTextureBasis',
    name: FEATURE_TEXTURE_BASIS,
    Parser: BasisParser
});

describeTextureFormatFeature({
    format: 'KTX2',
    ext: 'ktx2',
    feature: featureTextureBasis,
    featureName: 'featureTextureBasis',
    name: FEATURE_TEXTURE_BASIS,
    Parser: Ktx2Parser
});
