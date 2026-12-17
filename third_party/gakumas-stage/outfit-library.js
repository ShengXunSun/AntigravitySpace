// Exported costumes (outfit-manifest.json, written by scripts/write-player-outfits.py)
// merged into the resource library. Each costume becomes its own pack
// `outfits/<key>` (R2: outfits/<key>/<key>.glb and Texture2D/...), a costume
// variant `<key>` on its idol in library.json terms, verified manifest assets,
// and a GLB-hash secondary-motion profile row. A Beat `costume="hski-cstm-0002"`
// and the Live cast panel then load it like Solo1 or Agitato.
// Shared by the browser (asset-runtime.js) and the local mirror (local-library.mjs).

export const OUTFIT_KEY_PATTERN = /^[a-z0-9]{4}-[a-z0-9]{4}-\d{4}$/;

export const OUTFIT_GROUPS = Object.freeze([
    ['casl', '私服'], ['schl', '制服'], ['trng', '训练服'], ['cstm', '演出服'], ['', '其他'],
]);

export function outfitGroup(key) {
    const kind = String(key || '').split('-')[1] || '';
    return OUTFIT_GROUPS.find(([id]) => id === kind)?.[0] ?? '';
}

export function mergeOutfitManifest(config, manifest, outfits) {
    if (!config || !manifest || !Array.isArray(outfits?.outfits) || !outfits.outfits.length) return { config, manifest };
    const prefix = String(outfits.r2Prefix || 'outfits').replace(/^\/+|\/+$/g, '');
    const localBase = String(config.localBase || 'library/file').replace(/\/+$/, '');
    const packs = { ...config.packs };
    const assets = { ...manifest.assets };
    const statusPacks = { ...manifest.status?.packs };
    const profiles = [...(manifest.profiles || [])];
    const profileHashes = new Set(profiles.filter(row => row.matchGlbHash).map(row => String(row.glbSha256 || '').toLowerCase()));
    const idols = (config.idols || []).map(idol => ({ ...idol, costumes: { ...idol.costumes } }));
    const idolById = new Map(idols.map(idol => [idol.id, idol]));
    const addAsset = (key, size, hash, type, delivery) => {
        assets[key] ||= { size, hash, type, local: `${localBase}/${key}`, ...(delivery ? { delivery } : {}) };
    };
    for (const outfit of outfits.outfits) {
        const key = String(outfit?.key || '');
        const idol = idolById.get(outfit?.idol);
        if (!idol || !OUTFIT_KEY_PATTERN.test(key) || !key.startsWith(`${idol.id}-`) || idol.costumes[key]) continue;
        const pack = `${prefix}/${key}`;
        const model = `${key}.glb`;
        const [glbSize, glbHash] = outfit.glb || [];
        const [profilePath, profileSize, profileHash, profileId] = outfit.profile || [];
        if (!glbHash || !profilePath) continue;
        const delivery = outfit.delivery || '';
        addAsset(`${pack}/${model}`, glbSize, glbHash, 'model/gltf-binary', delivery);
        const textures = (outfit.tex || []).map(([file, size, hash]) => {
            addAsset(`${pack}/Texture2D/${file}`, size, hash, 'image/png', delivery);
            return `Texture2D/${file}`;
        });
        addAsset(profilePath, profileSize, profileHash, 'application/json', delivery);
        if (!profileHashes.has(glbHash.toLowerCase())) {
            profiles.push({ modelKey: key, idolId: idol.id, profileId, profile: profilePath, matchGlbHash: true, glbSha256: glbHash });
            profileHashes.add(glbHash.toLowerCase());
        }
        packs[pack] ||= { r2Prefix: pack };
        statusPacks[pack] = { available: true, files: [model, ...textures] };
        idol.costumes[key] = {
            outfit: key.slice(idol.id.length + 1).toUpperCase(),
            name: outfit.name || key,
            pack,
            model,
            textureDir: 'Texture2D',
            secondaryMotionProfile: key,
            exported: true,
        };
    }
    return {
        config: { ...config, packs, idols },
        manifest: { ...manifest, assets, profiles, status: { ...manifest.status, packs: statusPacks } },
    };
}

/** An idol's exported costumes as [{ key, name, group }], in manifest order. */
export function exportedOutfits(idol) {
    return Object.entries(idol?.costumes || {})
        .filter(([key, variant]) => variant?.exported && OUTFIT_KEY_PATTERN.test(key))
        .map(([key, variant]) => ({ key, name: variant.name || key, group: outfitGroup(key) }));
}
