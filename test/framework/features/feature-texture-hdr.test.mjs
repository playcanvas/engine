import { describeTextureFormatFeature } from './texture-format-feature.mjs';
import { FEATURE_TEXTURE_HDR } from '../../../src/framework/features/constants.js';
import { featureTextureHdr } from '../../../src/framework/features/feature-texture-hdr.js';
import { HdrParser } from '../../../src/framework/parsers/texture/hdr.js';

describeTextureFormatFeature({
    format: 'HDR',
    ext: 'hdr',
    feature: featureTextureHdr,
    featureName: 'featureTextureHdr',
    name: FEATURE_TEXTURE_HDR,
    Parser: HdrParser
});
