import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { PanelCheckRow } from '@/components/ui/PanelCheckRow';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Radio } from '@/components/ui/Radio';
import { Text } from '@/components/ui/Text';
import { borderWidth, layout, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';
import { formatDuration } from '@/utils/time';

import type { MigrationState } from '../hooks/useSourceMigration';
import type { PreviewRow } from '../lib/preview';
import type { MusicItem } from '@/types';

interface ReviewProps {
    state: MigrationState;
    preview: NonNullable<MigrationState['preview']>;
}

function describe(song: MusicItem) {
    return [
        song.title,
        song.artist,
        song.album,
        song.duration > 0 ? formatDuration(song.duration) : undefined,
    ]
        .filter(value => typeof value === 'string' && value.trim())
        .join(' · ');
}

function SongMatch({
    row,
    state,
    conflict,
}: {
    row: PreviewRow;
    state: MigrationState;
    conflict: boolean;
}) {
    const [expanded, expand] = useState(false);
    const t = useT();
    const colors = useColors();
    const { original, status, selected, candidates } = row;
    const disabled = state.running || state.saving;
    const title = describe(original) || t('media.unknownTitle');
    const actionLabel = (action: string) =>
        t('sourceMigration.a11y.action', { action, song: title });
    const chooseLabel = expanded
        ? t('sourceMigration.collapse')
        : t('sourceMigration.choose');
    const problem = conflict || status === 'failed';
    const version = state.summary?.versions.get(original.id);
    const hint = version === 'original'
        ? t('sourceMigration.originalConflict')
        : version === 'target'
        ? t('sourceMigration.targetConflict')
        : conflict
        ? t('sourceMigration.duplicate')
        : status === 'failed'
        ? t('sourceMigration.failed')
        : status === 'pending'
        ? t('sourceMigration.pending')
        : candidates.length === 0
        ? t('sourceMigration.notFound')
        : t('sourceMigration.keep');
    return (
        <View style={[styles.song, { borderColor: colors.border }]}>
            <Text weight="medium" lineHeight="normal">
                {title}
            </Text>
            {selected && (
                <Text color="primary" lineHeight="normal">
                    {t('sourceMigration.selected', { song: describe(selected) })}
                </Text>
            )}
            {(!selected || problem) && (
                <Text color={problem ? 'danger' : 'textSecondary'} size="sm">
                    {hint}
                </Text>
            )}
            {!disabled && (
                <View style={styles.actions}>
                    {!!candidates.length && (
                        <Button
                            size="sm"
                            variant="soft"
                            accessibilityLabel={actionLabel(chooseLabel)}
                            onPress={() => expand(!expanded)}
                        >
                            {chooseLabel}
                        </Button>
                    )}
                    {selected && (
                        <Button
                            size="sm"
                            variant="ghost"
                            tone="neutral"
                            accessibilityLabel={actionLabel(t('sourceMigration.skip'))}
                            onPress={() => state.choose(original.id, null)}
                        >
                            {t('sourceMigration.skip')}
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        size="sm"
                        accessibilityLabel={actionLabel(t('common.retry'))}
                        onPress={() => state.retry(original.id)}
                    >
                        {t('common.retry')}
                    </Button>
                </View>
            )}
            {expanded && !disabled && (
                <View style={[styles.candidates, { backgroundColor: colors.surface }]}>
                    {candidates.map(song => {
                        const checked = selected?.id === song.id;
                        return (
                            <Pressable
                                key={song.id}
                                accessibilityRole="radio"
                                accessibilityLabel={t('sourceMigration.a11y.candidate', {
                                    original: title,
                                    song: describe(song),
                                })}
                                accessibilityState={{ checked }}
                                onPress={() => {
                                    state.choose(original.id, song);
                                    expand(false);
                                }}
                                style={styles.candidate}
                            >
                                <Radio selected={checked} />
                                <Text style={styles.fill} lineHeight="normal">
                                    {describe(song)}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>
            )}
        </View>
    );
}

function ReviewMatches({ state, preview }: ReviewProps) {
    const { rows, source, plugin } = preview;
    const { summary, running, saving } = state;
    const [reviewOnly, setReviewOnly] = useState(false);
    const t = useT();
    const colors = useColors();
    const progress = rows.filter(row => row.status !== 'pending').length;
    const progressText = t('sourceMigration.progress', {
        done: progress,
        total: rows.length,
    });
    const conflict = (row: PreviewRow) =>
        !!row.selected && !!summary?.conflicts.has(row.selected.id);
    const review = rows.filter(row => !row.selected || conflict(row));
    const canRetry = rows.some(row => row.status !== 'ready');
    const count = summary?.replacements.size ?? 0;
    return (
        <>
            <FlatList
                style={styles.fill}
                contentContainerStyle={styles.list}
                data={reviewOnly ? review : rows}
                keyExtractor={row => row.original.id}
                ListHeaderComponent={
                    <View style={styles.header}>
                        <Text weight="bold" size="lg">
                            {source} → {plugin.platform}
                        </Text>
                        <Text color="textSecondary" lineHeight="normal">
                            {t('sourceMigration.reviewHint')}
                        </Text>
                        <PanelCheckRow
                            checked={reviewOnly}
                            label={t('sourceMigration.reviewOnly', {
                                count: review.length,
                            })}
                            onPress={() => setReviewOnly(!reviewOnly)}
                        />
                        {canRetry && !running && (
                            <Button
                                variant="outline"
                                disabled={saving}
                                onPress={() => state.retry()}
                            >
                                {t('sourceMigration.resume')}
                            </Button>
                        )}
                    </View>
                }
                renderItem={({ item }) => (
                    <SongMatch row={item} state={state} conflict={conflict(item)} />
                )}
            />
            <View style={[styles.footer, { borderColor: colors.border }]}>
                {running ? (
                    <>
                        <ProgressBar value={progress / rows.length} accessibilityLabel={progressText} />
                        <View style={styles.bar}>
                            <Text style={styles.fill}>{progressText}</Text>
                            <Button variant="outline" onPress={state.stop}>
                                {t('sourceMigration.stop')}
                            </Button>
                        </View>
                    </>
                ) : (
                    <View style={styles.bar}>
                        <Text
                            style={styles.fill}
                            color={summary?.conflicts.size ? 'danger' : 'text'}
                        >
                            {summary?.conflicts.size
                                ? t('sourceMigration.resolve')
                                : t('sourceMigration.count', { count })}
                        </Text>
                        <Button
                            disabled={count === 0 || !!summary?.conflicts.size}
                            loading={saving}
                            onPress={state.apply}
                        >
                            {t('sourceMigration.apply')}
                        </Button>
                    </View>
                )}
            </View>
        </>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    list: { paddingHorizontal: layout.screenGutter },
    header: { paddingVertical: space.lg, gap: space.sm },
    song: {
        paddingVertical: space.md,
        borderTopWidth: borderWidth.hairline,
        gap: space.sm,
    },
    actions: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
    candidates: { borderRadius: radius.md, padding: space.sm },
    candidate: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: layout.hitTarget,
        gap: space.sm,
        paddingVertical: space.sm,
    },
    footer: {
        paddingHorizontal: layout.screenGutter,
        paddingVertical: space.md,
        borderTopWidth: borderWidth.hairline,
        gap: space.sm,
    },
    bar: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});

export { ReviewMatches };
