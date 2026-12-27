import { isDate } from './calendar.mjs';

// Stable internal fund identifiers. A fund is not a merchant credential.
export const funds = Object.freeze([
    { id:'bais', name:'Bais Medrash' }, { id:'ravs', name:'Ravs Fund' },
    { id:'building', name:'Eiruv / Building Fund' }, { id:'neileich', name:'Neileich' },
    { id:'zechariah', name:'Keren Zichron Zechariah' }, { id:'chasunah', name:'Chasunah Fund' },
].map(Object.freeze));

export class BillingError extends Error {
    constructor(message, status = 422) {
        super(message);
        this.status = status;
    }
}

export class VerificationRequired extends BillingError {
    constructor() { super('Verify your identity again to continue.', 403); }
}

export function check(valid, message, status) {
    if (!valid) throw new BillingError(message, status);
}
export function integer(n, max = Number.MAX_SAFE_INTEGER, name = 'ID') {
    check(Number.isSafeInteger(n) && n > 0 && n <= max, 'Invalid ' + name + '.');
    return n;
}
export const money = n => integer(n, 999999999, 'amount. Enter $0.01 through $9,999,999.99 in whole cents');
export function date(s) {
    check(isDate(s), 'Use a valid calendar date.');
    return s;
}
export function label(s, max = 160, name = 'description') {
    check(typeof s === 'string' && s.trim() && s.length <= max && !/[\x00-\x1f\x7f]/.test(s),
        'Enter a valid ' + name + ' of up to ' + max + ' characters.');
    check(!/(?:\d[ -]?){13,19}/.test(s), 'Keep financial account and card numbers out of billing records.');
    return s.trim();
}
export function subject(id) {
    check(typeof id === 'string' && /^[A-Za-z0-9:_-]{1,100}$/.test(id), 'Invalid account identifier.', 403);
    return id;
}
export function allowed(actor, roles, elevatedAt = null) {
    check(actor && roles.includes(actor.role), 'Billing access denied.', 403);
    subject(actor.id);
    if (elevatedAt !== null) {
        const age = elevatedAt.getTime() - actor.verifiedAt;
        if (!Number.isSafeInteger(actor.verifiedAt) || age < 0 || age > 300000) throw new VerificationRequired();
    }
}
export function fields(value, names) {
    check(value && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).every(k => names.includes(k)), 'Unexpected request fields.');
}
export function fund(id) {
    check(funds.some(f => f.id === id), 'Choose a valid fund.');
    return id;
}
export function flag(v) {
    check(typeof v === 'boolean', 'Expected yes or no.');
    return Number(v);
}
