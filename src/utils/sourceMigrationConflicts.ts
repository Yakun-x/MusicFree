import { mediaKey } from './media';
import { sourceConflict } from './sourceMigration';

import type { MusicItem } from '@/types';

/**
 * 只比较同一平台、同一 ID 的记录。手动改选不同版本仍然允许，但不能把歌单中
 * 信息互相矛盾的原曲一起替换，也不能将目标合并到另一首歌上。
 */
function findVersionConflicts(
    lists: readonly { readonly musicList: readonly MusicItem[] }[],
    source: string,
    replacements: ReadonlyMap<string, MusicItem>,
) {
    const groups = new Map<string, MusicItem[]>();
    for (const [id, target] of replacements) {
        groups.set(mediaKey({ platform: source, id }), []);
        groups.set(mediaKey(target), [target]);
    }
    const mismatches = new Set<string>();
    for (const list of lists) {
        for (const song of list.musicList) {
            const key = mediaKey(song);
            const versions = groups.get(key);
            if (!versions || mismatches.has(key)) {
                continue;
            }
            // 首条可能缺少专辑或时长。后续记录仍须彼此核对。
            if (versions.some(item => sourceConflict(item, song))) {
                mismatches.add(key);
            } else {
                versions.push(song);
            }
        }
    }
    const conflicts = new Map<string, 'original' | 'target'>();
    for (const [id, target] of replacements) {
        if (mismatches.has(mediaKey({ platform: source, id }))) {
            conflicts.set(id, 'original');
        } else if (mismatches.has(mediaKey(target))) {
            conflicts.set(id, 'target');
        }
    }
    return conflicts;
}

export { findVersionConflicts };
