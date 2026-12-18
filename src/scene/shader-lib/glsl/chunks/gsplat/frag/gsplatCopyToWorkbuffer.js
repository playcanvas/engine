// fragment shader to copy splats in any supported format to MRT work-buffer
export default /* glsl */`

#define GSPLAT_CENTER_NOPROJ

// pre-computed model matrix decomposition (declared before includes, used by
// gsplatWorkBufferGeometryPS)
uniform vec3 model_scale;
uniform vec4 model_rotation;  // (x,y,z,w) format

#include "gsplatHelpersVS"
#include "gsplatFormatVS"
#include "gsplatStructsVS"
#include "gsplatDeclarationsVS"
#include "gsplatCenterVS"
#include "gsplatEvalSHVS"
#include "gsplatQuatToMat3VS"
#include "gsplatReadVS"
#include "gsplatWorkBufferGeometryPS"
#include "gsplatWorkBufferOutputVS"
#include "gsplatWriteVS"
#include "gsplatModifyVS"

// Packed sub-draw params: (sourceBase, colStart, rowWidth, rowStart)
flat varying ivec4 vSubDraw;

uniform vec3 uColorMultiply;

#if SH_BANDS > 0 || defined(SB_LOBES)
    // 1 for an orthographic camera, whose view rays are all parallel to the camera forward
    uniform uint uCameraOrtho;
#endif

#ifdef GSPLAT_ID
    uniform uint uId;
#endif

void main(void) {
    // Compute source index from packed sub-draw varying: (sourceBase, colStart, rowWidth, rowStart)
    int localRow = int(gl_FragCoord.y) - vSubDraw.w;
    int localCol = int(gl_FragCoord.x) - vSubDraw.y;
    uint originalIndex = uint(vSubDraw.x + localRow * vSubDraw.z + localCol);

    // Initialize global splat for format read functions
    setSplat(originalIndex);

    #ifdef GSPLAT_WORKBUFFER_GEOMETRY
        // Color-only update: the geometry getters read previously written work buffer data at this
        // destination pixel, so load it before keepSplat() can call them.
        initWorkBufferGeometry(ivec2(gl_FragCoord.xy));
    #endif

    // A modifier that defines GSPLAT_KEEP_SPLAT_TEST provides bool keepSplat(), tested before any
    // source data is read. A splat it rejects is written fully transparent, so it is culled, and
    // none of its data is read or evaluated. Its result may only change when the splats are fully
    // copied (for example when its inputs are set with setParameter): color-only updates of the
    // compact format can't change opacity, so a splat rejected only there would stay opaque.
    #ifdef GSPLAT_KEEP_SPLAT_TEST
        if (!keepSplat()) {
            writeSplat(vec3(0.0), vec4(0.0, 0.0, 0.0, 1.0), vec3(0.0), vec4(0.0));
            #ifdef GSPLAT_ID
                writePcId(uvec4(uId, 0u, 0u, 0u));
            #endif
            return;
        }
    #endif

    // World-space geometry to store. Rotation/scale default to identity and are only computed on
    // the full-render path; under GSPLAT_COLOR_ONLY they are ignored by writeSplat (DCE'd).
    vec3 worldCenter;
    vec4 worldRotation = vec4(0.0, 0.0, 0.0, 1.0);
    vec3 worldScale = vec3(1.0);
    #if SH_BANDS > 0 || defined(SB_LOBES)
        vec3 dir;   // model-space view direction
    #endif

    #ifdef GSPLAT_WORKBUFFER_GEOMETRY

        // Color-only update sourcing geometry from previously written work buffer data at this
        // destination pixel (loaded above). The stored center already includes the model transform
        // and modifySplatCenter / modifySplatRotationScale, so neither is re-applied here.
        worldCenter = workBufferWorldCenter();

        #if SH_BANDS > 0 || defined(SB_LOBES)
            // model-space view direction (matches the source path up to non-uniform model scale).
            // Orthographic uses the world-space camera forward, (0, 0, -1) taken out of view space.
            vec3 viewDir = uCameraOrtho != 0u ? vec3(0.0, 0.0, -1.0) * mat3(matrix_view) : worldCenter - uCameraPosition;
            dir = normalize(quatRotateInv(model_rotation, viewDir));
        #endif

    #else

        // read center in local space
        vec3 modelCenter = getCenter();

        // compute world-space center for storage
        worldCenter = (matrix_model * vec4(modelCenter, 1.0)).xyz;
        SplatCenter center;
        initCenter(modelCenter, center);

        // Get source rotation and scale
        // getRotation() returns (w,x,y,z) format, convert to (x,y,z,w) for quatMul
        vec4 srcRotation = getRotation().yzwx;
        vec3 srcScale = getScale();

        // Combine: world = model * source (both in x,y,z,w format)
        worldRotation = quatMul(model_rotation, srcRotation);
        // Hand modifySplatRotationScale a rotation with w >= 0 (q and -q are the same rotation).
        // writeSplat re-establishes w >= 0 after any modification, as the formats drop its sign.
        if (worldRotation.w < 0.0) {
            worldRotation = -worldRotation;
        }
        worldScale = model_scale * srcScale;

        // Apply custom center modification
        vec3 originalCenter = worldCenter;
        modifySplatCenter(worldCenter);

        // Apply custom rotation/scale modification
        modifySplatRotationScale(originalCenter, worldCenter, worldRotation, worldScale);

        #if SH_BANDS > 0 || defined(SB_LOBES)
            // calculate the model-space view direction. Orthographic view rays are all parallel to
            // the camera forward, rather than running from the camera position to the splat.
            vec3 viewDir = uCameraOrtho != 0u ? vec3(0.0, 0.0, -1.0) : center.view;
            dir = normalize(viewDir * mat3(center.modelView));
        #endif

    #endif

    // read color
    vec4 color = getColor();

    // evaluate spherical harmonics
    #if SH_BANDS > 0
        // read sh coefficients
        vec3 sh[SH_COEFFS];
        float scale;
        readSHData(sh, scale);

        // evaluate
        color.xyz += evalSH(sh, dir) * scale;
    #endif

    // add the spherical beta lobes. Matching the trainers, the color they are added to is clamped
    // first, as a negative base would otherwise absorb part of the highlight.
    #ifdef SB_LOBES
        color.xyz = max(color.xyz, 0.0) + evalSB(dir);
    #endif

    // Apply custom color modification
    modifySplatColor(worldCenter, color);

    color.xyz *= uColorMultiply;

    // write color + transform using format-specific encoding (rotation/scale ignored under
    // GSPLAT_COLOR_ONLY)
    writeSplat(worldCenter, worldRotation, worldScale, color);

    #ifdef GSPLAT_ID
        writePcId(uvec4(uId, 0u, 0u, 0u));
    #endif
}
`;
