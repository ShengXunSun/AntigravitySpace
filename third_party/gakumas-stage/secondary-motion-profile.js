export function secondaryMotionProfileForModel(profiles, profileKey, modelHash) {
    const hash = modelHash?.toLowerCase();
    return (hash && profiles?.find(row => row.matchGlbHash && row.glbSha256?.toLowerCase() === hash))
        || profiles?.find(row => !row.matchGlbHash && (row.modelKey === profileKey || row.aliases?.includes(profileKey)));
}

export function verifiedModelHash(resources, modelUrl) {
    const key = modelUrl && resources?.key(modelUrl);
    return key && resources.blobs.has(key) ? resources.manifest.assets[key].hash : '';
}

export async function hashModelBytes(bytes) {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function importedModelHash(file, profiles) {
    if (!file || typeof file.arrayBuffer !== 'function') return '';
    if (Array.isArray(profiles) && !profiles.some(row => row?.matchGlbHash && row?.glbSha256)) return '';
    return hashModelBytes(await file.arrayBuffer());
}

export async function readSecondaryMotionProfile(response, entry) {
    if (!response.ok) throw new Error(`二次运动配置读取失败（${response.status}）`);
    const profile = await response.json();
    if (entry?.matchGlbHash && profile.profileId !== entry.profileId) {
        throw new Error(`二次运动配置编号不匹配：${entry.profileId}`);
    }
    return profile;
}
