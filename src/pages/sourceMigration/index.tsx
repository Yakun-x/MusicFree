import { useRoute, type RouteProp } from '@react-navigation/native';
import { StyleSheet } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { ContentColumn } from '@/components/layout/ContentColumn';
import { PaperPane } from '@/components/layout/PaperPane';
import { Screen } from '@/components/layout/Screen';
import { useBackAction } from '@/hooks/useBackAction';
import { useT } from '@/i18n';

import { ReviewMatches } from './components/ReviewMatches';
import { SelectSources } from './components/SelectSources';
import { useSourceMigration } from './hooks/useSourceMigration';

type SourceMigrationParams = { id: string };

function SourceMigrationScreen() {
    const route = useRoute<
        RouteProp<{ SourceMigration: SourceMigrationParams }, 'SourceMigration'>
    >();
    const t = useT();
    const back = useBackAction();
    // 页面持有工作进度，旋转或折叠导致 PaperPane 子树重挂时不重复搜索。
    const state = useSourceMigration(route.params.id);
    return (
        <Screen edges={['bottom']}>
            <AppBar
                contentWidth="list"
                title={t('sourceMigration.title')}
                leading={{ ...back, disabled: state.saving }}
                actions={
                    state.preview
                        ? [
                              {
                                  label: t('common.reset'),
                                  onPress: state.reset,
                                  disabled: state.saving,
                              },
                          ]
                        : undefined
                }
            />
            <PaperPane width="list">
                <ContentColumn kind="list" style={styles.fill}>
                    {state.preview ? (
                        <ReviewMatches state={state} preview={state.preview} />
                    ) : (
                        <SelectSources state={state} />
                    )}
                </ContentColumn>
            </PaperPane>
        </Screen>
    );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

export default SourceMigrationScreen;
export type { SourceMigrationParams };
