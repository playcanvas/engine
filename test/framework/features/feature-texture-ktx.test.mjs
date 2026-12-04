import { describeTextureFormatFeature } from './texture-format-feature.mjs';
import { FEATURE_TEXTURE_KTX } from '../../../src/framework/features/constants.js';
import { featureTextureKtx } from '../../../src/framework/features/feature-texture-ktx.js';
import { KtxParser } from '../../../src/framework/parsers/texture/ktx.js';

describeTextureFormatFeature({
    format: 'KTX',
    ext: 'ktx',
    feature: featureTextureKtx,
    featureName: 'featureTextureKtx',
    name: FEATURE_TEXTURE_KTX,
    Parser: KtxParser
});
