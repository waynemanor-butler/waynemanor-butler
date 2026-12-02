const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderReadme, commitMessage, dayOfService, escapeMarkdown, remark } = require('./render.js');

// Shapes match what iiSmitty/my-website publishes (November 2026)
const coffee = {
    totalSiteVisits: 161,
    currentBalance: 0,
    freeBeveragesRedeemed: 31,
    freeBeveragesAvailable: 1,
    lastVisitAt: '2026-11-14T14:39:18.100Z',
};
const watching = {
    inProgress: [
        { title: 'The Celebrity Traitors', episode: { season: 1, number: 4 }, watched: 4, aired: 9, lastWatchedAt: '2026-11-15T19:00:00.000Z' },
        { title: 'House', episode: { season: 3, number: 16, title: 'Top Secret' }, watched: 62, aired: 177, lastWatchedAt: '2026-10-19T07:43:00.000Z' },
    ],
    previous: { title: 'Reacher', episodes: 32, finishedAt: '2026-09-16T19:00:00.000Z' },
    movies: [{ title: 'Addams Family Values', year: 1993, watchedAt: '2026-09-30T19:00:00.000Z' }],
};
const sponsors = { sponsors: [{ login: 'someone', coffees: 2 }] };

// 19:00 SAST on 16 November 2026
const evening = new Date('2026-11-16T17:00:00Z');

test('the full ledger, from real-shaped data', () => {
    const readme = renderReadme({ coffee, watching, sponsors }, evening);
    assert.match(readme, /In service since 10 June 2026\. Today is day 160\./);
    assert.match(readme, /\| ☕ Coffee \| 161 visits\. Card at 0 of 10\. 1 free cup in reserve, 31 redeemed\. \|/);
    assert.match(readme, /\| ☕ Last visit \| 14 November 2026 \|/);
    assert.match(readme, /\| 📼 Now watching \| The Celebrity Traitors, S1E4 \(4 of 9\)<br>House, S3E16 \(62 of 177\) \|/);
    assert.match(readme, /\| 📼 Last finished \| Reacher, 32 episodes\. Finished 16 September 2026\. \|/);
    assert.match(readme, /\| 🎬 Last film \| Addams Family Values \(1993\), 30 September 2026 \|/);
    assert.match(readme, /\| 🤝 Patrons \| \[1 patron\]\(https:\/\/github\.com\/sponsors\/iiSmitty\), 2 coffees stood in all\. \|/);
    assert.match(readme, /<sub>Last inspected 16 November 2026 at 19:00 SAST\. All in order\.<\/sub>/);
});

test('the date and time are SAST, not UTC', () => {
    // 23:30 UTC on the 16th is already 01:30 on the 17th in Johannesburg
    const late = new Date('2026-11-16T23:30:00Z');
    assert.equal(dayOfService(late), 161);
    assert.match(renderReadme({}, late), /Last inspected 17 November 2026 at 01:30 SAST/);
});

test('Sir Michael Caine is remembered above the ledger', () => {
    const readme = renderReadme({}, evening);
    assert.match(readme, /^> \*Why do we fall, sir\? So that we can learn to pick ourselves up\.\*$/m);
    assert.match(readme, /^> In memory of Sir Michael Caine, 14 March 1933 to 1 December 2026\./m);
    assert.ok(readme.indexOf('Sir Michael Caine') < readme.indexOf('Butler to'));
});

test('his first day is day 1', () => {
    assert.equal(dayOfService(new Date('2026-06-10T08:00:00Z')), 1);
});

test('missing data leaves rows out rather than printing blanks', () => {
    const readme = renderReadme({ coffee: {}, watching: {}, sponsors: {} }, evening);
    assert.doesNotMatch(readme, /Coffee \||Last visit|Now watching|Last finished|Last film/);
    assert.doesNotMatch(readme, /undefined|NaN|null/);
    assert.match(readme, /\| 🤝 Patrons \| None as yet\./);
});

test('a show without an episode or counts still gets its title', () => {
    const readme = renderReadme({ watching: { inProgress: [{ title: 'Something' }] } }, evening);
    assert.match(readme, /\| 📼 Now watching \| Something \|/);
});

test('titles cannot break the table or the markdown', () => {
    assert.equal(escapeMarkdown('Law | Order\n*SVU*'), 'Law \\| Order \\*SVU\\*');
    const readme = renderReadme({ watching: { inProgress: [{ title: 'A | B <script>' }] } }, evening);
    assert.match(readme, /A \\\| B \\<script\\>/);
});

test('a quiet week, by the same rule as the site', () => {
    const now = Date.parse('2026-11-30T17:00:00Z');
    assert.equal(remark(coffee, watching, now), 'A quiet week. I have dusted regardless.');
});

test('a recent episode keeps the week from being quiet', () => {
    const now = Date.parse('2026-11-21T17:00:00Z'); // coffee 7 days stale, episode 6 days ago
    assert.equal(remark(coffee, watching, now), 'All in order.');
});

test('no coffee date never makes a week quiet', () => {
    const now = Date.parse('2027-01-30T17:00:00Z');
    assert.equal(remark({}, watching, now), 'All in order.');
});

test('he mentions a growing reserve of free cups', () => {
    assert.equal(remark({ ...coffee, freeBeveragesAvailable: 3 }, watching, evening), '3 free cups in reserve. Do spend one, sir.');
});

test('the commit message changes daily and names the day', () => {
    const today = commitMessage(evening);
    const tomorrow = commitMessage(new Date('2026-11-17T17:00:00Z'));
    assert.match(today, /^Day 160\. \S/);
    assert.match(tomorrow, /^Day 161\. \S/);
    assert.notEqual(today.slice(8), tomorrow.slice(8));
});

test('the morning round has its own lines, and evening is the default', () => {
    const morning = commitMessage(evening, 'morning');
    assert.match(morning, /^Day 160\. \S/);
    assert.notEqual(morning, commitMessage(evening, 'evening'));
    assert.equal(commitMessage(evening), commitMessage(evening, 'evening'));
    assert.equal(commitMessage(evening, undefined), commitMessage(evening, 'evening'));
});

// --- the Spotify row and his own records (data/ledger in iiSmitty/my-website) ---

const spotify = {
    topArtists: [{ name: 'Francois van Coke' }, { name: 'Ramones' }],
    topTracks: [{ name: 'Nagmerries (Bye Bye Baby)', artist: 'Francois van Coke' }],
};
const ledgers = {
    coffee: {
        entries: 17,
        visitsByMonth: { '2026-06': 3, '2026-07': 5, '2026-08': 5, '2026-11': 1 },
        longestGap: { days: 88, endedAt: '2025-12-24T08:19:34.000Z' },
        lastSubject: '☕ Card stamped, 2/10. The usual, I presume?',
        lastEntryAt: '2026-11-14T15:00:00.000Z',
    },
    watching: {
        entries: 15, seriesFinished: 1,
        lastSubject: '📼 House S3E16 watched. Just one more, I presume?',
        lastEntryAt: '2026-11-16T02:00:00.000Z',
    },
    sponsors: { entries: 0 },
    spotify: {
        entries: 2,
        reign: { artist: 'Francois van Coke', since: '2026-11-02T15:28:45.206Z' },
        longestReign: { artist: 'Ramones', since: '2026-10-01T00:00:00Z', days: 9 },
    },
};

test('the gramophone names the top artist, how long they have held it, and the most played track', () => {
    const readme = renderReadme({ spotify, ledgers }, evening);
    assert.match(readme, /\| 🎧 On the gramophone \| Francois van Coke, at the top since 2 November 2026\. Most played: Nagmerries \(Bye Bye Baby\)\. \|/);
    const other = renderReadme({ spotify: { ...spotify, topTracks: [{ name: 'Pyro', artist: 'Kings of Leon' }] } }, evening);
    assert.match(other, /\| 🎧 On the gramophone \| Francois van Coke\. Most played: Pyro by Kings of Leon\. \|/);
    assert.doesNotMatch(renderReadme({ spotify: {} }, evening), /gramophone/);
});

test('his log counts entries across every ledger', () => {
    assert.match(renderReadme({ ledgers }, evening), /Today is day 160, and my log runs to 34 entries\./);
    assert.match(renderReadme({}, evening), /Today is day 160\./);
});

test('his latest remark is quoted from whichever ledger wrote last, without its emoji', () => {
    const readme = renderReadme({ ledgers }, evening);
    assert.match(readme, /^My latest remark, 16 November 2026: \*House S3E16 watched\. Just one more, I presume\?\*$/m);
    // Ledgers from before the subject was remembered say nothing
    assert.doesNotMatch(renderReadme({ ledgers: { coffee: { entries: 3 } } }, evening), /latest remark/);
});

test('the records, with the current run at the top counted to today', () => {
    const readme = renderReadme({ ledgers }, evening);
    assert.match(readme, /#### For the record/);
    // A tie goes to the month that set the record first
    assert.match(readme, /\| ☕ Busiest month \| 5 visits, July 2026 \|/);
    assert.match(readme, /\| ☕ Longest away \| 88 days, ending 24 December 2025 \|/);
    assert.match(readme, /\| 📼 Series seen through \| 1, since I began keeping count \|/);
    assert.match(readme, /\| 🎧 Longest at the top \| Francois van Coke, 14 days \|/);
    const shortReign = { ...ledgers.spotify, reign: { artist: 'Francois van Coke', since: '2026-11-14T17:00:00Z' } };
    assert.match(renderReadme({ ledgers: { spotify: shortReign } }, evening), /\| 🎧 Longest at the top \| Ramones, 9 days \|/);
});

test('no ledgers, no records section', () => {
    const readme = renderReadme({}, evening);
    assert.doesNotMatch(readme, /For the record|latest remark/);
    assert.doesNotMatch(readme, /undefined|NaN|null/);
});
