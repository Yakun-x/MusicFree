import { withTimeout } from '@/infra/timer';
import { isLocalPlatform, mediaKey } from '@/utils/media';
import { matchSources } from '@/utils/sourceMigration';
import { findVersionConflicts } from '@/utils/sourceMigrationConflicts';

import type { LocalPlaylistDetail } from '@/core/playlist';
import type { Plugin } from '@/core/plugin';
import type { MusicItem } from '@/types';

interface PreviewRow {
    original: MusicItem;
    status: 'pending' | 'ready' | 'failed';
    candidates: readonly MusicItem[];
    selected: MusicItem | null;
}

/** 从歌单本身提取来源，已卸载的插件仍然能被选中。 */
function groupBySource(lists: readonly LocalPlaylistDetail[]) {
    const sources = new Map<string, Map<string, MusicItem>>();
    for (const list of lists) {
        for (const song of list.musicList) {
            if (isLocalPlatform(song.platform)) {
                continue;
            }
            let tracks = sources.get(song.platform);
            if (!tracks) {
                tracks = new Map();
                sources.set(song.platform, tracks);
            }
            tracks.set(song.id, song);
        }
    }
    return sources;
}

function pending(original: MusicItem): PreviewRow {
    return { original, candidates: [], selected: null, status: 'pending' };
}

async function searchSong(
    plugin: Plugin,
    row: PreviewRow,
): Promise<PreviewRow> {
    const { original } = row;
    const title = typeof original.title === 'string' ? original.title.trim() : '';
    const artist = typeof original.artist === 'string' ? original.artist.trim() : '';
    if (!title) {
        return { ...pending(original), status: 'failed' };
    }
    // 首次带歌手减少同名干扰。没有合适结果时，重试只搜歌名。
    const query = row.status === 'ready' ? title : [title, artist].join(' ').trim();
    try {
        const result = await withTimeout(
            plugin.methods.search(query, 1, 'music'),
            12000,
        );
        const hits = result.data.filter(
            song =>
                song &&
                typeof song.id === 'string' &&
                typeof song.title === 'string' &&
                song.title.trim(),
        );
        const match = matchSources(original, hits, plugin.platform);
        return { original, ...match, status: 'ready' };
    } catch {
        return { ...pending(original), status: 'failed' };
    }
}

/** 多对一不自动合并；同一个歌单里已有目标时，确认前单列合并数量。 */
function summarize(
    rows: readonly PreviewRow[],
    lists: readonly LocalPlaylistDetail[],
    source: string,
) {
    const replacements = new Map<string, MusicItem>();
    const taken = new Set<string>();
    const conflicts = new Set<string>();
    for (const { original, selected } of rows) {
        if (selected) {
            if (taken.has(selected.id)) {
                conflicts.add(selected.id);
            }
            taken.add(selected.id);
            replacements.set(original.id, selected);
        }
    }
    let merged = 0;
    let changed = 0;
    for (const list of lists) {
        const keys = new Set(list.musicList.map(mediaKey));
        for (const song of list.musicList) {
            if (song.platform !== source) {
                continue;
            }
            const next = replacements.get(song.id);
            if (next) {
                changed++;
                if (keys.has(mediaKey(next))) {
                    merged++;
                }
            }
        }
    }
    const versions = findVersionConflicts(lists, source, replacements);
    for (const [id, target] of replacements) {
        if (versions.has(id)) {
            conflicts.add(target.id);
        }
    }
    return { replacements, changed, merged, conflicts, versions };
}

export { groupBySource, pending, searchSong, summarize };
export type { PreviewRow };
