import { useState } from 'react';
import { ArrowsRotateRight, CircleCheckFill, HeartCrack, HeartFill } from '@gravity-ui/icons';
import * as Core from '@/core';
import type { User } from '@/core';
import { hideClubHint, sync } from '@/lib/actions';
import { t, when } from '@/lib/i18n';
import { allItems, db, followersKnown, onCovers, setView, ui } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ClubLink } from './ClubLink';
import { Empty, TopicDigests } from './Digests';
import { Avatar, TopicPicker, useProgressive } from './ItemParts';
import { SavedGrid } from './SavedGrid';
import { TopicCovers } from './TopicCovers';

const inView = <T extends Core.Item>(items: T[]) => {
  const { cat, q } = ui.view;
  return items.filter(x => (!cat || x.cat === cat) && (!q || Core.matches(x, q)));
};
const topicChoices = () => [...new Set([...Core.groupCounts(allItems()).map(([c]) => c), ...Object.keys(db.defs)])];

export function ListView({ tab }: { tab: 'following' | 'saved' }) {
  if (!db[tab].length) return (
    <Empty text={t('empty')}>
      <Button onClick={sync} aria-disabled={ui.busy}><ArrowsRotateRight />{t('sync')}</Button>
    </Empty>
  );
  return tab === 'saved' ? <SavedList /> : <FollowingList />;
}

const NoMatch = () => (
  <Empty text={t('noMatch', ui.view.q)}>
    <Button variant="outline" onClick={() => setView({ q: '' })}>{t('clearSearch')}</Button>
  </Empty>
);

const ClubHint = () => db.clubHint && !db.tourDue && <ClubLink className="tile mx-8 mt-2 rounded-xl px-4 py-3 max-md:mx-4" onClose={hideClubHint} />;

function SavedList() {
  const { cat, q } = ui.view;
  const posts = inView(db.saved);
  if (!posts.length && q) return <NoMatch />;
  return (
    <>
      <ClubHint />
      {cat && <div data-tour="digest" className="mx-8 mt-2 mb-3 max-md:mx-4"><TopicDigests cat={cat} /></div>}
      {onCovers() ? <TopicCovers /> : <SavedGrid posts={posts} cats={topicChoices()} />}
    </>
  );
}

function FollowingList() {
  const { cat, q } = ui.view;
  const [onlyNoBack, setOnlyNoBack] = useState(false);
  const users = inView(db.following);
  if (!users.length && q) return <NoMatch />;
  const friendsLabel = Core.friendsLabel(db.settings.lang);
  const noBack = Core.noBackFriends(users, db.settings.lang);
  const open = Core.uncheckedFriends(users, db.settings.lang).length;
  return (
    <>
      <ClubHint />
      {followersKnown() && cat === friendsLabel && (
        <div className="mx-8 mt-2 flex flex-wrap items-center gap-3 text-sm text-text-secondary max-md:mx-4">
          <span className="min-w-0 flex-1">{t('friendsNoBack', users.length, noBack.length, when(db.lastSync.following))}{open > 0 && ` ${t('noBackOpen', open)}`}</span>
          {noBack.length > 0 && (
            <button type="button" aria-pressed={onlyNoBack} onClick={() => setOnlyNoBack(!onlyNoBack)}
              className={cn('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[calc(var(--radius)-2px)] border ps-3 pe-3.5 text-sm font-medium transition-[background-color,color,scale] duration-[120ms] ease-[var(--ease-ui)] active:scale-[.98]',
                onlyNoBack
                  ? 'border-transparent bg-[var(--tone-caution-text)] text-card'
                  : 'border-[color-mix(in_oklab,var(--tone-caution)_45%,transparent)] bg-[color-mix(in_oklab,var(--tone-caution)_14%,var(--card))] text-[var(--tone-caution-text)] hover:bg-[color-mix(in_oklab,var(--tone-caution)_24%,var(--card))]')}>
              {onlyNoBack ? <HeartFill className="size-4" aria-hidden /> : <HeartCrack className="size-4" aria-hidden />}{onlyNoBack ? t('showAllFriends') : t('onlyNoBack', noBack.length)}
            </button>
          )}
        </div>
      )}
      <UserGrid users={onlyNoBack ? noBack : users} cats={topicChoices()} compact={db.settings.followView === 'compact'} friendsLabel={friendsLabel} />
    </>
  );
}

function UserGrid({ users, cats, compact, friendsLabel }: { users: User[]; cats: string[]; compact: boolean; friendsLabel: string }) {
  const { n, sentinel } = useProgressive(users.length, compact ? 120 : 60);
  return (
    <div className={cn('px-8 pt-2 pb-6 max-md:px-4', !ui.view.q && 'animate-in duration-150 fade-in-0')}>
      <ul className={cn('grid', compact ? 'grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-3' : 'grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-4')}>
        {users.slice(0, n).map(u => (
          <li key={u.id} className={cn('group tile relative flex flex-col items-center text-center transition-[box-shadow,scale] duration-[120ms] ease-[var(--ease-ui)] hover:shadow-[var(--shadow-border-hover)] active:scale-[.98]',
            compact ? 'gap-0.5 rounded-lg px-2 pt-3 pb-2' : 'gap-1 rounded-xl px-4 pt-6 pb-3')}>
            <Avatar name={u.username} className={compact ? 'mb-1.5 size-11 text-base' : 'mb-3 size-16 text-xl'} />
            <span className={cn('flex w-full min-w-0 items-center justify-center gap-1 font-medium text-foreground', compact && 'text-xs')}>
              <span className="truncate">@{u.username}</span>
              {u.verified && <CircleCheckFill aria-label={t('verified')} className={cn('shrink-0 text-sky-600', compact ? 'size-3.5' : 'size-4')} />}
            </span>
            {!compact && <span className="w-full truncate text-xs text-muted-foreground">{u.name || ' '}</span>}
            {followersKnown() && u.cat === friendsLabel && !u.mutual && u.checked && <span className="rounded-[0.375rem] bg-row-hover px-2 text-[11px] leading-5 text-muted-foreground">{t('notFollowingBack')}</span>}
            <a href={`https://www.instagram.com/${u.username}/`} target="_blank" rel="noreferrer" aria-label={`@${u.username}`} title={u.name ? `@${u.username} · ${u.name}` : `@${u.username}`}
              className={cn('absolute inset-0 z-10', compact ? 'rounded-lg' : 'rounded-xl')} />
            <div data-tour="picker" className={cn('relative z-20 w-full', compact ? 'mt-1.5' : 'mt-3')}><TopicPicker x={u} cats={cats} className="mx-auto" /></div>
          </li>
        ))}
      </ul>
      {sentinel}
    </div>
  );
}
