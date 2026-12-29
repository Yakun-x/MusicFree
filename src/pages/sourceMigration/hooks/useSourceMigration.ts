import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { useEffect, useMemo, useRef, useState } from 'react';

import { showToast } from '@/components/overlay';
import {
    playlist,
    PlaylistErrorCode,
    useLocalPlaylists,
} from '@/core/playlist';
import { pluginManager, useSearchablePlugins } from '@/core/plugin';
import { useLeaveSelfWhen } from '@/hooks/useLeaveSelfWhen';
import { t } from '@/i18n';
import { delay } from '@/infra/timer';
import { showConfirmDialog } from '@/widgets/overlays/ConfirmDialog';

import {
    groupBySource,
    pending,
    searchSong,
    summarize,
} from '../lib/preview';

import type { PreviewRow } from '../lib/preview';
import type { LocalPlaylistDetail } from '@/core/playlist';
import type { Plugin } from '@/core/plugin';
import type { MusicItem } from '@/types';

interface Preview {
    lists: LocalPlaylistDetail[];
    source: string;
    plugin: Plugin;
    rows: PreviewRow[];
}

function stillAvailable(plugin: Plugin) {
    return (
        pluginManager.getByPlatform(plugin.platform) === plugin &&
        pluginManager.isEnabled(plugin.platform) &&
        plugin.state !== 'error'
    );
}

function useSourceMigration(id: string) {
    const navigation = useNavigation();
    const playlists = useLocalPlaylists();
    const [ids, setIds] = useState([id]);
    const [lists, setLists] = useState<LocalPlaylistDetail[] | null>(null);
    const [readFailed, setReadFailed] = useState(false);
    const [origin, setOrigin] = useState('');
    const [destination, setDestination] = useState('');
    const [preview, setPreview] = useState<Preview | null>(null);
    const [running, setRunning] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const confirming = useRef(false);
    const epoch = useRef(0);
    const sources = useMemo(() => groupBySource(lists ?? []), [lists]);
    const source = sources.has(origin) ? origin : sources.keys().next().value;
    const targets = useSearchablePlugins('music').filter(
        plugin =>
            plugin.platform !== source &&
            plugin.state !== 'error' &&
            plugin.supportedMethods.has('getMediaSource'),
    );
    const target = targets.find(p => p.platform === destination);
    const summary = useMemo(
        () =>
            preview && !running
                ? summarize(preview.rows, preview.lists, preview.source)
                : null,
        [preview, running],
    );

    useLeaveSelfWhen(saved);
    usePreventRemove(saving && !saved, () => {});
    useEffect(() => {
        const generation = epoch;
        return () => {
            generation.current++;
        };
    }, []);

    useEffect(() => {
        let stale = false;
        Promise.all(ids.map(key => playlist.loadLocalPlaylist(key)))
            .then(items => {
                if (stale) {
                    return;
                }
                if (items.some(item => !item)) {
                    setReadFailed(true);
                    return;
                }
                setLists(items.filter((item): item is LocalPlaylistDetail => !!item));
            })
            .catch(() => {
                if (!stale) {
                    setReadFailed(true);
                }
            });
        return () => {
            stale = true;
        };
    }, [ids]);

    function selectLists(next: string[]) {
        setLists(null);
        setReadFailed(false);
        setIds(next);
        setDestination('');
    }

    function stop() {
        epoch.current++;
        setRunning(false);
    }

    function reset() {
        stop();
        setPreview(null);
        selectLists([...ids]);
    }

    // 插件没有取消单次 search 的接口，暂停、重试或离页后丢弃迟到结果，不再发下一次请求。
    async function search(batch: Preview, retryId?: string) {
        const run = ++epoch.current;
        const rows = batch.rows.slice();
        setRunning(true);
        setPreview(batch);
        for (const [index, row] of rows.entries()) {
            if (
                retryId !== undefined
                    ? row.original.id !== retryId
                    : row.status === 'ready'
            ) {
                continue;
            }
            if (run !== epoch.current) {
                return;
            }
            if (!navigation.isFocused()) {
                break;
            }
            if (!stillAvailable(batch.plugin)) {
                showToast(t('sourceMigration.unavailable'), { type: 'error' });
                break;
            }
            const next = await searchSong(batch.plugin, row);
            if (run !== epoch.current) {
                return;
            }
            rows[index] = next;
            setPreview({ ...batch, rows: rows.slice() });
            if (retryId === undefined) {
                await delay(180);
            }
        }
        if (run === epoch.current) {
            setRunning(false);
        }
    }

    function start() {
        const songs = source ? sources.get(source) : undefined;
        if (running || !target || !source || !lists || !songs?.size) {
            return;
        }
        search({
            lists,
            source,
            plugin: target,
            rows: Array.from(songs.values(), pending),
        });
    }

    function choose(idToChange: string, selected: MusicItem | null) {
        if (!preview || running || confirming.current) {
            return;
        }
        const rows = preview.rows.map(row =>
            row.original.id === idToChange ? { ...row, selected } : row,
        );
        setPreview({ ...preview, rows });
    }

    async function apply() {
        if (
            !preview ||
            !summary ||
            !summary.changed ||
            summary.conflicts.size ||
            confirming.current
        ) {
            return;
        }
        confirming.current = true;
        try {
            const ok = await showConfirmDialog({
                title: t('sourceMigration.confirm', {
                    target: preview.plugin.platform,
                }),
                message: t('sourceMigration.consequences', {
                    total: summary.changed,
                    merged: summary.merged,
                    skipped: preview.rows.length - summary.replacements.size,
                }),
                confirmText: t('sourceMigration.apply'),
                danger: true,
            });
            if (!ok || !navigation.isFocused()) {
                return;
            }
            if (!stillAvailable(preview.plugin)) {
                showToast(t('sourceMigration.unavailable'), { type: 'error' });
                return;
            }
            setSaving(true);
            await playlist.migratePlaylistSources({
                lists: preview.lists,
                source: preview.source,
                target: preview.plugin.platform,
                replacements: summary.replacements,
                merged: summary.merged,
            });
            setSaved(true);
            showToast(t('sourceMigration.success', { count: summary.changed }));
        } catch (error) {
            setSaving(false);
            const code = (error as { code?: unknown })?.code;
            const msg =
                code === PlaylistErrorCode.StorageDegraded
                    ? t('sourceMigration.degraded')
                    : code === PlaylistErrorCode.PersistenceFailed
                    ? t('sourceMigration.writeFailed')
                    : t('sourceMigration.stale');
            showToast(msg, { type: 'error' });
        } finally {
            confirming.current = false;
        }
    }

    return {
        playlists, ids, lists, readFailed, sources, source, targets, target,
        preview, summary, running, saving, choose, apply, stop, start, reset,
        selectLists, setDestination,
        setSource: (value: string) => {
            setOrigin(value);
            setDestination('');
        },
        retry: (songId?: string) => {
            if (preview && !running && !confirming.current) {
                search(preview, songId);
            }
        },
    };
}

type MigrationState = ReturnType<typeof useSourceMigration>;

export { useSourceMigration };
export type { MigrationState };
