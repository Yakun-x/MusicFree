import { ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Loading } from '@/components/ui/Loading';
import { PanelCheckRow } from '@/components/ui/PanelCheckRow';
import { PanelRadioRow } from '@/components/ui/PanelRadioRow';
import { Text } from '@/components/ui/Text';
import { layout, space } from '@/design';
import { useT } from '@/i18n';

import type { MigrationState } from '../hooks/useSourceMigration';

function SelectSources({ state }: { state: MigrationState }) {
    const t = useT();
    const { ids, playlists, sources, targets, source, target, selectLists } = state;
    const all = playlists.every(p => ids.includes(p.id));
    return (
        <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.section}>
                <View style={styles.heading}>
                    <Text weight="bold" size="lg">
                        {t('sourceMigration.playlists')}
                    </Text>
                    <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => selectLists(all ? [] : playlists.map(p => p.id))}
                    >
                        {all ? t('common.unselectAll') : t('common.selectAll')}
                    </Button>
                </View>
                {playlists.map(list => {
                    const active = ids.includes(list.id);
                    return (
                        <PanelCheckRow
                            key={list.id}
                            label={
                                list.kind === 'favorite'
                                    ? t('media.favoritePlaylist')
                                    : list.title
                            }
                            description={t('media.songCount', { count: list.musicCount })}
                            checked={active}
                            onPress={() =>
                                selectLists(
                                    active
                                        ? ids.filter(id => id !== list.id)
                                        : [...ids, list.id],
                                )
                            }
                        />
                    );
                })}
            </View>
            {state.readFailed ? (
                <View style={styles.section}>
                    <Text color="danger">{t('sourceMigration.readFailed')}</Text>
                    <Button variant="outline" onPress={state.reset}>
                        {t('common.retry')}
                    </Button>
                </View>
            ) : !state.lists ? (
                <Loading />
            ) : sources.size === 0 ? (
                <Text color="textSecondary" style={styles.section}>
                    {ids.length === 0
                        ? t('sourceMigration.selectLists')
                        : t('sourceMigration.noSongs')}
                </Text>
            ) : (
                <>
                    <Text size="lg" weight="bold" style={styles.section}>
                        {t('sourceMigration.from')}
                    </Text>
                    {Array.from(sources, ([name, songs]) => (
                        <PanelRadioRow
                            key={name}
                            label={name}
                            value={t('media.songCount', { count: songs.size })}
                            selected={source === name}
                            onPress={() => state.setSource(name)}
                        />
                    ))}
                    <Text size="lg" weight="bold" style={styles.section}>
                        {t('sourceMigration.to')}
                    </Text>
                    {targets.map(plugin => (
                        <PanelRadioRow
                            key={plugin.hash}
                            label={plugin.platform}
                            selected={target === plugin}
                            onPress={() => state.setDestination(plugin.platform)}
                        />
                    ))}
                    <View style={styles.section}>
                        <Text color="textSecondary" lineHeight="normal">
                            {targets.length === 0
                                ? t('sourceMigration.noPlugins')
                                : t('sourceMigration.privacy')}
                        </Text>
                        {target && (
                            <Text weight="medium">
                                {source} → {target.platform}
                            </Text>
                        )}
                        <Button
                            icon="search"
                            disabled={!target}
                            onPress={state.start}
                        >
                            {t('sourceMigration.search')}
                        </Button>
                    </View>
                </>
            )}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    content: { paddingBottom: space.xl },
    section: {
        paddingHorizontal: layout.screenGutter,
        marginTop: space.lg,
        gap: space.md,
    },
    heading: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
});

export { SelectSources };
