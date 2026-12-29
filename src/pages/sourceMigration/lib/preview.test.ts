import { LOCAL_MEDIA_PLATFORM } from '@/utils/media';

import { groupBySource, pending, searchSong, summarize } from './preview';

import type { LocalPlaylistDetail } from '@/core/playlist';
import type { Plugin } from '@/core/plugin';
import type { MusicItem } from '@/types';

jest.mock('@/infra/timer', () => ({
    withTimeout: (task: Promise<unknown>) => task,
}));

function song(id: string, platform = 'removed'): MusicItem {
    return {
        id, platform, title: 'The song', album: 'Record', artist: 'A',
        duration: 222, artwork: '',
    };
}
const one = song('1');
const two = song('2');
const replacement = song('7', 'new');
const lists = [
    { musicList: [one, two, song('f', LOCAL_MEDIA_PLATFORM)] },
    { musicList: [one, replacement] },
] as unknown as LocalPlaylistDetail[];

test('从歌单提取已卸载来源，跨歌单去重并排除本地文件', () => {
    const sources = groupBySource(lists);
    expect([...sources.keys()]).toEqual(['removed', 'new']);
    expect([...sources.get('removed')!.values()]).toEqual([one, two]);
});

test('只向目标插件搜索元数据，重试可缩短关键词，异常保留原曲', async () => {
    const search = jest.fn().mockResolvedValue({ data: [replacement] });
    const plugin = { platform: 'new', methods: { search } } as unknown as Plugin;
    const row = await searchSong(plugin, pending(one));
    expect(search).toHaveBeenCalledWith('The song A', 1, 'music');
    expect(row.selected).toBe(replacement);
    search.mockRejectedValueOnce(new Error('offline'));
    const failed = await searchSong(plugin, row);
    expect(search).toHaveBeenLastCalledWith('The song', 1, 'music');
    expect(failed.status).toBe('failed');
    expect(failed.selected).toBeNull();
});

test('预览统计按歌单算合并数，多个不同原曲指向同一条时标冲突', () => {
    const first = { ...pending(one), selected: replacement };
    const second = { ...pending(two), selected: replacement };
    const result = summarize([first, pending(two)], lists, 'removed');
    expect(result.changed).toBe(2);
    expect(result.merged).toBe(1);
    expect(result.replacements.size).toBe(1);
    expect(summarize([first, second], lists, 'removed').conflicts).toEqual(
        new Set(['7']),
    );
});

test('同源同号跨歌单版本不一时提示冲突，跳过后仍能迁移其余歌曲', () => {
    const mixed = [
        { musicList: [{ ...one, album: '' }, two] },
        { musicList: [one] },
        { musicList: [{ ...one, album: 'Live' }] },
    ] as unknown as LocalPlaylistDetail[];
    const first = { ...pending(one), selected: replacement };
    const second = { ...pending(two), selected: song('8', 'new') };
    const result = summarize([first, second], mixed, 'removed');
    expect(result.versions).toEqual(new Map([['1', 'original']]));
    expect(result.conflicts).toEqual(new Set(['7']));
    const skipped = summarize([pending(one), second], mixed, 'removed');
    expect(skipped.conflicts.size).toBe(0);
    expect(skipped.changed).toBe(1);
});

test('目标同号不同版本拒绝合并，改选其他目标后允许提交', () => {
    const mixed = [
        { musicList: [one, { ...replacement, duration: 225 }] },
    ] as unknown as LocalPlaylistDetail[];
    const first = { ...pending(one), selected: replacement };
    const result = summarize([first], mixed, 'removed');
    expect(result.versions).toEqual(new Map([['1', 'target']]));
    expect(result.conflicts).toEqual(new Set(['7']));
    const another = { ...first, selected: song('8', 'new') };
    const changed = summarize([another], mixed, 'removed');
    expect(changed.conflicts.size).toBe(0);
    expect(changed.merged).toBe(0);
});
