import { getOrCreateMMKV } from '@/infra/storage';
import { LOCAL_MEDIA_PLATFORM } from '@/utils/media';

import { MusicCollection } from './musicCollection';
import { migrateSources } from './sourceMigration';
import { playlistStoreId } from './storage';
import { PlaylistErrorCode, PlaylistMusicSortMode } from './types';

import type { LocalPlaylistDetail, SourceMigration } from './types';
import type { MusicItem } from '@/types';

jest.mock('@/infra/storage', () => ({ getOrCreateMMKV: jest.fn() }));

function music(id: string, platform = 'old'): MusicItem {
    return {
        platform,
        id,
        title: '歌名',
        artist: '歌手',
        album: '专辑',
        duration: 173,
        artwork: '',
    };
}

const match = { ...music('99', 'new'), providerKey: { code: 'original' } };

function setup() {
    const source = new Map<string, MusicCollection>();
    const contents = new Map<string, string>();
    const publish = jest.fn();
    const degrade = jest.fn();
    const fail = new Set<string>();
    const silent = new Set<string>();
    const store = (name: string) => ({
        getString: () => contents.get(name),
        set: (_: string, value: string) => {
            if (fail.has(name)) {
                throw new Error('write failed');
            }
            if (!silent.has(name)) {
                contents.set(name, value);
            }
        },
    });
    jest.mocked(getOrCreateMMKV).mockImplementation(
        id => store(id) as unknown as ReturnType<typeof getOrCreateMMKV>,
    );
    function add(id: string, songs: MusicItem[]): LocalPlaylistDetail {
        const collection = MusicCollection.from(
            songs.map((item, i) => ({ item, addedAt: 300 - i, batchRank: i })),
            PlaylistMusicSortMode.AddedAt,
        );
        source.set(id, collection);
        contents.set(playlistStoreId(id), JSON.stringify(collection.entries));
        return {
            id,
            kind: 'user',
            platform: LOCAL_MEDIA_PLATFORM,
            title: id,
            hasCustomArtwork: false,
            musicCount: songs.length,
            createdAt: 123,
            musicList: collection.musicList,
            sortMode: collection.sortMode,
        };
    }
    const favorite = add('favorite', [music('1'), music('2')]);
    const other = add('other', [music('1'), music('3'), music('99', 'new')]);
    const run = (changes: Partial<SourceMigration> = {}) =>
        migrateSources(
            {
                source: 'old',
                target: 'new',
                lists: [favorite, other],
                replacements: new Map([['1', match]]),
                merged: 1,
                ...changes,
            },
            id => source.get(id)!,
            publish,
            degrade,
        );
    return { run, add, source, contents, publish, degrade, fail, silent };
}

test('保留逐项加入时间与排序偏好，目标已存在时保留原位置和信息', () => {
    const { run, contents, publish } = setup();
    run();
    expect(JSON.parse(contents.get(playlistStoreId('favorite'))!)).toEqual([
        { item: match, addedAt: 300, batchRank: 0 },
        { item: music('2'), addedAt: 299, batchRank: 1 },
    ]);
    expect(JSON.parse(contents.get(playlistStoreId('other'))!)).toEqual([
        { item: music('3'), addedAt: 299, batchRank: 1 },
        { item: music('99', 'new'), addedAt: 298, batchRank: 2 },
    ]);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenCalledWith(
        'favorite',
        expect.objectContaining({ sortMode: PlaylistMusicSortMode.AddedAt }),
    );
});

test('预览之后有改动，即使只改另一张歌单也不覆盖', () => {
    const { run, add, contents, publish } = setup();
    add('other', [music('4')]);
    const before = new Map(contents);
    expect(() => run()).toThrow(PlaylistErrorCode.InvalidInput);
    expect(contents).toEqual(before);
    expect(publish).not.toHaveBeenCalled();
});

test('写入前核对多张歌单的同源同号歌曲，版本不同则整批拒绝', () => {
    const { run, add, contents, publish } = setup();
    const lists = [
        add('a', [music('1'), music('2')]),
        add('b', [{ ...music('1'), title: '歌名（现场）' }]),
    ];
    const before = new Map(contents);
    expect(() => run({ lists, merged: 0 })).toThrow(PlaylistErrorCode.InvalidInput);
    expect(contents).toEqual(before);
    expect(publish).not.toHaveBeenCalled();
    run({ lists, merged: 0, replacements: new Map([['2', match]]) });
    expect(publish).toHaveBeenCalledTimes(1);
    expect(contents.get(playlistStoreId('b'))).toBe(before.get(playlistStoreId('b')));
});

test('即使请求已确认合并数量，也不能合并到同号的其他歌曲', () => {
    const { run, add, contents, publish } = setup();
    const lists = [
        add('a', [music('1')]),
        add('b', [music('1'), { ...match, artist: '另一位歌手' }]),
    ];
    const before = new Map(contents);
    expect(() => run({ lists, merged: 1 })).toThrow(PlaylistErrorCode.InvalidInput);
    expect(contents).toEqual(before);
    expect(publish).not.toHaveBeenCalled();
});

test('拒绝多对一、未确认的合并、跨平台和未出现在选中范围的原曲', () => {
    const { run, contents, publish } = setup();
    const before = new Map(contents);
    expect(() => run({ merged: 0 })).toThrow(PlaylistErrorCode.InvalidInput);
    for (const replacements of [
        new Map([['1', match], ['2', match]]),
        new Map([['1', music('9', LOCAL_MEDIA_PLATFORM)]]),
        new Map([['1', music('9', 'other')]]),
        new Map([['missing', match]]),
    ]) {
        expect(() => run({ replacements })).toThrow(
            PlaylistErrorCode.InvalidInput,
        );
    }
    expect(contents).toEqual(before);
    expect(publish).not.toHaveBeenCalled();
});

test.each(['throw', 'silent'])('第二张歌单写入失败时还原原始字节 (%s)', kind => {
    const { run, fail, silent, contents, publish, degrade } = setup();
    const before = new Map(contents);
    (kind === 'throw' ? fail : silent).add(playlistStoreId('other'));
    expect(() => run()).toThrow(PlaylistErrorCode.PersistenceFailed);
    expect(contents).toEqual(before);
    expect(publish).not.toHaveBeenCalled();
    expect(degrade).not.toHaveBeenCalled();
});
