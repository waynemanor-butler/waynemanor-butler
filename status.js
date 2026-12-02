'use strict';

/**
 * Sets Alfred's GitHub status at the end of each round, from the same
 * household data as the README (render.js):
 *
 *  - a quiet week gets a quiet status
 *  - a commit of his in the last few hours is quoted, emoji and all
 *  - otherwise a line for the round, one a day in turn
 *
 * The status expires after STATUS_HOURS, so if the rounds stop running he
 * doesn't stay "Locking up" for a week.
 *
 * Changing a status needs a classic token from his account with the `user`
 * scope (BUTLER_STATUS_TOKEN). Without one this does nothing and says so, so
 * the rounds run as before until the token is added.
 *
 * Usage: BUTLER_STATUS_TOKEN=... ROUND=morning|evening node status.js
 */

const { dayOfService, fetchHousehold, isQuietWeek, latestEntry } = require('./render.js');

const GRAPHQL = 'https://api.github.com/graphql';
const MAX_MESSAGE = 80;     // GitHub's limit on a status message
const RECENT_HOURS = 6;     // a commit this fresh is news; older, and the round's line will do
const STATUS_HOURS = 18;    // past the next round, even when GitHub starts it hours late
const HOUR_MS = 60 * 60 * 1000;

// One a day in turn, as with his commit lines
const ROUND_STATUSES = {
    morning: [
        ['🫖', 'Morning rounds. Tea is on.'],
        ['📬', 'Sorting the post.'],
        ['🥄', 'Polishing the silver.'],
        ['🪟', 'Curtains drawn, ledger open.'],
        ['🍳', 'Breakfast is served, sir.'],
    ],
    evening: [
        ['🕯️', 'Locking up.'],
        ['📒', 'Balancing the ledger.'],
        ['🔑', 'Doors locked, hall light on.'],
        ['🥃', 'Decanting something sensible.'],
        ['🧹', 'Evening rounds. Nothing amiss.'],
    ],
};

/** { emoji, message } for this round. `round` is 'morning' or 'evening'. */
function statusFor({ coffee = {}, watching = {}, ledgers = {} }, now, round = 'evening') {
    if (isQuietWeek(coffee, watching, now)) return { emoji: '🕸️', message: 'A quiet week. Dusting regardless.' };

    const latest = latestEntry(ledgers);
    if (latest && latest.emoji && now - latest.at.getTime() <= RECENT_HOURS * HOUR_MS && latest.said.length <= MAX_MESSAGE) {
        return { emoji: latest.emoji, message: latest.said };
    }

    const lines = ROUND_STATUSES[round] || ROUND_STATUSES.evening;
    const [emoji, message] = lines[dayOfService(now) % lines.length];
    return { emoji, message };
}

async function setStatus(token, { emoji, message }, now) {
    const response = await fetch(GRAPHQL, {
        method: 'POST',
        headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'waynemanor-butler' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
            query: 'mutation($input: ChangeUserStatusInput!) { changeUserStatus(input: $input) { status { emoji message } } }',
            variables: { input: { emoji, message, expiresAt: new Date(now.getTime() + STATUS_HOURS * HOUR_MS).toISOString(), limitedAvailability: false } },
        }),
    });
    const body = await response.json().catch(() => ({}));
    // GraphQL reports a refusal (such as a token without the user scope) as errors in a 200
    if (!response.ok || body.errors) {
        const reason = body.errors ? body.errors.map(error => error.message).join('; ') : `HTTP ${response.status}`;
        throw new Error(reason);
    }
}

async function main() {
    const token = process.env.BUTLER_STATUS_TOKEN;
    if (!token) {
        console.log('No BUTLER_STATUS_TOKEN, so his status is left as it is.');
        return;
    }
    const now = new Date();
    const status = statusFor(await fetchHousehold(), now, process.env.ROUND);
    await setStatus(token, status, now);
    console.log(`Status: ${status.emoji} ${status.message}`);
}

if (require.main === module) {
    main().catch(error => {
        console.error(`His status could not be set: ${error.message}`);
        process.exit(1);
    });
}

module.exports = { ROUND_STATUSES, statusFor, setStatus };
