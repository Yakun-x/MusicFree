import { getOrCreateMMKV } from '@/infra/storage';
import { coerceMusicItem, isLocalPlatform, mediaKey } from '@/utils/media';
import { findVersionConflicts } from '@/utils/sourceMigrationConflicts';

import { MusicCollection } from './musicCollection';
import {
    PLAYLIST_DATA_KEY,
    playlistStoreId,
    restoreRawValue,
    writeMusic,
} from './storage';
import { PlaylistErrorCode } from './types';

import type { PlaylistMusicEntry } from './storage';
import type { SourceMigration } from './types';

function fail(code = PlaylistErrorCode.InvalidInput): never {
    throw Object.assign(new Error(code), { code });
}

/** 串行写队列内重新验证预览所用的不可变快照，完整规划后才写盘。 */
function migrateSources(
    request: SourceMigration,
    read: (id: string) => MusicCollection,
    publish: (id: string, next: MusicCollection) => void,
    degrade: () => void,
): void {
    const { lists, source, target, replacements } = request;
    if (
        !source ||
        !target ||
        source === target ||
        isLocalPlatform(source) ||
        isLocalPlatform(target) ||
        !replacements.size
    ) {
        fail();
    }
    const targets = new Set<string>();
    for (const item of replacements.values()) {
        if (
            !coerceMusicItem(item) ||
            typeof item.id !== 'string' ||
            !item.id.trim() ||
            typeof item.title !== 'string' ||
            !item.title.trim() ||
            item.platform !== target ||
            targets.has(item.id)
        ) {
            fail();
        }
        targets.add(item.id);
    }
    const seen = new Set<string>();
    const plans = new Map<string, MusicCollection>();
    const matched = new Set<string>();
    let merged = 0;
    for (const list of lists) {
        const current = read(list.id);
        if (seen.has(list.id) || current.musicList !== list.musicList) {
            fail();
        }
        seen.add(list.id);
        const entries: PlaylistMusicEntry[] = [];
        let changed = false;
        for (const entry of current.entries) {
            const original = entry.item;
            const next =
                original.platform === source
                    ? replacements.get(original.id)
                    : undefined;
            if (!next) {
                entries.push(entry);
                continue;
            }
            matched.add(original.id);
            changed = true;
            // 目标已在此歌单时保留它原来的位置、版本信息和加入时间。
            if (current.keys.has(mediaKey(next))) {
                merged += 1;
            } else {
                entries.push({ ...entry, item: next });
            }
        }
        if (changed) {
            plans.set(list.id, MusicCollection.from(entries, current.sortMode));
        }
    }
    if (
        matched.size !== replacements.size ||
        merged !== request.merged ||
        findVersionConflicts(lists, source, replacements).size
    ) {
        fail();
    }

    // 每张歌单只有一个权威 data 键，不改排序偏好。所有写入读回一致后再发布。
    const undo: (() => boolean)[] = [];
    try {
        for (const [id, next] of plans) {
            const store = getOrCreateMMKV(playlistStoreId(id));
            const before = store.getString(PLAYLIST_DATA_KEY);
            undo.push(() => {
                restoreRawValue(store, PLAYLIST_DATA_KEY, before);
                return store.getString(PLAYLIST_DATA_KEY) === before;
            });
            writeMusic(store, next.entries);
            if (store.getString(PLAYLIST_DATA_KEY) !== JSON.stringify(next.entries)) {
                fail(PlaylistErrorCode.PersistenceFailed);
            }
        }
    } catch {
        let restored = true;
        for (const rollback of undo.reverse()) {
            try {
                if (!rollback()) {
                    restored = false;
                }
            } catch {
                restored = false;
            }
        }
        if (!restored) {
            degrade();
            fail(PlaylistErrorCode.StorageDegraded);
        }
        fail(PlaylistErrorCode.PersistenceFailed);
    }
    plans.forEach((collection, id) => publish(id, collection));
}

export { migrateSources };
