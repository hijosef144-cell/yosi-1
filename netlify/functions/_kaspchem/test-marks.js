'use strict';
// Requests marked as TEST data (the owner, 15.12.2026): kept, visible to the administration with a "test" mark, and left out of every statistic, activity counter, performance figure,
// revenue sum and the impact counter. One list, the setting private.test_requests (a JSON array of request ids), so no table is needed and every database has it.
// NOT_TEST(col) is a SQL condition that is true for a request that is not marked; a NULL column (a row with no request, such as the impact baseline) always counts.
const KEY = 'private.test_requests';
const IDS = "(SELECT tm::bigint FROM settings ts, jsonb_array_elements_text(CASE WHEN jsonb_typeof(ts.value) = 'array' THEN ts.value ELSE '[]'::jsonb END) tm WHERE ts.key = '" + KEY + "')";
const NOT_TEST = (col) => '(' + col + ' IS NULL OR ' + col + ' NOT IN ' + IDS + ')';

module.exports = { KEY, IDS, NOT_TEST };
