const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ROUND_STATUSES, statusFor, setStatus } = require('./status.js');

// 19:00 SAST on 2 December 2026
const evening = new Date('2026-12-02T17:00:00Z');
const busy = {
    coffee: { lastVisitAt: '2026-11-30T08:00:00Z' },
    watching: { inProgress: [{ title: 'House', lastWatchedAt: '2026-12-01T18:00:00Z' }] },
};
const ledgers = at => ({
    watching: { lastSubject: '📼 House S3E23 watched. I have marked the page, sir.', lastEntryAt: at },
    coffee: { lastSubject: '☕ Card stamped, 2/10. The usual, I presume?', lastEntryAt: '2026-11-30T08:00:00Z' },
});

test('a fresh commit is his status, emoji and all', () => {
    assert.deepEqual(statusFor({ ...busy, ledgers: ledgers('2026-12-02T14:00:00Z') }, evening, 'evening'),
        { emoji: '📼', message: 'House S3E23 watched. I have marked the page, sir.' });
});

test('an older commit gives way to a line for the round', () => {
    const status = statusFor({ ...busy, ledgers: ledgers('2026-12-02T02:00:00Z') }, evening, 'evening');
    assert.ok(ROUND_STATUSES.evening.some(([emoji, message]) => emoji === status.emoji && message === status.message));
});

test('morning and evening have their own lines, a different one each day', () => {
    const morning = new Date('2026-12-02T05:30:00Z');
    const said = statusFor(busy, morning, 'morning');
    assert.ok(ROUND_STATUSES.morning.some(([, message]) => message === said.message));
    const nextDay = statusFor(busy, new Date('2026-12-03T05:30:00Z'), 'morning');
    assert.notEqual(nextDay.message, said.message);
});

test('a quiet week comes first', () => {
    const quiet = {
        coffee: { lastVisitAt: '2026-11-14T08:00:00Z' },
        watching: { inProgress: [{ title: 'House', lastWatchedAt: '2026-11-20T18:00:00Z' }] },
        ledgers: ledgers('2026-12-02T14:00:00Z'),
    };
    assert.deepEqual(statusFor(quiet, evening, 'evening'), { emoji: '🕸️', message: 'A quiet week. Dusting regardless.' });
});

test('a subject too long for a status is left for the round line', () => {
    const long = { watching: { lastSubject: `📼 ${'A very long title '.repeat(5)}watched. Noted.`, lastEntryAt: '2026-12-02T16:00:00Z' } };
    const status = statusFor({ ...busy, ledgers: long }, evening, 'evening');
    assert.notEqual(status.emoji, '📼');
});

test('every round line fits a GitHub status', () => {
    for (const [emoji, message] of [...ROUND_STATUSES.morning, ...ROUND_STATUSES.evening]) {
        assert.ok(emoji && message.length <= 80, message);
    }
});

// --- talking to GitHub ---

function stubFetch(response) {
    const calls = [];
    const original = global.fetch;
    global.fetch = async (url, options) => {
        calls.push({ url, options, body: JSON.parse(options.body) });
        return { ok: response.status === 200, status: response.status, json: async () => response.body };
    };
    return { calls, restore: () => { global.fetch = original; } };
}

test('the status is set with an expiry past the next round', async () => {
    const stub = stubFetch({ status: 200, body: { data: { changeUserStatus: { status: {} } } } });
    try {
        await setStatus('token', { emoji: '🫖', message: 'Tea is on.' }, evening);
        const [call] = stub.calls;
        assert.equal(call.url, 'https://api.github.com/graphql');
        assert.equal(call.options.headers.authorization, 'bearer token');
        assert.deepEqual(call.body.variables.input,
            { emoji: '🫖', message: 'Tea is on.', expiresAt: '2026-12-03T11:00:00.000Z', limitedAvailability: false });
    } finally {
        stub.restore();
    }
});

test('a refusal GitHub reports as GraphQL errors is an error', async () => {
    const stub = stubFetch({ status: 200, body: { errors: [{ message: "Your token has not been granted the required scopes to execute this query. The 'changeUserStatus' field requires one of the following scopes: ['user']" }] } });
    try {
        await assert.rejects(setStatus('token', { emoji: '🫖', message: 'x' }, evening), /required scopes/);
    } finally {
        stub.restore();
    }
});
