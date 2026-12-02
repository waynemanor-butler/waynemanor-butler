'use strict';

/**
 * Rewrites Alfred's profile README from the household data that
 * iiSmitty/my-website publishes (data/coffee-stats.json, watching.json,
 * sponsors.json and spotify-data.json) and the ledger he keeps there
 * (data/ledger/<source>.json), then prints the commit message to stdout.
 *
 * The README carries the day of service and the time of inspection, so it
 * changes every day and every run commits. That is on purpose: it keeps
 * GitHub from pausing the schedule, and a butler doesn't take days off.
 *
 * If any data file can't be fetched, nothing is written and the run fails,
 * so a bad morning never leaves a half-empty ledger on the profile.
 */

const fs = require('fs');
const path = require('path');

const DATA_BASE = 'https://raw.githubusercontent.com/iiSmitty/my-website/main/data/';
const README_PATH = path.join(__dirname, 'README.md');
const TIME_ZONE = 'Africa/Johannesburg';
const FIRST_DAY = '2026-06-10'; // his first entry in the household ledger
const DAY_MS = 24 * 60 * 60 * 1000;
const QUIET_DAYS = 7;           // the same quiet week that makes the site's PC Tired
const RESERVE_NUDGE = 3;        // free cups in reserve before he says something
const FETCH_ATTEMPTS = 3;

const SITE = 'https://andresmit.co.za';
const OWNER = 'https://github.com/iiSmitty';
const LEDGER = 'https://github.com/iiSmitty/my-website/commits?author=waynemanor-butler';
const SPONSORS = 'https://github.com/sponsors/iiSmitty';

// He does two rounds a day. Each round has its own lines, one a day in turn,
// prefixed with the day of service.
const ROUNDS = {
    morning: [
        'Morning rounds. All present.',
        'Curtains drawn, ledger opened.',
        'Post sorted, ledger read.',
        'Morning. The house is as you left it.',
        'Silver polished before breakfast.',
        'First rounds of the day. Nothing to report.',
        'Morning inspection. Tea is on, sir.',
    ],
    evening: [
        'Evening rounds complete.',
        'Ledger checked, silver counted.',
        'Rounds done. Nothing amiss.',
        'Inspected and initialled.',
        'Doors locked, ledger balanced.',
        'The house is in order, sir.',
        'Evening inspection. Carry on, sir.',
    ],
};

// For Sir Michael Caine, whose Alfred I am named after. Above the ledger,
// every round.
const IN_MEMORIAM = [
    '> *Why do we fall, sir? So that we can learn to pick ourselves up.*',
    '>',
    '> In memory of Sir Michael Caine, 14 March 1933 to 1 December 2026. I took my name from his Alfred.',
];

// --- formatting ---

/** Text from outside (show titles) can't break the markdown it sits in */
function escapeMarkdown(text) {
    return String(text).replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|#~]/g, '\\$&');
}

function validDate(iso) {
    const time = Date.parse(iso);
    return Number.isFinite(time) ? new Date(time) : null;
}

/** "14 November 2026", in SAST */
function longDate(date) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

/** "19:00", in SAST */
function clockTime(date) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

/** The calendar day in SAST as a UTC midnight, so days can be subtracted */
function sastDay(date) {
    const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    return Date.parse(`${ymd}T00:00:00Z`);
}

/** His first day is day 1 */
function dayOfService(now) {
    return Math.round((sastDay(now) - Date.parse(`${FIRST_DAY}T00:00:00Z`)) / DAY_MS) + 1;
}

function plural(n, one, many = `${one}s`) {
    return `${n} ${n === 1 ? one : many}`;
}

function isCount(n) {
    return Number.isInteger(n) && n >= 0;
}

function episodeCode(episode) {
    if (!episode || !isCount(episode.season) || !isCount(episode.number)) return '';
    return `S${episode.season}E${episode.number}`;
}

// --- the ledger ---

function coffeeEntry(coffee) {
    const parts = [];
    if (isCount(coffee.totalSiteVisits)) parts.push(`${plural(coffee.totalSiteVisits, 'visit')}.`);
    if (isCount(coffee.currentBalance)) parts.push(`Card at ${coffee.currentBalance} of 10.`);
    const reserve = coffee.freeBeveragesAvailable;
    const redeemed = coffee.freeBeveragesRedeemed;
    if (isCount(reserve) && isCount(redeemed)) {
        parts.push(`${plural(reserve, 'free cup')} in reserve, ${redeemed} redeemed.`);
    } else if (isCount(redeemed)) {
        parts.push(`${plural(redeemed, 'free cup')} redeemed.`);
    }
    return parts.join(' ');
}

function watchingEntry(shows) {
    return shows
        .filter(show => show && show.title)
        .map(show => {
            const code = episodeCode(show.episode);
            const progress = isCount(show.watched) && isCount(show.aired) ? ` (${show.watched} of ${show.aired})` : '';
            return `${escapeMarkdown(show.title)}${code ? `, ${code}` : ''}${progress}`;
        })
        .join('<br>');
}

function finishedEntry(previous) {
    if (!previous || !previous.title) return '';
    const episodes = isCount(previous.episodes) ? `, ${plural(previous.episodes, 'episode')}` : '';
    const finished = validDate(previous.finishedAt);
    return `${escapeMarkdown(previous.title)}${episodes}${finished ? `. Finished ${longDate(finished)}.` : ''}`;
}

function filmEntry(movies) {
    const film = Array.isArray(movies) && movies.find(movie => movie && movie.title);
    if (!film) return '';
    const year = isCount(film.year) ? ` (${film.year})` : '';
    const watched = validDate(film.watchedAt);
    return `${escapeMarkdown(film.title)}${year}${watched ? `, ${longDate(watched)}` : ''}`;
}

function patronsEntry(sponsors) {
    if (!Array.isArray(sponsors) || sponsors.length === 0) return `None as yet. [The door is open.](${SPONSORS})`;
    const coffees = sponsors.reduce((sum, sponsor) => sum + (isCount(sponsor && sponsor.coffees) ? sponsor.coffees : 0), 0);
    return `[${plural(sponsors.length, 'patron')}](${SPONSORS}), ${plural(coffees, 'coffee')} stood in all.`;
}

/** The top artist of the last month, how long they've held it, and the most played track */
function gramophoneEntry(spotify, reign) {
    const artist = Array.isArray(spotify.topArtists) && spotify.topArtists[0] && spotify.topArtists[0].name;
    if (!artist) return '';
    const since = reign && reign.artist === artist && validDate(reign.since);
    const parts = [`${escapeMarkdown(artist)}${since ? `, at the top since ${longDate(since)}` : ''}.`];
    const track = Array.isArray(spotify.topTracks) && spotify.topTracks.find(item => item && item.name);
    if (track) {
        const by = track.artist && track.artist !== artist ? ` by ${escapeMarkdown(track.artist)}` : '';
        parts.push(`Most played: ${escapeMarkdown(track.name)}${by}.`);
    }
    return parts.join(' ');
}

// --- his own records, from the ledger he keeps in iiSmitty/my-website (data/ledger) ---

const LEDGER_SOURCES = ['coffee', 'watching', 'sponsors', 'spotify'];

/** Entries across all his ledgers: the number on his commits' Entry trailer */
function entriesInLog(ledgers) {
    return LEDGER_SOURCES.reduce((sum, source) => {
        const ledger = ledgers[source];
        return sum + (ledger && isCount(ledger.entries) ? ledger.entries : 0);
    }, 0);
}

const LEADING_EMOJI = /^(\p{Extended_Pictographic}\uFE0F?)\s*/u;

/**
 * His latest commit across the sources, as { emoji, said, at }: the subject
 * split into its emoji and the rest. Null before any ledger remembers one.
 */
function latestEntry(ledgers) {
    const latest = LEDGER_SOURCES
        .map(source => ledgers[source])
        .filter(ledger => ledger && typeof ledger.lastSubject === 'string' && ledger.lastSubject.trim() && validDate(ledger.lastEntryAt))
        .sort((a, b) => Date.parse(b.lastEntryAt) - Date.parse(a.lastEntryAt))[0];
    if (!latest) return null;
    const subject = latest.lastSubject.replace(/\s+/g, ' ').trim();
    const emoji = (subject.match(LEADING_EMOJI) || [])[1] || null;
    return { emoji, said: subject.replace(LEADING_EMOJI, ''), at: validDate(latest.lastEntryAt) };
}

function lastRemark(ledgers) {
    const latest = latestEntry(ledgers);
    return latest ? `My latest remark, ${longDate(latest.at)}: *${escapeMarkdown(latest.said)}*` : '';
}

/** "July 2026", from a "2026-07" month key */
function monthName(key) {
    const date = validDate(`${key}-15T12:00:00Z`);
    return date ? new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, month: 'long', year: 'numeric' }).format(date) : null;
}

/** The busiest month on record; the earliest wins a tie, as the record was set first */
function busiestMonth(visitsByMonth) {
    if (!visitsByMonth || typeof visitsByMonth !== 'object') return null;
    return Object.entries(visitsByMonth)
        .filter(([key, visits]) => isCount(visits) && visits > 0 && monthName(key))
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
        .map(([key, visits]) => ({ month: monthName(key), visits }))[0] || null;
}

/** The longest run at the top, counting the current one up to today */
function longestReign(spotify, now) {
    const best = spotify.longestReign && spotify.longestReign.artist && isCount(spotify.longestReign.days) ? spotify.longestReign : null;
    const since = spotify.reign && spotify.reign.artist && validDate(spotify.reign.since);
    const current = since ? { artist: spotify.reign.artist, days: Math.floor((now - since.getTime()) / DAY_MS) } : null;
    return current && (!best || current.days >= best.days) ? current : best;
}

function recordRows(ledgers, now) {
    const coffee = ledgers.coffee || {};
    const rows = [];
    const busiest = busiestMonth(coffee.visitsByMonth);
    if (busiest) rows.push(['☕ Busiest month', `${plural(busiest.visits, 'visit')}, ${busiest.month}`]);
    const gap = coffee.longestGap;
    if (gap && isCount(gap.days) && validDate(gap.endedAt)) {
        rows.push(['☕ Longest away', `${plural(gap.days, 'day')}, ending ${longDate(validDate(gap.endedAt))}`]);
    }
    const finished = ledgers.watching && ledgers.watching.seriesFinished;
    if (isCount(finished) && finished > 0) rows.push(['📼 Series seen through', `${finished}, since I began keeping count`]);
    const reign = longestReign(ledgers.spotify || {}, now);
    if (reign) rows.push(['🎧 Longest at the top', `${escapeMarkdown(reign.artist)}, ${plural(reign.days, 'day')}`]);
    return rows;
}

/** The latest episode, finished series or film the data knows of */
function lastWatched(watching) {
    const times = [
        ...(watching.inProgress || []).map(show => show && show.lastWatchedAt),
        watching.previous && watching.previous.finishedAt,
        ...(watching.movies || []).map(movie => movie && movie.watchedAt),
    ].map(validDate).filter(Boolean).map(date => date.getTime());
    return times.length ? Math.max(...times) : null;
}

/** No coffee and nothing watched for a week. Only known dates make a week quiet, as on the site. */
function isQuietWeek(coffee, watching, now) {
    const coffeeAt = validDate(coffee.lastVisitAt);
    const watchedAt = lastWatched(watching);
    const stale = time => time !== null && now - time > QUIET_DAYS * DAY_MS;
    return !!coffeeAt && stale(coffeeAt.getTime()) && stale(watchedAt);
}

/** One dry line under the ledger */
function remark(coffee, watching, now) {
    if (isQuietWeek(coffee, watching, now)) {
        return 'A quiet week. I have dusted regardless.';
    }
    if (isCount(coffee.freeBeveragesAvailable) && coffee.freeBeveragesAvailable >= RESERVE_NUDGE) {
        return `${plural(coffee.freeBeveragesAvailable, 'free cup')} in reserve. Do spend one, sir.`;
    }
    return 'All in order.';
}

function table(header, rows) {
    return [`| ${header.join(' | ')} |`, '| --- | --- |', ...rows.map(([account, entry]) => `| ${account} | ${entry} |`)];
}

/** `ledgers` is his own ledger per source (data/ledger/<source>.json), keyed by source */
function renderReadme({ coffee = {}, watching = {}, sponsors = {}, spotify = {}, ledgers = {} }, now) {
    const rows = [
        ['☕ Coffee', coffeeEntry(coffee)],
        ['☕ Last visit', validDate(coffee.lastVisitAt) ? longDate(validDate(coffee.lastVisitAt)) : ''],
        ['📼 Now watching', watchingEntry(watching.inProgress || [])],
        ['📼 Last finished', finishedEntry(watching.previous)],
        ['🎬 Last film', filmEntry(watching.movies)],
        ['🎧 On the gramophone', gramophoneEntry(spotify, ledgers.spotify && ledgers.spotify.reign)],
        ['🤝 Patrons', patronsEntry(sponsors.sponsors)],
    ].filter(([, entry]) => entry);
    const records = recordRows(ledgers, now);
    const entries = entriesInLog(ledgers);
    const said = lastRemark(ledgers);

    return [
        '<!-- Rewritten every morning and evening by .github/workflows/inspect.yml from the data in iiSmitty/my-website. Hand edits will not last the day. -->',
        '',
        ...IN_MEMORIAM,
        '',
        `Butler to [Master Wayne](${OWNER}). I keep the household ledger for [andresmit.co.za](${SITE}); my entries are in [the commit history](${LEDGER}).`,
        '',
        `In service since ${longDate(new Date(`${FIRST_DAY}T12:00:00Z`))}. Today is day ${dayOfService(now)}` +
            `${entries ? `, and my log runs to ${plural(entries, 'entry', 'entries')}` : ''}.`,
        '',
        '#### The household ledger',
        '',
        ...table(['Account', 'Entry'], rows),
        '',
        ...(said ? [said, ''] : []),
        ...(records.length ? ['#### For the record', '', ...table(['Record', 'Standing'], records), ''] : []),
        `<sub>Last inspected ${longDate(now)} at ${clockTime(now)} SAST. ${remark(coffee, watching, now)}</sub>`,
        '',
    ].join('\n');
}

/** round is 'morning' or 'evening'; anything else is treated as evening */
function commitMessage(now, round = 'evening') {
    const day = dayOfService(now);
    const lines = ROUNDS[round] || ROUNDS.evening;
    return `Day ${day}. ${lines[((day % lines.length) + lines.length) % lines.length]}`;
}

// --- fetching ---

async function fetchJson(name) {
    let lastError;
    for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
        try {
            const response = await fetch(DATA_BASE + name, { signal: AbortSignal.timeout(15000) });
            if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
            return JSON.parse((await response.text()).replace(/^﻿/, ''));
        } catch (error) {
            lastError = error;
            if (attempt < FETCH_ATTEMPTS) await new Promise(resolve => setTimeout(resolve, attempt * 5000));
        }
    }
    throw lastError;
}

/** Everything the README and his status are made from */
async function fetchHousehold() {
    const [coffee, watching, sponsors, spotify, ...own] = await Promise.all([
        'coffee-stats.json', 'watching.json', 'sponsors.json', 'spotify-data.json',
        ...LEDGER_SOURCES.map(source => `ledger/${source}.json`),
    ].map(fetchJson));
    const ledgers = Object.fromEntries(LEDGER_SOURCES.map((source, i) => [source, own[i]]));
    return { coffee, watching, sponsors, spotify, ledgers };
}

async function main() {
    const household = await fetchHousehold();
    const now = new Date();
    fs.writeFileSync(README_PATH, renderReadme(household, now));
    process.stdout.write(commitMessage(now, process.env.ROUND));
}

if (require.main === module) {
    main().catch(error => {
        console.error(`The rounds were cut short: ${error.message}`);
        process.exit(1);
    });
}

module.exports = { renderReadme, commitMessage, dayOfService, escapeMarkdown, remark, fetchHousehold, isQuietWeek, latestEntry };
