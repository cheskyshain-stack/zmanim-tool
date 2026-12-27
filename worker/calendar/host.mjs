import calendar from './worker.js';
export { ShulOfficeDemo } from '../billing/lab-service.mjs';
export { CommunityCalendar, LectureLibrary } from './worker.js';
export { HouseholdLedger } from '../billing/service.mjs';

// Keep authentication on the existing HTTP handler. Only the internal
// scheduled event can run billing without an authenticated office session.
export default {
    fetch: calendar.fetch,
    async scheduled(_event,env) {
        await env.BOOKS.getByName('lakewood-commons').issueDue();
    },
};
