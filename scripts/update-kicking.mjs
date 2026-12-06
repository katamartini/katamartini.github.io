import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { parseCsv, currentRoster, normalizeName, normalizeTeam } from '../nfl/franchise-leaders-data.mjs';
import { FIRST_SEASON, KICK_COLUMNS, readProjectedCsv, kickFromPlay, resolveHistoricalKicks, calculateKickingStreaks } from '../nfl/kicking-data.mjs';
import { historicalKicks } from '../nfl/kicking-history.mjs';
import { mergeHistoricalStreaks } from '../nfl/kicking-archive.mjs';
import { playerStreakContext } from '../nfl/streak-context.mjs';
import { playerWeeklyResults } from '../nfl/watch-weekly.mjs';
import { readGames } from '../nfl/droughts-data.mjs';

const now = new Date();
const season = now.getUTCMonth() < 8 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
const cacheDirectory = new URL('../.cache/kicking/', import.meta.url);
const destination = new URL('../data/kicking.json', import.meta.url);
const sourceUrl = year => `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_${year}.csv.gz`;
const playersUrl = 'https://github.com/nflverse/nflverse-data/releases/download/players/players.csv';
const rosterUrl = `https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_${season}.csv`;
async function download(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  return response;
}
await mkdir(cacheDirectory, { recursive: true });
const playerRows = parseCsv(await (await download(playersUrl)).text());
const players = new Map(playerRows.map(row => [row.gsis_id, { name: row.display_name, rookieSeason: Number(row.rookie_season) }]));
const roster = currentRoster(parseCsv(await (await download(rosterUrl)).text()), season);
const currentIds = new Set(playerRows.filter(row => roster.memberships.has(`${normalizeTeam(row.latest_team)}:${normalizeName(row.display_name)}`)).map(row => row.gsis_id));
// Use roster player IDs directly as well: the player directory's latest team can lag.
for (const row of roster.rows) if (['ACT', 'INA', 'RES', 'DEV', 'EXE'].includes(row.status) && row.gsis_id) currentIds.add(row.gsis_id);
const attempts = [], sources = [];
let latestDate = '', latestWeek = 0;
for (let year = FIRST_SEASON; year <= season; year++) {
  const url = sourceUrl(year), cacheFile = new URL(`${year}.json`, cacheDirectory);
  let cache = null;
  try { cache = JSON.parse(await readFile(cacheFile, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
  // Revalidate historical files using source ETags, so corrections are included.
  const response = await fetch(url, { headers: cache?.schemaVersion === 1 && cache.etag ? { 'If-None-Match': cache.etag } : {}, signal: AbortSignal.timeout(180000) });
  let kicks;
  if (response.status === 304 && cache?.schemaVersion === 1) {
    kicks = cache.attempts;
    console.log(`${year}: cached ${kicks.length} kicks`);
  } else {
    if (!response.ok) throw new Error(`PBP download failed (${response.status}): ${year}`);
    kicks = [];
    const stream = Readable.fromWeb(response.body).pipe(createGunzip());
    stream.setEncoding('utf8');
    await readProjectedCsv(stream, KICK_COLUMNS, row => { const kick = kickFromPlay(row); if (kick) kicks.push(kick); });
    const downloadedCount = kicks.length;
    const selected = year < season ? resolveHistoricalKicks(year, kicks, cache) : { attempts: kicks, usedCache: false };
    kicks = selected.attempts;
    if (selected.usedCache) {
      // Keep the previously validated bytes and ETag so the bad source is never
      // cached as valid and a later upstream correction is still picked up.
      console.warn(`${year}: rejected incomplete download (${downloadedCount} kicks); using ${kicks.length} previously validated cached kicks`);
    } else {
      await writeFile(cacheFile, JSON.stringify({ schemaVersion: 1, etag: response.headers.get('etag'), attempts: kicks }));
      console.log(`${year}: downloaded ${kicks.length} kicks`);
    }
  }
  attempts.push(...kicks);
  for (const kick of kicks) {
    if (kick.date > latestDate) latestDate = kick.date;
    if (kick.season === season) latestWeek = Math.max(latestWeek, kick.week);
  }
  sources.push({ season: year, url });
}
if (attempts.length < 50000 || !latestDate) throw new Error('Incomplete kick history; retaining saved data');
const history = historicalKicks(attempts, players);
attempts.push(...history.additions);
const scheduleUrl = 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv';
const scheduleCSV = await (await download(scheduleUrl)).text();
const schedule = parseCsv(scheduleCSV);
const coveredGames = new Set([...attempts, ...history.gaps].map(kick => kick.game));
const missingGames = schedule.filter(game => Number(game.season) >= FIRST_SEASON && Number(game.season) <= season &&
  game.game_type === 'REG' && game.gameday <= latestDate && game.home_score !== '' && game.away_score !== '' && !coveredGames.has(game.game_id));
if (missingGames.length) throw new Error(`Uncovered games; retaining saved data: ${missingGames.map(game => game.game_id).join(', ')}`);
const views = mergeHistoricalStreaks(calculateKickingStreaks(attempts, players, currentIds, history.gaps));
const clubViews = mergeHistoricalStreaks(calculateKickingStreaks(attempts, players, currentIds, history.gaps, true));
const currentTeams = new Map(roster.rows.filter(row => currentIds.has(row.gsis_id)).map(row => [row.gsis_id, normalizeTeam(row.team)]));
for (const view of ['fg', 'all']) {
  const clubs = clubViews[view].filter(row => row.teams.length === 1);
  for (const row of views[view]) if (row.active || row.endedBy?.date >= `${season}-09-01`) row.leaderboard = playerStreakContext(row,
    views[view], clubs, row.active ? currentTeams.get(row.playerId) || row.last.team : row.endedBy.team,
    '1999+ play-by-play plus documented older records');
}
const summaryGames = readGames(scheduleCSV);
const weeklyResults = ['fg', 'all'].flatMap(view => playerWeeklyResults(views[view],
  attempts.filter(kick => kick.season === season && kick.made && (view === 'all' || kick.type === 'FG'))
    .map(kick => ({ ...kick, playerId: kick.id })), summaryGames,
  { season, category: 'kicking', minimum: view === 'fg' ? 20 : 40, unit: 'kicks',
    label: view === 'fg' ? 'consecutive field goals made' : 'consecutive kicks made', href: `/nfl/kicking.html#${view}`, through: latestDate }));
// Near-streak and under-50 views are additive. Keep version 1 so previously cached flawless
// pages can still read their unchanged fg/all records during a deployment.
const schemaVersion = 1;
const sourceHash = createHash('sha256').update(JSON.stringify({ schemaVersion, season, rosterWeek: roster.week, through: latestDate, historicalSources: history.sources, gaps: history.gaps, views, weeklyResults })).digest('hex');
let saved = null;
try { saved = JSON.parse(await readFile(destination, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (saved && (latestDate < saved.through || season * 100 + roster.week < saved.season * 100 + saved.rosterWeek)) throw new Error('Source feed regressed; retaining saved data');
if (saved?.sourceHash === sourceHash) console.log('Kicking streaks are unchanged.');
else {
  await writeFile(destination, `${JSON.stringify({ schemaVersion, checkedAt: now.toISOString(), firstSeason: FIRST_SEASON, season,
    through: latestDate, latestWeek, rosterWeek: roster.week, sourceHash, sources, historicalSources: history.sources,
    gaps: history.gaps.map(({ id, shortName, date, game, source }) => ({ playerId: id, name: shortName, date, game, source })), views, weeklyResults }, null, 2)}\n`);
  console.log(`Saved ${views.fg.length} field-goal streaks, ${views.all.length} combined streaks, and ${views['near-fg'].length + views['near-all'].length} near-streaks, and ${views['under-50-fg'].length + views['under-50-all'].length} under-50 streaks, through ${latestDate}.`);
}
