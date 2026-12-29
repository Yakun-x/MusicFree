/** 原页面、真实 Jotai 主题和多语言文案。桩只隔离设备、导航和迁移任务。 */
import { StyleSheet, Text, View, type TextStyle } from 'react-native';
import {
    act,
    create,
    type ReactTestInstance,
    type ReactTestRenderer,
} from 'react-test-renderer';

import {
    colorsAtom,
    darkColors,
    layout,
    lightColors,
    setThemePreview,
    type ColorScheme,
    type ThemePackRuntime,
} from '@/design';
import { setLocale, SUPPORTED_LOCALES, t } from '@/i18n';
import { atomStore } from '@/utils/atomStore';

import { groupBySource, pending, summarize } from './lib/preview';

import SourceMigrationScreen from '.';

import type { MigrationState } from './hooks/useSourceMigration';
import type { PreviewRow } from './lib/preview';
import type { LocalPlaylistDetail } from '@/core/playlist';
import type { MusicItem } from '@/types';

jest.mock('@react-navigation/native', () => ({
    useRoute: () => ({ params: { id: 'list' } }),
}));
jest.mock('@/hooks/useBackAction', () => ({
    useBackAction: () => ({ icon: 'arrow-left', label: 'back', onPress: jest.fn() }),
}));
jest.mock('./hooks/useSourceMigration', () => ({
    useSourceMigration: () => mockState,
}));
jest.mock('@/infra/timer', () => ({ withTimeout: jest.fn() }));
jest.mock('@/components/ui/Icon', () => ({ Icon: () => null }));
jest.mock('@/components/ui/Image', () => ({ Image: () => null }));
jest.mock('react-native-safe-area-context', () => ({
    SafeAreaView: jest.requireActual('react-native').View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-reanimated', () => {
    const { View: NativeView, Easing } = jest.requireActual('react-native');
    const { useRef } = jest.requireActual('react');
    const identity = (value: unknown) => value;
    return {
        __esModule: true,
        default: { View: NativeView, createAnimatedComponent: identity },
        Easing,
        useSharedValue: (value: number) => useRef({ value }).current,
        useAnimatedStyle: (read: () => unknown) => read(),
        withTiming: identity,
        withRepeat: identity,
        cancelAnimation: jest.fn(),
    };
});

const original: MusicItem = {
    id: 'a',
    title: '云上',
    artist: '甲',
    album: '旅途',
    duration: 120,
    artwork: '',
    platform: '旧插件',
};
const other = { ...original, id: 'b', title: '云下' };
const plugin = {
    hash: 'target',
    platform: '新插件',
} as NonNullable<MigrationState['target']>;
const selected = { ...original, id: 'c', platform: plugin.platform };
const alternate = { ...selected, id: 'd', album: '现场' };
const ready: PreviewRow = {
    original,
    status: 'ready',
    candidates: [selected, alternate],
    selected,
};
const list = {
    platform: '本地',
    kind: 'user',
    id: 'list',
    title: '假日歌单',
    hasCustomArtwork: false,
    createdAt: 1,
    sortMode: 'manual',
    musicCount: 2,
    musicList: [original, other],
} as LocalPlaylistDetail;

let mockState: MigrationState;
let renderer: ReactTestRenderer;

function theme(scheme: ColorScheme, overrides?: Partial<ThemePackRuntime>) {
    act(() => {
        setThemePreview({
            id: scheme,
            scheme,
            colors: {},
            background: null,
            autoContrast: true,
            ...overrides,
        });
    });
}

beforeEach(() => {
    theme('light');
    mockState = {
        playlists: [list],
        ids: [list.id],
        lists: [list],
        readFailed: false,
        sources: groupBySource([list]),
        source: original.platform,
        targets: [plugin],
        target: undefined,
        preview: null,
        summary: null,
        running: false,
        saving: false,
        selectLists: jest.fn(),
        setSource: jest.fn(),
        setDestination: jest.fn(),
        start: jest.fn(),
        stop: jest.fn(),
        reset: jest.fn(),
        retry: jest.fn(),
        choose: jest.fn(),
        apply: jest.fn(),
    };
    act(() => {
        renderer = create(<SourceMigrationScreen />);
    });
});

afterEach(() => {
    act(() => renderer?.unmount());
    setThemePreview(undefined);
    setLocale('zh-CN');
});

function update(patch: Partial<MigrationState>) {
    mockState = { ...mockState, ...patch };
    act(() => renderer.update(<SourceMigrationScreen />));
}

function review(rows: PreviewRow[], running = false) {
    const source = original.platform;
    update({
        running,
        target: plugin,
        preview: { rows, plugin, source, lists: [list] },
        summary: running ? null : summarize(rows, [list], source),
    });
}

/** Pressable 及其宿主会有重复的无障碍属性，取外层收到的原始状态和回调。 */
function control(role: string, label: string) {
    const [item] = renderer.root.findAll(
        node =>
            node.props.accessibilityRole === role &&
            node.props.accessibilityLabel === label,
    );
    if (!item) {
        throw new Error('未找到读屏控件 ' + label);
    }
    return item;
}

function style(node: ReactTestInstance): TextStyle {
    return StyleSheet.flatten(node.props.style) as TextStyle;
}

function textStyle(value: string) {
    const node = renderer.root
        .findAllByType(Text)
        .find(item => item.props.children === value);
    if (!node) {
        throw new Error('未找到文字 ' + value);
    }
    return style(node);
}

function press(node: ReactTestInstance) {
    act(() => {
        node.props.onPress();
    });
}

it('原地切换浅色、深色和自定义壁纸，背景、按钮、正文及阅读阴影随之更新', () => {
    const search = t('sourceMigration.search');
    for (const scheme of ['light', 'dark'] as const) {
        theme(scheme);
        const colors = scheme === 'dark' ? darkColors : lightColors;
        const [screen] = renderer.root.findAllByType(View);
        expect(style(screen!).backgroundColor).toBe(colors.background);
        expect(textStyle(list.title).color).toBe(colors.text);
        expect(textStyle(t('sourceMigration.privacy')).color).toBe(
            colors.textSecondary,
        );
        expect(style(control('button', search)).backgroundColor).toBe(
            colors.primary,
        );
        expect(textStyle(search).color).toBe(colors.onPrimary);
    }

    theme('dark', {
        colors: { primary: darkColors.success },
        background: {
            uri: 'file:///theme-test.jpg',
            visibility: 1,
            surfaceOpacity: 0.8,
            averageColor: darkColors.text,
        },
    });
    expect(style(control('button', search)).backgroundColor).toBe(
        darkColors.success,
    );
    expect(textStyle(list.title).textShadowRadius).toBeGreaterThan(0);
    theme('light');
    expect(textStyle(list.title).textShadowRadius).toBeUndefined();
});

it('歌单和来源播报勾选状态，先选目标才能开始，读取失败提供可重试入口', () => {
    const source = control('radio', original.platform);
    expect(control('checkbox', list.title).props.accessibilityState.checked).toBe(true);
    expect(source.props.accessibilityState.checked).toBe(true);
    expect(source.props.accessibilityValue.text).toBe(t('media.songCount', { count: 2 }));
    const start = () => control('button', t('sourceMigration.search'));
    expect(start().props.accessibilityState.disabled).toBe(true);
    const destination = control('radio', plugin.platform);
    expect(destination.props.accessibilityState.checked).toBe(false);
    press(destination);
    expect(mockState.setDestination).toHaveBeenCalledWith(plugin.platform);
    update({ target: plugin });
    expect(control('radio', plugin.platform).props.accessibilityState.checked).toBe(true);
    expect(start().props.accessibilityState.disabled).toBe(false);
    update({ lists: null, target: undefined });
    expect(control('progressbar', t('common.loading')).props.accessible).toBe(true);
    update({ readFailed: true });
    expect(textStyle(t('sourceMigration.readFailed')).color).toBe(lightColors.danger);
    press(control('button', t('common.retry')));
    expect(mockState.reset).toHaveBeenCalledTimes(1);
});

it('搜索时播报实际进度，暂停后可继续，保存时不可重复提交、返回或重置', () => {
    theme('dark');
    review([ready, pending(other)], true);
    const progress = control(
        'progressbar',
        t('sourceMigration.progress', { done: 1, total: 2 }),
    );
    expect(progress.props.accessible).toBe(true);
    expect(progress.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 50 });
    expect(style(progress).backgroundColor).toBe(darkColors.surfaceVariant);
    press(control('button', t('sourceMigration.stop')));
    expect(mockState.stop).toHaveBeenCalledTimes(1);
    review([ready, pending(other)]);
    press(control('button', t('sourceMigration.resume')));
    expect(mockState.retry).toHaveBeenCalledWith();
    update({ saving: true });
    const save = control('button', t('sourceMigration.apply'));
    expect(save.props.accessibilityState.busy).toBe(true);
    expect(save.props.onPress).toBeUndefined();
    for (const label of ['back', t('common.reset')]) {
        expect(control('button', label).props.accessibilityState.disabled).toBe(true);
    }
});

it('重复匹配在两种主题下都有文字警告且不能保存，解除冲突后恢复', () => {
    review([ready, { ...ready, original: other }]);
    const save = () => control('button', t('sourceMigration.apply'));
    for (const scheme of ['light', 'dark'] as const) {
        theme(scheme);
        const colors = atomStore.get(colorsAtom);
        expect(textStyle(t('sourceMigration.resolve')).color).toBe(colors.danger);
        expect(textStyle(t('sourceMigration.duplicate')).color).toBe(colors.danger);
        expect(save().props.accessibilityState.disabled).toBe(true);
        expect(save().props.onPress).toBeUndefined();
    }
    review([ready, { ...ready, original: other, selected: null }]);
    expect(save().props.accessibilityState.disabled).toBe(false);
    const filter = t('sourceMigration.reviewOnly', { count: 1 });
    press(control('checkbox', filter));
    expect(control('checkbox', filter).props.accessibilityState.checked).toBe(true);
    expect(textStyle(t('sourceMigration.keep')).color).toBe(darkColors.textSecondary);
    expect(mockState.apply).not.toHaveBeenCalled();
});

it.each(SUPPORTED_LOCALES)('%s 在读屏操作中区分原曲和候选版本', locale => {
    act(() => setLocale(locale));
    review([ready, { ...pending(other), status: 'failed' }]);
    const song = '云上 · 甲 · 旅途 · 02:00';
    const otherSong = '云下 · 甲 · 旅途 · 02:00';
    const live = '云上 · 甲 · 现场 · 02:00';
    const action = (label: string, name: string) =>
        control('button', t('sourceMigration.a11y.action', { action: label, song: name }));
    const candidate = (name: string) =>
        control('radio', t('sourceMigration.a11y.candidate', { original: song, song: name }));
    press(action(t('common.retry'), otherSong));
    expect(mockState.retry).toHaveBeenCalledWith(other.id);
    press(action(t('sourceMigration.choose'), song));
    expect(candidate(song).props.accessibilityState.checked).toBe(true);
    const next = candidate(live);
    expect(next.props.accessibilityLabel).toContain(song);
    expect(next.props.accessibilityLabel).toContain(live);
    expect(next.props.accessibilityState.checked).toBe(false);
    expect(style(next).minHeight).toBeGreaterThanOrEqual(layout.hitTarget);
    theme('dark');
    expect(textStyle(live).color).toBe(darkColors.text);
    press(candidate(live));
    expect(mockState.choose).toHaveBeenCalledWith(original.id, alternate);
    press(action(t('sourceMigration.skip'), song));
    expect(mockState.choose).toHaveBeenLastCalledWith(original.id, null);
});
