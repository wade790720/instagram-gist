import * as Core from '@/core';
import type { Digest, Item, Lang, Post, User } from '@/core';
import { toast } from 'sonner';
import { record } from './error-log';
import { checkCancel, gemini, Notice, pause } from './gemini';
import { t, when } from './i18n';
import { dropReadings, followsMe, fromIg } from './ig';
import { clearThumbs, imageJobs, moveAvatars, pool } from './thumbs';
import { allItems, askConfirm, askText, db, DB_KEYS, DEFAULTS, emit, progress, save, status, ui, uiLang, type DB, type Settings } from './store';

const DAY = 864e5;
const HOUR = 36e5;
const FOLLOWS_PER_CALL = 400;
const POSTS_PER_CALL = 150;
const FRIEND_CHECKS_PER_CALL = 40;
const POSTS_PER_EXTRACT = 60;
const SAVED_PAGES = 50;
const RECENT_PAGES = 5;
const CHECK_ALL_COOLDOWN = 10 * 60_000;
const ASK_ABOVE_REMOVED = 20;

// Stops an action to tell the user something that is not a failure, so it is shown without the error prefix.

export async function run(fn: () => Promise<void>) {
  if (ui.busy) return;
  Object.assign(ui, { busy: true, progress: 'busy', status: '', cancel: new AbortController() });
  emit();
  // Memory Saver must not discard this tab while it works in the background.
  const me = await chrome.tabs?.getCurrent().catch(() => undefined);
  if (me) void chrome.tabs.update(me.id!, { autoDiscardable: false }).catch(() => {});
  // 狀態列只顯示進度；結果用 toast 回報，結束後狀態列回到上次同步時間
  try {
    await fn();
    if (ui.status) toast(ui.status);
  } catch (e) {
    if (e instanceof Notice) { if (e.alert) toast.error(e.message, { duration: 10000 }); else toast(e.message); return; }
    toast.error(t('error', (e as Error).message), { duration: 10000 });
    void record(e, 'action').catch(() => {});
  }
  finally {
    if (me) void chrome.tabs.update(me.id!, { autoDiscardable: true }).catch(() => {});
    Object.assign(ui, { busy: false, progress: null, status: idleStatus(), err: false, cancel: null });
    emit();
  }
}

/** Asks the running action to stop at its next safe point (between IG pages, AI batches or image downloads). */
export function cancelRun() {
  if (!ui.cancel || ui.cancel.signal.aborted) return;
  ui.cancel.abort();
  status(t('cancelling'));
}

// Follow lists report IG's own count, so the bar can show a real percentage.
const listProgress = (key: string) => (n: number, total: number | undefined, capShare: number, resumed: boolean) => {
  const p = total ? Math.min(Math.max(n / total, capShare), 1) : 'busy';
  progress(p, t(key, n, total ?? '…'));
  if (resumed && typeof p === 'number') ui.phaseFrom = p;
};

async function downloadImages() {
  const jobs = await imageJobs();
  await pool(jobs, job => job(), 'syncingImages');
  if (jobs.length) { ui.thumbsVersion++; emit(); }
  checkCancel();
}

const FOLLOW_PAGES = 700; // IG allows 7,500 follows and sends at least 12 a page
const FOLLOWER_PAGES = 40;
const EXTRA_FOLLOWER_PAGES = 40; // read without counting: about 2 more minutes, and the answer is exact every day

async function syncFollows() {
  progress('busy', t('syncingFollowing', 0, '…'));
  const following = await fromIg('following', Core.slimUser, [], FOLLOW_PAGES, listProgress('syncingFollowing'));
  const n = following.items.length;
  // Under half the stored list usually means IG cut paging short, not a mass unfollow.
  // Refuse it once; the same short count on the next Sync is accepted as real.
  if (!following.cut && n < db.following.length / 2 && db.shortFollowing !== n) {
    db.shortFollowing = n;
    await save();
    await dropReadings('following');
    throw new Notice(t('followingShrank', n, db.following.length));
  }
  // IG says there are more accounts than it sent: add these, and drop nobody.
  const merged = () => (following.cut ? Core.mergeById : Core.keepCats)(following.items, db.following);
  // Followers come first: the new list has no mutual flags until they are read, so a failed read must leave db alone.
  // About 1000 followers are read. Past that, checkFollowBacks() asks about each friend, unless the rest of the list is shorter.
  progress('busy', t('syncingFollowers', 0, '…'));
  const readFollowers = (maxPages: number) =>
    fromIg('followers', (u: Parameters<typeof Core.idOf>[0] & { username: string }) => ({ id: Core.idOf(u), username: u.username }), [], maxPages, listProgress('syncingFollowers'));
  let followers: Awaited<ReturnType<typeof readFollowers>>;
  try {
    followers = await readFollowers(FOLLOWER_PAGES);
    if (followers.cut && followers.total) {
      const pages = Math.ceil((followers.total / followers.items.length) * followers.pages);
      const questions = Core.maybeFriends(merged(), new Set(followers.items.map(u => u.id))).length;
      if (pages - followers.pages <= Math.max(questions, EXTRA_FOLLOWER_PAGES)) followers = await readFollowers(pages + 10);
    }
  } catch (e) {
    // Nothing stored yet, so there are no flags to protect: show the accounts now. The next sync only needs the followers.
    if (!db.following.length) { db.following = merged(); await save(); }
    throw e;
  }
  delete db.shortFollowing;
  const fresh = merged();
  const gap = followers.total === undefined ? Infinity : followers.total - followers.items.length;
  const coverage = followers.cut ? 'part' : gap <= Math.max(5, followers.items.length / 100) ? 'all' : 'most';
  Core.markFriends(fresh, new Set(followers.items.map(u => u.id)), db.settings.lang, coverage, Date.now());
  db.following = fresh;
  Object.assign(db.lastSync, { following: Date.now(), follower: followers.items.at(-1) }); // the last one: if IG ignored the search text, it would send the first ones
  await save();
  await dropReadings('following', 'followers');
  if (following.cut) toast(t('followingPartial', n, following.total ?? '?'), { duration: 10000 });
}

/** For accounts with too many followers to read: asks Instagram about friends one by one. */
async function checkFollowBacks() {
  const { uid, follower, asked = 0 } = db.lastSync;
  if (!uid || !follower || Date.now() - asked < HOUR) return;
  const todo = Core.friendsToCheck(db.following, db.settings.lang, Date.now());
  if (!todo.length) return;
  db.lastSync.asked = Date.now();
  const byId = new Map(todo.map(u => [u.id, u]));
  let n = 0;
  progress(0, t('checkingBack', 0, todo.length));
  try {
    const ok = await followsMe(todo, follower, async (id, yes, answeredFor) => {
      if (answeredFor !== uid) throw new Notice(t('otherAccount'), true);
      const u = byId.get(id)!;
      const news = !yes && (u.mutual || !u.checked);
      Object.assign(u, { mutual: yes, checked: Date.now() });
      if (!u.private) Core.labelFriends([u], db.settings.lang); // a public account that stopped following back is no friend
      if (news && u.cat === Core.friendsLabel(db.settings.lang)) delete db.lastSync.noBackShown;
      progress(++n / todo.length, t('checkingBack', n, todo.length));
      if (n % 10 === 0) await save();
    });
    if (!ok) void record(new Error('follow-back check: the follower search gave no usable answer'), 'action').catch(() => {});
  } finally {
    await save();
  }
}

/** Milliseconds until all saved posts may be checked again; 0 when ready. Keeps repeated presses from getting the account rate-limited. */
export function checkAllWait() {
  const spent = Date.now() - (db.lastSync.savedAllTry ?? 0);
  return spent < 0 ? 0 : Math.max(CHECK_ALL_COOLDOWN - spent, 0); // spent < 0: the computer's clock was set back
}

/**
 * Reads the saved list again from the top, all of it or only the recent pages, and drops posts the user unsaved on IG.
 * A read that fails or is stopped throws, so it drops nothing. Returns how many posts were read, or 0 when older ones need no check.
 */
async function dropUnsaved(all: boolean) {
  progress('busy', all ? t('checkingSaved', 0, db.saved.length) : t('checkingRecent', 0));
  await pause(2000 + Math.random() * 3000); // same gap as between pages in fromIg
  const report = listProgress('checkingSaved');
  const { items: read, cut } = await fromIg('saved', Core.slimPost, [], all ? SAVED_PAGES : RECENT_PAGES, (n, _, capShare, resumed) => {
    if (!all) return progress(capShare, t('checkingRecent', n));
    db.lastSync.savedAllTry = Date.now();
    report(n, db.saved.length, capShare, resumed);
  }).finally(async () => {
    await save(); // a failed or stopped read must still start the cooldown
    await dropReadings('saved'); // never continued: a list pieced together from two days could make a kept post look unsaved
  });
  const complete = !cut;
  checkCancel();
  if (all || complete) db.lastSync.savedAll = Date.now();
  let gone = Core.unsavedPosts(read, db.saved, complete);
  // Many at once can also mean IG cut the list short or another account is logged in, so the user decides.
  // With another dialog open there is no way to ask: keep them, and a later check asks.
  if (gone.length > ASK_ABOVE_REMOVED || gone.length > db.saved.length / 2) {
    const yes = !ui.ask && await askConfirm({ title: t('unsavedTitle', gone.length), msg: t('unsavedConfirm', gone.length, db.saved.length), ok: t('unsavedOk'), danger: true });
    if (!yes) gone = [];
  }
  const ids = new Set(gone.map(p => p.id));
  db.saved = Core.mergeById(read, db.saved.filter(p => !ids.has(p.id)));
  for (const id of ids) ui.picked?.delete(id);
  if (ids.size && ui.view.cat && !allItems().some(x => x.cat === ui.view.cat)) ui.view.cat = '';
  await save();
  emit();
  if (ids.size) toast(t('unsavedRemoved', ids.size));
  return all || complete ? 0 : read.length;
}

export const sync = () => syncSaved(false);

const followsUnsorted = () => !db.following.some(u => u.cat && u.cat !== Core.friendsLabel(db.settings.lang));

/** A sync that checks every saved post for un-saves, not only the recent ones. */
export async function checkAll() {
  if (checkAllWait()) return void toast(t('checkAllWait', Math.ceil(checkAllWait() / 60_000)));
  await syncSaved(true);
}

async function syncSaved(all: boolean) {
  if (ui.busy) return;
  let recentOnly = 0;
  await run(async () => { await syncSteps(all, n => { recentOnly = n; }); });
  if (!recentOnly) return;
  const wait = Math.ceil(checkAllWait() / 60_000);
  toast(t('checkedRecent', recentOnly), {
    duration: 10000,
    ...(wait ? { description: t('checkAllWait', wait) } : { action: { label: t('checkAllShort'), onClick: () => void checkAll() } }),
  });
}

async function syncSteps(all: boolean, onRecentOnly: (n: number) => void) {
  // ponytail: 50 pages (~1000 posts) is as far as any sync reads, so older posts are never
  // reached. Store next_max_id to resume if needed.
  progress('busy', t('syncingSaved', 0));
  const first = !db.lastSync.saved;
  const empty = !db.saved.length;
  const saved = await fromIg('saved', Core.slimPost, first ? [] : db.saved.map(x => x.id), SAVED_PAGES,
    n => progress('busy', t('syncingSaved', n)));
  db.saved = Core.mergeById(saved.items, db.saved);
  Object.assign(db.lastSync, { saved: Date.now(), uid: saved.uid });
  // With nothing stored before, that read was already the whole list.
  if (empty) db.lastSync.savedAll = db.lastSync.savedAllTry = Date.now();
  await save();
  await dropReadings('saved');
  emit();
  // New posts are stored by now, so a failure in this second read cannot lose them.
  const due = Date.now() - (db.lastSync.savedAll ?? 0) > DAY && !checkAllWait();
  const recentOnly = first || empty ? 0 : await dropUnsaved(all || due);

  // Data from a version that did not store a follower: friends cannot be checked until the lists are read again.
  const noFollower = !db.lastSync.follower && Core.uncheckedFriends(db.following, db.settings.lang).length > 0;
  if (noFollower || Date.now() - (db.lastSync.following || 0) > DAY) {
    // 7,500 follows take about 20 minutes to read, so new posts get sorted first and can be used meanwhile.
    if (db.settings.apiKey && db.saved.some(x => !x.cat)) {
      await downloadImages();
      // Out of quota here must not stop the Instagram read; the sort at the end reports it.
      await categorize(false).catch(() => {});
      checkCancel();
    }
    await syncFollows();
  }
  onRecentOnly(recentOnly); // after the lists are read: no offer to read more when IG has just refused
  await downloadImages();
  if (!db.settings.apiKey) return status(t('needKey'));
  await categorize();
  await checkFollowBacks().catch(e => { onRecentOnly(0); throw e; });
  // Once per follow-list read, and again when a check found someone. Stored, not a local flag: a sync that fails after the read still pops up on the next one.
  if (db.lastSync.noBackShown !== db.lastSync.following && Core.noBackFriends(db.following, db.settings.lang).length) {
    ui.noBackOpen = true;
    db.lastSync.noBackShown = db.lastSync.following;
    await save();
  }
  status(t('synced', new Date().toLocaleTimeString()));
}

/** `topics`: the list to sort into when nothing has a topic yet, instead of the starter list. */
export async function categorize(mergeSmall = true, topics: string[] = []) {
  const first = !allItems().some(x => x.cat);
  const candidates = Core.friendCandidates(db.following);
  for (let i = 0; i < candidates.length; i += FRIEND_CHECKS_PER_CALL) {
    checkCancel();
    progress(i / candidates.length, t('checkingFriends', i, candidates.length));
    const batch = candidates.slice(i, i + FRIEND_CHECKS_PER_CALL);
    Core.applyFriendCheck(batch, Core.parseJson(await gemini(Core.friendPrompt(batch), true, db.settings.model)), db.settings.lang);
    await save();
    emit();
  }
  for (const [list, size] of [[db.following, FOLLOWS_PER_CALL], [db.saved, POSTS_PER_CALL]] as [Item[], number][]) {
    const todo = list.filter(x => !x.cat);
    // A handful of saved posts must not decide the topics for thousands of follows.
    const starters = list === db.following && !topics.length && followsUnsorted();
    for (let i = 0; i < todo.length; i += size) {
      checkCancel();
      progress(i / todo.length, t('categorizing', i, todo.length));
      const batch = todo.slice(i, i + size);
      const known = Core.sortTopics(allItems(), db.defs, db.settings.lang, starters, topics);
      const answer = Core.parseJson(await gemini(Core.categorizePrompt(batch, known, db.settings.lang, db.defs), true, db.settings.model));
      Core.applyCategories(batch, answer, known, db.settings.lang);
      db.onboarded = true;
      await save();
      emit();
    }
  }
  if (first && db.clubHint === undefined && allItems().some(x => x.cat)) { db.clubHint = true; await save(); }

  // ponytail: asks again on every run while a small topic has no similar big one; cheap on the lite model.
  const { small, big } = Core.smallTopics(allItems(), db.settings.lang, Object.keys(db.defs));
  if (!small.length || !mergeSmall) return;
  status(t('mergingSmall', small.length));
  const map = Core.parseJson(await gemini(Core.mergePrompt(small, big, db.settings.lang), true, db.settings.model));
  Core.mergeSmall(allItems(), db.summaries, map, big);
  for (const c of small) if (!allItems().some(x => x.cat === c)) delete db.defs[c];
  if (ui.view.cat && !allItems().some(x => x.cat === ui.view.cat)) ui.view.cat = '';
  await save();
  emit();
}

export const tidyTopics = () => run(async () => {
  status(t('tidying'));
  const items = [...db.saved, ...db.following];
  const answer = Core.parseJson(await gemini(Core.tidyPrompt(items, db.settings.lang), true, db.settings.summaryModel));
  const plan = Core.parseTidy(answer, items, db.settings.lang);
  if (!Object.keys(plan.defs).length) throw new Error(t('tidyEmpty'));
  ui.tidy = plan;
  status('');
});

export async function hideClubHint() {
  db.clubHint = false;
  await save();
  emit();
}

export async function applyTidy(merges: [string, string][], defs: Record<string, string>) {
  ui.tidy = null;
  for (const [from, to] of merges) {
    Core.renameCat(allItems(), db.summaries, from, to);
    if (ui.view.cat === from) ui.view.cat = to;
  }
  // Merged-away topics lose their entry. Every other entry stays, including topics added in Settings that hold
  // nothing yet, and a description the user wrote beats the AI's.
  const live = new Set(Core.groupCounts(allItems()).map(([c]) => c));
  for (const [from] of merges) delete db.defs[from];
  for (const [c, d] of Object.entries(defs)) if (live.has(c) && !db.defs[c]) db.defs[c] = d;
  await save();
  status(t('tidyDone', merges.length, Object.keys(db.defs).length));
}

export const sortRest = () => run(async () => { await categorize(); status(t('sortDone')); });

// One digest written from the topic's saved posts. Throws before anything is stored when Gemini returns no text:
// a blocked prompt returns none, and saving it would wipe the old digest and mark it up to date.
async function draft(cat: string, old: Digest | undefined, notes: string[]) {
  status(t('summarizing'));
  const posts = Core.digestPosts(cat, old, db.saved);
  if (!posts.length) throw new Notice(t('digestNoPosts'));
  const text = await gemini(Core.summaryPrompt(cat, posts, db.settings.lang, notes, old && Core.renumber(old.text, old.sourceIds, posts)), false, db.settings.summaryModel);
  if (!text.trim()) throw new Error(t('digestEmpty'));
  return { text, sourceIds: posts.map(p => p.id), notes, at: Date.now(), ...(old?.picked && { picked: true }) };
}

/** Editor pipeline: pull separate ideas from the posts, then merge and edit them into one note. */
async function draftNote(cat: string, old: Digest | undefined, notes: string[]) {
  const posts = Core.digestPosts(cat, old, db.saved);
  if (!posts.length) throw new Notice(t('digestNoPosts'));
  const claims: Core.Claim[] = [];
  const skipped: Core.Skipped[] = [];
  const extract = async (numbers: number[], retry = false) => {
    for (let i = 0; i < numbers.length; i += POSTS_PER_EXTRACT) {
      checkCancel();
      progress(i / numbers.length, t('notePulling', i, numbers.length));
      const batch = numbers.slice(i, i + POSTS_PER_EXTRACT);
      const prompt = Core.extractPrompt(batch.map(n => posts[n - 1]), batch, db.settings.lang, old?.picked ? '' : cat, retry);
      const answer = Core.parseJson(await gemini(prompt, true, db.settings.model));
      claims.push(...Core.parseClaims(answer, posts.length));
      skipped.push(...Core.parseSkipped(answer, posts.length));
    }
  };
  await extract(posts.map((_, i) => i + 1));
  await extract(Core.missedPosts(posts, [...claims, ...skipped]), true);
  const safe = claims.filter(c => !Core.isRisky(posts[c.n - 1]));
  for (const c of claims) if (Core.isRisky(posts[c.n - 1])) skipped.push({ n: c.n, why: 'risky' });
  if (!safe.length) throw new Notice(t('noteNoContent'));
  checkCancel();
  ui.progress = 'busy';
  status(t('noteEditing'));
  const thin = posts.length - new Set([...claims, ...skipped].map(c => c.n)).size;
  const prompt = Core.editPrompt(cat, safe, db.settings.lang, new Date().toLocaleDateString('sv'), notes, old?.edited ? Core.renumber(old.text, old.sourceIds, posts) : '');
  let edited: Core.EditedNote | null = null;
  for (let tries = 0; tries < 2 && !edited; tries++) {
    edited = Core.parseNote(Core.parseJson(await gemini(prompt, true, db.settings.summaryModel)), posts.length, thin);
  }
  if (!edited) throw new Error(t('digestEmpty'));
  const problems = Core.noteProblems(edited);
  if (problems.length) {
    const fix = `${prompt}\n\nYour draft broke these rules. Return the full corrected JSON:\n${problems.map(p => `- ${p}`).join('\n')}\n\nDraft:\n${JSON.stringify(edited)}`;
    // The draft is already usable, so a failed fix keeps it instead of losing the whole note.
    const fixed = Core.parseNote(Core.parseJson(await gemini(fix, true, db.settings.summaryModel).catch(() => '')), posts.length, thin);
    if (fixed && Core.noteProblems(fixed).length < problems.length) edited = fixed;
  }
  edited.rest = Core.leftOver(edited, safe);
  edited.skipped = Core.groupSkipped(skipped, safe);
  checkCancel();
  return { text: Core.noteToText(edited), edited, sourceIds: posts.map(p => p.id), notes, at: Date.now(), ...(old?.picked && { picked: true }) };
}

/** A new edited note next to digest i, so the two can be compared. Digest i stays as it is. */
export const editDigest = (cat: string, i: number) => run(async () => {
  const list = db.summaries[cat];
  const seed = list[i].picked ? { id: '', text: '', sourceIds: list[i].sourceIds, picked: true } : undefined;
  const next: Digest = { ...(await draftNote(cat, seed, list[i].notes || [])), id: Date.now().toString(36), title: t('noteTitle') };
  list.push(next);
  ui.opened.add(cat + '#' + next.id);
  await save();
  status('');
});

/** A digest of only the posts the user ticked, kept under the topic on screen, or under "Picked" from All. */
export const digestPicked = (ids: string[]) => run(async () => {
  const cat = ui.view.cat || t('pickedTopic');
  const seed = { id: '', text: '', sourceIds: ids, picked: true };
  const next: Digest = { ...(await draftNote(cat, seed, [])), id: Date.now().toString(36), title: t('pickedTitle', ids.length) };
  (db.summaries[cat] ||= []).push(next);
  ui.opened.add(cat + '#' + next.id);
  ui.picked = null;
  if (!ui.view.cat) ui.view.tab = 'digests';
  await save();
  status('');
});

/** The topic's first digest, in slot 0. */
export const createDigest = (cat: string) => run(async () => {
  const next: Digest = { id: Date.now().toString(36), ...(await draftNote(cat, undefined, [])) };
  // In front, so a digest of hand-picked posts already in this topic is kept.
  (db.summaries[cat] ||= []).unshift(next);
  await save();
  status('');
});

/** Rewrites digest i with its new posts and, if given, one more instruction kept for later updates. */
export const reviseDigest = (cat: string, i: number, note = '') => run(async () => {
  const list = db.summaries[cat];
  const old = list[i];
  const notes = [...(old.notes || []), note.trim()].filter(Boolean);
  const next = await (old.edited ? draftNote : draft)(cat, old, notes);
  // ponytail: one level of undo (prev); keep a list if people want to step back further.
  const { prev: _, ...undo } = old;
  list[i] = { ...next, id: old.id, title: old.title, prev: undo };
  await save();
  status('');
});

/** A new digest built from digest i and titled by the instruction; digest i stays as it is. */
export const branchDigest = (cat: string, i: number, note: string) => run(async () => {
  const list = db.summaries[cat];
  const next: Digest = { ...(await (list[i].edited ? draftNote : draft)(cat, list[i], [note.trim()])), id: Date.now().toString(36), title: note.trim() };
  list.push(next);
  ui.opened.add(cat + '#' + next.id);
  await save();
  status('');
});

export async function undoDigest(cat: string, i: number) {
  const list = db.summaries[cat];
  list[i] = { ...list[i].prev!, id: list[i].id };
  await save();
  emit();
}

export async function deleteDigest(cat: string, i: number) {
  if (!(await askConfirm({ title: t('deleteDigestTitle'), msg: t('confirmDeleteDigest'), ok: t('deleteDigestOk'), danger: true }))) return;
  const list = db.summaries[cat];
  list.splice(i, 1);
  if (!list.length) delete db.summaries[cat];
  await save();
  emit();
}

export async function renameTopic(from: string, to: string) {
  if (!to || to === from || ui.busy) return;
  Core.renameCat(allItems(), db.summaries, from, to);
  if (ui.view.cat === from) ui.view.cat = to;
  if (from in db.defs) { db.defs[to] ??= db.defs[from]; delete db.defs[from]; }
  await save();
  emit();
}

/** What belongs in a topic, in the user's words. The AI reads it when sorting. An empty text removes it. */
export async function setTopicDef(cat: string, def: string) {
  if (def.trim()) db.defs[cat] = def.trim();
  else if (Core.groupCounts(allItems()).some(([c]) => c === cat)) delete db.defs[cat];
  else db.defs[cat] = ''; // an added topic with no posts yet lives only here, so keep its entry
  await save();
  emit();
}

/** A topic of the user's own. It holds nothing until they move posts in or re-sort, which fills it. */
export async function addTopic(name: string, def: string) {
  const n = name.trim();
  if (!n) return;
  if (n in db.defs || allItems().some(x => x.cat === n)) return void toast(t('topicExists', n));
  db.defs[n] = def.trim();
  await save();
  emit();
  toast(t('topicAdded', n));
}

export async function deleteTopic(cat: string) {
  const n = allItems().filter(x => x.cat === cat).length;
  if (!(await askConfirm({ title: t('deleteCatTitle', cat), msg: t('confirmDeleteCat', cat, n), ok: t('deleteCatOk'), danger: true })) || ui.busy) return;
  Core.deleteCat(allItems(), db.summaries, cat);
  delete db.defs[cat];
  if (ui.view.cat === cat) ui.view.cat = '';
  await save();
  emit();
}

export async function moveItem(x: Item, cat: string | null) {
  const c = cat ?? (await askText({ msg: t('newCatPrompt'), ok: t('create') }));
  if (!c) return;
  x.cat = c;
  x.manual = true;
  await save();
  emit();
}

export async function saveSettings(s: typeof db.settings) {
  const [from, to] = [db.settings.lang, s.lang].map(Core.friendsLabel);
  Object.assign(db.settings, {
    apiKey: s.apiKey.trim(), model: s.model.trim() || DEFAULTS.model,
    summaryModel: s.summaryModel.trim() || DEFAULTS.summaryModel, lang: s.lang,
  });
  if (from !== to) {
    Core.renameCat(allItems(), db.summaries, from, to);
    if (ui.view.cat === from) ui.view.cat = to;
  }
  await save();
  toast(t('saved'));
  if (db.settings.apiKey) run(async () => { await categorize(); status(''); });
}

export const resortAll = async () => {
  if (!(await askConfirm({ msg: t('confirmResort'), ok: t('recategorize') }))) return;
  await run(async () => {
    const { apiKey, lang } = db.settings;
    if (!apiKey) return status(t('needKey'));
    const topics = Core.topicsToKeep(allItems(), db.defs, lang, db.following.some(u => !u.cat) && followsUnsorted());
    const old = new Map(allItems().map(x => [x, x.cat]));
    const { summaries } = db;
    for (const x of allItems()) if (!x.manual) delete x.cat;
    Core.labelFriends(db.following, lang);
    db.summaries = {};
    // Not saved here: categorize() saves with the first answer, so a closed page loses nothing.
    try {
      await categorize(true, topics);
    } catch (e) {
      // Nothing sorted yet (no quota, offline, stopped): put it all back. Later, "Sort the rest" goes on from here.
      if (!allItems().some(x => x.cat && !x.manual && x.cat !== Core.friendsLabel(lang))) {
        for (const [x, cat] of old) if (cat) x.cat ??= cat;
        db.summaries = summaries;
        await save();
      }
      throw e;
    }
    await save();
    status('');
  });
};

export async function clearAll() {
  if (ui.busy || !(await askConfirm({ msg: t('confirmClear'), ok: t('clearData'), danger: true })) || ui.busy) return;
  Object.assign(db, { following: [] as User[], saved: [] as Post[], summaries: {}, lastSync: {}, defs: {} });
  await dropReadings();
  await chrome.storage.local.remove(['avatars']);
  await clearThumbs();
  await save();
  emit();
}

/** Stored data in any shape an older version wrote. Only upgrade() reads it. */
type Legacy<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
type Stored = Partial<Omit<DB, 'summaries' | 'saved' | 'following' | 'lastSync'>> & {
  lastSync?: DB['lastSync'] & { followersCut?: boolean };
  summaries?: Parameters<typeof Core.normalizeSummaries>[0];
  saved?: Legacy<Post, 'pic' | 'thumb'>[];
  following?: Legacy<User, 'pic' | 'private' | 'mutual'>[];
};

/** Brings any stored shape up to DB. Pure, and load() runs it on every page open, so each step must be idempotent. */
export function upgrade(s: Stored, lang: Lang): DB {
  const old = s.settings;
  // Settings saved before summaryModel existed sorted with 3.8-flash: sorting moves to lite once.
  const model = old?.model === 'gemini-3.8-flash' && !old.summaryModel ? DEFAULTS.model : old?.model;
  const settings: Settings = { ...DEFAULTS, ...old, ...(model && { model }), lang: old?.lang || lang };
  // The list view was replaced by a compact grid.
  if ((settings.followView as string) === 'list') settings.followView = 'compact';
  // gemini-2.x returns 404 for keys created after 2026-09-18; move saved settings off it.
  if (/^gemini-2\./.test(settings.model)) settings.model = DEFAULTS.model;
  const { followersCut, ...lastSync } = { ...s.lastSync };
  // Posts stored before covers (thumb) or avatars (pic) existed: fill '' and refetch the whole list on the next sync.
  if (s.saved?.some(p => p.pic === undefined || p.thumb === undefined)) lastSync.saved = 0;
  // Older versions let the model file posts under 好友. Those go back to unsorted; hand-picked ones stay.
  const friends = Core.friendsLabel(settings.lang);
  const notFriend = <T extends { cat?: string; manual?: boolean }>(p: T): T => {
    if (p.cat !== friends || p.manual) return p;
    const { cat: _, ...rest } = p;
    return rest as T;
  };
  const saved = Core.uniqById((s.saved ?? []).map(p => notFriend({ ...p, pic: p.pic ?? '', thumb: p.thumb ?? '' })));
  // Follows stored before the friend signals (private, mutual) or avatars (pic) existed: refetch on the next sync.
  const first = s.following?.[0];
  if (first && (first.private === undefined || first.mutual === undefined || first.pic === undefined)) lastSync.following = 0;
  // Before `checked` existed, a follower list read to its end (followersCut false) was what confirmed everyone.
  const confirmed = followersCut === false && lastSync.following ? { checked: lastSync.following } : {};
  const following = Core.uniqById((s.following ?? []).map(u => ({ ...confirmed, ...u, pic: u.pic ?? '', private: u.private ?? false, mutual: u.mutual ?? false })));
  return {
    ...s, settings, following, saved, lastSync,
    summaries: Core.normalizeSummaries(s.summaries),
    defs: s.defs ?? {},
    onboarded: s.onboarded || [...following, ...saved].some(x => x.cat),
  };
}

const idleStatus = () => ui.unfinished
  ? t('syncUnfinished', ui.unfinished.n, ui.unfinished.total ?? '?')
  : t('lastSync', when(db.lastSync.saved), when(db.lastSync.following));

export async function load() {
  const { avatars, 'reading:following': reading, ...rest } = (await chrome.storage.local.get(null)) as
    Stored & { avatars?: Record<string, string>; 'reading:following'?: { items: unknown[]; total?: number } };
  if (avatars && globalThis.caches) void moveAvatars(avatars).catch(() => {}); // tried again on the next open
  ui.unfinished = reading ? { n: reading.items.length, total: reading.total } : null;
  const own: Stored = {};
  for (const k of DB_KEYS) if (k in rest) Object.assign(own, { [k]: rest[k] });
  Object.assign(db, upgrade(own, uiLang()));
  ui.status = idleStatus();
}

